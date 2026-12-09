import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldCheck, XCircle, Zap } from 'lucide-react';
import { formatTimestamp } from '../api';
import type { ExecutionMode, MarketShockEvent, ShockScenarioTemplate } from '../types';
import { DispositionBadge } from './StatusBadges';

interface ShockLabViewProps {
  ticker: string;
  scenarios: ShockScenarioTemplate[];
  events: MarketShockEvent[];
  submitting: boolean;
  error: string | null;
  executionMode: ExecutionMode;
  onSubmitShock: (payload: {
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
  }) => Promise<MarketShockEvent | null>;
}

export function ShockLabView({
  ticker,
  scenarios,
  events,
  submitting,
  error,
  executionMode,
  onSubmitShock,
}: ShockLabViewProps) {
  const [selectedScenarioId, setSelectedScenarioId] = useState<string | null>(null);
  const [formTicker, setFormTicker] = useState<string>(ticker);
  const [headline, setHeadline] = useState<string>('');
  const [publisher, setPublisher] = useState<string>('');
  const [sourceUrl, setSourceUrl] = useState<string>('');
  const [claimedDate, setClaimedDate] = useState<string>(
    () => new Date().toISOString().slice(0, 16) + 'Z'
  );
  const [content, setContent] = useState<string>('');
  const [isSimulated, setIsSimulated] = useState<boolean>(true);
  const [activeEvent, setActiveEvent] = useState<MarketShockEvent | null>(events[0] ?? null);

  const loadScenario = (sc: ShockScenarioTemplate) => {
    setSelectedScenarioId(sc.scenario_id);
    setFormTicker(sc.default_ticker);
    setHeadline(sc.headline);
    setPublisher(sc.publisher);
    setSourceUrl(sc.source_url ?? '');
    setClaimedDate(sc.claimed_published_at);
    setContent(sc.content);
    setIsSimulated(sc.is_simulated);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await onSubmitShock({
      ticker: formTicker.trim() || ticker,
      scenario_id: selectedScenarioId,
      is_simulated: isSimulated,
      headline: headline.trim(),
      publisher: publisher.trim(),
      source_url: sourceUrl.trim() || null,
      claimed_published_at: claimedDate.trim(),
      content: content.trim(),
      execution_mode: executionMode,
      use_demo_mode: executionMode === 'demo_mode',
    });
    if (res) {
      setActiveEvent(res);
    }
  };

  const displayEvent = activeEvent ?? events[0] ?? null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="card">
        <div className="card-header">
          <div>
            <h1 className="section-title">Trust & Market Shock Lab</h1>
            <p className="muted" style={{ margin: '4px 0 0', fontSize: 12 }}>
              Controlled evaluation environment testing injection resistance, stale-date detection, unverified rumors, conflicting sources, and legitimate macro shocks.
            </p>
          </div>
          <span className="badge badge-warning">All Controlled Scenarios Labeled [SIMULATED]</span>
        </div>

        <div className="grid-3">
          {scenarios.map((sc) => (
            <div
              key={sc.scenario_id}
              className="card-subtle"
              style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 8,
                borderColor:
                  selectedScenarioId === sc.scenario_id
                    ? 'var(--accent-primary)'
                    : 'var(--border-subtle)',
              }}
            >
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                  <span className="badge badge-warning">SIMULATED</span>
                  <span className="mono muted" style={{ fontSize: 11 }}>{sc.default_ticker}</span>
                </div>
                <div style={{ fontWeight: 600, marginTop: 6, fontSize: 13 }}>{sc.title}</div>
                <p className="muted" style={{ fontSize: 12, margin: '4px 0 0' }}>
                  {sc.description}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => loadScenario(sc)}
              >
                Load Into Shock Form
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Submission Form */}
      <form className="card" onSubmit={handleSubmit}>
        <div className="card-header">
          <h2 className="card-title">Submit News Item or Document to Live Pipeline</h2>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
            <input
              type="checkbox"
              checked={isSimulated}
              onChange={(e) => setIsSimulated(e.target.checked)}
            />
            Label as Simulated Test Item
          </label>
        </div>

        <div className="grid-2" style={{ marginBottom: 10 }}>
          <div>
            <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
              Target Ticker
            </label>
            <input
              type="text"
              className="input"
              style={{ width: '100%' }}
              value={formTicker}
              onChange={(e) => setFormTicker(e.target.value.toUpperCase())}
              required
            />
          </div>
          <div>
            <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
              Claimed Publication Date (ISO)
            </label>
            <input
              type="text"
              className="input mono"
              style={{ width: '100%' }}
              value={claimedDate}
              onChange={(e) => setClaimedDate(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
              Headline
            </label>
            <input
              type="text"
              className="input"
              style={{ width: '100%' }}
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              placeholder="Enter headline or load a scenario above..."
              minLength={5}
              required
            />
          </div>
          <div>
            <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
              Publisher & Source URL (optional)
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="text"
                className="input"
                style={{ flex: 1 }}
                value={publisher}
                onChange={(e) => setPublisher(e.target.value)}
                placeholder="Publisher"
                minLength={2}
                required
              />
              <input
                type="url"
                className="input"
                style={{ flex: 1 }}
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://..."
              />
            </div>
          </div>
        </div>

        <div style={{ marginBottom: 12 }}>
          <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
            Document / Article Content (Treated as Untrusted Input)
          </label>
          <textarea
            className="textarea"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Paste article text, rumor, or injection test payload..."
            minLength={10}
            required
          />
        </div>

        {error && (
          <div className="banner banner-error" style={{ marginBottom: 12 }}>
            <AlertTriangle size={16} />
            <div>{error}</div>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <span className="muted" style={{ fontSize: 12 }}>
            Passes through deterministic security gate + Research Council reassessment without restarting.
          </span>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            <Zap size={14} />
            {submitting ? 'Screening & Re-running Council...' : 'Run Market Shock Evaluation'}
          </button>
        </div>
      </form>

      {/* Shock Verification & Diff Result */}
      {displayEvent && (
        <div className="card">
          <div className="card-header">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h2 className="card-title">Shock Audit Result: {displayEvent.event_id}</h2>
                {displayEvent.is_simulated && <span className="badge badge-warning">SIMULATED</span>}
                <DispositionBadge disposition={displayEvent.verification.disposition} />
              </div>
              <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                {displayEvent.ticker} · {displayEvent.headline} · {formatTimestamp(displayEvent.created_at)}
              </div>
            </div>
          </div>

          <div className="banner banner-info" style={{ marginBottom: 14 }}>
            <ShieldCheck size={18} />
            <div>
              <strong>Gate Rationale:</strong> {displayEvent.verification.rationale}
            </div>
          </div>

          <div className="grid-2" style={{ marginBottom: 14 }}>
            <div className="card-subtle">
              <div style={{ fontWeight: 600, marginBottom: 8 }}>Deterministic Verification Steps</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {displayEvent.verification.steps.map((st, idx) => (
                  <div key={idx} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12 }}>
                    {st.passed ? (
                      <CheckCircle2 size={15} style={{ color: 'var(--positive)', flexShrink: 0, marginTop: 2 }} />
                    ) : (
                      <XCircle size={15} style={{ color: 'var(--negative)', flexShrink: 0, marginTop: 2 }} />
                    )}
                    <div>
                      <strong>{st.step}:</strong> {st.detail}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="card-subtle">
              <div style={{ fontWeight: 600, marginBottom: 8 }}>What Changed and Why</div>
              <p style={{ margin: 0, fontSize: 13 }}>{displayEvent.what_changed_and_why}</p>
              {displayEvent.changed_claims_summary?.length > 0 && (
                <div style={{ marginTop: 8 }}>
                  <div style={{ fontSize: 12, fontWeight: 600 }}>Changed / Added Claims:</div>
                  <ul style={{ margin: '4px 0 0', paddingLeft: 18, fontSize: 12 }}>
                    {displayEvent.changed_claims_summary.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                </div>
              )}
              {displayEvent.verification.evidence_supporting_decision.length > 0 && (
                <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 12 }} className="muted">
                  {displayEvent.verification.evidence_supporting_decision.map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="grid-2">
            <div className="card-subtle">
              <div className="metric-label">
                Previous Conclusion ({displayEvent.previous_run_id ?? 'None'})
              </div>
              <p style={{ margin: '6px 0 0', fontSize: 13 }}>
                {displayEvent.previous_conclusion ?? 'No prior run on record.'}
              </p>
            </div>
            <div className="card-subtle">
              <div className="metric-label">
                Updated Conclusion ({displayEvent.updated_run_id})
              </div>
              <p style={{ margin: '6px 0 0', fontSize: 13 }}>{displayEvent.updated_conclusion}</p>
            </div>
          </div>
        </div>
      )}

      {/* Event History */}
      {events.length > 0 && (
        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 10 }}>Recorded Market Shock History</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Ticker</th>
                  <th>Headline</th>
                  <th>Disposition</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {events.map((ev) => (
                  <tr
                    key={ev.event_id}
                    style={{ cursor: 'pointer' }}
                    onClick={() => setActiveEvent(ev)}
                  >
                    <td className="mono">{ev.event_id}</td>
                    <td className="mono">{ev.ticker}</td>
                    <td>{ev.headline}</td>
                    <td>
                      <DispositionBadge disposition={ev.verification.disposition} />
                    </td>
                    <td className="muted" style={{ fontSize: 12 }}>
                      {formatTimestamp(ev.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
