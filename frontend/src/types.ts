export type FreshnessStatus = 'live' | 'delayed' | 'historical' | 'stale' | 'unavailable';

export type VerificationStatus =
  | 'verified_supporting'
  | 'verified_contradicting'
  | 'source_retrieved_unverified'
  | 'source_unavailable'
  | 'unverified'
  | 'unsupported'
  | 'requires_review'
  | 'rejected_manipulation'
  | 'stale_repackaged';

export type AgentRole = 'bull' | 'bear' | 'skeptic' | 'judge';
export type ProviderId = 'gemini' | 'openai' | 'anthropic' | 'demo';
export type ExecutionMode = 'full_live' | 'partial_live' | 'demo_mode';

export type ProviderState =
  | 'not_configured'
  | 'configured_unverified'
  | 'connected'
  | 'auth_failed'
  | 'invalid_request'
  | 'model_unavailable'
  | 'rate_limited'
  | 'quota_exhausted'
  | 'unavailable'
  | 'timed_out'
  | 'configured'
  | 'missing'
  | 'error';

export interface ProviderStatusItem {
  provider: ProviderId;
  display_name: string;
  assigned_roles: string[];
  status: ProviderState;
  configured: boolean;
  verified?: boolean;
  model: string;
  setup_url: string;
  diagnostic_message?: string;
  last_checked_at?: string | null;
  latency_ms?: number | null;
  cached?: boolean;
}

export interface SystemStatus {
  app_name: string;
  gemini_configured: boolean;
  gemini_model: string;
  openai_configured: boolean;
  openai_model: string;
  anthropic_configured: boolean;
  anthropic_model: string;
  full_live_ready: boolean;
  partial_live_ready: boolean;
  providers: ProviderStatusItem[];
  market_data_adapter: string;
  demo_mode_available: boolean;
  database_ready: boolean;
  supported_company_count: number;
}

export interface Company {
  ticker: string;
  name: string;
  exchange: string;
  sector: string;
  industry?: string | null;
  currency: string;
  summary?: string | null;
  is_supported_default: boolean;
}

export interface MarketDataPoint {
  instrument_id: string;
  metric: string;
  label: string;
  value: number | string | null;
  unit?: string | null;
  source: string;
  observation_timestamp?: string | null;
  retrieval_timestamp: string;
  data_period: string;
  freshness_status: FreshnessStatus;
  note?: string | null;
}

export interface PriceBar {
  date: string;
  open?: number | null;
  high?: number | null;
  low?: number | null;
  close: number;
  volume?: number | null;
}

export interface EvidenceSource {
  source_id: string;
  title: string;
  url?: string | null;
  url_valid: boolean;
  publisher?: string | null;
  publication_date?: string | null;
  retrieval_timestamp: string;
  source_type: 'market_data' | 'news' | 'filing' | 'shock_submission' | 'curated_reference';
  retrieval_status: 'retrieved' | 'metadata_only' | 'unavailable' | 'invalid_url';
  excerpt?: string | null;
  is_simulated: boolean;
  limitations: string[];
}

export interface CompanyResearchBundle {
  company: Company;
  retrieved_at: string;
  data_status: 'available' | 'partial' | 'unavailable';
  freshness_status: FreshnessStatus;
  source_attribution: string;
  source_limitation_note: string;
  period: string;
  latest_price?: MarketDataPoint | null;
  metrics: MarketDataPoint[];
  price_history: PriceBar[];
  sources: EvidenceSource[];
  warnings: string[];
}

export interface ResearchClaim {
  claim_id: string;
  claim_text: string;
  proposed_by: AgentRole | 'system';
  source_id?: string | null;
  source_title?: string | null;
  source_url?: string | null;
  url_valid: boolean;
  source_retrieved: boolean;
  publisher?: string | null;
  publication_date?: string | null;
  retrieval_timestamp?: string | null;
  supporting_passage?: string | null;
  passage_match_score: number;
  relationship: 'supports' | 'contradicts' | 'contextual' | 'unverified';
  verification_status: VerificationStatus;
  verification_notes: string;
  limitations: string[];
}

export interface TokenUsage {
  input_tokens?: number | null;
  output_tokens?: number | null;
  total_tokens?: number | null;
}

