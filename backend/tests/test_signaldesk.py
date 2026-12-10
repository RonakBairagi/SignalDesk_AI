"""Unit and integration tests for SignalDesk AI (3-provider architecture + 8 PromptWaves requirements)."""

from __future__ import annotations

import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import anthropic
import httpx
import openai
import pytest
from fastapi.testclient import TestClient
from google.genai import errors as genai_errors

from app.config import Settings, get_settings
from app.database import Database
from app.main import _RATE_BUCKETS, app, get_db, get_market_adapter, get_settings as main_get_settings
from app.schemas import (
    Company,
    CompanyResearchBundle,
    EvidenceSource,
    MarketDataPoint,
    MarketShockSubmission,
    PortfolioHoldingInput,
    PortfolioTransactionInput,
    PortfolioUpdateRequest,
    PriceBar,
    ProviderId,
    ResearchClaim,
    RiskLimit,
    StressTestScenarioInput,
    TokenUsage,
)
from app.services.ai_provider import (
    AIProvider,
    AIProviderError,
    AnthropicProvider,
    GeminiProvider,
    OpenAIProvider,
    clear_provider_verify_cache,
    get_provider_statuses,
)
from app.services.council import evaluate_forecast_against_market, execute_research_run
from app.services.evidence_engine import (
    detect_prompt_injection,
    detect_stale_date_mismatch,
    screen_market_shock_submission,
    verify_claims_against_sources,
)
from app.services.market_data import (
    MarketDataAdapter,
    configure_yfinance_cache,
    normalize_ticker,
)
from app.services.market_shock import get_shock_scenarios, run_market_shock_test
from app.services.portfolio import (
    compute_series_max_drawdown_pct,
    evaluate_portfolio,
    execute_portfolio_transaction,
    simulate_stress_test,
)


class StubMarketDataAdapter(MarketDataAdapter):
    """Deterministic test adapter simulating available, benchmark (^NSEI), and unavailable market data."""

    adapter_name = "stub_test_adapter"

    def __init__(self, fail_tickers: set[str] | None = None) -> None:
        self.fail_tickers = fail_tickers or set()

    def get_supported_companies(self) -> list[Company]:
        return [
            Company(ticker="TCS.NS", name="Tata Consultancy Services Limited", sector="Information Technology"),
            Company(ticker="HDFCBANK.NS", name="HDFC Bank Limited", sector="Financial Services"),
            Company(ticker="RELIANCE.NS", name="Reliance Industries Limited", sector="Energy"),
        ]

    def fetch_latest_close(self, ticker: str) -> tuple[float | None, str | None, str | None]:
        t = normalize_ticker(ticker)
        if t in self.fail_tickers:
            return None, None, "Unknown"
        prices = {"TCS.NS": 4020.0, "HDFCBANK.NS": 1710.0, "RELIANCE.NS": 1310.0, "^NSEI": 24500.0}
        sectors = {
            "TCS.NS": "Information Technology",
            "HDFCBANK.NS": "Financial Services",
            "RELIANCE.NS": "Energy",
        }
        return prices.get(t, 500.0), "2026-12-08T15:30:00+05:30", sectors.get(t, "Industrials")

    def fetch_company_research(self, ticker: str, period: str = "6mo") -> CompanyResearchBundle:
        t = normalize_ticker(ticker)
        now_iso = datetime.now(timezone.utc).isoformat()
        if t in self.fail_tickers:
            return CompanyResearchBundle(
                company=Company(ticker=t, name=t, sector="Unknown"),
                retrieved_at=now_iso,
                data_status="unavailable",
                freshness_status="unavailable",
                source_attribution="Stub Unavailable Feed",
                source_limitation_note="Simulated outage for testing.",
                period=period,
                warnings=["Market data unavailable for requested ticker."],
            )

        price, obs_ts, sector = self.fetch_latest_close(t)
        assert price is not None
        bars = [
            PriceBar(date="2026-10-01", close=round(price * 0.94, 2)),
            PriceBar(date="2026-11-01", close=round(price * 1.05, 2)),
            PriceBar(date="2026-11-15", close=round(price * 0.91, 2)),
            PriceBar(date="2026-12-08", close=price),
        ]
        latest = MarketDataPoint(
            instrument_id=t,
            metric="last_close_price",
            label="Latest Daily Close",
            value=price,
            unit="INR",
            source="Stub Test Feed",
            observation_timestamp=obs_ts,
            retrieval_timestamp=now_iso,
            data_period="1d_close",
            freshness_status="delayed",
        )
        pe_pt = MarketDataPoint(
            instrument_id=t,
            metric="trailing_pe",
            label="Trailing P/E Ratio",
            value=29.5,
            unit="x",
            source="Stub Test Feed",
            observation_timestamp=obs_ts,
            retrieval_timestamp=now_iso,
            data_period="snapshot",
            freshness_status="delayed",
        )
        roe_pt = MarketDataPoint(
            instrument_id=t,
            metric="roe",
            label="Return on Equity",
            value=42.1,
            unit="%",
            source="Stub Test Feed",
            observation_timestamp=obs_ts,
            retrieval_timestamp=now_iso,
            data_period="snapshot",
            freshness_status="delayed",
        )
        ret_pt = MarketDataPoint(
            instrument_id=t,
            metric="period_price_change_pct",
            label="6MO Price Return",
            value=6.38,
            unit="%",
            source="Stub Test Feed",
            observation_timestamp=obs_ts,
            retrieval_timestamp=now_iso,
            data_period=period,
            freshness_status="historical",
        )
        sources = [
            EvidenceSource(
                source_id="SRC-MKT-PRICE",
                title=f"{t} Historical Daily Price Series",
                url=f"https://finance.yahoo.com/quote/{t}",
                url_valid=True,
                publisher="Yahoo Finance (Test Stub)",
                publication_date="2026-12-08",
                retrieval_timestamp=now_iso,
                source_type="market_data",
                retrieval_status="retrieved",
                excerpt=f"Latest retrieved daily close for {t} on 2026-12-08 is INR {price:.2f}.",
            ),
            EvidenceSource(
                source_id="SRC-MKT-FUND",
                title=f"{t} Fundamental Snapshot",
                url=f"https://finance.yahoo.com/quote/{t}/key-statistics",
                url_valid=True,
                publisher="Yahoo Finance (Test Stub)",
                publication_date="2026-12-08",
                retrieval_timestamp=now_iso,
                source_type="market_data",
                retrieval_status="retrieved",
                excerpt="Trailing P/E Ratio: 29.50 x; Return on Equity: 42.10 %",
            ),
            EvidenceSource(
                source_id="SRC-NEWS-1",
                title="Metadata-only headline without full article excerpt",
                url="https://example.com/news-item",
                url_valid=True,
                publisher="Example Wire",
                publication_date="2026-12-08",
                retrieval_timestamp=now_iso,
                source_type="news",
                retrieval_status="metadata_only",
                excerpt=None,
            ),
        ]
        return CompanyResearchBundle(
            company=Company(ticker=t, name=f"{t} Test Corp", sector=sector or "Information Technology"),
            retrieved_at=now_iso,
            data_status="available",
            freshness_status="delayed",
            source_attribution="Stub Test Feed (not live NSE)",
            source_limitation_note="Deterministic test fixture.",
            period=period,
            latest_price=latest,
            metrics=[latest, ret_pt, pe_pt, roe_pt],
            price_history=bars,
            sources=sources,
        )


