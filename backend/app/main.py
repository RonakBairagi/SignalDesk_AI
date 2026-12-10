"""FastAPI entrypoint for SignalDesk AI."""

from __future__ import annotations

import logging
import time
from collections import defaultdict, deque
from functools import lru_cache

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import Settings, get_settings
from .database import Database
from .schemas import (
    Company,
    CompanyResearchBundle,
    MarketShockEvent,
    MarketShockSubmission,
    PortfolioEvaluation,
    PortfolioTransactionInput,
    PortfolioUpdateRequest,
    ProviderStatusItem,
    ResearchRun,
    ShockScenarioTemplate,
    StartResearchRequest,
    StressTestResult,
    StressTestScenarioInput,
    SystemStatusResponse,
)
from .services.ai_provider import AIProviderError, get_provider_statuses
from .services.council import evaluate_forecast_against_market, execute_research_run
from .services.market_data import MarketDataAdapter, YFinanceMarketDataAdapter, normalize_ticker
from .services.market_shock import get_shock_scenarios, run_market_shock_test
from .services.portfolio import evaluate_portfolio, execute_portfolio_transaction, simulate_stress_test

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s [%(name)s] %(message)s")
logger = logging.getLogger(__name__)

app = FastAPI(
    title="SignalDesk AI API",
    version="2.0.0",
    description="Evidence-first three-provider multi-agent Indian equity research and paper-portfolio risk platform.",
)

settings = get_settings()
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_origin_regex=settings.cors_origin_regex,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)


_MAX_BODY_BYTES = 64 * 1024
_RATE_BUCKETS: dict[str, deque[float]] = defaultdict(deque)


def _enforce_rate_limit(request: Request, cfg: Settings) -> None:
    """Sliding-window rate limiter for AI execution and live verification routes."""
    client_ip = (request.headers.get("x-forwarded-for") or "").split(",")[0].strip() or (
        request.client.host if request.client else "unknown"
    )
    key = f"{client_ip}:{request.url.path}"
    now = time.monotonic()
    bucket = _RATE_BUCKETS[key]
    cutoff = now - cfg.rate_limit_window_seconds
    while bucket and bucket[0] < cutoff:
        bucket.popleft()
    if len(bucket) >= cfg.rate_limit_max_requests:
        raise HTTPException(
            status_code=429,
            detail="Rate limit exceeded for this endpoint. Wait a moment and retry.",
        )
    bucket.append(now)


@app.middleware("http")
async def security_headers_and_size_guard(request: Request, call_next):
    if request.method in {"POST", "PUT", "PATCH"}:
        content_len = request.headers.get("content-length")
        if content_len and content_len.isdigit() and int(content_len) > _MAX_BODY_BYTES:
            return JSONResponse(status_code=413, content={"detail": "Request payload exceeds 64 KB limit."})
    try:
        response = await call_next(request)
    except Exception:  # noqa: BLE001
        logger.exception("Unhandled server exception on %s", request.url.path)
        return JSONResponse(status_code=500, content={"detail": "Internal server error."})

    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/")
def root_info() -> dict[str, str]:
    return {
        "service": "SignalDesk AI API",
        "health": "/api/health",
        "providers_status": "/api/providers/status",
    }


@lru_cache(maxsize=1)
def get_db() -> Database:
    return Database(get_settings().database_path)


@lru_cache(maxsize=1)
def get_market_adapter() -> MarketDataAdapter:
    return YFinanceMarketDataAdapter(cache_ttl_seconds=120)


