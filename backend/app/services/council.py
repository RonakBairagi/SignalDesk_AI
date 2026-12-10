"""Three-provider Agent Research Council orchestrator, beginner report builder, and forecast evaluator."""

from __future__ import annotations

import logging
import sqlite3
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Any

from ..config import Settings
from ..database import Database
from ..schemas import (
    AgentAnalysis,
    BeginnerReport,
    CompanyResearchBundle,
    EvidenceSource,
    ExecutionMode,
    Forecast,
    ForecastOutcomeEvaluation,
    GlossaryEntry,
    LocalizedSummaryBlock,
    ProviderId,
    ResearchClaim,
    ResearchRun,
)
from .ai_provider import (
    AIProvider,
    AIProviderError,
    AnthropicProvider,
    DemoAIProvider,
    GeminiProvider,
    OpenAIProvider,
    run_bear_agent,
    run_bull_agent,
    run_judge_agent,
    run_skeptic_agent,
)
from .evidence_engine import verify_claims_against_sources
from .market_data import MarketDataAdapter

logger = logging.getLogger(__name__)

EDUCATIONAL_DISCLAIMER = (
    "Educational Research Only: SignalDesk AI is an educational research platform and paper-portfolio simulator. "
    "Nothing in this report constitutes personalized investment advice, a solicitation, or a guarantee of future returns. "
    "Market data via yfinance is unofficial and may be delayed or incomplete."
)

FINANCIAL_GLOSSARY: list[GlossaryEntry] = [
    GlossaryEntry(
        term="Trailing P/E Ratio",
        definition="Share price divided by earnings per share over the last 12 months. Higher multiples imply higher growth expectations or less valuation cushion.",
    ),
    GlossaryEntry(
        term="Return on Equity (ROE)",
        definition="Net income divided by shareholders' equity, measuring how efficiently a company generates profit from shareholder capital.",
    ),
    GlossaryEntry(
        term="Drawdown",
        definition="Percentage decline from a portfolio's or stock's historical peak to a subsequent trough before a new peak is reached.",
    ),
    GlossaryEntry(
        term="Benchmark (NIFTY 50)",
        definition="India's flagship 50-stock NSE index used as a baseline to measure whether an equity outperformed or underperformed the broader large-cap market.",
    ),
    GlossaryEntry(
        term="Uncalibrated AI Estimate",
        definition="A qualitative or illustrative percentage produced by a language model, NOT statistically tested against historical base rates.",
    ),
]


