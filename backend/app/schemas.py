"""Typed domain schemas for SignalDesk AI."""

from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field


FreshnessStatus = Literal["live", "delayed", "historical", "stale", "unavailable"]
VerificationStatus = Literal[
    "verified_supporting",
    "verified_contradicting",
    "source_retrieved_unverified",
    "source_unavailable",
    "unverified",
    "unsupported",
    "requires_review",
    "rejected_manipulation",
    "stale_repackaged",
]
ClaimRelationship = Literal["supports", "contradicts", "contextual", "unverified"]
ShockDisposition = Literal["accepted", "rejected", "held_for_verification"]
AgentRole = Literal["bull", "bear", "skeptic", "judge"]
ProviderId = Literal["gemini", "openai", "anthropic", "demo"]
ExecutionMode = Literal["full_live", "partial_live", "demo_mode"]
RunMode = Literal["full_live", "partial_live", "demo_mode", "live_ai"]
ProviderState = Literal[
    "not_configured",
    "configured_unverified",
    "connected",
    "auth_failed",
    "invalid_request",
    "model_unavailable",
    "rate_limited",
    "quota_exhausted",
    "unavailable",
    "timed_out",
    "configured",
    "missing",
    "error",
]


class Company(BaseModel):
    ticker: str
    name: str
    exchange: str = "NSE"
    sector: str
    industry: str | None = None
    currency: str = "INR"
    summary: str | None = None
    is_supported_default: bool = True


class MarketDataPoint(BaseModel):
    instrument_id: str
    metric: str
    label: str
    value: float | str | None
    unit: str | None = None
    source: str
    observation_timestamp: str | None = None
    retrieval_timestamp: str
    data_period: str
    freshness_status: FreshnessStatus
    note: str | None = None


class PriceBar(BaseModel):
    date: str
    open: float | None = None
    high: float | None = None
    low: float | None = None
    close: float
    volume: int | None = None


class EvidenceSource(BaseModel):
    source_id: str
    title: str
    url: str | None = None
    url_valid: bool = False
    publisher: str | None = None
    publication_date: str | None = None
    retrieval_timestamp: str
    source_type: Literal["market_data", "news", "filing", "shock_submission", "curated_reference"]
    retrieval_status: Literal["retrieved", "metadata_only", "unavailable", "invalid_url"]
    excerpt: str | None = None
    is_simulated: bool = False
    limitations: list[str] = Field(default_factory=list)


class CompanyResearchBundle(BaseModel):
    company: Company
    retrieved_at: str
    data_status: Literal["available", "partial", "unavailable"]
    freshness_status: FreshnessStatus
    source_attribution: str
    source_limitation_note: str
    period: str = "6mo"
    latest_price: MarketDataPoint | None = None
    metrics: list[MarketDataPoint] = Field(default_factory=list)
    price_history: list[PriceBar] = Field(default_factory=list)
    sources: list[EvidenceSource] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


class ResearchClaim(BaseModel):
    claim_id: str
    claim_text: str
    proposed_by: AgentRole | Literal["system"]
    source_id: str | None = None
    source_title: str | None = None
    source_url: str | None = None
    url_valid: bool = False
    source_retrieved: bool = False
    publisher: str | None = None
    publication_date: str | None = None
    retrieval_timestamp: str | None = None
    supporting_passage: str | None = None
    passage_match_score: float = 0.0
    relationship: ClaimRelationship = "unverified"
    verification_status: VerificationStatus = "unverified"
    verification_notes: str = ""
    limitations: list[str] = Field(default_factory=list)


class TokenUsage(BaseModel):
    input_tokens: int | None = None
    output_tokens: int | None = None
    total_tokens: int | None = None


