/**
 * Engineered, restrained ambient background behind the application shell.
 * Pure CSS + static SVG coordinate geometry with gentle GPU-composited drift
 * and full @media (prefers-reduced-motion: reduce) static fallback.
 */
export function AmbientBackground() {
  return (
    <div className="ambient-backdrop" aria-hidden="true">
      <div className="ambient-field ambient-field-a" />
      <div className="ambient-field ambient-field-b" />
      <div className="ambient-grid" />
      <svg
        className="ambient-signal-lines"
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
      >
        <path
          d="M -40 240 Q 280 180 620 260 T 1480 210"
          fill="none"
          stroke="var(--accent-primary)"
          strokeWidth="1"
          strokeOpacity="0.12"
        />
        <path
          d="M -40 540 Q 410 470 780 560 T 1480 490"
          fill="none"
          stroke="var(--accent-primary)"
          strokeWidth="1"
          strokeOpacity="0.09"
        />
        <circle cx="320" cy="216" r="2.5" fill="var(--accent-primary)" fillOpacity="0.22" />
        <circle cx="620" cy="260" r="2.5" fill="var(--accent-primary)" fillOpacity="0.22" />
        <circle cx="1060" cy="228" r="2.5" fill="var(--accent-primary)" fillOpacity="0.22" />
        <circle cx="460" cy="512" r="2.5" fill="var(--accent-primary)" fillOpacity="0.18" />
        <circle cx="960" cy="524" r="2.5" fill="var(--accent-primary)" fillOpacity="0.18" />
      </svg>
    </div>
  );
}
