import { useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, FileText, Play, RefreshCw } from 'lucide-react';
import { formatInr, formatTimestamp } from '../api';
import type { CompanyResearchBundle, ExecutionMode, ResearchRun, SystemStatus } from '../types';
import { FreshnessBadge, ModeBadge, ProviderStateBadge, VerificationBadge } from './StatusBadges';

interface OverviewViewProps {
  ticker: string;
  bundle: CompanyResearchBundle | null;
  bundleLoading: boolean;
  bundleError: string | null;
  currentRun: ResearchRun | null;
  recentRuns: ResearchRun[];
  researchLoading: boolean;
  researchError: string | null;
  status: SystemStatus | null;
  executionMode: ExecutionMode;
  onStartResearch: (question: string) => void;
  onSelectRun: (run: ResearchRun) => void;
  onNavigate: (tab: 'company' | 'council' | 'forecast' | 'evidence' | 'shock' | 'portfolio' | 'report') => void;
  onRetryMarketData: () => void;
  onOpenProviderSettings: () => void;
}

export function OverviewView({
  ticker,
  bundle,
  bundleLoading,
  bundleError,
  currentRun,
  recentRuns,
  researchLoading,
  researchError,
  status,
  executionMode,
  onStartResearch,
  onSelectRun,
  onNavigate,
  onRetryMarketData,
  onOpenProviderSettings,
}: OverviewViewProps) {
  const [question, setQuestion] = useState(
    'Evaluate recent fundamentals, market pricing, key risks, and near-term evidence balance for an educational research overview.'
  );

  const keyMetrics = (bundle?.metrics ?? []).filter((m) =>
    ['last_close_price', 'period_price_change_pct', 'trailing_pe', 'roe'].includes(m.metric)
  );

  const verifiedClaims = (currentRun?.claims ?? []).filter(
    (c) => c.verification_status === 'verified_supporting' || c.verification_status === 'verified_contradicting'
  );
  const unresolvedClaims = (currentRun?.claims ?? []).filter(
    (c) =>
      c.verification_status !== 'verified_supporting' &&
      c.verification_status !== 'verified_contradicting'
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Company Header & Market Attribution */}
      <div className="card">
        <div className="card-header" style={{ marginBottom: 10 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h1 className="section-title">
                {bundle?.company.name ?? ticker}
              </h1>
              <span className="badge badge-neutral mono">{ticker}</span>
              {bundle && <FreshnessBadge status={bundle.freshness_status} />}
              {currentRun && (
                <ModeBadge
                  mode={currentRun.mode}
                  isDemo={currentRun.is_demo_mode}
                  isPartial={currentRun.is_partial}
                />
              )}
            </div>
            <p className="muted" style={{ margin: '4px 0 0', fontSize: 12 }}>
              {bundle
                ? `${bundle.company.sector}${bundle.company.industry ? ` · ${bundle.company.industry}` : ''} · Source: ${bundle.source_attribution}`
                : 'Loading market attribution...'}
            </p>
          </div>
          <div style={{ textAlign: 'right', fontSize: 12 }} className="muted">
            <div>
              Data Timestamp:{' '}
              <strong style={{ color: 'var(--text-primary)' }}>
                {formatTimestamp(bundle?.latest_price?.observation_timestamp)}
              </strong>
            </div>
            <div>
              Retrieved:{' '}
              <strong style={{ color: 'var(--text-primary)' }}>
                {formatTimestamp(bundle?.retrieved_at)}
              </strong>
            </div>
          </div>
        </div>

        {bundleError && (
          <div className="banner banner-error" style={{ marginBottom: 12 }}>
            <AlertTriangle size={16} />
            <div style={{ flex: 1 }}>
              <strong>Market data retrieval failed:</strong> {bundleError}
            </div>
            <button type="button" className="btn btn-sm" onClick={onRetryMarketData}>
              <RefreshCw size={13} /> Retry
            </button>
          </div>
        )}

        {bundle?.data_status === 'unavailable' && (
          <div className="banner banner-warning" style={{ marginBottom: 12 }}>
            <AlertTriangle size={16} />
            <div>
              <strong>Market Data Unavailable:</strong> No price or fundamental records could be retrieved for {ticker}. Values below are explicitly marked unavailable rather than fabricated.
            </div>
          </div>
        )}

        <div className="grid-4">
          <div className="metric-box">
            <div className="metric-label">Latest Daily Close</div>
            <div className="metric-value mono">
              {bundleLoading && !bundle ? (
                <div className="skeleton" style={{ width: '70%', height: 24, marginTop: 4 }} />
              ) : typeof bundle?.latest_price?.value === 'number' ? (
                formatInr(bundle.latest_price.value)
              ) : (
                'Unavailable'
              )}
            </div>
            <div className="metric-sub">
              {bundle?.latest_price ? `Freshness: ${bundle.latest_price.freshness_status}` : 'No observation'}
            </div>
          </div>

          {keyMetrics
            .filter((m) => m.metric !== 'last_close_price')
            .slice(0, 2)
            .map((m) => (
              <div key={m.metric} className="metric-box">
                <div className="metric-label">{m.label}</div>
                <div className="metric-value mono">
                  {typeof m.value === 'number' ? `${m.value}${m.unit ? ` ${m.unit}` : ''}` : 'Unavailable'}
                </div>
                <div className="metric-sub">Period: {m.data_period}</div>
              </div>
            ))}

          <div className="metric-box">
            <div className="metric-label">Research Status</div>
            <div className="metric-value" style={{ fontSize: 16 }}>
              {researchLoading
                ? 'Running Council...'
                : currentRun
                  ? currentRun.status === 'insufficient_evidence'
                    ? 'Insufficient Evidence'
                    : 'Analysis Complete'
                  : 'Ready to Analyze'}
            </div>
            <div className="metric-sub">
              {currentRun
                ? `Run ${currentRun.run_id} · ${formatTimestamp(currentRun.created_at)}`
                : 'No saved run selected yet'}
            </div>
          </div>
        </div>
      </div>

      {/* Begin New Analysis Action */}
      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Begin New Multi-Agent Research Analysis</h2>
          <span className="muted" style={{ fontSize: 12 }}>
            Execution Mode:{' '}
            <strong>
              {executionMode === 'demo_mode'
                ? 'Deterministic Demo Mode'
                : executionMode === 'partial_live'
                  ? 'Partial Live Mode (Available Providers)'
                  : status?.full_live_ready
                    ? 'Full Live Mode (Gemini + OpenAI + Claude)'
                    : 'Full Live Mode (Missing Keys — Setup Required)'}
            </strong>
          </span>
        </div>

        {status?.providers && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 12 }}>
            {status.providers.map((p) => (
              <div
                key={p.provider}
                className="card-subtle"
                style={{
                  padding: '5px 10px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 12,
                }}
                title={p.diagnostic_message || `${p.assigned_roles.join(', ')} — ${p.model}`}
              >
                <span style={{ fontWeight: 600 }}>{p.display_name.replace(' API', '')}</span>
                <ProviderStateBadge status={p.status} />
              </div>
            ))}
            <button type="button" className="btn btn-sm" onClick={onOpenProviderSettings}>
              Provider Diagnostics
            </button>
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'stretch' }}>
          <input
            type="text"
            className="input"
            style={{ flex: '1 1 380px' }}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            aria-label="Research question"
            placeholder="Enter a specific research question for this company..."
          />
          <button
            type="button"
            className="btn btn-primary"
            disabled={researchLoading || question.trim().length < 5}
            onClick={() => onStartResearch(question.trim())}
          >
            <Play size={14} />
            {researchLoading ? 'Running 4-Agent Council...' : `Analyze ${ticker}`}
          </button>
        </div>

        {researchError && (
          <div className="banner banner-error" style={{ marginTop: 12 }}>
            <AlertTriangle size={16} />
            <div>
              <strong>Analysis Error:</strong> {researchError}
            </div>
          </div>
        )}
      </div>

      {/* Findings + Summary + Recent Runs */}
      <div className="grid-2">
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="card-header" style={{ marginBottom: 0 }}>
            <h2 className="card-title">Research Summary & Judge Conclusion</h2>
            {currentRun && (
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onNavigate('report')}
                >
                  <FileText size={13} /> Beginner Report
                </button>
                <button type="button" className="btn btn-sm" onClick={() => onNavigate('council')}>
                  Council <ArrowRight size={13} />
                </button>
              </div>
            )}
          </div>

          {!currentRun ? (
            <div className="card-subtle">
              <p style={{ margin: 0, fontWeight: 600 }}>No research run executed yet for {ticker}</p>
              <p className="muted" style={{ margin: '6px 0 0', fontSize: 12 }}>
                Click <strong>Analyze {ticker}</strong> above to fetch normalized market data and run Bull, Bear, Skeptic, and Judge synthesis.
              </p>
            </div>
          ) : (
            <>
              <p style={{ margin: 0, lineHeight: 1.6 }}>{currentRun.report.judge_conclusion}</p>
              <div className="card-subtle">
                <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                  Plain-Language Beginner Explanation
                </div>
                <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>
                  {currentRun.report.plain_language_explanation}
                </p>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <span className="badge badge-info">
                  Forecast View: {currentRun.forecast.directional_view.replace('_', ' ')}
                </span>
                <span className="badge badge-neutral">
                  Horizon: {currentRun.forecast.horizon_days} trading days vs {currentRun.forecast.benchmark}
                </span>
                <span className="badge badge-neutral">
                  Confidence: {currentRun.forecast.model_qualitative_confidence}
                </span>
                {currentRun.forecast.illustrative_probability !== null &&
                  currentRun.forecast.illustrative_probability !== undefined && (
                    <span className="badge badge-warning mono">
                      Illustrative (Uncalibrated):{' '}
                      {(currentRun.forecast.illustrative_probability * 100).toFixed(0)}%
                    </span>
                  )}
              </div>
              <p className="muted" style={{ margin: 0, fontSize: 11 }}>
                {currentRun.forecast.calibration_note}
              </p>
            </>
          )}
        </div>

        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="card-header" style={{ marginBottom: 0 }}>
            <h2 className="card-title">Evidence Verification & Recent Runs</h2>
            {currentRun && (
              <button type="button" className="btn btn-sm" onClick={() => onNavigate('evidence')}>
                Explore Evidence <ArrowRight size={13} />
              </button>
            )}
          </div>

          {currentRun && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <span className="badge badge-positive">
                  <CheckCircle2 size={12} /> {verifiedClaims.length} Verified Claim(s)
                </span>
                <span className="badge badge-warning">
                  <AlertTriangle size={12} /> {unresolvedClaims.length} Unverified / Flagged
                </span>
              </div>
              {verifiedClaims.slice(0, 2).map((c) => (
                <div key={c.claim_id} className="card-subtle" style={{ padding: '8px 12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <span className="mono" style={{ fontSize: 11, fontWeight: 600 }}>{c.claim_id}</span>
                    <VerificationBadge status={c.verification_status} />
                  </div>
                  <div style={{ fontSize: 12, marginTop: 4 }}>{c.claim_text}</div>
                </div>
              ))}
              {unresolvedClaims.slice(0, 2).map((c) => (
                <div key={c.claim_id} className="card-subtle" style={{ padding: '8px 12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <span className="mono" style={{ fontSize: 11, fontWeight: 600 }}>{c.claim_id}</span>
                    <VerificationBadge status={c.verification_status} />
                  </div>
                  <div style={{ fontSize: 12, marginTop: 4 }}>{c.claim_text}</div>
                </div>
              ))}
            </div>
          )}

          <div>
            <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>Recent Research Runs</div>
            {recentRuns.length === 0 ? (
              <p className="muted" style={{ fontSize: 12, margin: 0 }}>
                No saved runs in database yet.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {recentRuns.slice(0, 5).map((r) => (
                  <button
                    key={r.run_id}
                    type="button"
                    className="btn"
                    style={{
                      justifyContent: 'space-between',
                      width: '100%',
                      borderColor:
                        currentRun?.run_id === r.run_id
                          ? 'var(--accent-primary)'
                          : 'var(--border-subtle)',
                    }}
                    onClick={() => onSelectRun(r)}
                  >
                    <span>
                      <strong className="mono">{r.ticker}</strong> · {r.run_id}
                      {r.shock_event_id ? ' (Shock)' : ''}
                    </span>
                    <span className="muted" style={{ fontSize: 11 }}>
                      {r.is_demo_mode ? 'Demo' : 'Gemini'} · {formatTimestamp(r.created_at)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