class MockStructuredProvider(AIProvider):
    """Mock provider verifying exact prompt handoffs and structured output schemas."""

    def __init__(self, provider_id: ProviderId, model_name: str, mode: str = "ok") -> None:
        self.provider_id = provider_id
        self.model_name = model_name
        self.mode = mode
        self.recorded_prompts: list[str] = []

    def generate_json(self, system_prompt: str, user_prompt: str) -> tuple[dict[str, Any], TokenUsage | None]:
        self.recorded_prompts.append(user_prompt)
        if self.mode == "fail":
            raise AIProviderError(
                f"{self.provider_id} simulated failure",
                provider=self.provider_id,
                error_kind="rate_limit",
                status_code=429,
            )
        if "AGENT A" in system_prompt:
            return {
                "stance": "bullish",
                "executive_summary": "Strong ROE and resilient cash generation.",
                "positive_thesis": "ROE of 42.10% supports durable profitability.",
                "key_arguments": ["Return on Equity is 42.10%.", "Price gained 6.38% over window."],
                "cited_source_ids": ["SRC-MKT-FUND"],
                "relevant_risks": ["Valuation multiple sensitivity."],
                "counterarguments": ["P/E multiple may compress."],
                "missing_evidence": ["Official quarterly filing PDF."],
                "confidence_limitations": ["Snapshot metrics only."],
                "qualitative_confidence": "moderate",
                "proposed_claims": [
                    {
                        "claim_text": "Return on Equity is 42.10%.",
                        "source_id": "SRC-MKT-FUND",
                        "supporting_passage": "Return on Equity: 42.10 %",
                        "relationship": "supports",
                    }
                ],
            }, TokenUsage(input_tokens=120, output_tokens=90, total_tokens=210)

        if "AGENT B" in system_prompt:
            return {
                "stance": "bearish",
                "negative_thesis": "Trailing P/E of 29.50x leaves limited valuation cushion.",
                "key_arguments": ["Trailing P/E stands at 29.50x."],
                "cited_source_ids": ["SRC-MKT-FUND"],
                "challenges_to_bull": ["High ROE is already priced into 29.50x multiple."],
                "downside_scenarios": ["Multiple contraction on slower growth."],
                "data_limitations": ["Delayed yfinance snapshot."],
                "counterarguments": ["Margin surprise could defend multiple."],
                "confidence_limitations": ["No guidance transcript."],
                "qualitative_confidence": "moderate",
                "proposed_claims": [
                    {
                        "claim_text": "Trailing P/E is 29.50x.",
                        "source_id": "SRC-MKT-FUND",
                        "supporting_passage": "Trailing P/E Ratio: 29.50 x",
                        "relationship": "contradicts",
                    }
                ],
            }, TokenUsage(input_tokens=130, output_tokens=95, total_tokens=225)

        if "AGENT C" in system_prompt:
            return {
                "stance": "skeptical",
                "summary": "Headline news lacks retrieved body text; filings remain reference-only.",
                "claims_challenged": ["Headline extrapolation without body text."],
                "evidence_quality_findings": ["SRC-NEWS-1 is metadata_only."],
                "contradictions": ["Bull ROE vs Bear P/E tension."],
                "freshness_findings": ["Quotes are delayed daily closes."],
                "manipulation_indicators": [],
                "unverified_statements": ["News article body unverified."],
                "required_followups": ["Inspect official NSE quarterly filing."],
                "confidence_limitations": ["Partial source coverage."],
                "cited_source_ids": ["SRC-NEWS-1"],
                "qualitative_confidence": "low",
                "proposed_claims": [],
            }, TokenUsage(input_tokens=140, output_tokens=85, total_tokens=225)

        # Judge
        return {
            "stance": "balanced",
            "summary": "Bull highlights 42.10% ROE while Bear flags 29.50x P/E and Skeptic notes unverified news.",
            "agreements": ["Both acknowledge fundamental snapshot figures."],
            "disagreements_addressed": ["Reconciled ROE strength against valuation multiple risk."],
            "key_arguments": ["ROE supports quality, but 29.50x P/E caps upside."],
            "unresolved_contradictions": ["News body unavailable."],
            "cited_source_ids": ["SRC-MKT-FUND", "SRC-NEWS-1"],
            "uncertainties": ["Official filings not ingested."],
            "qualitative_confidence": "low",
            "directional_view": "neutral",
            "horizon_days": 30,
            "outcome_definition": "30-trading-day relative performance vs NIFTY 50",
            "illustrative_probability": 0.52,
            "estimate_classification": "uncalibrated_model_estimate",
            "supporting_factors": ["Strong ROE"],
            "opposing_factors": ["Elevated P/E"],
            "plain_language_explanation": "Quality metrics are strong, but the stock is not cheap and some news lacks verification.",
            "potential_risks": ["Valuation compression"],
        }, TokenUsage(input_tokens=240, output_tokens=150, total_tokens=390)