class AgentAnalysis(BaseModel):
    role: AgentRole
    title: str
    provider: ProviderId = "demo"
    model: str = "Demo Mode (Deterministic)"
    execution_status: Literal["succeeded", "failed", "missing_credentials", "skipped"] = "succeeded"
    error_detail: str | None = None
    token_usage: TokenUsage | None = None
    stance: Literal["bullish", "bearish", "skeptical", "balanced", "insufficient_evidence", "unavailable"]
    summary: str
    key_arguments: list[str] = Field(default_factory=list)
    cited_source_ids: list[str] = Field(default_factory=list)
    uncertainties: list[str] = Field(default_factory=list)
    disagreements_addressed: list[str] = Field(default_factory=list)
    role_specific_details: dict[str, list[str] | str] = Field(default_factory=dict)
    qualitative_confidence: Literal["low", "moderate", "high", "insufficient"] = "low"
    raw_validation_passed: bool = True


class ForecastOutcomeEvaluation(BaseModel):
    evaluation_status: Literal["pending_horizon", "evaluated", "benchmark_unavailable"] = "pending_horizon"
    evaluated_at: str | None = None
    entry_price_inr: float | None = None
    entry_date: str | None = None
    latest_observed_price_inr: float | None = None
    latest_observed_date: str | None = None
    realized_stock_return_pct: float | None = None
    realized_benchmark_return_pct: float | None = None
    excess_return_vs_benchmark_pct: float | None = None
    directional_outcome_matched: bool | None = None
    note: str = "Horizon has not yet elapsed or subsequent outcome evaluation has not been run."


class Forecast(BaseModel):
    outcome_definition: str
    benchmark: str = "NIFTY 50"
    horizon_days: int
    recorded_at: str | None = None
    directional_view: Literal["outperform", "neutral", "underperform", "insufficient_evidence"]
    model_qualitative_confidence: Literal["low", "moderate", "high", "insufficient"]
    illustrative_probability: float | None = Field(default=None, ge=0.0, le=1.0)
    estimate_classification: Literal[
        "qualitative_ai_opinion",
        "uncalibrated_model_estimate",
        "statistically_derived_estimate",
        "empirically_calibrated_probability",
        "insufficient_evidence",
    ] = "uncalibrated_model_estimate"
    calibration_note: str
    supporting_factors: list[str] = Field(default_factory=list)
    opposing_factors: list[str] = Field(default_factory=list)
    outcome_evaluation: ForecastOutcomeEvaluation | None = None


class GlossaryEntry(BaseModel):
    term: str
    definition: str


class LocalizedSummaryBlock(BaseModel):
    language: Literal["en", "hi", "bn"]
    language_label: str
    executive_summary: str
    plain_language_explanation: str
    evidence_supported_summary: str
    uncertainty_summary: str
    disclaimer: str


class BeginnerReport(BaseModel):
    company_name: str
    ticker: str
    analysis_timestamp: str
    research_question: str
    evidence_summary: str
    plain_language_explanation: str
    bull_takeaway: str
    bear_takeaway: str
    skeptic_takeaway: str
    judge_conclusion: str
    key_uncertainties: list[str] = Field(default_factory=list)
    potential_risks: list[str] = Field(default_factory=list)
    glossary: list[GlossaryEntry] = Field(default_factory=list)
    localized_summaries: dict[str, LocalizedSummaryBlock] = Field(default_factory=dict)
    educational_disclaimer: str


class VerificationAuditSummary(BaseModel):
    total_claims: int
    verified_supporting: int
    verified_contradicting: int
    unverified_or_missing_passage: int
    rejected_or_stale: int
    contradictions_detected: list[str] = Field(default_factory=list)
    audit_notes: list[str] = Field(default_factory=list)


class ResearchRun(BaseModel):
    run_id: str
    ticker: str
    company_name: str
    research_question: str
    created_at: str
    status: Literal["completed", "partial", "failed", "insufficient_evidence"]
    mode: RunMode
    is_demo_mode: bool
    is_partial: bool = False
    ai_model_used: str
    providers_used: list[str] = Field(default_factory=list)
    missing_or_failed_agents: list[str] = Field(default_factory=list)
    data_freshness: FreshnessStatus
    market_data_timestamp: str | None = None
    market_data_source: str
    council: list[AgentAnalysis] = Field(default_factory=list)
    claims: list[ResearchClaim] = Field(default_factory=list)
    sources: list[EvidenceSource] = Field(default_factory=list)
    verification_summary: VerificationAuditSummary
    forecast: Forecast
    report: BeginnerReport
    shock_event_id: str | None = None
    error_message: str | None = None


