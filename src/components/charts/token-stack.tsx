"use client";

import { useState } from "react";
import { formatTokens } from "@/lib/pricing/engine";

export const TOKEN_SERIES = [
  { key: "input", label: "Input", color: "var(--series-1)" },
  { key: "cached", label: "Cached", color: "var(--series-2)" },
  { key: "output", label: "Output", color: "var(--series-3)" },
] as const;

/**
 * Part-to-whole for the token mix — a horizontal stacked bar rather than a
 * donut, because the segments are compared against each other.
 *
 * Segments are separated by a 2px surface gap, never a stroke: a border around
 * a mark adds ink that isn't data.
 */
export function TokenStack({
  mix,
}: {
  mix: { input: number; cached: number; output: number };
}) {
  const [hover, setHover] = useState<string | null>(null);
  const total = mix.input + mix.cached + mix.output;

  if (total === 0) {
    return (
      <p className="text-muted-foreground py-8 text-center text-sm">
        No logged tokens in this range.
      </p>
    );
  }

  return (
    <div>
      <div className="flex h-9 w-full gap-[2px] overflow-hidden rounded-md">
        {TOKEN_SERIES.map((s) => {
          const v = mix[s.key];
          if (v === 0) return null;
          const pct = (v / total) * 100;
          const dim = hover !== null && hover !== s.key;
          return (
            <div
              key={s.key}
              className="relative transition-opacity duration-300 first:rounded-l-md last:rounded-r-md"
              style={{
                width: `${pct}%`,
                background: s.color,
                opacity: dim ? 0.45 : 1,
              }}
              onPointerEnter={() => setHover(s.key)}
              onPointerLeave={() => setHover(null)}
              title={`${s.label}: ${v.toLocaleString()} (${pct.toFixed(1)}%)`}
            >
              {/* Only label inside the fill when it comfortably fits. */}
              {pct > 12 ? (
                <span
                  // The page ground is the safe ink on a saturated fill in both
                  // themes: dark ink on graphite's light fills, light ink on
                  // daylight's mid fills.
                  className="stat-value absolute inset-0 flex items-center justify-center text-[11px] font-medium"
                  style={{ color: "var(--background)" }}
                >
                  {pct.toFixed(0)}%
                </span>
              ) : null}
            </div>
          );
        })}
      </div>

      <dl className="mt-3 grid grid-cols-3 gap-2">
        {TOKEN_SERIES.map((s) => (
          <div key={s.key} className="flex items-center gap-2">
            <span
              className="size-2 shrink-0 rounded-[2px]"
              style={{ background: s.color }}
              aria-hidden
            />
            <div className="min-w-0">
              <dt className="text-muted-foreground truncate text-[11px] tracking-wider uppercase">
                {s.label}
              </dt>
              <dd className="stat-value text-sm">{formatTokens(mix[s.key])}</dd>
            </div>
          </div>
        ))}
      </dl>
    </div>
  );
}