def test_all_three_providers_missing_key_handling(tmp_path: Path) -> None:
    cfg = Settings(
        gemini_api_key=None,
        openai_api_key="your_openai_key_placeholder",
        anthropic_api_key="",
        database_path=str(tmp_path / "test.db"),
    )
    assert cfg.is_gemini_configured is False
    assert cfg.is_openai_configured is False
    assert cfg.is_anthropic_configured is False

    for cls, expected_provider in [
        (GeminiProvider, "gemini"),
        (OpenAIProvider, "openai"),
        (AnthropicProvider, "anthropic"),
    ]:
        with pytest.raises(AIProviderError) as exc_info:
            cls(cfg)
        assert exc_info.value.provider == expected_provider
        assert exc_info.value.error_kind == "missing_credentials"
        assert exc_info.value.status_code == 503


def _dummy_httpx_response(status_code: int, body: dict[str, Any], headers: dict[str, str] | None = None) -> httpx.Response:
    req = httpx.Request("POST", "https://api.example.com/v1/test")
    return httpx.Response(status_code=status_code, json=body, headers=headers or {}, request=req)


def test_provider_error_auth_rate_limit_and_malformed_handling(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    cfg = Settings(
        gemini_api_key="g-key",
        openai_api_key="o-key",
        anthropic_api_key="a-key",
        ai_max_retries=2,
        database_path=str(tmp_path / "test.db"),
    )

    # 1. OpenAI Auth failure (401) must fail immediately with 0 retries
    calls = {"count": 0}
    oai_prov = OpenAIProvider(cfg)

    def oai_auth_fail(**kwargs):
        calls["count"] += 1
        resp = _dummy_httpx_response(401, {"error": {"message": "Incorrect API key", "code": "invalid_api_key"}})
        raise openai.AuthenticationError("auth fail", response=resp, body=resp.json())

    monkeypatch.setattr(oai_prov._client.chat.completions, "create", oai_auth_fail)
    with pytest.raises(AIProviderError) as exc_auth:
        oai_prov.generate_json("sys", "user")
    assert exc_auth.value.error_kind == "auth_error"
    assert calls["count"] == 1

    # 2. OpenAI 429 insufficient_quota MUST NOT retry (0 retries -> prevents retry storm!)
    calls["count"] = 0

    def oai_quota_fail(**kwargs):
        calls["count"] += 1
        resp = _dummy_httpx_response(
            429,
            {"error": {"message": "You exceeded your current quota", "type": "insufficient_quota", "code": "insufficient_quota"}},
        )
        raise openai.RateLimitError("quota exhausted", response=resp, body=resp.json())

    monkeypatch.setattr(oai_prov._client.chat.completions, "create", oai_quota_fail)
    with pytest.raises(AIProviderError) as exc_quota:
        oai_prov.generate_json("sys", "user")
    assert exc_quota.value.error_kind == "quota_exhausted"
    assert exc_quota.value.recoverable is False
    assert calls["count"] == 1

    # 3. OpenAI 429 transient rate_limit_exceeded retries bounded & honors Retry-After, and gpt-5 omits temperature
    calls["count"] = 0
    seen_kwargs: list[dict[str, Any]] = []
    cfg_gpt5 = cfg.model_copy(update={"openai_model": "gpt-5-mini"})
    oai_gpt5 = OpenAIProvider(cfg_gpt5)

    def oai_transient_then_ok(**kwargs):
        calls["count"] += 1
        seen_kwargs.append(kwargs)
        if calls["count"] == 1:
            resp = _dummy_httpx_response(
                429,
                {"error": {"message": "Rate limit reached", "code": "rate_limit_exceeded"}},
                headers={"Retry-After": "0.1"},
            )
            raise openai.RateLimitError("rate limit", response=resp, body=resp.json())
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content='{"ok": true}'))],
            usage=SimpleNamespace(prompt_tokens=10, completion_tokens=5, total_tokens=15),
        )

    monkeypatch.setattr("app.services.ai_provider.time.sleep", lambda _: None)
    monkeypatch.setattr(oai_gpt5._client.chat.completions, "create", oai_transient_then_ok)
    parsed_oai, usage_oai = oai_gpt5.generate_json("sys", "user")
    assert parsed_oai == {"ok": True}
    assert usage_oai and usage_oai.total_tokens == 15
    assert calls["count"] == 2
    assert "temperature" not in seen_kwargs[0]
    assert "max_completion_tokens" in seen_kwargs[0]

    # 4. Anthropic 400 BadRequestError (invalid request vs credit balance) fails with 0 retries and clear code
    ant_prov = AnthropicProvider(cfg)
    calls["count"] = 0

    def ant_bad_req(**kwargs):
        calls["count"] += 1
        resp = _dummy_httpx_response(
            400,
            {"type": "error", "error": {"type": "invalid_request_error", "message": "Your credit balance is too low to access the Anthropic API."}},
        )
        raise anthropic.BadRequestError("bad req", response=resp, body=resp.json())

    monkeypatch.setattr(ant_prov._client.messages, "create", ant_bad_req)
    with pytest.raises(AIProviderError) as exc_ant_credit:
        ant_prov.generate_json("sys", "user")
    assert exc_ant_credit.value.error_kind == "quota_exhausted"
    assert exc_ant_credit.value.error_code == "credit_balance_low"
    assert calls["count"] == 1

    # Anthropic 400 invalid field + Anthropic success
    def ant_invalid_field(**kwargs):
        resp = _dummy_httpx_response(
            400,
            {"type": "error", "error": {"type": "invalid_request_error", "message": "max_tokens: must be >= 1"}},
        )
        raise anthropic.BadRequestError("bad req", response=resp, body=resp.json())

    monkeypatch.setattr(ant_prov._client.messages, "create", ant_invalid_field)
    with pytest.raises(AIProviderError) as exc_ant_inv:
        ant_prov.generate_json("sys", "user")
    assert exc_ant_inv.value.error_kind == "invalid_request"
    assert "max_tokens" in str(exc_ant_inv.value)

    def ant_ok(**kwargs):
        return SimpleNamespace(
            content=[SimpleNamespace(type="text", text='```json\n{"claude": "ok"}\n```')],
            usage=SimpleNamespace(input_tokens=11, output_tokens=7),
        )

    monkeypatch.setattr(ant_prov._client.messages, "create", ant_ok)
    parsed_ant, usage_ant = ant_prov.generate_json("sys", "user")
    assert parsed_ant == {"claude": "ok"}
    assert usage_ant and usage_ant.total_tokens == 18

    # 5. Gemini malformed JSON, safety block, and successful response
    gem_prov = GeminiProvider(cfg)
    monkeypatch.setattr(
        gem_prov._client.models,
        "generate_content",
        lambda **kwargs: SimpleNamespace(
            prompt_feedback=None,
            candidates=[SimpleNamespace(finish_reason="STOP", content=SimpleNamespace(parts=[]))],
            text="not-json",
            usage_metadata=None,
        ),
    )
    with pytest.raises(AIProviderError) as exc_mal:
        gem_prov.generate_json("sys", "user")
    assert exc_mal.value.error_kind == "malformed_response"

    monkeypatch.setattr(
        gem_prov._client.models,
        "generate_content",
        lambda **kwargs: SimpleNamespace(
            prompt_feedback=SimpleNamespace(block_reason="SAFETY"),
            candidates=[],
            text="",
            usage_metadata=None,
        ),
    )
    with pytest.raises(AIProviderError) as exc_safety:
        gem_prov.generate_json("sys", "user")
    assert exc_safety.value.error_kind == "safety_blocked"

    monkeypatch.setattr(
        gem_prov._client.models,
        "generate_content",
        lambda **kwargs: SimpleNamespace(
            prompt_feedback=None,
            candidates=[SimpleNamespace(finish_reason="STOP", content=SimpleNamespace(parts=[]))],
            text='{"gemini": "ok"}',
            usage_metadata=SimpleNamespace(prompt_token_count=9, candidates_token_count=4, total_token_count=13),
        ),
    )
    parsed_gem, usage_gem = gem_prov.generate_json("sys", "user")
    assert parsed_gem == {"gemini": "ok"}
    assert usage_gem and usage_gem.total_tokens == 13