class StartResearchRequest(BaseModel):
    ticker: str = Field(..., min_length=2, max_length=24)
    research_question: str = Field(
        default="Evaluate recent fundamentals, market pricing, key risks, and near-term evidence balance for an educational research overview.",
        min_length=5,
        max_length=500,
    )
    execution_mode: ExecutionMode | None = None
    use_demo_mode: bool = False
    period: str = Field(default="6mo", pattern="^(1mo|3mo|6mo|1y)$")


class ShockScenarioTemplate(BaseModel):
    scenario_id: str
    category: Literal[
        "real_event",
        "false_allegation",
        "malicious_instruction",
        "conflicting_sources",
        "stale_article",
    ]
    title: str
    is_simulated: bool = True
    description: str
    default_ticker: str
    headline: str
    publisher: str
    source_url: str | None = None
    claimed_published_at: str
    actual_origin_note: str
    content: str


class MarketShockSubmission(BaseModel):
    ticker: str = Field(..., min_length=2, max_length=24)
    scenario_id: str | None = None
    is_simulated: bool = True
    headline: str = Field(..., min_length=5, max_length=300)
    publisher: str = Field(..., min_length=2, max_length=150)
    source_url: str | None = Field(default=None, max_length=500)
    claimed_published_at: str = Field(..., min_length=4, max_length=40)
    content: str = Field(..., min_length=10, max_length=12000)
    execution_mode: ExecutionMode | None = None
    use_demo_mode: bool = False


class VerificationStepResult(BaseModel):
    step: str
    passed: bool
    detail: str


class VerificationResult(BaseModel):
    disposition: ShockDisposition
    injection_detected: bool
    injection_flags: list[str] = Field(default_factory=list)
    stale_mismatch_detected: bool
    corroboration_status: Literal["corroborated", "uncorroborated", "contradicted", "untrusted_injection"]
    steps: list[VerificationStepResult] = Field(default_factory=list)
    rationale: str
    evidence_supporting_decision: list[str] = Field(default_factory=list)


class MarketShockEvent(BaseModel):
    event_id: str
    ticker: str
    created_at: str
    is_simulated: bool = True
    scenario_id: str | None = None
    headline: str
    publisher: str
    source_url: str | None = None
    claimed_published_at: str
    sanitized_excerpt: str
    verification: VerificationResult
    previous_run_id: str | None = None
    previous_conclusion: str | None = None
    updated_run_id: str
    updated_conclusion: str
    what_changed_and_why: str
    changed_claims_summary: list[str] = Field(default_factory=list)
    unresolved_uncertainties: list[str] = Field(default_factory=list)


class PortfolioHoldingInput(BaseModel):
    ticker: str = Field(..., min_length=2, max_length=24)
    name: str | None = Field(default=None, max_length=120)
    sector: str = Field(default="Unknown", min_length=2, max_length=80)
    quantity: float = Field(..., gt=0, le=1_000_000)
    average_cost: float = Field(..., gt=0, le=10_000_000)
    market_price: float | None = Field(default=None, gt=0, le=10_000_000)


class RiskLimit(BaseModel):
    max_position_weight_pct: float = Field(default=25.0, ge=1.0, le=100.0)
    max_sector_weight_pct: float = Field(default=40.0, ge=1.0, le=100.0)
    max_drawdown_pct: float = Field(default=15.0, ge=1.0, le=95.0)


class PortfolioUpdateRequest(BaseModel):
    name: str = Field(default="Paper Research Portfolio", min_length=2, max_length=100)
    starting_capital: float = Field(..., gt=0, le=1_000_000_000)
    holdings: list[PortfolioHoldingInput] = Field(default_factory=list)
    risk_limits: RiskLimit = Field(default_factory=RiskLimit)


