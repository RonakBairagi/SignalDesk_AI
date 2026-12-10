import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BookOpen,
  Briefcase,
  Building2,
  FileSearch,
  History,
  LayoutDashboard,
  Moon,
  Scale,
  Server,
  ShieldAlert,
  Sun,
  TrendingUp,
} from 'lucide-react';
import { api, formatTimestamp } from './api';
import { AmbientBackground } from './components/AmbientBackground';
import { CompanyResearchView } from './components/CompanyResearchView';
import { CouncilView } from './components/CouncilView';
import { EvidenceView } from './components/EvidenceView';
import { ForecastView } from './components/ForecastView';
import { OverviewView } from './components/OverviewView';
import { PortfolioView } from './components/PortfolioView';
import { ProviderSettingsModal } from './components/ProviderSettingsModal';
import { ReportView } from './components/ReportView';
import { ShockLabView } from './components/ShockLabView';
import { ModeBadge, ProviderStateBadge } from './components/StatusBadges';
import type {
  Company,
  CompanyResearchBundle,
  ExecutionMode,
  MarketShockEvent,
  PortfolioEvaluation,
  PortfolioHoldingInput,
  PortfolioTransactionInput,
  ResearchRun,
  RiskLimit,
  ShockScenarioTemplate,
  StressTestResult,
  SystemStatus,
} from './types';

type TabKey =
  | 'overview'
  | 'company'
  | 'council'
  | 'forecast'
  | 'evidence'
  | 'shock'
  | 'portfolio'
  | 'report'
  | 'history';

const NAV_ITEMS: { key: TabKey; label: string; icon: typeof LayoutDashboard }[] = [
  { key: 'overview', label: 'Research Overview', icon: LayoutDashboard },
  { key: 'company', label: 'Company Research', icon: Building2 },
  { key: 'council', label: 'Agent Council', icon: Scale },
  { key: 'forecast', label: 'Forecasting', icon: TrendingUp },
  { key: 'evidence', label: 'Evidence Explorer', icon: FileSearch },
  { key: 'shock', label: 'Trust & Shock Lab', icon: ShieldAlert },
  { key: 'portfolio', label: 'Paper Portfolio', icon: Briefcase },
  { key: 'report', label: 'Beginner Report', icon: BookOpen },
  { key: 'history', label: 'Research History', icon: History },
];