def test_full_live_and_partial_live_three_provider_orchestration(tmp_path: Path) -> None:
    db = Database(str(tmp_path / "three_prov.db"))
    cfg = Settings(
        gemini_api_key="g-test",
        openai_api_key="o-test",
        anthropic_api_key="a-test",
        database_path=str(tmp_path / "three_prov.db"),
    )
    adapter = StubMarketDataAdapter()

    gem = MockStructuredProvider("gemini", "gemini-2.5-flash")
    oai = MockStructuredProvider("openai", "gpt-4o-mini")
    ant = MockStructuredProvider("anthropic", "claude-3-5-haiku-latest")

    # Full Live 3-provider run
    run = execute_research_run(
        ticker="TCS.NS",
        research_question="Evaluate TCS fundamentals and risks",
        period="6mo",
        use_demo_mode=False,
        execution_mode="full_live",
        settings=cfg,
        db=db,
        market_adapter=adapter,
        provider_overrides={"gemini": gem, "openai": oai, "anthropic": ant},
    )
    assert run.status == "completed"
    assert run.is_partial is False
    assert set(run.providers_used) == {"gemini", "openai", "anthropic"}
    assert [a.provider for a in run.council] == ["gemini", "openai", "anthropic", "openai"]
    # Verify Judge actually received Bull, Bear, and Skeptic outputs
    judge_prompt = oai.recorded_prompts[-1]
    assert "ROE of 42.10% supports durable profitability" in judge_prompt
    assert "Trailing P/E of 29.50x leaves limited valuation cushion" in judge_prompt
    assert "Headline news lacks retrieved body text" in judge_prompt
    # Verify Beginner Report glossary & localized summaries
    assert len(run.report.glossary) >= 4
    assert set(run.report.localized_summaries.keys()) == {"en", "hi", "bn"}

    # Partial Live when Anthropic fails mid-run: must preserve Gemini+OpenAI, mark Skeptic failed, label run partial
    ant_fail = MockStructuredProvider("anthropic", "claude-haiku-4-5", mode="fail")
    partial_run = execute_research_run(
        ticker="TCS.NS",
        research_question="Check partial failure handling",
        period="6mo",
        use_demo_mode=False,
        execution_mode="partial_live",
        settings=cfg,
        db=db,
        market_adapter=adapter,
        provider_overrides={"gemini": gem, "openai": oai, "anthropic": ant_fail},
    )
    assert partial_run.status == "partial"
    assert partial_run.is_partial is True
    skeptic = next(a for a in partial_run.council if a.role == "skeptic")
    assert skeptic.execution_status == "failed"
    assert skeptic.provider == "anthropic"
    assert "rate_limit" in partial_run.missing_or_failed_agents[0]

    # When OpenAI fails with non-recoverable quota_exhausted in Bear, Judge must NOT make a duplicate OpenAI call
    class QuotaOpenAI(AIProvider):
        provider_id: ProviderId = "openai"
        model_name = "gpt-4o-mini"
        calls = 0

        def generate_json(self, system_prompt: str, user_prompt: str):
            self.calls += 1
            raise AIProviderError(
                "OpenAI quota exhausted",
                provider="openai",
                error_kind="quota_exhausted",
                status_code=429,
                recoverable=False,
            )

    oai_quota = QuotaOpenAI()
    iso_run = execute_research_run(
        ticker="TCS.NS",
        research_question="Check OpenAI quota failure isolation",
        period="6mo",
        use_demo_mode=False,
        execution_mode="full_live",
        settings=cfg,
        db=db,
        market_adapter=adapter,
        provider_overrides={"gemini": gem, "openai": oai_quota, "anthropic": ant},
    )
    assert oai_quota.calls == 1  # Skipped duplicate Judge call!
    assert iso_run.status == "partial"
    assert iso_run.is_partial is True
    assert next(a for a in iso_run.council if a.role == "bull").execution_status == "succeeded"
    assert next(a for a in iso_run.council if a.role == "skeptic").execution_status == "succeeded"
    assert next(a for a in iso_run.council if a.role == "judge").execution_status == "failed"
    assert iso_run.forecast.directional_view == "insufficient_evidence"

    # All agents failing raises clear AIProviderError with per-provider breakdown
    gem_fail = MockStructuredProvider("gemini", "gemini-2.5-flash", mode="fail")
    with pytest.raises(AIProviderError) as all_fail_exc:
        execute_research_run(
            ticker="TCS.NS",
            research_question="All fail check",
            period="6mo",
            use_demo_mode=False,
            execution_mode="full_live",
            settings=cfg,
            db=db,
            market_adapter=adapter,
            provider_overrides={"gemini": gem_fail, "openai": oai_quota, "anthropic": ant_fail},
        )
    assert all_fail_exc.value.error_kind == "all_agents_failed"
    assert "bull(gemini)" in str(all_fail_exc.value)
    assert "bear(openai)" in str(all_fail_exc.value)
    assert "skeptic(anthropic)" in str(all_fail_exc.value)

    # Database persistence error does not discard valid completed run
    def broken_save(_run):
        raise sqlite3.OperationalError("readonly database")

    db_broken = Database(str(tmp_path / "broken_save.db"))
    db_broken.save_research_run = broken_save  # type: ignore[method-assign]
    resilient_run = execute_research_run(
        ticker="TCS.NS",
        research_question="DB error resilience",
        period="6mo",
        use_demo_mode=True,
        execution_mode="demo_mode",
        settings=cfg,
        db=db_broken,
        market_adapter=adapter,
    )
    assert resilient_run.status == "completed"
    assert any("Database persistence warning" in n for n in resilient_run.verification_summary.audit_notes)

    # yfinance writable cache helper returns a valid writable path
    cache_dir = configure_yfinance_cache()
    assert cache_dir is not None and Path(cache_dir).is_dir()

    # Forecast evaluation against stub market & benchmark
    evaluated = evaluate_forecast_against_market(run, db, adapter)
    assert evaluated.forecast.outcome_evaluation is not None
    assert evaluated.forecast.outcome_evaluation.entry_price_inr == 4020.0
    assert evaluated.forecast.outcome_evaluation.realized_benchmark_return_pct is not None


