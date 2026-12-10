import { useState } from 'react';
import { RefreshCw, TrendingUp } from 'lucide-react';
import { formatInr, formatTimestamp } from '../api';
import type { ResearchRun } from '../types';
import { ModeBadge } from './StatusBadges';

interface ForecastViewProps {
  currentRun: ResearchRun | null;
  recentRuns: ResearchRun[];
  onSelectRun: (run: ResearchRun) => void;
  onEvaluateForecast: (runId: string) => Promise<void>;
}

const CLASSIFICATION_LABELS: Record<string, string> = {
  qualitative_ai_opinion: 'Qualitative AI Opinion',
  uncalibrated_model_estimate: 'Uncalibrated Model Estimate',
  statistically_derived_estimate: 'Statistically Derived Estimate',
  empirically_calibrated_probability: 'Empirically Calibrated Probability',
  insufficient_evidence: 'Insufficient Evidence',
};

export function ForecastView({
  currentRun,
  recentRuns,
  onSelectRun,
  onEvaluateForecast,
}: ForecastViewProps) {
  const [evaluating, setEvaluating] = useState(false);

  const handleEvaluate = async () => {
    if (!currentRun) return;
    setEvaluating(true);
    try {
      await onEvaluateForecast(currentRun.run_id);
    } finally {
      setEvaluating(false);
    }
  };

  if (!currentRun) {
    return (
      <div className="card">
        <h1 className="section-title">Directional Forecasting & Outcome Tracking</h1>
        <p className="muted" style={{ marginTop: 8 }}>
          Run an analysis on any company first to inspect structured directional forecasts, calibration labels, assumptions, and realized benchmark comparisons.
        </p>
      </div>
    );
  }

  const fc = currentRun.forecast;
  const evalData = fc.outcome_evaluation;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="card">
        <div className="card-header">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h1 className="section-title">
                Forecast & Calibration — {currentRun.company_name} ({currentRun.ticker})
              </h1>
              <ModeBadge
                mode={currentRun.mode}
                isDemo={currentRun.is_demo_mode}
                isPartial={currentRun.is_partial}
              />
            </div>
            <p className="muted" style={{ margin: '4px 0 0', fontSize: 12 }}>
              Run <span className="mono">{currentRun.run_id}</span> · Recorded{' '}
              {formatTimestamp(fc.recorded_at ?? currentRun.created_at)}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleEvaluate}
            disabled={evaluating}
          >
            <RefreshCw size={13} />
            {evaluating ? 'Evaluating...' : 'Evaluate Outcome vs NIFTY 50'}
          </button>
        </div>

        <div className="grid-4" style={{ marginBottom: 14 }}>
          <div className="metric-box">
            <div className="metric-label">Directional View</div>
            <div className="metric-value" style={{ textTransform: 'uppercase', fontSize: 17 }}>
              {fc.directional_view.replace(/_/g, ' ')}
            </div>
            <div className="metric-sub">Vs benchmark: {fc.benchmark}</div>
          </div>

          <div className="metric-box">
            <div className="metric-label">Time Horizon</div>
            <div className="metric-value mono">{fc.horizon_days} trading days</div>
            <div className="metric-sub">Confidence: {fc.model_qualitative_confidence}</div>
          </div>

          <div className="metric-box">
            <div className="metric-label">Illustrative Probability</div>
            <div className="metric-value mono">
              {fc.illustrative_probability !== null && fc.illustrative_probability !== undefined
                ? `${Math.round(fc.illustrative_probability * 100)}%`
                : 'Not Assigned'}
            </div>
            <div className="metric-sub">
              {CLASSIFICATION_LABELS[fc.estimate_classification] ?? fc.estimate_classification}
            </div>
          </div>

          <div className="metric-box">
            <div className="metric-label">Calibration Status</div>
            <div style={{ marginTop: 4 }}>
              <span
                className={`badge ${
                  fc.estimate_classification === 'empirically_calibrated_probability'
                    ? 'badge-positive'
                    : 'badge-warning'
                }`}
              >
                {CLASSIFICATION_LABELS[fc.estimate_classification] ?? fc.estimate_classification}
              </span>
            </div>
            <div className="metric-sub">Never presented as guaranteed outcome</div>
          </div>
        </div>

        <div className="card-subtle" style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Outcome Definition</div>
          <p style={{ margin: 0, fontSize: 13 }}>{fc.outcome_definition}</p>
        </div>

        <div className="banner banner-warning" style={{ fontSize: 12 }}>
          <TrendingUp size={16} />
          <div>
            <strong>Calibration & Methodology Note:</strong> {fc.calibration_note}
          </div>
        </div>
      </div>

      {/* Supporting & Opposing Factors */}
      <div className="grid-2">
        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 10, color: 'var(--positive)' }}>
            Supporting Factors ({fc.supporting_factors.length})
          </h2>
          {fc.supporting_factors.length === 0 ? (
            <p className="muted" style={{ fontSize: 13 }}>
              No supporting factors recorded for this directional view.
            </p>
          ) : (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
              {fc.supporting_factors.map((item, idx) => (
                <li key={idx} style={{ marginBottom: 6 }}>
                  {item}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 10, color: 'var(--negative)' }}>
            Opposing Factors & Uncertainty ({fc.opposing_factors.length})
          </h2>
          {fc.opposing_factors.length === 0 ? (
            <p className="muted" style={{ fontSize: 13 }}>
              No opposing factors listed.
            </p>
          ) : (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
              {fc.opposing_factors.map((item, idx) => (
                <li key={idx} style={{ marginBottom: 6 }}>
                  {item}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Realized Outcome Evaluation */}
      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Post-Run Realized Outcome Tracking (vs NIFTY 50)</h2>
          {evalData && (
            <span
              className={`badge ${
                evalData.evaluation_status === 'evaluated'
                  ? 'badge-positive'
                  : evalData.evaluation_status === 'benchmark_unavailable'
                    ? 'badge-warning'
                    : 'badge-info'
              }`}
            >
              {evalData.evaluation_status.replace(/_/g, ' ')}
            </span>
          )}
        </div>

        {!evalData ? (
          <p className="muted" style={{ fontSize: 13, margin: 0 }}>
            Click <strong>Evaluate Outcome vs NIFTY 50</strong> above to compute realized return since{' '}
            {currentRun.created_at.slice(0, 10)} using subsequent yfinance closing bars.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="grid-4">
              <div className="metric-box">
                <div className="metric-label">Entry Reference</div>
                <div className="metric-value mono">{formatInr(evalData.entry_price_inr)}</div>
                <div className="metric-sub">{evalData.entry_date ?? 'N/A'}</div>
              </div>
              <div className="metric-box">
                <div className="metric-label">Latest Observed</div>
                <div className="metric-value mono">
                  {formatInr(evalData.latest_observed_price_inr)}
                </div>
                <div className="metric-sub">{evalData.latest_observed_date ?? 'N/A'}</div>
              </div>
              <div className="metric-box">
                <div className="metric-label">Realized vs NIFTY 50</div>
                <div className="metric-value mono">
                  {evalData.realized_stock_return_pct !== null &&
                  evalData.realized_stock_return_pct !== undefined
                    ? `${evalData.realized_stock_return_pct >= 0 ? '+' : ''}${evalData.realized_stock_return_pct.toFixed(2)}%`
                    : 'Unavailable'}
                </div>
                <div className="metric-sub">
                  Benchmark:{' '}
                  {evalData.realized_benchmark_return_pct !== null &&
                  evalData.realized_benchmark_return_pct !== undefined
                    ? `${evalData.realized_benchmark_return_pct >= 0 ? '+' : ''}${evalData.realized_benchmark_return_pct.toFixed(2)}%`
                    : 'Unavailable'}
                </div>
              </div>
              <div className="metric-box">
                <div className="metric-label">Excess Return</div>
                <div className="metric-value mono">
                  {evalData.excess_return_vs_benchmark_pct !== null &&
                  evalData.excess_return_vs_benchmark_pct !== undefined
                    ? `${evalData.excess_return_vs_benchmark_pct >= 0 ? '+' : ''}${evalData.excess_return_vs_benchmark_pct.toFixed(2)}%`
                    : 'Unavailable'}
                </div>
                <div className="metric-sub">
                  Direction matched:{' '}
                  {evalData.directional_outcome_matched === null ||
                  evalData.directional_outcome_matched === undefined
                    ? 'Pending / N/A'
                    : evalData.directional_outcome_matched
                      ? 'Yes'
                      : 'No'}
                </div>
              </div>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 12 }}>
              {evalData.note} Evaluated at {formatTimestamp(evalData.evaluated_at)}.
            </p>
          </div>
        )}
      </div>

      {/* Historical Forecast Comparison */}
      <div className="card">
        <h2 className="card-title" style={{ marginBottom: 10 }}>
          Forecast History Across Research Runs ({recentRuns.length})
        </h2>
        {recentRuns.length === 0 ? (
          <p className="muted" style={{ fontSize: 13 }}>
            No recorded research runs yet.
          </p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Run</th>
                  <th>Ticker</th>
                  <th>View</th>
                  <th>Classification</th>
                  <th className="num">Horizon</th>
                  <th className="num">Excess Ret.</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {recentRuns.map((run) => (
                  <tr
                    key={run.run_id}
                    style={{
                      background: run.run_id === currentRun.run_id ? 'var(--accent-soft)' : undefined,
                    }}
                  >
                    <td className="mono">{run.run_id}</td>
                    <td className="mono">{run.ticker}</td>
                    <td style={{ textTransform: 'capitalize' }}>
                      {run.forecast.directional_view.replace(/_/g, ' ')}
                    </td>
                    <td className="muted" style={{ fontSize: 12 }}>
                      {CLASSIFICATION_LABELS[run.forecast.estimate_classification] ??
                        run.forecast.estimate_classification}
                    </td>
                    <td className="num mono">{run.forecast.horizon_days}d</td>
                    <td className="num mono">
                      {run.forecast.outcome_evaluation?.excess_return_vs_benchmark_pct !== null &&
                      run.forecast.outcome_evaluation?.excess_return_vs_benchmark_pct !== undefined
                        ? `${run.forecast.outcome_evaluation.excess_return_vs_benchmark_pct >= 0 ? '+' : ''}${run.forecast.outcome_evaluation.excess_return_vs_benchmark_pct.toFixed(2)}%`
                        : 'Pending'}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onSelectRun(run)}
                      >
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
