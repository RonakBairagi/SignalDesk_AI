import { useEffect } from 'react';
import { ExternalLink, RefreshCw, Server, X } from 'lucide-react';
import { formatTimestamp } from '../api';
import type { ProviderStatusItem } from '../types';
import { ProviderStateBadge } from './StatusBadges';

interface ProviderSettingsModalProps {
  open: boolean;
  providers: ProviderStatusItem[];
  verifying: boolean;
  verifyError: string | null;
  onVerify: () => void;
  onClose: () => void;
}

export function ProviderSettingsModal({
  open,
  providers,
  verifying,
  verifyError,
  onVerify,
  onClose,
}: ProviderSettingsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="provider-modal-title"
      onClick={onClose}
    >
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Server size={18} style={{ color: 'var(--accent-cyan)' }} />
            <div>
              <h2 id="provider-modal-title" className="card-title">
                AI Provider Configuration & Connection Diagnostics
              </h2>
              <div className="muted" style={{ fontSize: 12 }}>
                Lightweight zero-token verification probes run server-side; secrets never leave the backend.
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={onClose}
            aria-label="Close provider diagnostics"
          >
            <X size={14} />
          </button>
        </div>

        {verifyError && (
          <div className="banner banner-error" style={{ marginBottom: 12 }}>
            {verifyError}
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 14 }}>
          {providers.map((p) => (
            <div key={p.provider} className="card-subtle">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <strong>{p.display_name}</strong>{' '}
                  <span className="muted" style={{ fontSize: 12 }}>
                    · {p.assigned_roles.join(' & ')}
                  </span>
                </div>
                <ProviderStateBadge status={p.status} />
              </div>

              <div className="mono muted" style={{ fontSize: 11, marginTop: 6 }}>
                Model: {p.model}
                {p.latency_ms !== null && p.latency_ms !== undefined ? ` · ${p.latency_ms} ms` : ''}
                {p.last_checked_at ? ` · Checked ${formatTimestamp(p.last_checked_at)}` : ''}
                {p.cached ? ' (cached)' : ''}
              </div>

              {p.diagnostic_message && (
                <div style={{ fontSize: 12, marginTop: 6, color: 'var(--text-secondary)' }}>
                  {p.diagnostic_message}
                </div>
              )}

              <div style={{ marginTop: 8 }}>
                <a href={p.setup_url} target="_blank" rel="noopener noreferrer" className="btn btn-sm">
                  API Key Portal <ExternalLink size={12} />
                </a>
              </div>
            </div>
          ))}
        </div>

        <div className="card-subtle" style={{ fontSize: 12, marginBottom: 14 }}>
          <strong>Vercel Production Setup:</strong> Set{' '}
          <code className="mono">GEMINI_API_KEY</code>, <code className="mono">OPENAI_API_KEY</code>, and{' '}
          <code className="mono">ANTHROPIC_API_KEY</code> in Vercel Project Settings → Environment Variables
          (Production & Preview), then trigger a fresh deployment so the FastAPI service picks up the new keys.
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={verifying}
            onClick={onVerify}
          >
            <RefreshCw size={14} />
            {verifying ? 'Verifying Connections...' : 'Verify Live Connections'}
          </button>
        </div>
      </div>
    </div>
  );
}