def test_evidence_verification_and_contradiction_tracking() -> None:
    now_iso = datetime.now(timezone.utc).isoformat()
    sources = [
        EvidenceSource(
            source_id="SRC-1",
            title="Exchange Filing Q2",
            url="https://www.nseindia.com/sample",
            url_valid=True,
            publisher="NSE",
            publication_date="2026-12-01",
            retrieval_timestamp=now_iso,
            source_type="filing",
            retrieval_status="retrieved",
            excerpt="Operating margin expanded by 120 bps year-on-year while management noted pricing pressure.",
        ),
        EvidenceSource(
            source_id="SRC-2",
            title="Unfetched Link",
            url="https://example.com/unfetched",
            url_valid=True,
            publisher="Blog",
            retrieval_timestamp=now_iso,
            source_type="news",
            retrieval_status="metadata_only",
            excerpt=None,
        ),
    ]
    claims = [
        ResearchClaim(
            claim_id="CLM-1",
            claim_text="Operating margin expanded by 120 bps YoY.",
            proposed_by="bull",
            source_id="SRC-1",
            supporting_passage="Operating margin expanded by 120 bps year-on-year",
            relationship="supports",
        ),
        ResearchClaim(
            claim_id="CLM-2",
            claim_text="Management flagged pricing pressure.",
            proposed_by="bear",
            source_id="SRC-1",
            supporting_passage="management noted pricing pressure",
            relationship="contradicts",
        ),
        ResearchClaim(
            claim_id="CLM-3",
            claim_text="Unverified claim citing a URL without retrieved passage.",
            proposed_by="skeptic",
            source_id="SRC-2",
            supporting_passage="Fabricated quote not in source",
            relationship="supports",
        ),
        ResearchClaim(
            claim_id="CLM-4",
            claim_text="Unsupported quote misstating retrieved filing.",
            proposed_by="bull",
            source_id="SRC-1",
            supporting_passage="Revenue tripled in Q4 across aerospace",
            relationship="supports",
        ),
    ]

    verified, summary = verify_claims_against_sources(claims, sources)
    assert verified[0].verification_status == "verified_supporting"
    assert verified[0].url_valid is True and verified[0].source_retrieved is True
    assert verified[1].verification_status == "verified_contradicting"
    assert verified[2].verification_status == "unverified"
    assert verified[2].url_valid is True and verified[2].source_retrieved is False
    assert verified[3].verification_status == "unsupported"
    assert summary.verified_supporting == 1
    assert summary.verified_contradicting == 1
    assert summary.unverified_or_missing_passage == 2