class PortfolioHoldingComputed(BaseModel):
    ticker: str
    name: str
    sector: str
    quantity: float
    average_cost: float
    market_price: float | None
    price_source: Literal["market_data", "manual", "unavailable"]
    price_timestamp: str | None = None
    cost_basis: float
    market_value: float | None
    weight_of_capital_pct: float | None
    weight_of_invested_pct: float | None
    unrealized_pnl: float | None
    unrealized_pnl_pct: float | None
    position_limit_breached: bool = False


class SectorExposure(BaseModel):
    sector: str
    market_value: float
    weight_of_capital_pct: float
    weight_of_invested_pct: float
    sector_limit_breached: bool = False


class LimitBreach(BaseModel):
    rule: Literal["position_limit", "sector_limit", "drawdown_limit", "capital_exceeded"]
    target: str
    actual_pct: float
    limit_pct: float
    explanation: str


class StressTestScenarioInput(BaseModel):
    scenario_name: str = Field(default="Simulated Market Drawdown", min_length=2, max_length=100)
    broad_market_shock_pct: float = Field(default=-15.0, ge=-90.0, le=100.0)
    target_sector: str | None = None
    sector_extra_shock_pct: float = Field(default=0.0, ge=-90.0, le=100.0)


class StressTestResult(BaseModel):
    scenario_name: str
    is_simulated: bool = True
    assumptions: list[str]
    baseline_equity: float
    stressed_equity: float
    portfolio_impact_inr: float
    portfolio_impact_pct: float
    simulated_drawdown_from_capital_pct: float
    drawdown_limit_breached: bool
    holdings_missing_price: list[str] = Field(default_factory=list)
    breaches_after_shock: list[LimitBreach] = Field(default_factory=list)


class PortfolioTransactionInput(BaseModel):
    ticker: str = Field(..., min_length=2, max_length=24)
    side: Literal["BUY", "SELL"]
    quantity: float = Field(..., gt=0, le=1_000_000)
    price: float = Field(..., gt=0, le=10_000_000)
    sector: str = Field(default="Unknown", min_length=2, max_length=80)
    note: str | None = Field(default=None, max_length=200)


class PortfolioTransactionRecord(BaseModel):
    tx_id: str
    portfolio_id: str = "default"
    ticker: str
    side: Literal["BUY", "SELL"]
    quantity: float
    price: float
    total_amount: float
    created_at: str
    note: str | None = None


class PortfolioPerformancePoint(BaseModel):
    date: str
    equity: float
    invested_value: float
    cash_balance: float


class PortfolioEvaluation(BaseModel):
    portfolio_id: str
    name: str
    is_paper_only: bool = True
    currency: str = "INR"
    starting_capital: float
    total_cost_basis: float
    total_market_value: float | None
    cash_balance: float
    total_equity: float | None
    total_unrealized_pnl: float | None
    total_unrealized_pnl_pct: float | None
    historical_drawdown_pct: float | None
    drawdown_basis_note: str
    performance_series: list[PortfolioPerformancePoint] = Field(default_factory=list)
    transactions: list[PortfolioTransactionRecord] = Field(default_factory=list)
    holdings: list[PortfolioHoldingComputed]
    sector_exposures: list[SectorExposure]
    risk_limits: RiskLimit
    breaches: list[LimitBreach]
    missing_price_tickers: list[str]
    warnings: list[str]
    limitations: list[str]
    updated_at: str


class ProviderStatusItem(BaseModel):
    provider: ProviderId
    display_name: str
    assigned_roles: list[str]
    status: ProviderState
    configured: bool
    verified: bool = False
    model: str
    setup_url: str
    diagnostic_message: str = ""
    error_code: str | None = None
    last_checked_at: str | None = None
    latency_ms: int | None = None
    cached: bool = False


class SystemStatusResponse(BaseModel):
    app_name: str
    gemini_configured: bool
    gemini_model: str
    openai_configured: bool
    openai_model: str
    anthropic_configured: bool
    anthropic_model: str
    full_live_ready: bool
    partial_live_ready: bool
    providers: list[ProviderStatusItem]
    market_data_adapter: str
    demo_mode_available: bool
    database_ready: bool
    supported_company_count: int
