"use client";

import { useMemo, useRef, useState } from "react";
import type { ActivityPoint } from "@/lib/analytics";
import { formatTokens, formatUsd } from "@/lib/pricing/engine";

const W = 900;
const H = 200;
const PAD = { top: 12, right: 8, bottom: 22, left: 44 };

type Metric = "tokens" | "usd" | "turns";

/**
 * Activity over time — one series, so it uses the sequential hue and needs no
 * legend box (the title names what is plotted). Hover is a crosshair plus a
 * nearest-point tooltip; the hit layer spans the full plot height so the target
 * is never pinpoint.
 */
export function ActivityArea({
  data,
  metric,
}: {
  data: ActivityPoint[];
  metric: Metric;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const { points, path, area, ticks } = useMemo(() => {
    const values = data.map((d) => d[metric]);
    const rawMax = Math.max(...values, 1);
    const max = niceCeil(rawMax);
    const innerW = W - PAD.left - PAD.right;
    const innerH = H - PAD.top - PAD.bottom;
    const step = data.length > 1 ? innerW / (data.length - 1) : 0;

    const points = data.map((d, i) => ({
      x: PAD.left + i * step,
      y: PAD.top + innerH - (d[metric] / max) * innerH,
      d,
    }));

    const path = points
      .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(2)},${p.y.toFixed(2)}`)
      .join(" ");
    const area =
      points.length > 0
        ? `${path} L${points[points.length - 1].x.toFixed(2)},${PAD.top + innerH} L${points[0].x.toFixed(2)},${PAD.top + innerH} Z`
        : "";

    // Keyed by the fraction, not the label: a small max collapses two labels to
    // the same string (a 1-turn peak renders "0", "1", "1").
    const ticks = [0, 0.5, 1].map((f) => ({
      f,
      y: PAD.top + innerH - f * innerH,
      label: fmt(max * f, metric),
    }));

    return { points, path, area, ticks };
  }, [data, metric]);

  if (data.length === 0) {
    return (
      <p className="text-muted-foreground py-12 text-center text-sm">
        No activity in this range.
      </p>
    );
  }

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W;
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < points.length; i++) {
      const d = Math.abs(points[i].x - x);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    setHover(best);
  }

  const active = hover != null ? points[hover] : null;

  return (
    <div className="relative">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
        style={{ height: H }}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        role="img"
        aria-label={`Activity over time by ${metric}`}
      >
        <defs>
          <linearGradient id="area-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-1)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--chart-1)" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Hairline grid, solid and recessive — never dashed. */}
        {ticks.map((t) => (
          <g key={t.f}>
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={t.y}
              y2={t.y}
              stroke="var(--grid-line)"
              strokeWidth="1"
            />
            <text
              x={PAD.left - 8}
              y={t.y + 3}
              textAnchor="end"
              className="fill-[var(--muted-foreground)] font-mono text-[10px] tabular-nums"
            >
              {t.label}
            </text>
          </g>
        ))}

        <path d={area} fill="url(#area-fill)" />
        <path
          d={path}
          fill="none"
          stroke="var(--chart-1)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {active ? (
          <g>
            <line
              x1={active.x}
              x2={active.x}
              y1={PAD.top}
              y2={H - PAD.bottom}
              stroke="var(--axis-line)"
              strokeWidth="1"
            />
            {/* 2px surface ring keeps the marker legible over the line. */}
            <circle
              cx={active.x}
              cy={active.y}
              r="5"
              fill="var(--chart-1)"
              stroke="var(--card)"
              strokeWidth="2"
            />
          </g>
        ) : null}

        {/* x labels: first, middle, last only — never one per point. */}
        {[0, Math.floor(points.length / 2), points.length - 1]
          .filter((i, idx, a) => points[i] && a.indexOf(i) === idx)
          .map((i) => (
            <text
              key={i}
              x={Math.min(Math.max(points[i].x, PAD.left + 18), W - PAD.right - 18)}
              y={H - 6}
              textAnchor="middle"
              className="fill-[var(--muted-foreground)] text-[10px]"
            >
              {shortDate(points[i].d.date)}
            </text>
          ))}
      </svg>

      {active ? (
        <div
          className="panel pointer-events-none absolute top-2 px-3 py-2 text-xs"
          style={{
            left: `${Math.min(Math.max((active.x / W) * 100, 6), 82)}%`,
          }}
        >
          <div className="text-muted-foreground text-[10px]">
            {shortDate(active.d.date, true)}
          </div>
          <div className="stat-value mt-0.5">
            {fmt(active.d[metric], metric)}{" "}
            <span className="text-muted-foreground">{metric}</span>
          </div>
          <div className="text-muted-foreground stat-value mt-0.5 text-[10px]">
            {active.d.sessions} sessions · {active.d.turns} turns
          </div>
        </div>
      ) : null}
    </div>
  );
}

function fmt(v: number, metric: Metric): string {
  if (metric === "usd") return formatUsd(v);
  if (metric === "tokens") return formatTokens(Math.round(v));
  return String(Math.round(v));
}

function niceCeil(n: number): number {
  const mag = 10 ** Math.floor(Math.log10(n));
  return Math.ceil(n / mag) * mag;
}

function shortDate(iso: string, long = false): string {
  const [y, m, d] = iso.split("-");
  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const label = `${months[Number(m) - 1]} ${Number(d)}`;
  return long ? `${label}, ${y}` : label;
}
