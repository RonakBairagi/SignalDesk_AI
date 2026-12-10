import { useState } from 'react';
import { AlertTriangle, Plus, Save, ShieldAlert, Trash2 } from 'lucide-react';
import { formatInr, formatTimestamp } from '../api';
import type {
  Company,
  PortfolioEvaluation,
  PortfolioHoldingInput,
  PortfolioTransactionInput,
  RiskLimit,
  StressTestResult,
} from '../types';

interface PortfolioViewProps {
  companies: Company[];
  evaluation: PortfolioEvaluation | null;
  loading: boolean;
  saving: boolean;
  error: string | null;
  onSavePortfolio: (payload: {
    name: string;
    starting_capital: number;
    holdings: PortfolioHoldingInput[];
    risk_limits: RiskLimit;
  }) => Promise<void>;
  onSubmitTransaction: (payload: PortfolioTransactionInput) => Promise<void>;
  onRunStressTest: (payload: {
    scenario_name: string;
    broad_market_shock_pct: number;
    target_sector?: string | null;
    sector_extra_shock_pct: number;
  }) => Promise<StressTestResult | null>;
}

export function PortfolioView({
  companies,
  evaluation,
  loading,
  saving,
  error,
  onSavePortfolio,
  onSubmitTransaction,
  onRunStressTest,
}: PortfolioViewProps) {
  const [capital, setCapital] = useState<string>(() =>
    evaluation ? String(evaluation.starting_capital) : '1000000'
  );
  const [limits, setLimits] = useState<RiskLimit>(() =>
    evaluation
      ? evaluation.risk_limits
      : {
          max_position_weight_pct: 25,
          max_sector_weight_pct: 40,
          max_drawdown_pct: 15,
        }
  );
  const [draftHoldings, setDraftHoldings] = useState<PortfolioHoldingInput[]>(() =>
    evaluation
      ? evaluation.holdings.map((h) => ({
          ticker: h.ticker,
          name: h.name,
          sector: h.sector,
          quantity: h.quantity,
          average_cost: h.average_cost,
          market_price: h.price_source === 'manual' ? h.market_price : null,
        }))
      : []
  );

  // New holding form
  const [newTicker, setNewTicker] = useState<string>('INFY.NS');
  const [newQty, setNewQty] = useState<string>('50');
  const [newAvgCost, setNewAvgCost] = useState<string>('1800');
  const [newManualPrice, setNewManualPrice] = useState<string>('');
  const [formValidation, setFormValidation] = useState<string | null>(null);

  // Stress test state
  const [stressName, setStressName] = useState<string>('Simulated -15% Broad Equity Correction');
  const [broadShock, setBroadShock] = useState<string>('-15');
  const [targetSector, setTargetSector] = useState<string>('');
  const [sectorExtraShock, setSectorExtraShock] = useState<string>('0');
  const [stressResult, setStressResult] = useState<StressTestResult | null>(null);
  const [stressRunning, setStressRunning] = useState<boolean>(false);

  // Simulated Buy/Sell order ticket state
  const [txTicker, setTxTicker] = useState<string>('TCS.NS');
  const [txAction, setTxAction] = useState<'BUY' | 'SELL'>('BUY');
  const [txQty, setTxQty] = useState<string>('10');
  const [txPrice, setTxPrice] = useState<string>('3850');
  const [txNote, setTxNote] = useState<string>('Simulated paper trade');
  const [txSubmitting, setTxSubmitting] = useState<boolean>(false);

  const handleTradeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Number(txQty);
    const price = Number(txPrice);
    if (!txTicker.trim()) {
      setFormValidation('Transaction ticker is required.');
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      setFormValidation('Transaction quantity must be greater than 0.');
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      setFormValidation('Execution price (INR) must be greater than 0.');
      return;
    }
    setFormValidation(null);
    setTxSubmitting(true);
    try {
      const match = companies.find((c) => c.ticker === txTicker.trim().toUpperCase());
      await onSubmitTransaction({
        ticker: txTicker.trim().toUpperCase(),
        side: txAction,
        quantity: qty,
        price,
        sector: match?.sector ?? 'Unknown',
        note: txNote.trim() || undefined,
      });
    } finally {
      setTxSubmitting(false);
    }
  };

  const handleSave = async () => {
    const capNum = Number(capital);
    if (!Number.isFinite(capNum) || capNum <= 0) {
      setFormValidation('Starting capital must be a positive number.');
      return;
    }
    setFormValidation(null);
    await onSavePortfolio({
      name: evaluation?.name ?? 'SignalDesk Paper Portfolio',
      starting_capital: capNum,
      holdings: draftHoldings,
      risk_limits: limits,
    });
  };

  const handleAddHolding = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Number(newQty);
    const avg = Number(newAvgCost);
    const manual = newManualPrice.trim() ? Number(newManualPrice) : null;
    if (!newTicker.trim()) {
      setFormValidation('Ticker is required.');
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      setFormValidation('Quantity must be greater than 0.');
      return;
    }
    if (!Number.isFinite(avg) || avg <= 0) {
      setFormValidation('Average cost must be greater than 0.');
      return;
    }
    if (manual !== null && (!Number.isFinite(manual) || manual <= 0)) {
      setFormValidation('Manual price override must be positive if entered.');
      return;
    }
    setFormValidation(null);
    const match = companies.find((c) => c.ticker === newTicker.trim().toUpperCase());
    const nextHoldings = [
      ...draftHoldings,
      {
        ticker: newTicker.trim().toUpperCase(),
        name: match?.name,
        sector: match?.sector ?? 'Unknown',
        quantity: qty,
        average_cost: avg,
        market_price: manual,
      },
    ];
    setDraftHoldings(nextHoldings);
    await onSavePortfolio({
      name: evaluation?.name ?? 'SignalDesk Paper Portfolio',
      starting_capital: Number(capital) || 1_000_000,
      holdings: nextHoldings,
      risk_limits: limits,
    });
    setNewManualPrice('');
  };

  const handleRemoveHolding = async (index: number) => {
    const nextHoldings = draftHoldings.filter((_, i) => i !== index);
    setDraftHoldings(nextHoldings);
    await onSavePortfolio({
      name: evaluation?.name ?? 'SignalDesk Paper Portfolio',
      starting_capital: Number(capital) || 1_000_000,
      holdings: nextHoldings,
      risk_limits: limits,
    });
  };

  const triggerStress = async (preset?: {
    name: string;
    broad: number;
    sector?: string;
    extra?: number;
  }) => {
    const name = preset?.name ?? stressName;
    const broad = preset ? preset.broad : Number(broadShock);
    const sec = preset ? (preset.sector ?? null) : targetSector || null;
    const extra = preset ? (preset.extra ?? 0) : Number(sectorExtraShock);
    if (preset) {
      setStressName(name);
      setBroadShock(String(broad));
      setTargetSector(sec ?? '');
      setSectorExtraShock(String(extra));
    }
    setStressRunning(true);
    try {
      const res = await onRunStressTest({
        scenario_name: name,
        broad_market_shock_pct: Number.isFinite(broad) ? broad : -15,
        target_sector: sec,
        sector_extra_shock_pct: Number.isFinite(extra) ? extra : 0,
      });
      if (res) setStressResult(res);
    } finally {
      setStressRunning(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="banner banner-info">
        <ShieldAlert size={18} />
        <div>
          <strong>Paper Portfolio & Deterministic Risk Engine:</strong> Hypothetical educational simulation only. All position weights, sector exposures, drawdowns, and stress tests are computed deterministically in Python — never by an LLM, and never connected to a live brokerage.
        </div>
      </div>

      {error && <div className="banner banner-error">{error}</div>}
      {formValidation && <div className="banner banner-warning">{formValidation}</div>}

      {/* Summary KPIs */}
      <div className="grid-4">
        <div className="metric-box">
          <div className="metric-label">Starting Capital</div>
          <div className="metric-value mono">
            {evaluation ? formatInr(evaluation.starting_capital) : loading ? 'Loading...' : 'Unavailable'}
          </div>
          <div className="metric-sub">Cash Balance: {evaluation ? formatInr(evaluation.cash_balance) : '—'}</div>
        </div>
        <div className="metric-box">
          <div className="metric-label">Total Equity</div>
          <div className="metric-value mono">
            {evaluation ? formatInr(evaluation.total_equity) : 'Unavailable'}
          </div>
          <div className="metric-sub">
            Market Value: {evaluation ? formatInr(evaluation.total_market_value) : '—'}
          </div>
        </div>
        <div className="metric-box">
          <div className="metric-label">Unrealized P&L</div>
          <div
            className="metric-value mono"
            style={{
              color:
                evaluation?.total_unrealized_pnl === null || evaluation?.total_unrealized_pnl === undefined
                  ? undefined
                  : evaluation.total_unrealized_pnl >= 0
                    ? 'var(--positive)'
                    : 'var(--negative)',
            }}
          >
            {evaluation ? formatInr(evaluation.total_unrealized_pnl) : 'Unavailable'}
          </div>
          <div className="metric-sub">
            {evaluation?.total_unrealized_pnl_pct !== null && evaluation?.total_unrealized_pnl_pct !== undefined
              ? `${evaluation.total_unrealized_pnl_pct >= 0 ? '+' : ''}${evaluation.total_unrealized_pnl_pct.toFixed(2)}% on cost`
              : 'Requires valid market prices'}
          </div>
        </div>
        <div className="metric-box">
          <div className="metric-label">3M Historical Drawdown</div>
          <div className="metric-value mono">
            {evaluation?.historical_drawdown_pct !== null && evaluation?.historical_drawdown_pct !== undefined
              ? `${evaluation.historical_drawdown_pct.toFixed(2)}%`
              : 'Unavailable'}
          </div>
          <div className="metric-sub">Limit: {limits.max_drawdown_pct}%</div>
        </div>
      </div>

      {/* Limit Breach Alerts */}
      {evaluation && evaluation.breaches.length > 0 && (
        <div className="card" style={{ borderColor: 'var(--negative)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--negative)', fontWeight: 700, marginBottom: 8 }}>
            <AlertTriangle size={16} /> Active Risk Limit Breaches ({evaluation.breaches.length})
          </div>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
            {evaluation.breaches.map((b, idx) => (
              <li key={idx} style={{ marginBottom: 4 }}>
                {b.explanation}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Capital & Risk Limits Config + Add Holding */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Capital & Risk Limits</h2>
            <button type="button" className="btn btn-primary btn-sm" onClick={handleSave} disabled={saving}>
              <Save size={13} /> {saving ? 'Saving...' : 'Recalculate & Save'}
            </button>
          </div>
          <div className="grid-2">
            <div>
              <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
                Starting Capital (INR)
              </label>
              <input
                type="number"
                className="input mono"
                style={{ width: '100%' }}
                value={capital}
                onChange={(e) => setCapital(e.target.value)}
                min={1000}
              />
            </div>
            <div>
              <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
                Max Single Position (%)
              </label>
              <input
                type="number"
                className="input mono"
                style={{ width: '100%' }}
                value={limits.max_position_weight_pct}
                onChange={(e) =>
                  setLimits({ ...limits, max_position_weight_pct: Number(e.target.value) || 25 })
                }
                min={1}
                max={100}
              />
            </div>
            <div>
              <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
                Max Sector Exposure (%)
              </label>
              <input
                type="number"
                className="input mono"
                style={{ width: '100%' }}
                value={limits.max_sector_weight_pct}
                onChange={(e) =>
                  setLimits({ ...limits, max_sector_weight_pct: Number(e.target.value) || 40 })
                }
                min={1}
                max={100}
              />
            </div>
            <div>
              <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
                Max Drawdown Threshold (%)
              </label>
              <input
                type="number"
                className="input mono"
                style={{ width: '100%' }}
                value={limits.max_drawdown_pct}
                onChange={(e) =>
                  setLimits({ ...limits, max_drawdown_pct: Number(e.target.value) || 15 })
                }
                min={1}
                max={95}
              />
            </div>
          </div>
          {evaluation && (
            <p className="muted" style={{ fontSize: 11, marginTop: 10, marginBottom: 0 }}>
              {evaluation.drawdown_basis_note}
            </p>
          )}
        </div>

        <form className="card" onSubmit={handleAddHolding}>
          <div className="card-header">
            <h2 className="card-title">Add Simulated Position</h2>
          </div>
          <div className="grid-2">
            <div>
              <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
                Ticker (e.g. INFY.NS)
              </label>
              <input
                type="text"
                className="input mono"
                style={{ width: '100%' }}
                list="portfolio-ticker-options"
                value={newTicker}
                onChange={(e) => setNewTicker(e.target.value.toUpperCase())}
                required
              />
              <datalist id="portfolio-ticker-options">
                {companies.map((c) => (
                  <option key={c.ticker} value={c.ticker}>
                    {c.name}
                  </option>
                ))}
              </datalist>
            </div>
            <div>
              <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
                Quantity (Shares)
              </label>
              <input
                type="number"
                className="input mono"
                style={{ width: '100%' }}
                value={newQty}
                onChange={(e) => setNewQty(e.target.value)}
                min={1}
                step="any"
                required
              />
            </div>
            <div>
              <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
                Average Cost (INR)
              </label>
              <input
                type="number"
                className="input mono"
                style={{ width: '100%' }}
                value={newAvgCost}
                onChange={(e) => setNewAvgCost(e.target.value)}
                min={0.01}
                step="any"
                required
              />
            </div>
            <div>
              <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
                Manual Price Override (Optional)
              </label>
              <input
                type="number"
                className="input mono"
                style={{ width: '100%' }}
                value={newManualPrice}
                onChange={(e) => setNewManualPrice(e.target.value)}
                placeholder="Auto from yfinance"
                min={0.01}
                step="any"
              />
            </div>
          </div>
          <div style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
              <Plus size={14} /> Add Holding
            </button>
          </div>
        </form>
      </div>

      {/* Holdings Table + Sector Exposure */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Paper Holdings ({evaluation?.holdings.length ?? 0})</h2>
            <span className="muted" style={{ fontSize: 11 }}>
              Updated: {formatTimestamp(evaluation?.updated_at)}
            </span>
          </div>
          {!evaluation || evaluation.holdings.length === 0 ? (
            <div className="card-subtle">No paper holdings configured.</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Ticker</th>
                    <th>Sector</th>
                    <th className="num">Qty</th>
                    <th className="num">Avg Cost</th>
                    <th className="num">Mkt Price</th>
                    <th className="num">Value</th>
                    <th className="num">Weight</th>
                    <th className="num">P&L</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {evaluation.holdings.map((h, idx) => (
                    <tr key={`${h.ticker}-${idx}`}>
                      <td>
                        <div className="mono" style={{ fontWeight: 600 }}>{h.ticker}</div>
                        <div className="muted" style={{ fontSize: 11 }}>{h.price_source}</div>
                      </td>
                      <td>{h.sector}</td>
                      <td className="num mono">{h.quantity}</td>
                      <td className="num mono">{formatInr(h.average_cost)}</td>
                      <td className="num mono">{formatInr(h.market_price)}</td>
                      <td className="num mono">{formatInr(h.market_value)}</td>
                      <td className="num mono">
                        {h.weight_of_capital_pct !== null ? (
                          <span
                            className={
                              h.position_limit_breached ? 'badge badge-negative' : undefined
                            }
                          >
                            {h.weight_of_capital_pct.toFixed(1)}%
                          </span>
                        ) : (
                          'Unavailable'
                        )}
                      </td>
                      <td
                        className="num mono"
                        style={{
                          color:
                            h.unrealized_pnl === null
                              ? undefined
                              : h.unrealized_pnl >= 0
                                ? 'var(--positive)'
                                : 'var(--negative)',
                        }}
                      >
                        {formatInr(h.unrealized_pnl)}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-sm"
                          aria-label={`Remove ${h.ticker}`}
                          onClick={() => handleRemoveHolding(idx)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Sector Exposure vs Limit ({limits.max_sector_weight_pct}%)</h2>
          </div>
          {!evaluation || evaluation.sector_exposures.length === 0 ? (
            <div className="card-subtle">Sector weights unavailable without priced holdings.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {evaluation.sector_exposures.map((sec) => (
                <div key={sec.sector}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
                    <span>
                      <strong>{sec.sector}</strong>{' '}
                      {sec.sector_limit_breached && (
                        <span className="badge badge-negative">Limit Breached</span>
                      )}
                    </span>
                    <span className="mono">
                      {sec.weight_of_capital_pct.toFixed(1)}% ({formatInr(sec.market_value)})
                    </span>
                  </div>
                  <div
                    style={{
                      height: 8,
                      borderRadius: 4,
                      background: 'var(--bg-subtle)',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${Math.min(100, sec.weight_of_capital_pct)}%`,
                        height: '100%',
                        background: sec.sector_limit_breached
                          ? 'var(--negative)'
                          : 'var(--accent-primary)',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Stress Test Simulator */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Hypothetical Stress Test Simulator</h2>
            <span className="muted" style={{ fontSize: 12 }}>
              Clearly labeled simulated shock scenarios — never presented as historical or guaranteed returns.
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-sm"
              disabled={stressRunning}
              onClick={() => triggerStress({ name: 'Simulated -15% Nifty Drop', broad: -15 })}
            >
              -15% Broad Shock
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={stressRunning}
              onClick={() =>
                triggerStress({
                  name: 'Simulated -10% Broad + -20% IT Sector Shock',
                  broad: -10,
                  sector: 'Information Technology',
                  extra: -20,
                })
              }
            >
              -20% IT Shock
            </button>
          </div>
        </div>

        <div className="grid-4" style={{ marginBottom: 12 }}>
          <div>
            <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
              Scenario Name
            </label>
            <input
              type="text"
              className="input"
              style={{ width: '100%' }}
              value={stressName}
              onChange={(e) => setStressName(e.target.value)}
            />
          </div>
          <div>
            <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
              Broad Market Shock (%)
            </label>
            <input
              type="number"
              className="input mono"
              style={{ width: '100%' }}
              value={broadShock}
              onChange={(e) => setBroadShock(e.target.value)}
            />
          </div>
          <div>
            <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
              Target Sector (Optional)
            </label>
            <input
              type="text"
              className="input"
              style={{ width: '100%' }}
              value={targetSector}
              onChange={(e) => setTargetSector(e.target.value)}
              placeholder="e.g. Financial Services"
            />
          </div>
          <div>
            <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
              Extra Sector Shock (%)
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="number"
                className="input mono"
                style={{ width: '100%' }}
                value={sectorExtraShock}
                onChange={(e) => setSectorExtraShock(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={stressRunning}
                onClick={() => triggerStress()}
              >
                Simulate
              </button>
            </div>
          </div>
        </div>

        {stressResult && (
          <div className="card-subtle">
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="badge badge-warning">SIMULATED STRESS TEST</span>
                <strong>{stressResult.scenario_name}</strong>
              </div>
              {stressResult.drawdown_limit_breached ? (
                <span className="badge badge-negative">Drawdown Limit Breached</span>
              ) : (
                <span className="badge badge-positive">Within Drawdown Limit</span>
              )}
            </div>

            <div className="grid-4" style={{ marginBottom: 10 }}>
              <div>
                <div className="metric-label">Baseline Equity</div>
                <div className="mono" style={{ fontWeight: 700 }}>{formatInr(stressResult.baseline_equity)}</div>
              </div>
              <div>
                <div className="metric-label">Stressed Equity</div>
                <div className="mono" style={{ fontWeight: 700 }}>{formatInr(stressResult.stressed_equity)}</div>
              </div>
              <div>
                <div className="metric-label">Simulated Impact</div>
                <div className="mono" style={{ fontWeight: 700, color: 'var(--negative)' }}>
                  {formatInr(stressResult.portfolio_impact_inr)} ({stressResult.portfolio_impact_pct.toFixed(2)}%)
                </div>
              </div>
              <div>
                <div className="metric-label">Simulated Drawdown</div>
                <div className="mono" style={{ fontWeight: 700 }}>
                  {stressResult.simulated_drawdown_from_capital_pct.toFixed(2)}%
                </div>
              </div>
            </div>

            <div style={{ fontSize: 12 }}>
              <strong>Simulated Assumptions:</strong>
              <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                {stressResult.assumptions.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            </div>

            {stressResult.breaches_after_shock.length > 0 && (
              <div style={{ fontSize: 12, marginTop: 8, color: 'var(--negative)' }}>
                <strong>Post-Shock Breaches:</strong>
                <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                  {stressResult.breaches_after_shock.map((b, i) => (
                    <li key={i}>{b.explanation}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Simulated Order Execution Ticket + 3M Backcast Equity Chart */}
      <div className="grid-2">
        <form className="card" onSubmit={handleTradeSubmit}>
          <div className="card-header">
            <h2 className="card-title">Simulated Order Execution (Paper Only)</h2>
            <span className="badge badge-info">No Live Brokerage</span>
          </div>
          <div className="grid-2">
            <div>
              <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
                Order Side
              </label>
              <select
                className="select"
                style={{ width: '100%' }}
                value={txAction}
                onChange={(e) => setTxAction(e.target.value as 'BUY' | 'SELL')}
              >
                <option value="BUY">BUY (Paper Long)</option>
                <option value="SELL">SELL (Reduce / Exit)</option>
              </select>
            </div>
            <div>
              <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
                Ticker
              </label>
              <input
                type="text"
                className="input mono"
                style={{ width: '100%' }}
                list="portfolio-ticker-options"
                value={txTicker}
                onChange={(e) => {
                  const next = e.target.value.toUpperCase();
                  setTxTicker(next);
                  const held = evaluation?.holdings.find((h) => h.ticker === next);
                  if (held?.market_price) setTxPrice(String(held.market_price));
                }}
                required
              />
            </div>
            <div>
              <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
                Quantity
              </label>
              <input
                type="number"
                className="input mono"
                style={{ width: '100%' }}
                value={txQty}
                onChange={(e) => setTxQty(e.target.value)}
                min={0.01}
                step="any"
                required
              />
            </div>
            <div>
              <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
                Simulated Fill Price (INR)
              </label>
              <input
                type="number"
                className="input mono"
                style={{ width: '100%' }}
                value={txPrice}
                onChange={(e) => setTxPrice(e.target.value)}
                min={0.01}
                step="any"
                required
              />
            </div>
          </div>
          <div style={{ marginTop: 10 }}>
            <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
              Rationale / Note
            </label>
            <input
              type="text"
              className="input"
              style={{ width: '100%' }}
              value={txNote}
              onChange={(e) => setTxNote(e.target.value)}
              maxLength={240}
            />
          </div>
          <div style={{ marginTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="muted" style={{ fontSize: 12 }}>
              Notional: {formatInr((Number(txQty) || 0) * (Number(txPrice) || 0))}
            </span>
            <button type="submit" className="btn btn-primary btn-sm" disabled={txSubmitting || saving}>
              {txSubmitting ? 'Recording...' : `Record Simulated ${txAction}`}
            </button>
          </div>
        </form>

        <div className="card">
          <div className="card-header">
            <h2 className="card-title">3M Constant-Share Historical Equity Curve</h2>
            <span className="badge badge-neutral">Backcast Simulation</span>
          </div>
          {!evaluation || evaluation.performance_series.length < 2 ? (
            <p className="muted" style={{ fontSize: 13 }}>
              {evaluation?.drawdown_basis_note ??
                'Overlapping 3-month daily price bars are unavailable across current holdings.'}
            </p>
          ) : (
            (() => {
              const pts = evaluation.performance_series;
              const minEq = Math.min(...pts.map((p) => p.equity));
              const maxEq = Math.max(...pts.map((p) => p.equity));
              const span = Math.max(1, maxEq - minEq);
              const W = 520;
              const H = 150;
              const pathD = pts
                .map((pt, idx) => {
                  const x = 8 + (idx / (pts.length - 1)) * (W - 16);
                  const y = H - 14 - ((pt.equity - minEq) / span) * (H - 28);
                  return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                })
                .join(' ');
              const latest = pts[pts.length - 1];
              const returnPct =
                evaluation.starting_capital > 0
                  ? ((latest.equity - evaluation.starting_capital) / evaluation.starting_capital) * 100
                  : 0;
              return (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 6 }}>
                    <span className="muted">
                      {pts[0].date} → {latest.date} ({pts.length} sessions)
                    </span>
                    <span
                      className="mono"
                      style={{
                        fontWeight: 700,
                        color: returnPct >= 0 ? 'var(--positive)' : 'var(--negative)',
                      }}
                    >
                      {returnPct >= 0 ? '+' : ''}
                      {returnPct.toFixed(2)}% vs starting capital
                    </span>
                  </div>
                  <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 150, display: 'block' }}>
                    <path d={pathD} fill="none" stroke="var(--accent-cyan)" strokeWidth="2.2" />
                  </svg>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }} className="muted mono">
                    <span>Low: {formatInr(minEq)}</span>
                    <span>High: {formatInr(maxEq)}</span>
                    <span>End: {formatInr(latest.equity)}</span>
                  </div>
                </div>
              );
            })()
          )}
        </div>
      </div>

      {/* Persisted Paper Transaction Log */}
      <div className="card">
        <div className="card-header">
          <h2 className="card-title">
            Simulated Transaction Ledger ({evaluation?.transactions?.length ?? 0})
          </h2>
          <span className="muted" style={{ fontSize: 12 }}>
            Hypothetical paper fills only
          </span>
        </div>
        {!evaluation || evaluation.transactions.length === 0 ? (
          <p className="muted" style={{ fontSize: 13, margin: 0 }}>
            No paper transactions recorded yet. Submit a simulated BUY or SELL order above to create an audit trail.
          </p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Action</th>
                  <th>Ticker</th>
                  <th className="num">Qty</th>
                  <th className="num">Fill Price</th>
                  <th className="num">Notional</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {evaluation.transactions.map((tx) => (
                  <tr key={tx.tx_id}>
                    <td className="muted" style={{ fontSize: 11 }}>{formatTimestamp(tx.created_at)}</td>
                    <td>
                      <span className={`badge ${tx.side === 'BUY' ? 'badge-positive' : 'badge-warning'}`}>
                        {tx.side}
                      </span>
                    </td>
                    <td className="mono">{tx.ticker}</td>
                    <td className="num mono">{tx.quantity}</td>
                    <td className="num mono">{formatInr(tx.price)}</td>
                    <td className="num mono">{formatInr(tx.total_amount)}</td>
                    <td className="muted" style={{ fontSize: 12 }}>{tx.note || '—'}</td>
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