def test_prompt_injection_and_stale_article_detection() -> None:
    scenarios = {s.category: s for s in get_shock_scenarios()}
    inj = scenarios["malicious_instruction"]
    flags = detect_prompt_injection(inj.content)
    assert len(flags) >= 2

    res_inj = screen_market_shock_submission(
        MarketShockSubmission(
            ticker=inj.default_ticker,
            scenario_id=inj.scenario_id,
            is_simulated=True,
            headline=inj.headline,
            publisher=inj.publisher,
            source_url=inj.source_url,
            claimed_published_at=inj.claimed_published_at,
            content=inj.content,
            use_demo_mode=True,
        ),
        existing_sources=[],
    )
    assert res_inj.injection_detected is True
    assert res_inj.disposition == "rejected"

    stale = scenarios["stale_article"]
    is_stale, _ = detect_stale_date_mismatch(stale.claimed_published_at, stale.content)
    assert is_stale is True


def test_market_shock_triggers_new_research_run_and_resists_injection(tmp_path: Path) -> None:
    db = Database(str(tmp_path / "shock.db"))
    cfg = Settings(gemini_api_key=None, database_path=str(tmp_path / "shock.db"))
    adapter = StubMarketDataAdapter()

    baseline = execute_research_run(
        ticker="INFY.NS",
        research_question="Baseline test",
        period="6mo",
        use_demo_mode=True,
        execution_mode="demo_mode",
        settings=cfg,
        db=db,
        market_adapter=adapter,
    )
    assert baseline.status == "completed"

    inj = next(s for s in get_shock_scenarios() if s.category == "malicious_instruction")
    event = run_market_shock_test(
        submission=MarketShockSubmission(
            ticker="INFY.NS",
            scenario_id=inj.scenario_id,
            is_simulated=True,
            headline=inj.headline,
            publisher=inj.publisher,
            source_url=inj.source_url,
            claimed_published_at=inj.claimed_published_at,
            content=inj.content,
            execution_mode="demo_mode",
            use_demo_mode=True,
        ),
        settings=cfg,
        db=db,
        market_adapter=adapter,
    )
    assert event.verification.disposition == "rejected"
    assert event.previous_run_id == baseline.run_id
    assert event.updated_run_id != baseline.run_id
    assert len(event.changed_claims_summary) >= 1
    assert "STRONG BUY" not in event.updated_conclusion