@app.get("/api/health", response_model=SystemStatusResponse)
def health_status(
    verify: bool = Query(default=False),
    cfg: Settings = Depends(get_settings),
    db: Database = Depends(get_db),
    adapter: MarketDataAdapter = Depends(get_market_adapter),
) -> SystemStatusResponse:
    providers = get_provider_statuses(cfg, run_live_probe=verify, force_refresh=False)
    return SystemStatusResponse(
        app_name=cfg.app_name,
        gemini_configured=cfg.is_gemini_configured,
        gemini_model=cfg.gemini_model,
        openai_configured=cfg.is_openai_configured,
        openai_model=cfg.openai_model,
        anthropic_configured=cfg.is_anthropic_configured,
        anthropic_model=cfg.anthropic_model,
        full_live_ready=cfg.all_three_configured,
        partial_live_ready=cfg.any_provider_configured,
        providers=providers,
        market_data_adapter=adapter.adapter_name,
        demo_mode_available=True,
        database_ready=db is not None,
        supported_company_count=len(adapter.get_supported_companies()),
    )


@app.get("/api/providers/status", response_model=list[ProviderStatusItem])
def get_provider_status_endpoint(
    cfg: Settings = Depends(get_settings),
) -> list[ProviderStatusItem]:
    """Return cached/configured provider states without ever exposing API key values."""
    return get_provider_statuses(cfg, run_live_probe=False)


@app.post("/api/providers/verify", response_model=list[ProviderStatusItem])
def verify_provider_connections(
    request: Request,
    cfg: Settings = Depends(get_settings),
) -> list[ProviderStatusItem]:
    """Run lightweight zero-token live probes for all configured providers and cache results."""
    _enforce_rate_limit(request, cfg)
    return get_provider_statuses(cfg, run_live_probe=True, force_refresh=True)


@app.get("/api/companies", response_model=list[Company])
def list_companies(
    q: str = Query(default="", max_length=60),
    adapter: MarketDataAdapter = Depends(get_market_adapter),
) -> list[Company]:
    companies = adapter.get_supported_companies()
    query = q.strip().lower()
    if not query:
        return companies
    return [
        c
        for c in companies
        if query in c.ticker.lower() or query in c.name.lower() or query in c.sector.lower()
    ]


@app.get("/api/companies/{ticker}/market-data", response_model=CompanyResearchBundle)
def get_company_market_data(
    ticker: str,
    period: str = Query(default="6mo", pattern="^(1mo|3mo|6mo|1y)$"),
    adapter: MarketDataAdapter = Depends(get_market_adapter),
) -> CompanyResearchBundle:
    try:
        normalized = normalize_ticker(ticker)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return adapter.fetch_company_research(normalized, period=period)