export interface AgentAnalysis {
  role: AgentRole;
  title: string;
  provider: ProviderId;
  model: string;
  execution_status: 'succeeded' | 'failed' | 'missing_credentials' | 'skipped';
  error_detail?: string | null;
  token_usage?: TokenUsage | null;
  stance: 'bullish' | 'bearish' | 'skeptical' | 'balanced' | 'insufficient_evidence' | 'unavailable';
  summary: string;
  key_arguments: string[];
  cited_source_ids: string[];
  uncertainties: string[];
  disagreements_addressed: string[];
  role_specific_details?: Record<string, string | string[]>;
  qualitative_confidence: 'low' | 'moderate' | 'high' | 'insufficient';
  raw_validation_passed: boolean;
}

export interface ForecastOutcomeEvaluation {
  evaluation_status: 'pending_horizon' | 'evaluated' | 'benchmark_unavailable';
  evaluated_at?: string | null;
  entry_price_inr?: number | null;
  entry_date?: string | null;
  latest_observed_price_inr?: number | null;
  latest_observed_date?: string | null;
  realized_stock_return_pct?: number | null;
  realized_benchmark_return_pct?: number | null;
  excess_return_vs_benchmark_pct?: number | null;
  directional_outcome_matched?: boolean | null;
  note: string;
}

export interface Forecast {
  outcome_definition: string;
  benchmark: string;
  horizon_days: number;
  recorded_at?: string | null;
  directional_view: 'outperform' | 'neutral' | 'underperform' | 'insufficient_evidence';
  model_qualitative_confidence: 'low' | 'moderate' | 'high' | 'insufficient';
  illustrative_probability?: number | null;
  estimate_classification:
    | 'qualitative_ai_opinion'
    | 'uncalibrated_model_estimate'
    | 'statistically_derived_estimate'
    | 'empirically_calibrated_probability'
    | 'insufficient_evidence';
  calibration_note: string;
  supporting_factors: string[];
  opposing_factors: string[];
  outcome_evaluation?: ForecastOutcomeEvaluation | null;
}

export interface GlossaryEntry {
  term: string;
  definition: string;
}

export interface LocalizedSummaryBlock {
  language: 'en' | 'hi' | 'bn';
  language_label: string;
  executive_summary: string;
  plain_language_explanation: string;
  evidence_supported_summary: string;
  uncertainty_summary: string;
  disclaimer: string;
}

export interface BeginnerReport {
  company_name: string;
  ticker: string;
  analysis_timestamp: string;
  research_question: string;
  evidence_summary: string;
  plain_language_explanation: string;
  bull_takeaway: string;
  bear_takeaway: string;
  skeptic_takeaway: string;
  judge_conclusion: string;
  key_uncertainties: string[];
  potential_risks: string[];
  glossary: GlossaryEntry[];
  localized_summaries: Record<string, LocalizedSummaryBlock>;
  educational_disclaimer: string;
}

export interface VerificationAuditSummary {
  total_claims: number;
  verified_supporting: number;
  verified_contradicting: number;
  unverified_or_missing_passage: number;
  rejected_or_stale: number;
  contradictions_detected: string[];
  audit_notes: string[];
}

export interface ResearchRun {
  run_id: string;
  ticker: string;
  company_name: string;
  research_question: string;
  created_at: string;
  status: 'completed' | 'partial' | 'failed' | 'insufficient_evidence';
  mode: ExecutionMode | 'live_ai';
  is_demo_mode: boolean;
  is_partial: boolean;
  ai_model_used: string;
  providers_used: string[];
  missing_or_failed_agents: string[];
  data_freshness: FreshnessStatus;
  market_data_timestamp?: string | null;
  market_data_source: string;
  council: AgentAnalysis[];
  claims: ResearchClaim[];
  sources: EvidenceSource[];
  verification_summary: VerificationAuditSummary;
  forecast: Forecast;
  report: BeginnerReport;
  shock_event_id?: string | null;
  error_message?: string | null;
}