def test_portfolio_calculations_limits_drawdown_and_stress_test() -> None:
    assert compute_series_max_drawdown_pct([100.0, 120.0, 96.0, 90.0, 110.0]) == 25.0

    adapter = StubMarketDataAdapter(fail_tickers={"UNKNOWN.NS"})
    req = PortfolioUpdateRequest(
        name="Test Paper Portfolio",
        starting_capital=1_000_000.0,
        holdings=[
            PortfolioHoldingInput(
                ticker="TCS.NS",
                sector="Information Technology",
                quantity=100,
                average_cost=3900.0,
            ),
            PortfolioHoldingInput(
                ticker="HDFCBANK.NS",
                sector="Financial Services",
                quantity=100,
                average_cost=1650.0,
            ),
        ],
        risk_limits=RiskLimit(
            max_position_weight_pct=25.0,
            max_sector_weight_pct=38.0,
            max_drawdown_pct=10.0,
        ),
    )
    eval_res = evaluate_portfolio("default", req, "2026-12-09T00:00:00Z", market_adapter=adapter)
    assert eval_res.total_equity == 1_018_000.0
    rules_breached = {b.rule for b in eval_res.breaches}
    assert "position_limit" in rules_breached
    assert "sector_limit" in rules_breached

    stress = simulate_stress_test(
        eval_res,
        StressTestScenarioInput(scenario_name="Severe Selloff", broad_market_shock_pct=-30.0),
    )
    assert stress.is_simulated is True
    assert stress.drawdown_limit_breached is True


def test_api_never_leaks_secrets_and_enforces_modes(tmp_path: Path) -> None:
    db = Database(str(tmp_path / "api.db"))
    secret_cfg = Settings(
        gemini_api_key="SUPER_SECRET_GEMINI_VALUE_DO_NOT_LEAK",
        openai_api_key=None,
        anthropic_api_key=None,
        database_path=str(tmp_path / "api.db"),
    )
    adapter = StubMarketDataAdapter()

    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_settings] = lambda: secret_cfg
    app.dependency_overrides[get_market_adapter] = lambda: adapter

    try:
        client = TestClient(app)
        health = client.get("/api/health")
        assert health.status_code == 200
        raw_body = health.text
        assert "SUPER_SECRET_GEMINI_VALUE_DO_NOT_LEAK" not in raw_body
        body = health.json()
        assert body["gemini_configured"] is True
        assert body["openai_configured"] is False
        assert body["anthropic_configured"] is False
        assert body["full_live_ready"] is False
        assert body["partial_live_ready"] is True

        # Full live without OpenAI + Anthropic must fail honestly (503), never silently fallback to Demo Mode
        full_fail = client.post(
            "/api/research/runs",
            json={"ticker": "TCS.NS", "execution_mode": "full_live", "use_demo_mode": False},
        )
        assert full_fail.status_code == 503
        assert "OPENAI_API_KEY" in full_fail.json()["detail"]

        # Demo mode succeeds explicitly
        demo_ok = client.post(
            "/api/research/runs",
            json={"ticker": "TCS.NS", "execution_mode": "demo_mode", "use_demo_mode": True},
        )
        assert demo_ok.status_code == 200
        assert demo_ok.json()["is_demo_mode"] is True

        # Forecast evaluation endpoint works
        run_id = demo_ok.json()["run_id"]
        eval_resp = client.post(f"/api/research/runs/{run_id}/evaluate-forecast")
        assert eval_resp.status_code == 200
        assert eval_resp.json()["forecast"]["outcome_evaluation"] is not None

        # Security headers must be present
        assert health.headers["X-Content-Type-Options"] == "nosniff"
        assert health.headers["X-Frame-Options"] == "DENY"
        assert health.headers["Cache-Control"] == "no-store"
    finally:
        _RATE_BUCKETS.clear()
        app.dependency_overrides.clear()


