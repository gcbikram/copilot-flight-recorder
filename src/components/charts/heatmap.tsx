"use client";

import { useState } from "react";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const HOUR_TICKS = [0, 6, 12, 18];

/**
 * Turns by weekday and hour — a 7 x 24 grid of counts, row-major from Sunday.
 *
 * One sequential hue carries magnitude through lightness alone. Hue is left
 * free because nothing here is categorical: every cell measures the same thing.
 * Empty cells keep the recessive surface rather than the ramp's lightest step,
 * so "never worked then" is visibly different from "worked then, barely".
 */
export function Heatmap({ data, peak }: { data: number[]; peak: number }) {
  const [hover, setHover] = useState<number | null>(null);

  if (peak === 0) {
    return (
      <p className="text-muted-foreground py-12 text-center text-sm">
        No turns in this range.
      </p>
    );
  }

  const active = hover !== null ? data[hover] : null;

  return (
    <div>
      <div className="flex gap-1.5">
        <div className="flex flex-col gap-[3px] pt-[1px]">
          {DAYS.map((d) => (
            <span
              key={d}
              className="text-muted-foreground flex h-4 items-center text-[10px]"
            >
              {d}
            </span>
          ))}
        </div>

        <div className="min-w-0 flex-1">
          <div
            className="grid gap-[3px]"
            style={{ gridTemplateColumns: "repeat(24, minmax(0, 1fr))" }}
            onPointerLeave={() => setHover(null)}
          >
            {data.map((v, i) => {
              const t = peak ? v / peak : 0;
              return (
                <span
                  key={i}
                  className="h-4 rounded-[2px] transition-opacity"
                  style={{
                    background:
                      v === 0
                        ? "var(--surface-2)"
                        : // Floor at 18% so a single turn is still visible.
                          `color-mix(in oklab, var(--chart-1) ${18 + t * 82}%, var(--surface-2))`,
                    opacity: hover !== null && hover !== i ? 0.55 : 1,
                  }}
                  onPointerEnter={() => setHover(i)}
                  title={`${DAYS[Math.floor(i / 24)]} ${String(i % 24).padStart(2, "0")}:00 — ${v} turn${v === 1 ? "" : "s"}`}
                />
              );
            })}
          </div>

          <div
            className="mt-1.5 grid"
            style={{ gridTemplateColumns: "repeat(24, minmax(0, 1fr))" }}
            aria-hidden
          >
            {Array.from({ length: 24 }, (_, h) => (
              <span key={h} className="text-muted-foreground text-[9px]">
                {HOUR_TICKS.includes(h) ? `${h}` : ""}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between gap-3">
        <p className="text-muted-foreground text-xs">
          {active !== null && hover !== null
            ? `${DAYS[Math.floor(hover / 24)]} ${String(hover % 24).padStart(2, "0")}:00 · ${active} turn${active === 1 ? "" : "s"}`
            : "Local time"}
        </p>
        <div className="flex items-center gap-1.5">
          <span className="text-muted-foreground text-[10px]">0</span>
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <span
              key={t}
              className="size-2.5 rounded-[2px]"
              style={{
                background:
                  t === 0
                    ? "var(--surface-2)"
                    : `color-mix(in oklab, var(--chart-1) ${18 + t * 82}%, var(--surface-2))`,
              }}
              aria-hidden
            />
          ))}
          <span className="text-muted-foreground text-[10px]">{peak}</span>
        </div>
      </div>
    </div>
  );
}