export function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [theme, setTheme] = useState<'navy' | 'light'>('navy');

  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [providerModalOpen, setProviderModalOpen] = useState<boolean>(false);
  const [verifyingProviders, setVerifyingProviders] = useState<boolean>(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const [companies, setCompanies] = useState<Company[]>([]);
  const [selectedTicker, setSelectedTicker] = useState<string>('TCS.NS');
  const [customTickerInput, setCustomTickerInput] = useState<string>('');
  const [companyFilter, setCompanyFilter] = useState<string>('');
  const [period, setPeriod] = useState<'1mo' | '3mo' | '6mo' | '1y'>('6mo');
  const [executionMode, setExecutionMode] = useState<ExecutionMode>('demo_mode');

  // Market data state
  const [bundle, setBundle] = useState<CompanyResearchBundle | null>(null);
  const [bundleLoading, setBundleLoading] = useState<boolean>(false);
  const [bundleError, setBundleError] = useState<string | null>(null);

  // Research runs state
  const [recentRuns, setRecentRuns] = useState<ResearchRun[]>([]);
  const [currentRun, setCurrentRun] = useState<ResearchRun | null>(null);
  const [researchLoading, setResearchLoading] = useState<boolean>(false);
  const [researchError, setResearchError] = useState<string | null>(null);
  const [highlightedSourceId, setHighlightedSourceId] = useState<string | null>(null);

  // Market shock state
  const [scenarios, setScenarios] = useState<ShockScenarioTemplate[]>([]);
  const [shockEvents, setShockEvents] = useState<MarketShockEvent[]>([]);
  const [shockSubmitting, setShockSubmitting] = useState<boolean>(false);
  const [shockError, setShockError] = useState<string | null>(null);

  // Portfolio state
  const [portfolioEval, setPortfolioEval] = useState<PortfolioEvaluation | null>(null);
  const [portfolioLoading, setPortfolioLoading] = useState<boolean>(false);
  const [portfolioSaving, setPortfolioSaving] = useState<boolean>(false);
  const [portfolioError, setPortfolioError] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Pause CSS ambient animations automatically when browser tab is hidden
  useEffect(() => {
    const syncVisibility = () => {
      document.documentElement.classList.toggle('animations-paused', document.hidden);
    };
    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
    return () => document.removeEventListener('visibilitychange', syncVisibility);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const [healthData, companyList, scenarioList, runs, events] = await Promise.all([
          api.getHealth(),
          api.listCompanies(),
          api.listShockScenarios(),
          api.listResearchRuns(),
          api.listShockEvents(),
        ]);
        setStatus(healthData);
        if (healthData.full_live_ready) {
          setExecutionMode('full_live');
        } else if (healthData.partial_live_ready) {
          setExecutionMode('partial_live');
        } else {
          setExecutionMode('demo_mode');
        }
        setCompanies(companyList);
        setScenarios(scenarioList);
        setRecentRuns(runs);
        if (runs.length > 0) {
          setCurrentRun(runs[0]);
        }
        setShockEvents(events);
      } catch (err) {
        setBundleError(err instanceof Error ? err.message : 'Failed to reach SignalDesk backend.');
      }
    })();
  }, []);

  const loadMarketData = useCallback(async (ticker: string, win: '1mo' | '3mo' | '6mo' | '1y') => {
    setBundleLoading(true);
    setBundleError(null);
    try {
      const data = await api.getMarketData(ticker, win);
      setBundle(data);
    } catch (err) {
      setBundleError(err instanceof Error ? err.message : 'Market data lookup failed.');
    } finally {
      setBundleLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .getMarketData(selectedTicker, period)
      .then((data) => {
        if (!cancelled) {
          setBundle(data);
          setBundleError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setBundleError(err instanceof Error ? err.message : 'Market data lookup failed.');
        }
      })
      .finally(() => {
        if (!cancelled) setBundleLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedTicker, period]);

  useEffect(() => {
    let cancelled = false;
    api
      .getPortfolio()
      .then((data) => {
        if (!cancelled) {
          setPortfolioEval(data);
          setPortfolioError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setPortfolioError(err instanceof Error ? err.message : 'Failed to load paper portfolio.');
        }
      })
      .finally(() => {
        if (!cancelled) setPortfolioLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const filteredCompanies = useMemo(() => {
    const q = companyFilter.trim().toLowerCase();
    if (!q) return companies;
    return companies.filter(
      (c) =>
        c.ticker.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.sector.toLowerCase().includes(q)
    );
  }, [companies, companyFilter]);

  const handleVerifyProviders = async () => {
    setVerifyingProviders(true);
    setVerifyError(null);
    try {
      const verifiedItems = await api.verifyProviders();
      setStatus((prev) => (prev ? { ...prev, providers: verifiedItems } : prev));
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Failed to verify provider connections.');
    } finally {
      setVerifyingProviders(false);
    }
  };

  const handleSelectTicker = (nextTicker: string) => {
    const cleaned = nextTicker.trim().toUpperCase();
    if (!cleaned) return;
    setSelectedTicker(cleaned);
    setResearchError(null);
    const matchingRun = recentRuns.find((r) => r.ticker === cleaned);
    if (matchingRun) {
      setCurrentRun(matchingRun);
    }
  };

  const handleStartResearch = async (question: string) => {
    setResearchLoading(true);
    setResearchError(null);
    try {
      const run = await api.startResearchRun({
        ticker: selectedTicker,
        research_question: question,
        execution_mode: executionMode,
        use_demo_mode: executionMode === 'demo_mode',
        period,
      });
      setCurrentRun(run);
      setRecentRuns((prev) => [run, ...prev.filter((r) => r.run_id !== run.run_id)]);
    } catch (err) {
      setResearchError(err instanceof Error ? err.message : 'Research execution failed.');
    } finally {
      setResearchLoading(false);
    }
  };

  const handleEvaluateForecast = async (runId: string) => {
    const updated = await api.evaluateForecast(runId);
    setCurrentRun(updated);
    setRecentRuns((prev) => prev.map((r) => (r.run_id === updated.run_id ? updated : r)));
  };

  const handleSubmitShock = async (payload: {
    ticker: string;
    scenario_id?: string | null;
    is_simulated: boolean;
    headline: string;
    publisher: string;
    source_url?: string | null;
    claimed_published_at: string;
    content: string;
    execution_mode: ExecutionMode;
    use_demo_mode: boolean;
  }): Promise<MarketShockEvent | null> => {
    setShockSubmitting(true);
    setShockError(null);
    try {
      const event = await api.submitMarketShock(payload);
      setShockEvents((prev) => [event, ...prev]);
      const updatedRuns = await api.listResearchRuns();
      setRecentRuns(updatedRuns);
      const updatedRun = updatedRuns.find((r) => r.run_id === event.updated_run_id) ?? null;
      if (updatedRun) {
        setCurrentRun(updatedRun);
        setSelectedTicker(updatedRun.ticker);
      }
      return event;
    } catch (err) {
      setShockError(err instanceof Error ? err.message : 'Market shock evaluation failed.');
      return null;
    } finally {
      setShockSubmitting(false);
    }
  };

  const handleSavePortfolio = async (payload: {
    name: string;
    starting_capital: number;
    holdings: PortfolioHoldingInput[];
    risk_limits: RiskLimit;
  }) => {
    setPortfolioSaving(true);
    setPortfolioError(null);
    try {
      const next = await api.updatePortfolio(payload);
      setPortfolioEval(next);
    } catch (err) {
      setPortfolioError(err instanceof Error ? err.message : 'Failed to save portfolio.');
    } finally {
      setPortfolioSaving(false);
    }
  };

  const handleSubmitTransaction = async (payload: PortfolioTransactionInput) => {
    setPortfolioSaving(true);
    setPortfolioError(null);
    try {
      const next = await api.submitTransaction(payload);
      setPortfolioEval(next);
    } catch (err) {
      setPortfolioError(err instanceof Error ? err.message : 'Failed to record simulated transaction.');
    } finally {
      setPortfolioSaving(false);
    }
  };

  const handleRunStressTest = async (payload: {
    scenario_name: string;
    broad_market_shock_pct: number;
    target_sector?: string | null;
    sector_extra_shock_pct: number;
  }): Promise<StressTestResult | null> => {
    setPortfolioError(null);
    try {
      return await api.runStressTest(payload);
    } catch (err) {
      setPortfolioError(err instanceof Error ? err.message : 'Stress test simulation failed.');
      return null;
    }
  };

  const liveMisconfigured =
    (executionMode === 'full_live' && !status?.full_live_ready) ||
    (executionMode === 'partial_live' && !status?.partial_live_ready);

  return (
    <>
      <AmbientBackground />
      <div className="app-shell">
        <aside className="sidebar" aria-label="Primary navigation">
          <div className="brand-block">
            <div className="brand-title">
              <Activity size={18} style={{ color: 'var(--accent-cyan)' }} />
              <span>SignalDesk AI</span>
            </div>
            <div className="brand-subtitle">Evidence-First Financial Intelligence</div>
          </div>

          <nav className="nav-list">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  className={`nav-item ${activeTab === item.key ? 'active' : ''}`}
                  onClick={() => setActiveTab(item.key)}
                >
                  <Icon size={16} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="sidebar-footer">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>Providers</span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setProviderModalOpen(true)}
                title="Inspect and verify live AI provider connections"
              >
                <Server size={12} /> Diagnostics
              </button>
            </div>
            {status?.providers?.map((p) => (
              <div
                key={p.provider}
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}
              >
                <span>{p.provider.toUpperCase()}</span>
                <ProviderStateBadge status={p.status} />
              </div>
            ))}
            <div>
              <strong>Market Feed:</strong> {status?.market_data_adapter ?? 'yfinance'}
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setTheme((t) => (t === 'navy' ? 'light' : 'navy'))}
            >
              {theme === 'navy' ? <Sun size={13} /> : <Moon size={13} />}
              {theme === 'navy' ? 'Light Surface' : 'Midnight Navy'}
            </button>
          </div>
        </aside>

        <div className="main-area">
          <header className="topbar">
            <div className="topbar-controls">
              <select
                className="select mobile-nav-select"
                value={activeTab}
                onChange={(e) => setActiveTab(e.target.value as TabKey)}
                aria-label="Mobile section navigation"
              >
                {NAV_ITEMS.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ))}
              </select>

              <input
                type="text"
                className="input"
                style={{ width: 150 }}
                placeholder="Filter companies..."
                value={companyFilter}
                onChange={(e) => setCompanyFilter(e.target.value)}
                aria-label="Filter company list"
              />

              <select
                className="select"
                value={companies.some((c) => c.ticker === selectedTicker) ? selectedTicker : ''}
                onChange={(e) => {
                  if (e.target.value) handleSelectTicker(e.target.value);
                }}
                aria-label="Select supported company"
              >
                {!companies.some((c) => c.ticker === selectedTicker) && (
                  <option value="">Custom: {selectedTicker}</option>
                )}
                {filteredCompanies.map((c) => (
                  <option key={c.ticker} value={c.ticker}>
                    {c.ticker} — {c.name}
                  </option>
                ))}
              </select>

              <form
                style={{ display: 'flex', gap: 6 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (customTickerInput.trim()) {
                    handleSelectTicker(customTickerInput);
                    setCustomTickerInput('');
                  }
                }}
              >
                <input
                  type="text"
                  className="input mono"
                  style={{ width: 120 }}
                  placeholder="e.g. ITC.NS"
                  value={customTickerInput}
                  onChange={(e) => setCustomTickerInput(e.target.value.toUpperCase())}
                  aria-label="Custom NSE or BSE ticker"
                />
                <button type="submit" className="btn btn-sm">
                  Load
                </button>
              </form>
            </div>

            <div className="topbar-controls">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setProviderModalOpen(true)}
              >
                <Server size={13} /> Providers
              </button>
              <label htmlFor="execution-mode-select" className="muted" style={{ fontSize: 12 }}>
                Mode:
              </label>
              <select
                id="execution-mode-select"
                className="select"
                value={executionMode}
                onChange={(e) => setExecutionMode(e.target.value as ExecutionMode)}
              >
                <option value="full_live">Full Live (Gemini + OpenAI + Claude)</option>
                <option value="partial_live">Partial Live (Configured Providers)</option>
                <option value="demo_mode">Demo Mode (Deterministic)</option>
              </select>
            </div>
          </header>

          <main className="content-wrap">
            {liveMisconfigured && (
              <div className="banner banner-warning">
                <div style={{ flex: 1 }}>
                  <strong>Live AI Configuration Required ({executionMode.replace('_', ' ')}):</strong>{' '}
                  Set server-side keys (<code className="mono">GEMINI_API_KEY</code>,{' '}
                  <code className="mono">OPENAI_API_KEY</code>,{' '}
                  <code className="mono">ANTHROPIC_API_KEY</code>) in Vercel Project Settings → Environment
                  Variables and redeploy — or switch to <strong>Demo Mode (Deterministic)</strong>.
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setProviderModalOpen(true)}
                >
                  Open Diagnostics
                </button>
              </div>
            )}

            <div key={activeTab} className="view-enter">
              {activeTab === 'overview' && (
                <OverviewView
                  ticker={selectedTicker}
                  bundle={bundle}
                  bundleLoading={bundleLoading}
                  bundleError={bundleError}
                  currentRun={currentRun}
                  recentRuns={recentRuns}
                  researchLoading={researchLoading}
                  researchError={researchError}
                  status={status}
                  executionMode={executionMode}
                  onStartResearch={handleStartResearch}
                  onSelectRun={(r) => {
                    setCurrentRun(r);
                    setSelectedTicker(r.ticker);
                  }}
                  onNavigate={(tab) => setActiveTab(tab)}
                  onRetryMarketData={() => loadMarketData(selectedTicker, period)}
                  onOpenProviderSettings={() => setProviderModalOpen(true)}
                />
              )}

              {activeTab === 'company' && (
                <CompanyResearchView
                  ticker={selectedTicker}
                  companies={filteredCompanies}
                  period={period}
                  bundle={bundle}
                  loading={bundleLoading}
                  error={bundleError}
                  onSelectTicker={handleSelectTicker}
                  onChangePeriod={setPeriod}
                  onRefresh={() => loadMarketData(selectedTicker, period)}
                />
              )}

              {activeTab === 'council' && (
                <CouncilView
                  currentRun={currentRun}
                  recentRuns={recentRuns}
                  onSelectRun={(r) => setCurrentRun(r)}
                  onJumpToSource={(sid) => {
                    setHighlightedSourceId(sid);
                    setActiveTab('evidence');
                  }}
                  onEvaluateForecast={handleEvaluateForecast}
                />
              )}

              {activeTab === 'forecast' && (
                <ForecastView
                  currentRun={currentRun}
                  recentRuns={recentRuns}
                  onSelectRun={(r) => {
                    setCurrentRun(r);
                    setSelectedTicker(r.ticker);
                  }}
                  onEvaluateForecast={handleEvaluateForecast}
                />
              )}

              {activeTab === 'evidence' && (
                <EvidenceView currentRun={currentRun} highlightedSourceId={highlightedSourceId} />
              )}

              {activeTab === 'shock' && (
                <ShockLabView
                  ticker={selectedTicker}
                  scenarios={scenarios}
                  events={shockEvents}
                  submitting={shockSubmitting}
                  error={shockError}
                  executionMode={executionMode}
                  onSubmitShock={handleSubmitShock}
                />
              )}

              {activeTab === 'portfolio' && (
                <PortfolioView
                  key={portfolioEval?.updated_at ?? 'init'}
                  companies={companies}
                  evaluation={portfolioEval}
                  loading={portfolioLoading}
                  saving={portfolioSaving}
                  error={portfolioError}
                  onSavePortfolio={handleSavePortfolio}
                  onSubmitTransaction={handleSubmitTransaction}
                  onRunStressTest={handleRunStressTest}
                />
              )}

              {activeTab === 'report' && <ReportView currentRun={currentRun} />}

              {activeTab === 'history' && (
                <div className="card">
                  <div className="card-header">
                    <div>
                      <h1 className="section-title">Stored Research History ({recentRuns.length})</h1>
                      <p className="muted" style={{ margin: '4px 0 0', fontSize: 12 }}>
                        Compare prior multi-agent runs, execution modes, verification outcomes, and directional forecasts.
                      </p>
                    </div>
                  </div>
                  {recentRuns.length === 0 ? (
                    <p className="muted" style={{ fontSize: 13 }}>
                      No stored runs yet. Start an analysis from Research Overview to record your first run.
                    </p>
                  ) : (
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Run ID</th>
                            <th>Ticker</th>
                            <th>Mode</th>
                            <th>Consensus</th>
                            <th>Forecast</th>
                            <th className="num">Verified Claims</th>
                            <th>Timestamp</th>
                            <th>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {recentRuns.map((run) => (
                            <tr
                              key={run.run_id}
                              style={{
                                background:
                                  run.run_id === currentRun?.run_id ? 'var(--accent-soft)' : undefined,
                              }}
                            >
                              <td className="mono">{run.run_id}</td>
                              <td className="mono" style={{ fontWeight: 600 }}>
                                {run.ticker}
                              </td>
                              <td>
                                <ModeBadge
                                  mode={run.mode}
                                  isDemo={run.is_demo_mode}
                                  isPartial={run.is_partial}
                                />
                              </td>
                              <td style={{ textTransform: 'capitalize' }}>
                                {(
                                  run.council.find((a) => a.role === 'judge')?.stance ??
                                  'unavailable'
                                ).replace(/_/g, ' ')}
                              </td>
                              <td style={{ textTransform: 'capitalize' }}>
                                {run.forecast.directional_view.replace(/_/g, ' ')} (
                                {run.forecast.horizon_days}d)
                              </td>
                              <td className="num mono">
                                {run.verification_summary.verified_supporting}/
                                {run.verification_summary.total_claims}
                              </td>
                              <td className="muted" style={{ fontSize: 11 }}>
                                {formatTimestamp(run.created_at)}
                              </td>
                              <td>
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() => {
                                    setCurrentRun(run);
                                    setSelectedTicker(run.ticker);
                                    setActiveTab('council');
                                  }}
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
              )}
            </div>
          </main>
        </div>
      </div>

      <ProviderSettingsModal
        open={providerModalOpen}
        providers={status?.providers ?? []}
        verifying={verifyingProviders}
        verifyError={verifyError}
        onVerify={handleVerifyProviders}
        onClose={() => setProviderModalOpen(false)}
      />
    </>
  );
}

export default App;
