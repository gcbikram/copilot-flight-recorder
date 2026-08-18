"use client";

import { formatTokens } from "@/lib/pricing/engine";

/**
 * Context fill — the signature element.
 *
 * A meter, not a chart: one ratio against a limit. The fill carries severity
 * (accent → warning → critical) and the unfilled track is a lighter step of the
 * same idea, so the state reads across the whole arc.
 */
export function RadialGauge({
  used,
  limit,
  modelId,
  size = 168,
}: {
  used: number;
  limit: number;
  modelId?: string;
  size?: number;
}) {
  const pct = Math.min(100, (used / limit) * 100);
  const stroke = 10;
  const r = (size - stroke) / 2 - 6;
  const cx = size / 2;
  const cy = size / 2;

  // 270° sweep, opening at the bottom so the gap reads as a scale, not a break.
  const startAngle = 135;
  const sweep = 270;
  const circumference = 2 * Math.PI * r;
  const arcLen = (sweep / 360) * circumference;
  const filled = (pct / 100) * arcLen;

  const tone =
    pct >= 90
      ? "var(--status-critical)"
      : pct >= 75
        ? "var(--status-warning)"
        : "var(--primary)";

  return (
    <figure className="flex flex-col items-center">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <g transform={`rotate(${startAngle} ${cx} ${cy})`}>
            <circle
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              stroke="var(--surface-2)"
              strokeWidth={stroke}
              strokeLinecap="round"
              strokeDasharray={`${arcLen} ${circumference}`}
            />
            <circle
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              stroke={tone}
              strokeWidth={stroke}
              strokeLinecap="round"
              strokeDasharray={`${filled} ${circumference}`}
              style={{
                transition: "stroke-dasharray 0.9s var(--ease-out), stroke 0.4s linear",
              }}
            />
          </g>
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          {/* Hero-style figure: proportional digits, not tabular. */}
          <span className="text-3xl leading-none font-semibold tracking-tight">
            {pct.toFixed(0)}
            <span className="text-muted-foreground text-lg">%</span>
          </span>
          <span className="text-muted-foreground mt-1 text-[10px] tracking-wider uppercase">
            context used
          </span>
        </div>
      </div>
      <figcaption className="mt-1 text-center">
        <p className="stat-value text-muted-foreground text-[11px]">
          {formatTokens(used)} / {formatTokens(limit)} prompt
        </p>
        {modelId ? (
          <p className="text-muted-foreground/60 mt-0.5 truncate font-mono text-[10px]">
            {modelId}
          </p>
        ) : null}
      </figcaption>
    </figure>
  );
}
