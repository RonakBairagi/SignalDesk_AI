import type {
  Company,
  CompanyResearchBundle,
  ExecutionMode,
  MarketShockEvent,
  PortfolioEvaluation,
  PortfolioHoldingInput,
  ProviderStatusItem,
  ResearchRun,
  RiskLimit,
  ShockScenarioTemplate,
  StressTestResult,
  SystemStatus,
} from './types';

const API_BASE = (import.meta.env.VITE_API_URL ?? '').trim().replace(/\/$/, '');

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const targetUrl = url.startsWith('http') ? url : `${API_BASE}${url}`;
  const res = await fetch(targetUrl, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  const contentType = res.headers.get('content-type')?.toLowerCase() ?? '';

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    if (contentType.includes('application/json')) {
      try {
        const data = (await res.json()) as { detail?: string };
        if (data?.detail) {
          message = data.detail;
        }
      } catch {
        // ignore malformed error json
      }
    }
    throw new Error(message);
  }

  if (!contentType.includes('application/json')) {
    throw new Error(
      `API endpoint (${targetUrl}) returned '${contentType || 'unknown'}' instead of JSON. ` +
        'Ensure the /api/* rewrite routes to the FastAPI backend service (or set VITE_API_URL if hosted separately).'
    );
  }

  return (await res.json()) as T;
}

export const api = {
  getHealth: () => requestJson<SystemStatus>('/api/health'),
  getProviderStatuses: () => requestJson<ProviderStatusItem[]>('/api/providers/status'),
  verifyProviders: () =>
    requestJson<ProviderStatusItem[]>('/api/providers/verify', { method: 'POST' }),
  listCompanies: (q = '') =>
    requestJson<Company[]>(`/api/companies${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  getMarketData: (ticker: string, period: '1mo' | '3mo' | '6mo' | '1y' = '6mo') =>
    requestJson<CompanyResearchBundle>(
      `/api/companies/${encodeURIComponent(ticker)}/market-data?period=${period}`
    ),
  startResearchRun: (payload: {
    ticker: string;
    research_question: string;
    execution_mode: ExecutionMode;
    use_demo_mode: boolean;
    period: '1mo' | '3mo' | '6mo' | '1y';
  }) =>
    requestJson<ResearchRun>('/api/research/runs', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  evaluateForecast: (runId: string) =>
    requestJson<ResearchRun>(`/api/research/runs/${encodeURIComponent(runId)}/evaluate-forecast`, {
      method: 'POST',
    }),
  listResearchRuns: (ticker?: string) =>
    requestJson<ResearchRun[]>(
      `/api/research/runs${ticker ? `?ticker=${encodeURIComponent(ticker)}` : ''}`
    ),
  listShockScenarios: () => requestJson<ShockScenarioTemplate[]>('/api/shock/scenarios'),
  submitMarketShock: (payload: {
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
  }) =>
    requestJson<MarketShockEvent>('/api/shock/submit', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listShockEvents: (ticker?: string) =>
    requestJson<MarketShockEvent[]>(
      `/api/shock/events${ticker ? `?ticker=${encodeURIComponent(ticker)}` : ''}`
    ),
  getPortfolio: () => requestJson<PortfolioEvaluation>('/api/portfolio'),
  updatePortfolio: (payload: {
    name: string;
    starting_capital: number;
    holdings: PortfolioHoldingInput[];
    risk_limits: RiskLimit;
  }) =>
    requestJson<PortfolioEvaluation>('/api/portfolio', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  submitTransaction: (payload: {
    ticker: string;
    side: 'BUY' | 'SELL';
    quantity: number;
    price: number;
    sector?: string;
    note?: string;
  }) =>
    requestJson<PortfolioEvaluation>('/api/portfolio/transactions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  runStressTest: (payload: {
    scenario_name: string;
    broad_market_shock_pct: number;
    target_sector?: string | null;
    sector_extra_shock_pct: number;
  }) =>
    requestJson<StressTestResult>('/api/portfolio/stress-test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

export function formatInr(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return 'Unavailable';
  }
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatTimestamp(iso?: string | null): string {
  if (!iso) return 'Unavailable';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}
