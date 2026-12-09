import { useMemo, useState } from 'react';
import { ExternalLink, Search } from 'lucide-react';
import { formatTimestamp } from '../api';
import type { EvidenceSource, ResearchClaim, ResearchRun } from '../types';
import { VerificationBadge } from './StatusBadges';

interface EvidenceViewProps {
  currentRun: ResearchRun | null;
  highlightedSourceId?: string | null;
}

export function EvidenceView({ currentRun, highlightedSourceId }: EvidenceViewProps) {
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [selectedClaim, setSelectedClaim] = useState<ResearchClaim | null>(null);
  const [selectedSource, setSelectedSource] = useState<EvidenceSource | null>(null);

  const filteredClaims = useMemo(() => {
    if (!currentRun) return [];
    return currentRun.claims.filter((c) => {
      if (statusFilter !== 'all' && c.verification_status !== statusFilter) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        return (
          c.claim_text.toLowerCase().includes(q) ||
          (c.source_title ?? '').toLowerCase().includes(q) ||
          c.claim_id.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [currentRun, statusFilter, searchTerm]);

  const activeSource = useMemo(() => {
    if (selectedSource) return selectedSource;
    if (highlightedSourceId && currentRun) {
      return currentRun.sources.find((s) => s.source_id === highlightedSourceId) ?? null;
    }
    if (selectedClaim && currentRun) {
      return currentRun.sources.find((s) => s.source_id === selectedClaim.source_id) ?? null;
    }
    return currentRun?.sources[0] ?? null;
  }, [selectedSource, highlightedSourceId, selectedClaim, currentRun]);

  if (!currentRun) {
    return (
      <div className="card">
        <h1 className="section-title">Evidence Explorer</h1>
        <p className="muted" style={{ marginTop: 8 }}>
          Run a research analysis first to audit claims, supporting passages, source URLs, and contradiction flags.
        </p>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="card">
        <div className="card-header">
          <div>
            <h1 className="section-title">Evidence Explorer & Verification Audit</h1>
            <p className="muted" style={{ margin: '4px 0 0', fontSize: 12 }}>
              Every claim is deterministically checked against retrieved excerpts. Presence of a URL alone never marks a claim verified.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <span className="badge badge-positive">
              Verified Supporting: {currentRun.verification_summary.verified_supporting}
            </span>
            <span className="badge badge-warning">
              Contradicting: {currentRun.verification_summary.verified_contradicting}
            </span>
            <span className="badge badge-neutral">
              Unverified / Missing Passage: {currentRun.verification_summary.unverified_or_missing_passage}
            </span>
            <span className="badge badge-negative">
              Rejected / Stale: {currentRun.verification_summary.rejected_or_stale}
            </span>
          </div>
        </div>

        {currentRun.verification_summary.contradictions_detected.length > 0 && (
          <div className="banner banner-warning" style={{ marginBottom: 12 }}>
            <div>
              <strong>Contradictions Surfaced:</strong>
              <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                {currentRun.verification_summary.contradictions_detected.map((c, idx) => (
                  <li key={idx}>{c}</li>
                ))}
              </ul>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
          <div style={{ position: 'relative', flex: '1 1 260px' }}>
            <Search
              size={14}
              style={{ position: 'absolute', left: 10, top: 10, color: 'var(--text-muted)' }}
            />
            <input
              type="text"
              className="input"
              style={{ width: '100%', paddingLeft: 30 }}
              placeholder="Search claim ID, text, or source..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <select
            className="select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by verification status"
          >
            <option value="all">All Verification Statuses</option>
            <option value="verified_supporting">Verified Supporting</option>
            <option value="verified_contradicting">Verified Contradicting</option>
            <option value="source_retrieved_unverified">Retrieved · Unverified Passage</option>
            <option value="unsupported">Unsupported Passage</option>
            <option value="unverified">Unverified</option>
            <option value="requires_review">Requires Review</option>
            <option value="rejected_manipulation">Rejected Manipulation</option>
            <option value="stale_repackaged">Stale Repackaged</option>
          </select>
        </div>

        {filteredClaims.length === 0 ? (
          <div className="card-subtle">No claims match the current filter.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Claim ID</th>
                  <th>Proposed By</th>
                  <th>Claim</th>
                  <th>Source</th>
                  <th>URL / Retrieved / Match</th>
                  <th>Relation</th>
                  <th>Verification</th>
                </tr>
              </thead>
              <tbody>
                {filteredClaims.map((claim) => (
                  <tr
                    key={claim.claim_id}
                    style={{
                      cursor: 'pointer',
                      background:
                        selectedClaim?.claim_id === claim.claim_id
                          ? 'var(--accent-soft)'
                          : undefined,
                    }}
                    onClick={() => {
                      setSelectedClaim(claim);
                      const src = currentRun.sources.find((s) => s.source_id === claim.source_id) ?? null;
                      setSelectedSource(src);
                    }}
                  >
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {claim.claim_id}
                    </td>
                    <td>{claim.proposed_by}</td>
                    <td>{claim.claim_text}</td>
                    <td>
                      {claim.source_title ? (
                        <span>
                          {claim.source_title}
                          {claim.source_url && (
                            <>
                              {' '}
                              <a
                                href={claim.source_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <ExternalLink size={12} />
                              </a>
                            </>
                          )}
                        </span>
                      ) : (
                        <span className="muted">None</span>
                      )}
                    </td>
                    <td className="mono" style={{ fontSize: 11 }}>
                      URL:{claim.url_valid ? 'Y' : 'N'} · Ret:{claim.source_retrieved ? 'Y' : 'N'} ·{' '}
                      {(claim.passage_match_score * 100).toFixed(0)}%
                    </td>
                    <td>{claim.relationship}</td>
                    <td>
                      <VerificationBadge status={claim.verification_status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Claim & Source Detail Inspector */}
      <div className="grid-2">
        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 10 }}>
            Claim Evidence Detail
          </h2>
          {!selectedClaim ? (
            <p className="muted" style={{ fontSize: 13 }}>
              Select any claim row above to inspect its verbatim supporting passage, verification rationale, and limitations.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="mono" style={{ fontWeight: 700 }}>{selectedClaim.claim_id}</span>
                <VerificationBadge status={selectedClaim.verification_status} />
              </div>
              <div>
                <strong>Claim Text:</strong> {selectedClaim.claim_text}
              </div>
              <div>
                <strong>Relationship:</strong> {selectedClaim.relationship}
              </div>
              <div>
                <strong>Verification Notes:</strong> {selectedClaim.verification_notes}
              </div>
              <div className="card-subtle">
                <strong>Supporting / Opposing Passage:</strong>
                <p style={{ margin: '6px 0 0', fontStyle: selectedClaim.supporting_passage ? 'normal' : 'italic' }}>
                  {selectedClaim.supporting_passage ?? 'No supporting passage was retrieved or matched.'}
                </p>
              </div>
              {selectedClaim.limitations.length > 0 && (
                <div className="muted" style={{ fontSize: 12 }}>
                  <strong>Limitations:</strong> {selectedClaim.limitations.join(' ')}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 10 }}>
            Source Registry Record
          </h2>
          {!activeSource ? (
            <p className="muted" style={{ fontSize: 13 }}>No source selected.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                <span className="badge badge-neutral mono">{activeSource.source_id}</span>
                <span className="badge badge-info">{activeSource.retrieval_status}</span>
              </div>
              <div>
                <strong>Title:</strong> {activeSource.title}
              </div>
              <div>
                <strong>Publisher:</strong> {activeSource.publisher ?? 'Unknown'}
              </div>
              <div>
                <strong>Publication Date:</strong> {activeSource.publication_date ?? 'Unknown'}
              </div>
              <div>
                <strong>Retrieval Timestamp:</strong> {formatTimestamp(activeSource.retrieval_timestamp)}
              </div>
              <div>
                <strong>URL:</strong>{' '}
                {activeSource.url && activeSource.url_valid ? (
                  <a href={activeSource.url} target="_blank" rel="noopener noreferrer">
                    {activeSource.url} <ExternalLink size={12} />
                  </a>
                ) : (
                  <span className="muted">Unavailable / Invalid URL</span>
                )}
              </div>
              <div className="card-subtle">
                <strong>Retrieved Excerpt:</strong>
                <p style={{ margin: '6px 0 0' }}>
                  {activeSource.excerpt ?? 'No excerpt retrieved from source.'}
                </p>
              </div>
              {activeSource.limitations.length > 0 && (
                <div className="muted" style={{ fontSize: 12 }}>
                  <strong>Source Limitations:</strong> {activeSource.limitations.join(' ')}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