def _build_localized_summaries(
    *,
    company_name: str,
    ticker: str,
    directional_view: str,
    horizon_days: int,
    benchmark: str,
    verified_count: int,
    unverified_count: int,
    judge_conclusion: str,
    plain_explanation: str,
    uncertainty_text: str,
) -> dict[str, LocalizedSummaryBlock]:
    """Generate faithful English, Hindi, and Bengali overview summaries without altering facts or numbers."""
    view_label = directional_view.replace("_", " ")
    return {
        "en": LocalizedSummaryBlock(
            language="en",
            language_label="English",
            executive_summary=judge_conclusion,
            plain_language_explanation=plain_explanation,
            evidence_supported_summary=(
                f"{company_name} ({ticker}): {verified_count} claim(s) substantiated by retrieved sources; "
                f"{unverified_count} claim(s) remain unverified or lack supporting passages. "
                f"View ({horizon_days}d vs {benchmark}): {view_label}."
            ),
            uncertainty_summary=uncertainty_text,
            disclaimer=EDUCATIONAL_DISCLAIMER,
        ),
        "hi": LocalizedSummaryBlock(
            language="hi",
            language_label="हिन्दी (Hindi)",
            executive_summary=(
                f"{company_name} ({ticker}) पर निष्कर्ष ({horizon_days} दिन बनाम {benchmark}): दृष्टिकोण '{view_label}'। "
                f"मूल विश्लेषण: {judge_conclusion}"
            ),
            plain_language_explanation=(
                f"SignalDesk AI ने {company_name} ({ticker}) के लिए Bull (सकारात्मक), Bear (जोखिम) और Skeptic (सत्यापन) "
                f"दृष्टिकोणों की तुलना उपलब्ध डेटा से की है। यह केवल शैक्षिक शोध है, निवेश सलाह नहीं।"
            ),
            evidence_supported_summary=(
                f"सत्यापित दावे: {verified_count} | असत्यापित / अपूर्ण प्रमाण: {unverified_count} | "
                f"क्षितिज: {horizon_days} कारोबारी दिन ({benchmark} के सापेक्ष)।"
            ),
            uncertainty_summary=f"प्रमुख अनिश्चितताएँ: {uncertainty_text}",
            disclaimer="शैक्षिक उपयोग के लिए केवल: यह रिपोर्ट व्यक्तिगत निवेश सलाह या रिटर्न की गारंटी नहीं है।",
        ),
        "bn": LocalizedSummaryBlock(
            language="bn",
            language_label="বাংলা (Bengali)",
            executive_summary=(
                f"{company_name} ({ticker}) সম্পর্কে সারসংক্ষেপ ({horizon_days} দিন বনাম {benchmark}): দৃষ্টিভঙ্গি '{view_label}'। "
                f"মূল সিদ্ধান্ত: {judge_conclusion}"
            ),
            plain_language_explanation=(
                f"SignalDesk AI {company_name} ({ticker})-এর জন্য Bull (ইতিবাচক), Bear (ঝুঁকি) এবং Skeptic (তথ্য যাচাই) "
                f"বিশ্লেষণ তুলনা করেছে। এটি কেবল শিক্ষামূলক গবেষণার জন্য, কোনো বিনিয়োগ পরামর্শ নয়।"
            ),
            evidence_supported_summary=(
                f"যাচাইকৃত দাবি: {verified_count} | অযাচাইকৃত / অসম্পূর্ণ তথ্য: {unverified_count} | "
                f"সময়সীমা: {horizon_days} ট্রেডিং দিন ({benchmark}-এর তুলনায়)।"
            ),
            uncertainty_summary=f"অনিশ্চয়তা ও সীমাবদ্ধতা: {uncertainty_text}",
            disclaimer="শুধুমাত্র শিক্ষামূলক ব্যবহারের জন্য: এই প্রতিবেদনটি ব্যক্তিগত বিনিয়োগ পরামর্শ বা মুনাফার নিশ্চয়তা নয়।",
        ),
    }


def _missing_agent_stub(role: str, provider: ProviderId, model: str, reason: str, status: str) -> AgentAnalysis:
    titles = {
        "bull": f"Bull Analyst ({provider.title()})",
        "bear": f"Bear Analyst ({provider.title()})",
        "skeptic": f"Skeptic Analyst ({provider.title()})",
        "judge": f"Judge Agent ({provider.title()})",
    }
    return AgentAnalysis(
        role=role,  # type: ignore[arg-type]
        title=titles[role],
        provider=provider,
        model=model,
        execution_status=status,  # type: ignore[arg-type]
        error_detail=reason,
        stance="unavailable",
        summary=f"Agent output unavailable: {reason}",
        key_arguments=[],
        cited_source_ids=[],
        uncertainties=[reason],
        qualitative_confidence="insufficient",
        raw_validation_passed=False,
    )


def resolve_execution_mode(settings: Settings, execution_mode: ExecutionMode | None, use_demo_mode: bool) -> ExecutionMode:
    if execution_mode is not None:
        return execution_mode
    if use_demo_mode:
        return "demo_mode"
    return "full_live" if settings.all_three_configured else "full_live"


