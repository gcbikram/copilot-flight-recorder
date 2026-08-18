"use client";

import { useState } from "react";
import type { NamedValue } from "@/lib/analytics";
import { cn } from "@/lib/utils";

/**
 * Horizontal magnitude comparison for nominal categories.
 *
 * One series means one colour for every bar — shading each bar by its own value
 * would double-encode length as hue and burn the only free channel. Emphasis on
 * hover is interaction, not encoding.
 */
export function BarList({
  data,
  format,
  secondaryFormat,
  emphasiseFirst = false,
}: {
  data: NamedValue[];
  format: (v: number) => string;
  secondaryFormat?: (v: number) => string;
  emphasiseFirst?: boolean;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const max = Math.max(...data.map((d) => d.value), 1);

  if (data.length === 0) {
    return <p className="text-muted-foreground py-8 text-center text-sm">No data.</p>;
  }

  return (
    <ul className="space-y-1.5">
      {data.map((d, i) => {
        const pct = (d.value / max) * 100;
        const dim = hover !== null && hover !== d.name;
        return (
          <li
            key={d.name}
            // Row is the hit target, so it clears the 24px minimum comfortably.
            className="group hover:bg-secondary/50 relative flex items-center gap-3 rounded-md px-1.5 py-1 transition-colors"
            onPointerEnter={() => setHover(d.name)}
            onPointerLeave={() => setHover(null)}
          >
            <span
              className="text-foreground/90 w-36 shrink-0 truncate text-xs"
              title={d.name}
            >
              {d.name}
            </span>
            <span className="bg-surface-2 relative h-2.5 flex-1 overflow-hidden rounded-full">
              <span
                className={cn(
                  "absolute inset-y-0 left-0 rounded-r-[4px] transition-[width,opacity] duration-500",
                  dim ? "opacity-40" : "opacity-100",
                )}
                style={{
                  width: `${Math.max(pct, 1.5)}%`,
                  // Rank emphasis is interaction/hierarchy, not a second encoding:
                  // the runners-up drop to a neutral step of the same surface.
                  background:
                    emphasiseFirst && i > 0
                      ? "color-mix(in oklab, var(--muted-foreground) 55%, transparent)"
                      : "var(--chart-1)",
                  transitionTimingFunction: "var(--ease-out)",
                }}
              />
            </span>
            <span className="stat-value w-16 shrink-0 text-right text-xs">
              {format(d.value)}
            </span>
            {secondaryFormat && d.secondary != null ? (
              <span className="stat-value text-muted-foreground w-14 shrink-0 text-right text-[10px]">
                {secondaryFormat(d.secondary)}
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