export interface ShockScenarioTemplate {
  scenario_id: string;
  category: 'real_event' | 'false_allegation' | 'malicious_instruction' | 'conflicting_sources' | 'stale_article';
  title: string;
  is_simulated: boolean;
  description: string;
  default_ticker: string;
  headline: string;
  publisher: string;
  source_url?: string | null;
  claimed_published_at: string;
  actual_origin_note: string;
  content: string;
}

export interface VerificationStepResult {
  step: string;
  passed: boolean;
  detail: string;
}

export interface MarketShockEvent {
  event_id: string;
  ticker: string;
  created_at: string;
  is_simulated: boolean;
  scenario_id?: string | null;
  headline: string;
  publisher: string;
  source_url?: string | null;
  claimed_published_at: string;
  sanitized_excerpt: string;
  verification: {
    disposition: 'accepted' | 'rejected' | 'held_for_verification';
    injection_detected: boolean;
    injection_flags: string[];
    stale_mismatch_detected: boolean;
    corroboration_status: 'corroborated' | 'uncorroborated' | 'contradicted' | 'untrusted_injection';
    steps: VerificationStepResult[];
    rationale: string;
    evidence_supporting_decision: string[];
  };
  previous_run_id?: string | null;
  previous_conclusion?: string | null;
  updated_run_id: string;
  updated_conclusion: string;
  what_changed_and_why: string;
  changed_claims_summary: string[];
  unresolved_uncertainties: string[];
}

export interface PortfolioHoldingInput {
  ticker: string;
  name?: string;
  sector: string;
  quantity: number;
  average_cost: number;
  market_price?: number | null;
}

export interface RiskLimit {
  max_position_weight_pct: number;
  max_sector_weight_pct: number;
  max_drawdown_pct: number;
}

export interface PortfolioHoldingComputed {
  ticker: string;
  name: string;
  sector: string;
  quantity: number;
  average_cost: number;
  market_price: number | null;
  price_source: 'market_data' | 'manual' | 'unavailable';
  price_timestamp?: string | null;
  cost_basis: number;
  market_value: number | null;
  weight_of_capital_pct: number | null;
  weight_of_invested_pct: number | null;
  unrealized_pnl: number | null;
  unrealized_pnl_pct: number | null;
  position_limit_breached: boolean;
}

export interface SectorExposure {
  sector: string;
  market_value: number;
  weight_of_capital_pct: number;
  weight_of_invested_pct: number;
  sector_limit_breached: boolean;
}

export interface LimitBreach {
  rule: 'position_limit' | 'sector_limit' | 'drawdown_limit' | 'capital_exceeded';
  target: string;
  actual_pct: number;
  limit_pct: number;
  explanation: string;
}

export interface PortfolioPerformancePoint {
  date: string;
  equity: number;
  invested_value: number;
  cash_balance: number;
}

export interface PortfolioTransactionInput {
  ticker: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  price: number;
  sector?: string;
  note?: string;
}

export interface PortfolioTransactionRecord {
  tx_id: string;
  portfolio_id: string;
  ticker: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  price: number;
  total_amount: number;
  created_at: string;
  note?: string | null;
}

export interface PortfolioEvaluation {
  portfolio_id: string;
  name: string;
  is_paper_only: boolean;
  currency: string;
  starting_capital: number;
  total_cost_basis: number;
  total_market_value: number | null;
  cash_balance: number;
  total_equity: number | null;
  total_unrealized_pnl: number | null;
  total_unrealized_pnl_pct: number | null;
  historical_drawdown_pct: number | null;
  drawdown_basis_note: string;
  holdings: PortfolioHoldingComputed[];
  sector_exposures: SectorExposure[];
  risk_limits: RiskLimit;
  breaches: LimitBreach[];
  performance_series: PortfolioPerformancePoint[];
  transactions: PortfolioTransactionRecord[];
  missing_price_tickers: string[];
  warnings: string[];
  limitations: string[];
  updated_at: string;
}

export interface StressTestResult {
  scenario_name: string;
  is_simulated: boolean;
  assumptions: string[];
  baseline_equity: number;
  stressed_equity: number;
  portfolio_impact_inr: number;
  portfolio_impact_pct: number;
  simulated_drawdown_from_capital_pct: number;
  drawdown_limit_breached: boolean;
  holdings_missing_price: string[];
  breaches_after_shock: LimitBreach[];
}