def execute_research_run(
    *,
    ticker: str,
    research_question: str,
    period: str,
    use_demo_mode: bool,
    settings: Settings,
    db: Database,
    market_adapter: MarketDataAdapter,
    execution_mode: ExecutionMode | None = None,
    extra_sources: list[EvidenceSource] | None = None,
    shock_context: dict[str, Any] | None = None,
    shock_event_id: str | None = None,
    provider_overrides: dict[ProviderId, AIProvider] | None = None,
) -> ResearchRun:
    """Execute normalized market-data collection, 3-provider council debate + Judge, deterministic verification, and persistence."""
    mode = resolve_execution_mode(settings, execution_mode, use_demo_mode)

    if mode == "full_live" and not provider_overrides:
        missing_vars: list[str] = []
        if not settings.is_gemini_configured:
            missing_vars.append("GEMINI_API_KEY (Bull Analyst)")
        if not settings.is_openai_configured:
            missing_vars.append("OPENAI_API_KEY (Bear Analyst & Judge)")
        if not settings.is_anthropic_configured:
            missing_vars.append("ANTHROPIC_API_KEY (Skeptic Analyst)")
        if missing_vars:
            raise AIProviderError(
                "Full Live Mode requires all three server-side API keys. Missing: "
                + ", ".join(missing_vars)
                + ". Configure missing keys in .env, switch to Partial Live Mode, or explicitly select Demo Mode.",
                provider="demo",
                error_kind="missing_credentials",
                status_code=503,
            )

    if mode == "partial_live" and not provider_overrides and not settings.any_provider_configured:
        raise AIProviderError(
            "Partial Live Mode requires at least one configured API key (GEMINI_API_KEY, OPENAI_API_KEY, or ANTHROPIC_API_KEY). "
            "Configure a key or explicitly select Demo Mode.",
            provider="demo",
            error_kind="missing_credentials",
            status_code=503,
        )

    bundle: CompanyResearchBundle = market_adapter.fetch_company_research(ticker, period=period)
    if extra_sources:
        bundle = bundle.model_copy(update={"sources": [*bundle.sources, *extra_sources]})

    prior_analyses: list[AgentAnalysis] = []
    collected_claims: list[ResearchClaim] = []
    providers_used: list[str] = []
    missing_or_failed: list[str] = []

    if mode == "demo_mode":
        demo = DemoAIProvider()
        for role in ("bull", "bear", "skeptic"):
            analysis, claims = demo.run_analyst(
                role=role,  # type: ignore[arg-type]
                bundle=bundle,
                research_question=research_question,
                shock_context=shock_context,
            )
            prior_analyses.append(analysis)
            collected_claims.extend(claims)
        judge_analysis, forecast, plain_explanation, potential_risks = demo.run_judge(
            bundle=bundle,
            research_question=research_question,
            prior_analyses=prior_analyses,
            shock_context=shock_context,
        )
        council = [*prior_analyses, judge_analysis]
        providers_used = ["demo"]
        is_partial = False
    else:
        # Build available provider instances (never silently substitute one provider for another!)
        overrides = provider_overrides or {}

        def _get_provider(pid: ProviderId) -> tuple[AIProvider | None, str | None, str]:
            if pid in overrides:
                p = overrides[pid]
                return p, None, p.model_name
            try:
                if pid == "gemini":
                    p = GeminiProvider(settings)
                    return p, None, p.model_name
                if pid == "openai":
                    p = OpenAIProvider(settings)
                    return p, None, p.model_name
                if pid == "anthropic":
                    p = AnthropicProvider(settings)
                    return p, None, p.model_name
            except AIProviderError as exc:
                return None, str(exc), (
                    settings.gemini_model if pid == "gemini"
                    else settings.openai_model if pid == "openai"
                    else settings.anthropic_model
                )
            return None, "Unsupported provider", "unknown"

        role_plan: list[tuple[str, ProviderId, Any]] = [
            ("bull", "gemini", run_bull_agent),
            ("bear", "openai", run_bear_agent),
            ("skeptic", "anthropic", run_skeptic_agent),
        ]
        failed_non_recoverable: dict[ProviderId, AIProviderError] = {}

        def _execute_role(
            role: str, pid: ProviderId, runner: Any
        ) -> tuple[str, ProviderId, AgentAnalysis, list[ResearchClaim], AIProviderError | None]:
            prov, init_err, model_id = _get_provider(pid)
            if prov is None:
                return (
                    role,
                    pid,
                    _missing_agent_stub(
                        role, pid, model_id, init_err or "Credentials missing.", "missing_credentials"
                    ),
                    [],
                    None,
                )
            try:
                analysis, claims = runner(prov, bundle, research_question, shock_context)
                return role, pid, analysis, claims, None
            except AIProviderError as exc:
                return (
                    role,
                    pid,
                    _missing_agent_stub(role, pid, model_id, str(exc), "failed"),
                    [],
                    exc,
                )
            except Exception as exc:  # noqa: BLE001
                logger.warning("unexpected_agent_error role=%s provider=%s err=%s", role, pid, type(exc).__name__)
                wrapped = AIProviderError(
                    f"{pid.title()} execution failed safely ({type(exc).__name__}).",
                    provider=pid,
                    error_kind="unexpected_error",
                    status_code=502,
                    recoverable=True,
                )
                return (
                    role,
                    pid,
                    _missing_agent_stub(role, pid, model_id, str(wrapped), "failed"),
                    [],
                    wrapped,
                )

        # Execute the 3 analyst providers concurrently so a slow provider never stalls Vercel timeouts
        with ThreadPoolExecutor(max_workers=3) as pool:
            futures = [pool.submit(_execute_role, role, pid, runner) for role, pid, runner in role_plan]
            role_results = [fut.result() for fut in futures]

        for role, pid, analysis, claims, err in role_results:
            prior_analyses.append(analysis)
            if analysis.execution_status == "succeeded":
                collected_claims.extend(claims)
                if pid not in providers_used:
                    providers_used.append(pid)
            elif analysis.execution_status == "missing_credentials":
                missing_or_failed.append(f"{role} ({pid}: missing_credentials)")
            elif err is not None:
                missing_or_failed.append(f"{role} ({pid}: {err.error_kind})")
                if not err.recoverable:
                    failed_non_recoverable[pid] = err
            else:
                missing_or_failed.append(f"{role} ({pid}: failed)")

        # Deterministic pre-judge evidence audit on claims collected so far
        _, pre_audit = verify_claims_against_sources(collected_claims, bundle.sources)
        pre_audit_text = (
            f"Collected {pre_audit.total_claims} claim(s): {pre_audit.verified_supporting} verified supporting, "
            f"{pre_audit.verified_contradicting} verified contradicting, "
            f"{pre_audit.unverified_or_missing_passage} unverified/missing passage, "
            f"{pre_audit.rejected_or_stale} rejected/stale.\n"
            f"Missing/Failed Council Agents: {', '.join(missing_or_failed) if missing_or_failed else 'None'}."
        )

        succeeded_analysts = [a for a in prior_analyses if a.execution_status == "succeeded"]
        openai_prov, openai_err, openai_model = _get_provider("openai")

        if not succeeded_analysts:
            breakdown = "; ".join(
                f"{a.role}({a.provider}): {a.error_detail or a.execution_status}" for a in prior_analyses
            )
            raise AIProviderError(
                f"All analyst agents failed or lacked credentials; no synthesis possible. Details: {breakdown}",
                provider="openai",
                error_kind="all_agents_failed",
                status_code=503,
            )

        if "openai" in failed_non_recoverable:
            prior_err = failed_non_recoverable["openai"]
            missing_or_failed.append(f"judge (openai: {prior_err.error_kind})")
            judge_analysis = _missing_agent_stub(
                "judge",
                "openai",
                openai_model,
                f"Skipped Judge call because OpenAI already failed ({prior_err.error_kind}): {prior_err}",
                "failed",
            )
            forecast = Forecast(
                outcome_definition=f"30-trading-day outlook for {bundle.company.ticker} vs NIFTY 50",
                benchmark="NIFTY 50",
                horizon_days=30,
                directional_view="insufficient_evidence",
                model_qualitative_confidence="insufficient",
                illustrative_probability=None,
                estimate_classification="insufficient_evidence",
                calibration_note=f"Judge synthesis skipped after OpenAI failure ({prior_err.error_kind}).",
            )
            plain_explanation = (
                f"Partial analyst output was gathered from {', '.join(a.title for a in succeeded_analysts)}, "
                f"but OpenAI Judge could not synthesize because OpenAI failed ({prior_err.error_kind})."
            )
            potential_risks = [str(prior_err)]
        elif openai_prov is None:
            missing_or_failed.append("judge (openai: missing_credentials)")
            judge_analysis = _missing_agent_stub(
                "judge",
                "openai",
                openai_model,
                openai_err or "OpenAI credentials missing for Judge synthesis.",
                "missing_credentials",
            )
            forecast = Forecast(
                outcome_definition=f"30-trading-day outlook for {bundle.company.ticker} vs NIFTY 50",
                benchmark="NIFTY 50",
                horizon_days=30,
                directional_view="insufficient_evidence",
                model_qualitative_confidence="insufficient",
                illustrative_probability=None,
                estimate_classification="insufficient_evidence",
                calibration_note="Judge synthesis could not run because OpenAI credentials are missing.",
            )
            plain_explanation = (
                f"Partial analyst output was gathered for {bundle.company.name} ({bundle.company.ticker}), "
                "but the independent OpenAI Judge could not run because OPENAI_API_KEY is not configured."
            )
            potential_risks = ["Incomplete council synthesis: Judge agent did not execute."]
        else:
            try:
                judge_analysis, forecast, plain_explanation, potential_risks = run_judge_agent(
                    openai_prov,
                    bundle,
                    research_question,
                    prior_analyses,
                    pre_audit_text,
                    shock_context,
                )
                if "openai" not in providers_used:
                    providers_used.append("openai")
            except AIProviderError as exc:
                missing_or_failed.append(f"judge (openai: {exc.error_kind})")
                judge_analysis = _missing_agent_stub("judge", "openai", openai_model, str(exc), "failed")
                forecast = Forecast(
                    outcome_definition=f"30-trading-day outlook for {bundle.company.ticker} vs NIFTY 50",
                    benchmark="NIFTY 50",
                    horizon_days=30,
                    directional_view="insufficient_evidence",
                    model_qualitative_confidence="insufficient",
                    illustrative_probability=None,
                    estimate_classification="insufficient_evidence",
                    calibration_note=f"Judge synthesis failed: {exc}",
                )
                plain_explanation = f"Analyst responses were collected, but the Judge agent failed: {exc}"
                potential_risks = [str(exc)]

        council = [*prior_analyses, judge_analysis]
        is_partial = len(missing_or_failed) > 0
        if is_partial and judge_analysis.execution_status == "succeeded":
            judge_analysis.uncertainties.insert(
                0,
                f"PARTIAL COUNCIL SYNTHESIS: Missing or failed agents ({', '.join(missing_or_failed)}). "
                "This cannot be treated as a complete three-provider consensus.",
            )

    # Ensure unretrieved news headlines are audited explicitly
    for src in bundle.sources:
        if src.source_type == "news" and src.retrieval_status == "metadata_only":
            if not any(c.source_id == src.source_id for c in collected_claims):
                collected_claims.append(
                    ResearchClaim(
                        claim_id="",
                        claim_text=f"News headline surfaced without retrieved article body: {src.title}",
                        proposed_by="system",
                        source_id=src.source_id,
                        supporting_passage=None,
                        relationship="unverified",
                    )
                )

    verified_claims, verification_summary = verify_claims_against_sources(collected_claims, bundle.sources)

    bull_a = next(a for a in council if a.role == "bull")
    bear_a = next(a for a in council if a.role == "bear")
    skeptic_a = next(a for a in council if a.role == "skeptic")
    judge_a = next(a for a in council if a.role == "judge")

    now_iso = datetime.now(timezone.utc).isoformat()
    forecast.recorded_at = now_iso
    if bundle.latest_price and isinstance(bundle.latest_price.value, (int, float)):
        forecast.outcome_evaluation = ForecastOutcomeEvaluation(
            evaluation_status="pending_horizon",
            entry_price_inr=float(bundle.latest_price.value),
            entry_date=(bundle.latest_price.observation_timestamp or now_iso)[:10],
            note=(
                f"Recorded at INR {float(bundle.latest_price.value):.2f}. "
                f"Subsequent outcome evaluation will compare {forecast.horizon_days}-day performance against {forecast.benchmark}."
            ),
        )

    evidence_summary_parts = [
        f"Retrieved {len(bundle.price_history)} daily price sessions ({bundle.period}) and {len(bundle.metrics)} metrics from {bundle.source_attribution}.",
        f"Audited {verification_summary.total_claims} claim(s): {verification_summary.verified_supporting} verified supporting, "
        f"{verification_summary.verified_contradicting} verified contradicting, and {verification_summary.unverified_or_missing_passage} unverified/unsupported.",
    ]
    if is_partial:
        evidence_summary_parts.append(
            f"INCOMPLETE COUNCIL: {', '.join(missing_or_failed)} did not complete."
        )
    if bundle.warnings:
        evidence_summary_parts.append("Data warnings: " + "; ".join(bundle.warnings))

    is_demo = mode == "demo_mode"
    if is_partial:
        run_status = "partial"
    elif judge_a.stance == "insufficient_evidence":
        run_status = "insufficient_evidence"
    else:
        run_status = "completed"

    key_uncertainties = list(dict.fromkeys([*judge_a.uncertainties, *skeptic_a.uncertainties]))[:6]
    uncertainty_summary = "; ".join(key_uncertainties[:3]) if key_uncertainties else "Data and model limitations apply."

    localized = _build_localized_summaries(
        company_name=bundle.company.name,
        ticker=bundle.company.ticker,
        directional_view=forecast.directional_view,
        horizon_days=forecast.horizon_days,
        benchmark=forecast.benchmark,
        verified_count=verification_summary.verified_supporting + verification_summary.verified_contradicting,
        unverified_count=verification_summary.unverified_or_missing_passage,
        judge_conclusion=judge_a.summary,
        plain_explanation=plain_explanation,
        uncertainty_text=uncertainty_summary,
    )

    report = BeginnerReport(
        company_name=bundle.company.name,
        ticker=bundle.company.ticker,
        analysis_timestamp=now_iso,
        research_question=research_question,
        evidence_summary=" ".join(evidence_summary_parts),
        plain_language_explanation=plain_explanation,
        bull_takeaway=bull_a.summary,
        bear_takeaway=bear_a.summary,
        skeptic_takeaway=skeptic_a.summary,
        judge_conclusion=judge_a.summary,
        key_uncertainties=key_uncertainties,
        potential_risks=potential_risks[:6],
        glossary=FINANCIAL_GLOSSARY,
        localized_summaries=localized,
        educational_disclaimer=EDUCATIONAL_DISCLAIMER,
    )

    model_summary = (
        "Demo Mode (Deterministic)"
        if is_demo
        else f"Gemini:{settings.gemini_model} / OpenAI:{settings.openai_model} / Claude:{settings.anthropic_model}"
    )

    run = ResearchRun(
        run_id=f"RUN-{uuid.uuid4().hex[:10].upper()}",
        ticker=bundle.company.ticker,
        company_name=bundle.company.name,
        research_question=research_question,
        created_at=now_iso,
        status=run_status,  # type: ignore[arg-type]
        mode=mode,
        is_demo_mode=is_demo,
        is_partial=is_partial,
        ai_model_used=model_summary,
        providers_used=providers_used,
        missing_or_failed_agents=missing_or_failed,
        data_freshness=bundle.freshness_status,
        market_data_timestamp=bundle.latest_price.observation_timestamp if bundle.latest_price else None,
        market_data_source=bundle.source_attribution,
        council=council,
        claims=verified_claims,
        sources=bundle.sources,
        verification_summary=verification_summary,
        forecast=forecast,
        report=report,
        shock_event_id=shock_event_id,
    )
    try:
        db.save_research_run(run)
    except (sqlite3.Error, OSError) as exc:
        logger.warning("persistence_error run_id=%s error=%s", run.run_id, type(exc).__name__)
        run.verification_summary.audit_notes.append(
            "Database persistence warning: research run completed in memory but could not be saved locally."
        )
    return run