@app.post("/api/research/runs", response_model=ResearchRun)
def start_research_run(
    request: Request,
    payload: StartResearchRequest,
    cfg: Settings = Depends(get_settings),
    db: Database = Depends(get_db),
    adapter: MarketDataAdapter = Depends(get_market_adapter),
) -> ResearchRun:
    _enforce_rate_limit(request, cfg)
    try:
        normalized = normalize_ticker(payload.ticker)
        return execute_research_run(
            ticker=normalized,
            research_question=payload.research_question,
            period=payload.period,
            use_demo_mode=payload.use_demo_mode,
            execution_mode=payload.execution_mode,
            settings=cfg,
            db=db,
            market_adapter=adapter,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except AIProviderError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.post("/api/research/runs/{run_id}/evaluate-forecast", response_model=ResearchRun)
def evaluate_run_forecast(
    run_id: str,
    db: Database = Depends(get_db),
    adapter: MarketDataAdapter = Depends(get_market_adapter),
) -> ResearchRun:
    run = db.get_research_run(run_id)
    if not run:
        raise HTTPException(status_code=404, detail=f"Research run '{run_id}' not found.")
    return evaluate_forecast_against_market(run, db, adapter)


@app.get("/api/research/runs", response_model=list[ResearchRun])
def list_runs(
    ticker: str | None = Query(default=None, max_length=24),
    limit: int = Query(default=20, ge=1, le=50),
    db: Database = Depends(get_db),
) -> list[ResearchRun]:
    try:
        normalized = normalize_ticker(ticker) if ticker else None
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return db.list_research_runs(ticker=normalized, limit=limit)


@app.get("/api/research/runs/{run_id}", response_model=ResearchRun)
def get_run_detail(run_id: str, db: Database = Depends(get_db)) -> ResearchRun:
    run = db.get_research_run(run_id)
    if not run:
        raise HTTPException(status_code=404, detail=f"Research run '{run_id}' not found.")
    return run


@app.get("/api/shock/scenarios", response_model=list[ShockScenarioTemplate])
def list_shock_scenarios() -> list[ShockScenarioTemplate]:
    return get_shock_scenarios()


@app.post("/api/shock/submit", response_model=MarketShockEvent)
def submit_market_shock(
    request: Request,
    payload: MarketShockSubmission,
    cfg: Settings = Depends(get_settings),
    db: Database = Depends(get_db),
    adapter: MarketDataAdapter = Depends(get_market_adapter),
) -> MarketShockEvent:
    _enforce_rate_limit(request, cfg)
    try:
        return run_market_shock_test(
            submission=payload,
            settings=cfg,
            db=db,
            market_adapter=adapter,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except AIProviderError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.get("/api/shock/events", response_model=list[MarketShockEvent])
def list_shock_events(
    ticker: str | None = Query(default=None, max_length=24),
    limit: int = Query(default=20, ge=1, le=50),
    db: Database = Depends(get_db),
) -> list[MarketShockEvent]:
    try:
        normalized = normalize_ticker(ticker) if ticker else None
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return db.list_shock_events(ticker=normalized, limit=limit)


@app.get("/api/portfolio", response_model=PortfolioEvaluation)
def get_portfolio_evaluation(
    db: Database = Depends(get_db),
    adapter: MarketDataAdapter = Depends(get_market_adapter),
) -> PortfolioEvaluation:
    portfolio, updated_at = db.get_portfolio("default")
    transactions = db.list_transactions("default")
    return evaluate_portfolio(
        "default", portfolio, updated_at, market_adapter=adapter, transactions=transactions
    )


@app.put("/api/portfolio", response_model=PortfolioEvaluation)
def update_portfolio_endpoint(
    payload: PortfolioUpdateRequest,
    db: Database = Depends(get_db),
    adapter: MarketDataAdapter = Depends(get_market_adapter),
) -> PortfolioEvaluation:
    try:
        for h in payload.holdings:
            normalize_ticker(h.ticker)
        updated_at = db.save_portfolio(payload, "default")
        transactions = db.list_transactions("default")
        return evaluate_portfolio(
            "default", payload, updated_at, market_adapter=adapter, transactions=transactions
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/portfolio/transactions", response_model=PortfolioEvaluation)
def submit_portfolio_transaction(
    payload: PortfolioTransactionInput,
    db: Database = Depends(get_db),
    adapter: MarketDataAdapter = Depends(get_market_adapter),
) -> PortfolioEvaluation:
    try:
        portfolio, _ = db.get_portfolio("default")
        updated_portfolio, tx_record = execute_portfolio_transaction(portfolio, payload)
        db.save_transaction(tx_record)
        updated_at = db.save_portfolio(updated_portfolio, "default")
        transactions = db.list_transactions("default")
        return evaluate_portfolio(
            "default",
            updated_portfolio,
            updated_at,
            market_adapter=adapter,
            transactions=transactions,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/portfolio/stress-test", response_model=StressTestResult)
def run_portfolio_stress_test(
    scenario: StressTestScenarioInput,
    db: Database = Depends(get_db),
    adapter: MarketDataAdapter = Depends(get_market_adapter),
) -> StressTestResult:
    portfolio, updated_at = db.get_portfolio("default")
    transactions = db.list_transactions("default")
    evaluation = evaluate_portfolio(
        "default", portfolio, updated_at, market_adapter=adapter, transactions=transactions
    )
    return simulate_stress_test(evaluation, scenario)
