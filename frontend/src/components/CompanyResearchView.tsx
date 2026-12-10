import { ExternalLink, RefreshCw } from 'lucide-react';
import { formatTimestamp } from '../api';
import type { Company, CompanyResearchBundle } from '../types';
import { PriceChart } from './PriceChart';
import { FreshnessBadge } from './StatusBadges';

interface CompanyResearchViewProps {
  ticker: string;
  companies: Company[];
  period: '1mo' | '3mo' | '6mo' | '1y';
  bundle: CompanyResearchBundle | null;
  loading: boolean;
  error: string | null;
  onSelectTicker: (ticker: string) => void;
  onChangePeriod: (period: '1mo' | '3mo' | '6mo' | '1y') => void;
  onRefresh: () => void;
}

const POSITIVE_KEYWORDS = ['growth', 'profit', 'beat', 'surge', 'upgrade', 'strong', 'dividend', 'record', 'expansion', 'win'];
const NEGATIVE_KEYWORDS = ['loss', 'decline', 'drop', 'investigation', 'penalty', 'fraud', 'risk', 'slump', 'cut', 'downgrade'];

function computeHeadlineSentiment(bundle: CompanyResearchBundle | null) {
  if (!bundle) return { positive: 0, negative: 0, neutral: 0, label: 'Unavailable' };
  const newsItems = bundle.sources.filter((s) => s.source_type === 'news');
  if (newsItems.length === 0) return { positive: 0, negative: 0, neutral: 0, label: 'No News Retrieved' };
  let positive = 0;
  let negative = 0;
  let neutral = 0;
  for (const item of newsItems) {
    const text = `${item.title} ${item.excerpt ?? ''}`.toLowerCase();
    const posHits = POSITIVE_KEYWORDS.filter((k) => text.includes(k)).length;
    const negHits = NEGATIVE_KEYWORDS.filter((k) => text.includes(k)).length;
    if (posHits > negHits) positive += 1;
    else if (negHits > posHits) negative += 1;
    else neutral += 1;
  }
  const label =
    positive > negative ? 'Net Positive Skew' : negative > positive ? 'Net Cautious Skew' : 'Balanced / Mixed';
  return { positive, negative, neutral, label };
}

export function CompanyResearchView({
  ticker,
  companies,
  period,
  bundle,
  loading,
  error,
  onSelectTicker,
  onChangePeriod,
  onRefresh,
}: CompanyResearchViewProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="card">
        <div className="card-header">
          <div>
            <h1 className="section-title">Company Research & Market Data</h1>
            <p className="muted" style={{ margin: '4px 0 0', fontSize: 12 }}>
              {bundle?.source_limitation_note ??
                'Normalized market metrics, historical daily closes, and linked news items with strict freshness attribution.'}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {(['1mo', '3mo', '6mo', '1y'] as const).map((p) => (
              <button
                key={p}
                type="button"
                className={`btn btn-sm ${period === p ? 'btn-primary' : ''}`}
                onClick={() => onChangePeriod(p)}
              >
                {p.toUpperCase()}
              </button>
            ))}
            <button type="button" className="btn btn-sm" onClick={onRefresh} disabled={loading}>
              <RefreshCw size={13} /> Refresh
            </button>
          </div>
        </div>

        {error && (
          <div className="banner banner-error" style={{ marginBottom: 14 }}>
            {error}
          </div>
        )}

        {loading && !bundle ? (
          <p className="muted">Fetching normalized market data for {ticker}...</p>
        ) : bundle ? (
          <PriceChart
            ticker={bundle.company.ticker}
            bars={bundle.price_history}
            freshness={bundle.freshness_status}
            sourceAttribution={bundle.source_attribution}
          />
        ) : null}
      </div>

      {/* Company Selector Directory + Profile */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Supported Indian Equities ({companies.length})</h2>
          </div>
          <div className="table-wrap" style={{ maxHeight: 340, overflowY: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>Ticker</th>
                  <th>Company</th>
                  <th>Sector</th>
                </tr>
              </thead>
              <tbody>
                {companies.map((c) => (
                  <tr
                    key={c.ticker}
                    style={{
                      cursor: 'pointer',
                      background:
                        c.ticker === ticker ? 'var(--accent-soft)' : undefined,
                    }}
                    onClick={() => onSelectTicker(c.ticker)}
                  >
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {c.ticker}
                    </td>
                    <td>{c.name}</td>
                    <td className="muted">{c.sector}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Normalized Financial Metrics</h2>
            {bundle && <FreshnessBadge status={bundle.freshness_status} />}
          </div>
          {bundle?.company.summary && (
            <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 0 }}>
              {bundle.company.summary}
            </p>
          )}
          {!bundle || bundle.metrics.length === 0 ? (
            <div className="card-subtle">
              <p style={{ margin: 0, fontWeight: 600 }}>Metrics Unavailable</p>
              <p className="muted" style={{ margin: '4px 0 0', fontSize: 12 }}>
                Financial snapshot metrics could not be retrieved for {ticker}.
              </p>
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Metric</th>
                    <th className="num">Value</th>
                    <th>Freshness</th>
                    <th>Observation</th>
                  </tr>
                </thead>
                <tbody>
                  {bundle.metrics.map((m) => (
                    <tr key={m.metric}>
                      <td>{m.label}</td>
                      <td className="num mono">
                        {m.value !== null && m.value !== undefined
                          ? `${typeof m.value === 'number' ? m.value.toLocaleString('en-IN') : m.value}${m.unit ? ` ${m.unit}` : ''}`
                          : 'Unavailable'}
                      </td>
                      <td>
                        <FreshnessBadge status={m.freshness_status} />
                      </td>
                      <td className="muted" style={{ fontSize: 11 }}>
                        {formatTimestamp(m.observation_timestamp)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* News & Filing Reference Links */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Retrieved News, Market Sources & Exchange References</h2>
            {bundle && bundle.sources.some((s) => s.source_type === 'news') && (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6, flexWrap: 'wrap' }}>
                {(() => {
                  const s = computeHeadlineSentiment(bundle);
                  return (
                    <>
                      <span className="badge badge-info">Headline Sentiment: {s.label}</span>
                      <span className="muted" style={{ fontSize: 11 }}>
                        (+{s.positive} / -{s.negative} / ={s.neutral} · Deterministic keyword heuristic on retrieved titles/excerpts, not an LLM score)
                      </span>
                    </>
                  );
                })()}
              </div>
            )}
          </div>
          <span className="muted" style={{ fontSize: 12 }}>
            Retrieved at {formatTimestamp(bundle?.retrieved_at)}
          </span>
        </div>

        {!bundle || bundle.sources.length === 0 ? (
          <p className="muted">No source items retrieved.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {bundle.sources.map((src) => (
              <div key={src.source_id} className="card-subtle">
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    gap: 8,
                    alignItems: 'center',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="badge badge-neutral mono">{src.source_id}</span>
                    <strong>{src.title}</strong>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="badge badge-info">{src.retrieval_status}</span>
                    {src.url && src.url_valid && (
                      <a href={src.url} target="_blank" rel="noopener noreferrer" className="btn btn-sm">
                        Source <ExternalLink size={12} />
                      </a>
                    )}
                  </div>
                </div>
                <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                  Publisher: {src.publisher ?? 'Unknown'} · Published: {src.publication_date ?? 'Unknown'}
                </div>
                {src.excerpt && (
                  <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
                    {src.excerpt}
                  </p>
                )}
                {src.limitations.length > 0 && (
                  <div className="muted" style={{ fontSize: 11, marginTop: 6 }}>
                    Limitation: {src.limitations.join(' ')}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
