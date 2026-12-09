import { useState } from 'react';
import { formatInr } from '../api';
import type { FreshnessStatus, PriceBar } from '../types';
import { FreshnessBadge } from './StatusBadges';

interface PriceChartProps {
  ticker: string;
  bars: PriceBar[];
  freshness: FreshnessStatus;
  sourceAttribution: string;
}

export function PriceChart({ ticker, bars, freshness, sourceAttribution }: PriceChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!bars.length) {
    return (
      <div className="card-subtle" style={{ textAlign: 'center', padding: '36px 16px' }}>
        <p style={{ margin: 0, fontWeight: 600 }}>Historical Price Series Unavailable</p>
        <p className="muted" style={{ margin: '6px 0 0', fontSize: 12 }}>
          No price bars were returned for {ticker}. SignalDesk AI does not fabricate missing price charts.
        </p>
      </div>
    );
  }

  const width = 760;
  const height = 270;
  const padL = 68;
  const padR = 20;
  const padT = 18;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const closes = bars.map((b) => b.close);
  const rawMin = Math.min(...closes);
  const rawMax = Math.max(...closes);
  const spread = rawMax - rawMin || rawMax * 0.05 || 1;
  const minVal = rawMin - spread * 0.08;
  const maxVal = rawMax + spread * 0.08;

  const xFor = (i: number) =>
    bars.length === 1 ? padL + plotW / 2 : padL + (i / (bars.length - 1)) * plotW;
  const yFor = (val: number) =>
    padT + plotH - ((val - minVal) / (maxVal - minVal || 1)) * plotH;

  const linePoints = bars.map((b, i) => `${xFor(i).toFixed(1)},${yFor(b.close).toFixed(1)}`).join(' ');
  const areaPath =
    `M ${xFor(0).toFixed(1)},${(padT + plotH).toFixed(1)} ` +
    bars.map((b, i) => `L ${xFor(i).toFixed(1)},${yFor(b.close).toFixed(1)}`).join(' ') +
    ` L ${xFor(bars.length - 1).toFixed(1)},${(padT + plotH).toFixed(1)} Z`;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => minVal + t * (maxVal - minVal));
  const xTickIndices =
    bars.length <= 4
      ? bars.map((_, i) => i)
      : [0, Math.floor(bars.length / 3), Math.floor((2 * bars.length) / 3), bars.length - 1];

  const activeBar = hoverIdx !== null ? bars[hoverIdx] : bars[bars.length - 1];
  const activeIdx = hoverIdx !== null ? hoverIdx : bars.length - 1;
  const firstClose = bars[0].close;
  const lastClose = bars[bars.length - 1].close;
  const pctChange = firstClose > 0 ? ((lastClose - firstClose) / firstClose) * 100 : 0;

  return (
    <div>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
          marginBottom: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span className="mono" style={{ fontWeight: 600 }}>
            {activeBar.date}: {formatInr(activeBar.close)}
          </span>
          <span
            className={`badge ${pctChange >= 0 ? 'badge-positive' : 'badge-negative'} mono`}
          >
            Window: {pctChange >= 0 ? '+' : ''}
            {pctChange.toFixed(2)}%
          </span>
          <FreshnessBadge status={freshness} />
        </div>
        <span className="muted" style={{ fontSize: 11 }}>
          Unit: INR (₹) · Daily Close · {sourceAttribution}
        </span>
      </div>

      <div style={{ position: 'relative', width: '100%' }}>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: '100%', height: 'auto', display: 'block' }}
          role="img"
          aria-label={`Historical daily close price chart for ${ticker} in INR`}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id="sd-area" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent-primary)" stopOpacity="0.18" />
              <stop offset="100%" stopColor="var(--accent-primary)" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {yTicks.map((tick, i) => {
            const y = yFor(tick);
            return (
              <g key={i}>
                <line
                  x1={padL}
                  y1={y}
                  x2={width - padR}
                  y2={y}
                  stroke="var(--border-subtle)"
                  strokeDasharray="3 3"
                />
                <text
                  x={padL - 8}
                  y={y + 4}
                  textAnchor="end"
                  fill="var(--text-muted)"
                  fontSize="10"
                  fontFamily="var(--font-mono)"
                >
                  ₹{tick.toFixed(0)}
                </text>
              </g>
            );
          })}

          {xTickIndices.map((idx) => (
            <text
              key={idx}
              x={xFor(idx)}
              y={height - 10}
              textAnchor="middle"
              fill="var(--text-muted)"
              fontSize="10"
              fontFamily="var(--font-mono)"
            >
              {bars[idx].date}
            </text>
          ))}

          <path d={areaPath} fill="url(#sd-area)" />
          <polyline
            fill="none"
            stroke="var(--accent-primary)"
            strokeWidth="2"
            strokeLinejoin="round"
            points={linePoints}
          />

          <line
            x1={xFor(activeIdx)}
            y1={padT}
            x2={xFor(activeIdx)}
            y2={padT + plotH}
            stroke="var(--border-strong)"
            strokeDasharray="3 3"
          />
          <circle
            cx={xFor(activeIdx)}
            cy={yFor(activeBar.close)}
            r="4.5"
            fill="var(--accent-primary)"
            stroke="var(--bg-surface)"
            strokeWidth="2"
          />

          {/* Invisible hover columns for precise mouse tracking */}
          {bars.map((b, i) => {
            const colW = plotW / Math.max(1, bars.length);
            const x = xFor(i) - colW / 2;
            return (
              <rect
                key={b.date}
                x={Math.max(padL, x)}
                y={padT}
                width={colW}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(i)}
              />
            );
          })}
        </svg>
      </div>

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 16,
          marginTop: 8,
          fontSize: 12,
          color: 'var(--text-secondary)',
        }}
      >
        <span>
          Open: <strong className="mono">{formatInr(activeBar.open)}</strong>
        </span>
        <span>
          High: <strong className="mono">{formatInr(activeBar.high)}</strong>
        </span>
        <span>
          Low: <strong className="mono">{formatInr(activeBar.low)}</strong>
        </span>
        <span>
          Close: <strong className="mono">{formatInr(activeBar.close)}</strong>
        </span>
        <span>
          Volume:{' '}
          <strong className="mono">
            {activeBar.volume !== null && activeBar.volume !== undefined
              ? activeBar.volume.toLocaleString('en-IN')
              : 'Unavailable'}
          </strong>
        </span>
      </div>
    </div>
  );
}
