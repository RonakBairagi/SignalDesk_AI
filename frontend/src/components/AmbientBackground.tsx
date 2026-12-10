/**
 * Layered Midnight Navy ambient backdrop for SignalDesk AI.
 * Pure CSS + static SVG paths with gentle GPU-composited transforms,
 * automatic pause when browser tab is hidden, and full prefers-reduced-motion fallback.
 */
const LIGHT_POINTS = [
  { top: '14%', left: '22%', delay: '0s' },
  { top: '28%', left: '74%', delay: '2.4s' },
  { top: '52%', left: '41%', delay: '4.1s' },
  { top: '68%', left: '84%', delay: '1.3s' },
  { top: '81%', left: '19%', delay: '3.2s' },
  { top: '38%', left: '58%', delay: '5.5s' },
];

export function AmbientBackground() {
  return (
    <div className="ambient-backdrop" aria-hidden="true">
      <div className="ambient-field ambient-field-a" />
      <div className="ambient-field ambient-field-b" />
      <div className="ambient-grid" />
      <div className="ambient-particles">
        {LIGHT_POINTS.map((pt, i) => (
          <span
            key={i}
            className="ambient-dot"
            style={{ top: pt.top, left: pt.left, animationDelay: pt.delay }}
          />
        ))}
      </div>
      <svg
        className="ambient-signal-lines"
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
      >
        <path
          d="M -40 240 Q 280 180 620 260 T 1480 210"
          fill="none"
          stroke="var(--accent-cyan)"
          strokeWidth="1"
          strokeOpacity="0.12"
        />
        <path
          d="M -40 540 Q 410 470 780 560 T 1480 490"
          fill="none"
          stroke="var(--accent-violet)"
          strokeWidth="1"
          strokeOpacity="0.11"
        />
        <circle cx="320" cy="216" r="2.5" fill="var(--accent-cyan)" fillOpacity="0.25" />
        <circle cx="620" cy="260" r="2.5" fill="var(--accent-cyan)" fillOpacity="0.25" />
        <circle cx="1060" cy="228" r="2.5" fill="var(--accent-cyan)" fillOpacity="0.25" />
        <circle cx="460" cy="512" r="2.5" fill="var(--accent-violet)" fillOpacity="0.22" />
        <circle cx="960" cy="524" r="2.5" fill="var(--accent-violet)" fillOpacity="0.22" />
      </svg>
    </div>
  );
}
