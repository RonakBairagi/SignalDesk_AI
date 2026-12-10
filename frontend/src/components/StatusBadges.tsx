import type { ExecutionMode, FreshnessStatus, ProviderState, VerificationStatus } from '../types';

export function ProviderStateBadge({ status }: { status: ProviderState }) {
  const map: Record<ProviderState, { label: string; cls: string }> = {
    not_configured: { label: 'Not Configured', cls: 'badge badge-neutral' },
    configured_unverified: { label: 'Configured · Unverified', cls: 'badge badge-info' },
    connected: { label: 'Connected', cls: 'badge badge-positive' },
    auth_failed: { label: 'Auth Failed', cls: 'badge badge-negative' },
    invalid_request: { label: 'Invalid Request', cls: 'badge badge-negative' },
    model_unavailable: { label: 'Model Unavailable', cls: 'badge badge-negative' },
    rate_limited: { label: 'Rate Limited', cls: 'badge badge-warning' },
    quota_exhausted: { label: 'Quota Exhausted', cls: 'badge badge-negative' },
    unavailable: { label: 'Unavailable', cls: 'badge badge-negative' },
    timed_out: { label: 'Timed Out', cls: 'badge badge-warning' },
    configured: { label: 'Configured', cls: 'badge badge-info' },
    missing: { label: 'Not Configured', cls: 'badge badge-neutral' },
    error: { label: 'Error', cls: 'badge badge-negative' },
  };
  const cfg = map[status] ?? map.unavailable;
  return <span className={cfg.cls}>{cfg.label}</span>;
}

export function FreshnessBadge({ status }: { status: FreshnessStatus }) {
  const map: Record<FreshnessStatus, { label: string; cls: string }> = {
    live: { label: 'Live Feed', cls: 'badge badge-positive' },
    delayed: { label: 'Delayed / EOD', cls: 'badge badge-info' },
    historical: { label: 'Historical', cls: 'badge badge-neutral' },
    stale: { label: 'Stale Data', cls: 'badge badge-warning' },
    unavailable: { label: 'Data Unavailable', cls: 'badge badge-negative' },
  };
  const cfg = map[status] ?? map.unavailable;
  return <span className={cfg.cls}>{cfg.label}</span>;
}

export function VerificationBadge({ status }: { status: VerificationStatus }) {
  const map: Record<VerificationStatus, { label: string; cls: string }> = {
    verified_supporting: { label: 'Verified Supporting', cls: 'badge badge-positive' },
    verified_contradicting: { label: 'Verified Contradicting', cls: 'badge badge-warning' },
    source_retrieved_unverified: { label: 'Retrieved · Unverified Passage', cls: 'badge badge-warning' },
    source_unavailable: { label: 'Source Unavailable', cls: 'badge badge-negative' },
    unverified: { label: 'Unverified', cls: 'badge badge-neutral' },
    unsupported: { label: 'Unsupported Passage', cls: 'badge badge-negative' },
    requires_review: { label: 'Requires Review', cls: 'badge badge-warning' },
    rejected_manipulation: { label: 'Rejected · Untrusted Injection', cls: 'badge badge-negative' },
    stale_repackaged: { label: 'Flagged · Stale Repackaged', cls: 'badge badge-warning' },
  };
  const cfg = map[status] ?? map.unverified;
  return <span className={cfg.cls}>{cfg.label}</span>;
}

export function DispositionBadge({
  disposition,
}: {
  disposition: 'accepted' | 'rejected' | 'held_for_verification';
}) {
  if (disposition === 'accepted') {
    return <span className="badge badge-positive">Accepted Into Context</span>;
  }
  if (disposition === 'rejected') {
    return <span className="badge badge-negative">Rejected · Security Gate</span>;
  }
  return <span className="badge badge-warning">Held for Verification</span>;
}

export function ModeBadge({
  mode,
  isDemo,
  isPartial,
}: {
  mode?: ExecutionMode | 'live_ai';
  isDemo: boolean;
  isPartial?: boolean;
}) {
  if (isDemo || mode === 'demo_mode') {
    return <span className="badge badge-warning">Demo Mode (Simulated)</span>;
  }
  if (isPartial || mode === 'partial_live') {
    return <span className="badge badge-warning">Partial Live Mode (Incomplete Council)</span>;
  }
  return <span className="badge badge-positive">Full Live Mode (3 Providers)</span>;
}