def evaluate_forecast_against_market(
    run: ResearchRun,
    db: Database,
    market_adapter: MarketDataAdapter,
) -> ResearchRun:
    """Evaluate a recorded forecast against subsequent observed market prices and NIFTY 50 benchmark."""
    now_iso = datetime.now(timezone.utc).isoformat()
    fc = run.forecast
    existing_eval = fc.outcome_evaluation

    if fc.directional_view == "insufficient_evidence":
        updated_eval = ForecastOutcomeEvaluation(
            evaluation_status="pending_horizon",
            evaluated_at=now_iso,
            entry_price_inr=existing_eval.entry_price_inr if existing_eval else None,
            entry_date=existing_eval.entry_date if existing_eval else None,
            note="Forecast recorded as insufficient_evidence; no directional benchmark prediction was issued to score.",
        )
    else:
        try:
            stock_bundle = market_adapter.fetch_company_research(run.ticker, period="3mo")
        except Exception:  # noqa: BLE001
            stock_bundle = None
        entry_date = (existing_eval.entry_date if existing_eval and existing_eval.entry_date else run.created_at[:10])
        entry_price = existing_eval.entry_price_inr if existing_eval else None

        latest_bar = stock_bundle.price_history[-1] if (stock_bundle and stock_bundle.price_history) else None
        if entry_price is None and stock_bundle and stock_bundle.price_history:
            for bar in stock_bundle.price_history:
                if bar.date >= entry_date:
                    entry_price = bar.close
                    entry_date = bar.date
                    break

        if not latest_bar or entry_price is None or entry_price <= 0:
            updated_eval = ForecastOutcomeEvaluation(
                evaluation_status="benchmark_unavailable",
                evaluated_at=now_iso,
                entry_price_inr=entry_price,
                entry_date=entry_date,
                note="Subsequent market price bars unavailable to compute realized return.",
            )
        else:
            stock_ret = round(((latest_bar.close - entry_price) / entry_price) * 100.0, 2)
            # Check benchmark NIFTY 50 (^NSEI) if adapter returns data for it
            bench_ret: float | None = None
            try:
                bench_bundle = market_adapter.fetch_company_research("^NSEI", period="3mo")
                if bench_bundle.price_history:
                    b_entry = next(
                        (b.close for b in bench_bundle.price_history if b.date >= entry_date),
                        bench_bundle.price_history[0].close,
                    )
                    b_latest = bench_bundle.price_history[-1].close
                    if b_entry > 0:
                        bench_ret = round(((b_latest - b_entry) / b_entry) * 100.0, 2)
            except Exception:  # noqa: BLE001
                bench_ret = None

            excess = round(stock_ret - bench_ret, 2) if bench_ret is not None else None
            days_elapsed = 0
            try:
                d0 = datetime.fromisoformat(entry_date)
                d1 = datetime.fromisoformat(latest_bar.date)
                days_elapsed = max(0, (d1 - d0).days)
            except ValueError:
                days_elapsed = 0

            matched: bool | None = None
            if excess is not None:
                if fc.directional_view == "outperform":
                    matched = excess > 0
                elif fc.directional_view == "underperform":
                    matched = excess < 0
                elif fc.directional_view == "neutral":
                    matched = abs(excess) <= 3.0

            status = "evaluated" if days_elapsed >= fc.horizon_days else "pending_horizon"
            updated_eval = ForecastOutcomeEvaluation(
                evaluation_status=status,  # type: ignore[arg-type]
                evaluated_at=now_iso,
                entry_price_inr=entry_price,
                entry_date=entry_date,
                latest_observed_price_inr=latest_bar.close,
                latest_observed_date=latest_bar.date,
                realized_stock_return_pct=stock_ret,
                realized_benchmark_return_pct=bench_ret,
                excess_return_vs_benchmark_pct=excess,
                directional_outcome_matched=matched,
                note=(
                    f"{days_elapsed}/{fc.horizon_days} calendar days elapsed since {entry_date}. "
                    + (
                        "Horizon elapsed — interim/final realized vs benchmark computed."
                        if status == "evaluated"
                        else "Horizon still open; showing interim mark-to-market vs entry."
                    )
                ),
            )

    updated_run = run.model_copy(update={"forecast": fc.model_copy(update={"outcome_evaluation": updated_eval})})
    db.save_research_run(updated_run)
    return updated_run
