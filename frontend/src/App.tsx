import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BookOpen,
  Briefcase,
  Building2,
  FileSearch,
  LayoutDashboard,
  Moon,
  Scale,
  ShieldAlert,
  Sun,
} from 'lucide-react';
import { api } from './api';
import { AmbientBackground } from './components/AmbientBackground';
import { CompanyResearchView } from './components/CompanyResearchView';
import { CouncilView } from './components/CouncilView';
import { EvidenceView } from './components/EvidenceView';
import { OverviewView } from './components/OverviewView';
import { PortfolioView } from './components/PortfolioView';
import { ReportView } from './components/ReportView';
import { ShockLabView } from './components/ShockLabView';
import type {
  Company,
  CompanyResearchBundle,
  ExecutionMode,
  MarketShockEvent,
  PortfolioEvaluation,
  PortfolioHoldingInput,
  ResearchRun,
  RiskLimit,
  ShockScenarioTemplate,
  StressTestResult,
  SystemStatus,
} from './types';

type TabKey = 'overview' | 'company' | 'council' | 'evidence' | 'shock' | 'portfolio' | 'report';

const NAV_ITEMS: { key: TabKey; label: string; icon: typeof LayoutDashboard }[] = [
  { key: 'overview', label: 'Research Overview', icon: LayoutDashboard },
  { key: 'company', label: 'Company Research', icon: Building2 },
  { key: 'council', label: 'Agent Council', icon: Scale },
  { key: 'evidence', label: 'Evidence Explorer', icon: FileSearch },
  { key: 'shock', label: 'Trust & Shock Lab', icon: ShieldAlert },
  { key: 'portfolio', label: 'Paper Portfolio', icon: Briefcase },
  { key: 'report', label: 'Beginner Report', icon: BookOpen },
];

export function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  const [status, setStatus] = useState<SystemStatus | null>(null);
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
              <Activity size={18} style={{ color: 'var(--accent-primary)' }} />
              <span>SignalDesk AI</span>
            </div>
            <div className="brand-subtitle">Evidence-First Indian Equity Research</div>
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
            <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>Provider Status</div>
            {status?.providers?.map((p) => (
              <div key={p.provider} style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                <span>{p.provider.toUpperCase()}</span>
                <span className={p.configured ? 'badge badge-positive' : 'badge badge-neutral'}>
                  {p.configured ? 'Ready' : 'Missing'}
                </span>
              </div>
            ))}
            <div>
              <strong>Market Feed:</strong> {status?.market_data_adapter ?? 'yfinance'}
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            >
              {theme === 'light' ? <Moon size={13} /> : <Sun size={13} />}
              {theme === 'light' ? 'Dark Theme' : 'Light Theme'}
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
                <div>
                  <strong>Live AI Configuration Required ({executionMode.replace('_', ' ')}):</strong>{' '}
                  Set server-side API keys in <code className="mono">.env</code> and restart the backend —{' '}
                  <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">
                    Gemini Key
                  </a>{' '}
                  ·{' '}
                  <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener noreferrer">
                    OpenAI Key
                  </a>{' '}
                  ·{' '}
                  <a href="https://platform.claude.com/keys" target="_blank" rel="noopener noreferrer">
                    Claude Key
                  </a>
                  . Live mode never silently falls back to Demo Mode; switch the Mode selector above to{' '}
                  <strong>Demo Mode (Deterministic)</strong> for reproducible offline evaluation.
                </div>
              </div>
            )}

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
                onRunStressTest={handleRunStressTest}
              />
            )}

            {activeTab === 'report' && <ReportView currentRun={currentRun} />}
          </main>
        </div>
      </div>
    </>
  );
}

export default App;