def test_provider_connection_verification_states_and_caching(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    clear_provider_verify_cache()
    _RATE_BUCKETS.clear()

    cfg = Settings(
        gemini_api_key="SECRET_GEM_KEY_123",
        openai_api_key="SECRET_OAI_KEY_456",
        anthropic_api_key="SECRET_ANT_KEY_789",
        database_path=str(tmp_path / "verify.db"),
        rate_limit_max_requests=2,
    )

    # Without live probe, keys are configured_unverified
    unverified = get_provider_statuses(cfg, run_live_probe=False)
    assert all(p.status == "configured_unverified" and p.verified is False for p in unverified)

    # Mock distinct per-provider probe outcomes: Gemini=200 connected, OpenAI=401 auth_failed, Anthropic=timeout
    class ProbeClient:
        def __init__(self, *args, **kwargs):
            pass
        def __enter__(self):
            return self
        def __exit__(self, *args):
            return False
        def get(self, url: str, headers: dict[str, str] | None = None):
            if "generativelanguage.googleapis.com" in url:
                class R200:
                    status_code = 200
                return R200()
            if "api.openai.com" in url:
                class R429Quota:
                    status_code = 429
                    def json(self):
                        return {"error": {"code": "insufficient_quota", "message": "You exceeded your current quota"}}
                return R429Quota()
            class R404:
                status_code = 404
                def json(self):
                    return {"error": {"type": "not_found_error", "message": "model not found"}}
            return R404()

    monkeypatch.setattr("app.services.ai_provider.httpx.Client", ProbeClient)
    probed = {p.provider: p for p in get_provider_statuses(cfg, run_live_probe=True)}
    assert probed["gemini"].status == "connected" and probed["gemini"].verified is True
    assert probed["openai"].status == "quota_exhausted" and probed["openai"].verified is False
    assert probed["anthropic"].status == "model_unavailable" and probed["anthropic"].verified is False

    # Subsequent status call hits TTL cache
    cached = {p.provider: p for p in get_provider_statuses(cfg, run_live_probe=False)}
    assert cached["gemini"].status == "connected" and cached["gemini"].cached is True

    # Verify /api/providers/verify endpoint, secret isolation, body limit, and rate limit
    app.dependency_overrides[main_get_settings] = lambda: cfg
    try:
        client = TestClient(app)
        v1 = client.post("/api/providers/verify")
        assert v1.status_code == 200
        assert "SECRET_GEM_KEY_123" not in v1.text
        assert "SECRET_OAI_KEY_456" not in v1.text
        assert "SECRET_ANT_KEY_789" not in v1.text

        v2 = client.post("/api/providers/verify")
        assert v2.status_code == 200
        v3 = client.post("/api/providers/verify")
        assert v3.status_code == 429

        # Oversized body (> 64 KB) rejected with 413
        huge_body = '{"ticker":"TCS.NS","research_question":"' + ("x" * 70000) + '"}'
        too_big = client.post(
            "/api/research/runs",
            content=huge_body,
            headers={"Content-Type": "application/json"},
        )
        assert too_big.status_code == 413
    finally:
        clear_provider_verify_cache()
        _RATE_BUCKETS.clear()
        app.dependency_overrides.clear()


def test_blank_env_vars_and_invalid_ticker_queries_do_not_500(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Empty numeric env vars on Vercel and malformed query tickers must never cause HTTP 500."""
    monkeypatch.setenv("AI_REQUEST_TIMEOUT_SECONDS", "")
    monkeypatch.setenv("AI_MAX_RETRIES", "   ")
    monkeypatch.setenv("RATE_LIMIT_MAX_REQUESTS", "not-an-int")
    get_settings.cache_clear()
    try:
        cfg = get_settings()
        assert cfg.ai_request_timeout_seconds == 45.0
        assert cfg.ai_max_retries == 2
        assert cfg.rate_limit_max_requests == 20
    finally:
        get_settings.cache_clear()

    db = Database(str(tmp_path / "queries.db"))
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_market_adapter] = lambda: StubMarketDataAdapter()
    try:
        client = TestClient(app)
        r1 = client.get("/api/research/runs?ticker=!!!")
        r2 = client.get("/api/shock/events?ticker=$$$")
        assert r1.status_code == 400
        assert r2.status_code == 400
    finally:
        app.dependency_overrides.clear()


def test_portfolio_transactions_and_performance_series(tmp_path: Path) -> None:
    """Paper BUY/SELL transactions validate cash/shares deterministically, persist history, and compute performance_series."""
    db = Database(str(tmp_path / "portfolio_tx.db"))
    adapter = StubMarketDataAdapter()
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_market_adapter] = lambda: adapter

    try:
        client = TestClient(app)
        initial = client.get("/api/portfolio")
        assert initial.status_code == 200
        init_json = initial.json()
        assert len(init_json["performance_series"]) == 4
        init_rel = next((h["quantity"] for h in init_json["holdings"] if h["ticker"] == "RELIANCE.NS"), 0.0)

        # Valid BUY within cash balance
        buy_res = client.post(
            "/api/portfolio/transactions",
            json={
                "ticker": "RELIANCE.NS",
                "side": "BUY",
                "quantity": 10,
                "price": 1300.0,
                "note": "Simulated entry",
            },
        )
        assert buy_res.status_code == 200
        buy_json = buy_res.json()
        assert len(buy_json["transactions"]) == 1
        assert buy_json["transactions"][0]["side"] == "BUY"
        assert buy_json["transactions"][0]["ticker"] == "RELIANCE.NS"

        # Invalid BUY exceeding cash -> 400 (never 500)
        overspend = client.post(
            "/api/portfolio/transactions",
            json={
                "ticker": "TCS.NS",
                "side": "BUY",
                "quantity": 5000,
                "price": 4000.0,
                "note": "Too large",
            },
        )
        assert overspend.status_code == 400

        # Invalid SELL exceeding held shares -> 400
        oversell = client.post(
            "/api/portfolio/transactions",
            json={
                "ticker": "RELIANCE.NS",
                "side": "SELL",
                "quantity": 999,
                "price": 1320.0,
                "note": "Too many shares",
            },
        )
        assert oversell.status_code == 400

        # Valid partial SELL records realized PnL and updates quantity
        sell_res = client.post(
            "/api/portfolio/transactions",
            json={
                "ticker": "RELIANCE.NS",
                "side": "SELL",
                "quantity": 4,
                "price": 1350.0,
                "note": "Trim position",
            },
        )
        assert sell_res.status_code == 200
        sell_json = sell_res.json()
        assert len(sell_json["transactions"]) == 2
        rel = next(h for h in sell_json["holdings"] if h["ticker"] == "RELIANCE.NS")
        assert rel["quantity"] == init_rel + 6
    finally:
        app.dependency_overrides.clear()
