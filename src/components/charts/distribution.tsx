"use client";

import { useState } from "react";
import type { NamedValue } from "@/lib/analytics";

/**
 * Counts across ordered buckets — a histogram, not a ranking.
 *
 * Columns rather than the horizontal `BarList` precisely because the order is
 * the data: the categories are a number line, so reading them left to right has
 * to mean something. Nothing is sorted by magnitude here.
 */
export function Distribution({
  data,
  unit = "turns",
}: {
  data: NamedValue[];
  unit?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...data.map((d) => d.value), 1);
  const total = data.reduce((sum, d) => sum + d.value, 0);

  if (total === 0) {
    return (
      <p className="text-muted-foreground py-12 text-center text-sm">
        Nothing recorded in this range.
      </p>
    );
  }

  return (
    <div className="flex h-44 items-end gap-1.5">
      {data.map((d, i) => {
        const pct = (d.value / max) * 100;
        const dim = hover !== null && hover !== i;
        const share = total ? (d.value / total) * 100 : 0;
        return (
          <div
            key={d.name}
            className="flex h-full min-w-0 flex-1 flex-col justify-end gap-1.5"
            onPointerEnter={() => setHover(i)}
            onPointerLeave={() => setHover(null)}
          >
            <span className="stat-value text-muted-foreground text-center text-[10px]">
              {hover === i ? `${share.toFixed(0)}%` : d.value ? d.value : ""}
            </span>
            <span
              className="w-full rounded-t-[3px] transition-[height,opacity] duration-500"
              style={{
                // A zero bucket still gets a hairline so the gap in the
                // distribution reads as a measured zero, not a missing column.
                height: `${Math.max(pct, 0.8)}%`,
                background: "var(--chart-1)",
                opacity: dim ? 0.4 : 1,
                transitionTimingFunction: "var(--ease-out)",
              }}
              title={`${d.name}: ${d.value.toLocaleString()} ${unit}`}
            />
            <span className="text-muted-foreground truncate text-center text-[10px]">
              {d.name}
            </span>
          </div>
        );
      })}
    </div>
  );
}
