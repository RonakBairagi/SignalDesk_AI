import { useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw, Scale, ShieldAlert, TrendingDown, TrendingUp, XCircle } from 'lucide-react';
import { formatInr, formatTimestamp } from '../api';
import type { AgentAnalysis, ResearchRun } from '../types';
import { ModeBadge } from './StatusBadges';

interface CouncilViewProps {
  currentRun: ResearchRun | null;
  recentRuns: ResearchRun[];
  onSelectRun: (run: ResearchRun) => void;
  onJumpToSource: (sourceId: string) => void;
  onEvaluateForecast: (runId: string) => Promise<void>;
}

const ROLE_META: Record<
  AgentAnalysis['role'],
  { color: string; bg: string; icon: typeof TrendingUp }
> = {
  bull: { color: 'var(--positive)', bg: 'var(--positive-soft)', icon: TrendingUp },
  bear: { color: 'var(--negative)', bg: 'var(--negative-soft)', icon: TrendingDown },
  skeptic: { color: 'var(--warning)', bg: 'var(--warning-soft)', icon: ShieldAlert },
  judge: { color: 'var(--accent-primary)', bg: 'var(--accent-soft)', icon: Scale },
};

export function CouncilView({
  currentRun,
  recentRuns,
  onSelectRun,
  onJumpToSource,
  onEvaluateForecast,
}: CouncilViewProps) {
  const [compareRunId, setCompareRunId] = useState<string>('');
  const [evaluating, setEvaluating] = useState<boolean>(false);
  const compareRun = recentRuns.find((r) => r.run_id === compareRunId) ?? null;

  if (!currentRun) {
    return (
      <div className="card">
        <h1 className="section-title">Agent Research Council</h1>
        <p className="muted" style={{ marginTop: 8 }}>
          No research run is selected yet. Start an analysis in Research Overview to execute Gemini (Bull), OpenAI (Bear), Claude (Skeptic), and OpenAI (Judge).
        </p>
      </div>
    );
  }

  const handleEvalForecast = async () => {
    setEvaluating(true);
    try {
      await onEvaluateForecast(currentRun.run_id);
    } finally {
      setEvaluating(false);
    }
  };

  const fcEval = currentRun.forecast.outcome_evaluation;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="card">
        <div className="card-header">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h1 className="section-title">Three-Provider Agent Research Council</h1>
              <span className="badge badge-neutral mono">{currentRun.run_id}</span>
              <ModeBadge mode={currentRun.mode} isDemo={currentRun.is_demo_mode} isPartial={currentRun.is_partial} />
            </div>
            <p className="muted" style={{ margin: '4px 0 0', fontSize: 12 }}>
              {currentRun.company_name} ({currentRun.ticker}) · Providers: {currentRun.providers_used.join(', ') || 'none'} ·{' '}
              {formatTimestamp(currentRun.created_at)}
            </p>
          </div>
          {recentRuns.length > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <label htmlFor="compare-run-select" className="muted" style={{ fontSize: 12 }}>
                Compare with:
              </label>
              <select
                id="compare-run-select"
                className="select"
                value={compareRunId}
                onChange={(e) => setCompareRunId(e.target.value)}
              >
                <option value="">None</option>
                {recentRuns
                  .filter((r) => r.run_id !== currentRun.run_id)
                  .map((r) => (
                    <option key={r.run_id} value={r.run_id}>
                      {r.ticker} · {r.run_id} ({formatTimestamp(r.created_at)})
                    </option>
                  ))}
              </select>
            </div>
          )}
        </div>

        {currentRun.is_partial && (
          <div className="banner banner-warning" style={{ marginBottom: 10 }}>
            <AlertTriangle size={16} />
            <div>
              <strong>Partial Live Execution:</strong> One or more provider roles could not execute (
              {currentRun.missing_or_failed_agents.join(', ')}). Missing outputs are never fabricated or reassigned.
            </div>
          </div>
        )}

        <div className="card-subtle" style={{ fontSize: 13 }}>
          <strong>Research Question:</strong> {currentRun.research_question}
        </div>
      </div>

      {compareRun && (
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">
              Run-Over-Run Comparison: {compareRun.run_id} vs {currentRun.run_id}
            </h2>
            <button type="button" className="btn btn-sm" onClick={() => onSelectRun(compareRun)}>
              Switch to {compareRun.run_id}
            </button>
          </div>
          <div className="grid-2">
            <div className="card-subtle">
              <div style={{ fontSize: 12, fontWeight: 600 }}>
                Prior Run ({compareRun.run_id} · {formatTimestamp(compareRun.created_at)})
              </div>
              <div style={{ marginTop: 6, fontSize: 13 }}>{compareRun.report.judge_conclusion}</div>
              <div className="muted" style={{ marginTop: 6, fontSize: 12 }}>
                View: {compareRun.forecast.directional_view} · Confidence:{' '}
                {compareRun.forecast.model_qualitative_confidence}
              </div>
            </div>
            <div className="card-subtle">
              <div style={{ fontSize: 12, fontWeight: 600 }}>
                Selected Run ({currentRun.run_id} · {formatTimestamp(currentRun.created_at)})
              </div>
              <div style={{ marginTop: 6, fontSize: 13 }}>{currentRun.report.judge_conclusion}</div>
              <div className="muted" style={{ marginTop: 6, fontSize: 12 }}>
                View: {currentRun.forecast.directional_view} · Confidence:{' '}
                {currentRun.forecast.model_qualitative_confidence}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4 Council Role Cards */}
      <div className="grid-2">
        {currentRun.council.map((agent) => {
          const meta = ROLE_META[agent.role];
          const Icon = meta.icon;
          const ok = agent.execution_status === 'succeeded';
          return (
            <div
              key={agent.role}
              className="card"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
                borderColor: !ok ? 'var(--warning)' : undefined,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span
                    style={{
                      display: 'inline-flex',
                      padding: 6,
                      borderRadius: 6,
                      background: meta.bg,
                      color: meta.color,
                    }}
                  >
                    <Icon size={16} />
                  </span>
                  <div>
                    <h2 className="card-title">{agent.title}</h2>
                    <div className="muted mono" style={{ fontSize: 11 }}>
                      Provider: {agent.provider} · Model: {agent.model}
                      {agent.token_usage?.total_tokens ? ` · ${agent.token_usage.total_tokens} tok` : ''}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {ok ? (
                    <span className="badge badge-positive">
                      <CheckCircle2 size={11} /> Succeeded
                    </span>
                  ) : (
                    <span className="badge badge-negative">
                      <XCircle size={11} /> {agent.execution_status.replace('_', ' ')}
                    </span>
                  )}
                  <span className="badge badge-neutral">
                    Stance: {agent.stance.replace('_', ' ')}
                  </span>
                  <span className="badge badge-info">Conf: {agent.qualitative_confidence}</span>
                </div>
              </div>

              {agent.error_detail && (
                <div className="banner banner-error" style={{ fontSize: 12 }}>
                  {agent.error_detail}
                </div>
              )}

              <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55 }}>{agent.summary}</p>

              {agent.key_arguments.length > 0 && (
                <div>
                  <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Key Arguments</div>
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
                    {agent.key_arguments.map((arg, idx) => (
                      <li key={idx} style={{ marginBottom: 4 }}>
                        {arg}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {agent.disagreements_addressed.length > 0 && (
                <div className="card-subtle">
                  <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                    Disagreements & Challenges Addressed
                  </div>
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12 }}>
                    {agent.disagreements_addressed.map((d, idx) => (
                      <li key={idx}>{d}</li>
                    ))}
                  </ul>
                </div>
              )}

              {agent.uncertainties.length > 0 && (
                <div>
                  <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                    Uncertainties & Limitations
                  </div>
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12 }} className="muted">
                    {agent.uncertainties.map((u, idx) => (
                      <li key={idx}>{u}</li>
                    ))}
                  </ul>
                </div>
              )}

              {agent.cited_source_ids.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 'auto' }}>
                  <span className="muted" style={{ fontSize: 11, alignSelf: 'center' }}>
                    Cited Sources:
                  </span>
                  {agent.cited_source_ids.map((sid) => (
                    <button
                      key={sid}
                      type="button"
                      className="btn btn-sm mono"
                      onClick={() => onJumpToSource(sid)}
                    >
                      {sid}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Bounded Forecast & Outcome Tracking Card */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Directional Forecast & Historical Outcome Tracking</h2>
            <span className="muted" style={{ fontSize: 12 }}>
              Classification: <strong>{currentRun.forecast.estimate_classification.replace(/_/g, ' ')}</strong>
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            disabled={evaluating}
            onClick={handleEvalForecast}
          >
            <RefreshCw size={13} />
            {evaluating ? 'Evaluating...' : 'Evaluate Outcome vs Benchmark'}
          </button>
        </div>

        <div className="grid-3" style={{ marginBottom: 12 }}>
          <div className="card-subtle">
            <div className="metric-label">Defined Outcome</div>
            <div style={{ marginTop: 6, fontSize: 13 }}>{currentRun.forecast.outcome_definition}</div>
          </div>
          <div className="card-subtle">
            <div className="metric-label">Directional View & Horizon</div>
            <div style={{ marginTop: 6, fontSize: 16, fontWeight: 700 }}>
              {currentRun.forecast.directional_view.replace('_', ' ').toUpperCase()}
            </div>
            <div className="muted" style={{ fontSize: 12 }}>
              Horizon: {currentRun.forecast.horizon_days} trading days vs {currentRun.forecast.benchmark}
            </div>
          </div>
          <div className="card-subtle">
            <div className="metric-label">Estimated Probability & Calibration</div>
            <div style={{ marginTop: 6, fontSize: 16, fontWeight: 700 }} className="mono">
              {currentRun.forecast.illustrative_probability !== null &&
              currentRun.forecast.illustrative_probability !== undefined
                ? `${(currentRun.forecast.illustrative_probability * 100).toFixed(0)}% (Uncalibrated)`
                : 'Not Assigned (Insufficient Evidence)'}
            </div>
            <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
              {currentRun.forecast.calibration_note}
            </div>
          </div>
        </div>

        {fcEval && (
          <div className="card-subtle">
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
              <strong style={{ fontSize: 12 }}>
                Outcome Evaluation Record ({fcEval.evaluation_status.replace('_', ' ')})
              </strong>
              <span className="muted" style={{ fontSize: 11 }}>
                Entry: {fcEval.entry_date ?? '—'} ({formatInr(fcEval.entry_price_inr)}) · Latest:{' '}
                {fcEval.latest_observed_date ?? '—'} ({formatInr(fcEval.latest_observed_price_inr)})
              </span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 12 }}>
              <span>
                Stock Return:{' '}
                <strong className="mono">
                  {fcEval.realized_stock_return_pct !== null && fcEval.realized_stock_return_pct !== undefined
                    ? `${fcEval.realized_stock_return_pct >= 0 ? '+' : ''}${fcEval.realized_stock_return_pct}%`
                    : 'Unavailable'}
                </strong>
              </span>
              <span>
                NIFTY 50 Return:{' '}
                <strong className="mono">
                  {fcEval.realized_benchmark_return_pct !== null && fcEval.realized_benchmark_return_pct !== undefined
                    ? `${fcEval.realized_benchmark_return_pct >= 0 ? '+' : ''}${fcEval.realized_benchmark_return_pct}%`
                    : 'Unavailable'}
                </strong>
              </span>
              <span>
                Excess Return:{' '}
                <strong className="mono">
                  {fcEval.excess_return_vs_benchmark_pct !== null && fcEval.excess_return_vs_benchmark_pct !== undefined
                    ? `${fcEval.excess_return_vs_benchmark_pct >= 0 ? '+' : ''}${fcEval.excess_return_vs_benchmark_pct}%`
                    : 'Unavailable'}
                </strong>
              </span>
            </div>
            <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>{fcEval.note}</div>
          </div>
        )}
      </div>
    </div>
  );
}
