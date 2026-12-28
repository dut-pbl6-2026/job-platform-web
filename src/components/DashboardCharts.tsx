import { useId } from "react";

export type ChartPoint = { label: string; value: number };

/**
 * Area/line chart for a short daily series (14 days). Hand-drawn SVG with the design tokens: no
 * chart library. Values sit above non-zero points; the last point (today) is amber.
 */
export function AreaChart({ points, label }: { points: ChartPoint[]; label: string }) {
  const gradientId = useId();
  const W = 720;
  const H = 236;
  const left = 34;
  const right = 14;
  const top = 22;
  const bottom = 30;
  const innerW = W - left - right;
  const innerH = H - top - bottom;
  const maxValue = Math.max(1, ...points.map((point) => point.value));
  const step = Math.max(1, Math.ceil(maxValue / 4));
  const topValue = step * 4;
  const x = (index: number) => (points.length <= 1 ? left + innerW / 2 : left + (index / (points.length - 1)) * innerW);
  const y = (value: number) => top + innerH - (value / topValue) * innerH;
  const line = points
    .map((point, index) => `${index === 0 ? "M" : "L"}${x(index).toFixed(1)} ${y(point.value).toFixed(1)}`)
    .join(" ");
  const baseline = top + innerH;
  const area = `${line} L${x(points.length - 1).toFixed(1)} ${baseline} L${x(0).toFixed(1)} ${baseline} Z`;
  const ticks = [0, 1, 2, 3, 4].map((n) => n * step);
  const labelEvery = points.length > 10 ? 2 : 1;

  return (
    <div className="jp-rd-chart">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="jp-rd-svg"
        role="img"
        aria-label={`${label}: ${points.map((point) => `${point.label} ${point.value}`).join(", ")}`}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--c-navy)" stopOpacity="0.2" />
            <stop offset="100%" stopColor="var(--c-navy)" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={left} x2={W - right} y1={y(tick)} y2={y(tick)} className="jp-rd-grid" />
            <text x={left - 8} y={y(tick) + 3.5} textAnchor="end" className="jp-rd-axis">
              {tick}
            </text>
          </g>
        ))}
        <path d={area} fill={`url(#${gradientId})`} />
        <path d={line} className="jp-rd-line" />
        {points.map((point, index) => (
          <g key={`${point.label}-${index}`}>
            <circle
              cx={x(index)}
              cy={y(point.value)}
              r={point.value > 0 ? 4 : 2.5}
              className={
                index === points.length - 1
                  ? "jp-rd-dot is-today"
                  : point.value > 0
                    ? "jp-rd-dot"
                    : "jp-rd-dot is-empty"
              }
            />
            {point.value > 0 && (
              <text x={x(index)} y={y(point.value) - 9} textAnchor="middle" className="jp-rd-pointval">
                {point.value}
              </text>
            )}
            {(index % labelEvery === 0 || index === points.length - 1) && (
              <text x={x(index)} y={H - 9} textAnchor="middle" className="jp-rd-axis">
                {point.label}
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}

/** Vertical columns for a small distribution (score buckets): value above, label below. */
export function ColumnChart({ points, label }: { points: ChartPoint[]; label: string }) {
  const max = Math.max(1, ...points.map((point) => point.value));
  return (
    <div
      className="jp-rd-cols"
      role="img"
      aria-label={`${label}: ${points.map((point) => `${point.label} ${point.value}`).join(", ")}`}
    >
      {points.map((point) => (
        <div className="jp-rd-col" key={point.label}>
          <span className="jp-rd-col-value">{point.value || ""}</span>
          <span className="jp-rd-col-track">
            <span className="jp-rd-col-fill" style={{ height: `${Math.round((point.value / max) * 100)}%` }} />
          </span>
          <span className="jp-rd-col-label">{point.label}</span>
        </div>
      ))}
    </div>
  );
}

/** One horizontal proportion bar for a few categories (interview modes). */
export function StackedBar({
  segments,
  label,
}: {
  segments: { label: string; value: number; color: string }[];
  label: string;
}) {
  const total = segments.reduce((sum, segment) => sum + Math.max(0, segment.value), 0);
  return (
    <div
      className="jp-rd-stack"
      role="img"
      aria-label={`${label}: ${segments.map((segment) => `${segment.label} ${segment.value}`).join(", ")}`}
    >
      {segments.map((segment) =>
        segment.value > 0 ? (
          <span
            key={segment.label}
            style={{ width: `${(segment.value / Math.max(1, total)) * 100}%`, background: segment.color }}
          />
        ) : null,
      )}
    </div>
  );
}
