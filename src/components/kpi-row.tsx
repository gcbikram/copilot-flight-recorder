"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowDownRight, ArrowUpRight, type LucideIcon } from "lucide-react";
import { Sparkline } from "@/components/charts/sparkline";
import { cn } from "@/lib/utils";

const MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeMotion(fn: () => void) {
  const mq = window.matchMedia(MOTION_QUERY);
  mq.addEventListener("change", fn);
  return () => mq.removeEventListener("change", fn);
}

/** False on the server, so the animated path is the hydration-stable default. */
function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia(MOTION_QUERY).matches,
    () => false,
  );
}

/**
 * Counts up to `value` on mount. When motion is reduced the hook does not
 * animate at all and the caller reads the final value straight through, so no
 * state is written from the effect body.
 */
function useCountUp(value: number, animate: boolean, duration = 900): number {
  const [shown, setShown] = useState(0);
  const from = useRef(0);

  useEffect(() => {
    if (!animate) return;
    const start = performance.now();
    const origin = from.current;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      // easeOutExpo — fast settle, no long tail
      const eased = t === 1 ? 1 : 1 - 2 ** (-10 * t);
      setShown(origin + (value - origin) * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);

    // rAF is suspended in a background or non-compositing tab, which would
    // otherwise strand the figure at its starting value. Timers still run, so
    // this guarantees the real number is shown either way.
    const settle = setTimeout(() => {
      cancelAnimationFrame(raf);
      from.current = value;
      setShown(value);
    }, duration + 150);

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(settle);
    };
  }, [value, duration, animate]);

  return animate ? shown : value;
}

export type Kpi = {
  label: string;
  value: number;
  format: (v: number) => string;
  sub?: string;
  spark?: number[];
  accent?: string;
  icon?: LucideIcon;
  /** Percent change against the previous window of the same length. */
  delta?: number;
  hero?: boolean;
};

export function KpiRow({ items }: { items: Kpi[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
      {items.map((k, i) => (
        <StatCard key={k.label} kpi={k} index={i} />
      ))}
    </div>
  );
}

function StatCard({ kpi, index }: { kpi: Kpi; index: number }) {
  const reduced = usePrefersReducedMotion();
  const shown = useCountUp(kpi.value, !reduced);
  const Icon = kpi.icon;
  const up = (kpi.delta ?? 0) >= 0;

  return (
    <div
      className="panel panel-hover rise group relative overflow-hidden p-5"
      style={{ animationDelay: `${index * 60}ms` }}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="text-muted-foreground text-xs font-medium tracking-[0.14em] uppercase">
          {kpi.label}
        </span>
        {Icon ? (
          <Icon className="text-muted-foreground group-hover:text-primary size-4 transition-colors" />
        ) : null}
      </div>

      <div className="mt-3 flex items-end justify-between gap-2">
        <span
          className={cn(
            "stat-value leading-none font-semibold",
            kpi.hero ? "text-3xl" : "text-2xl",
          )}
        >
          {kpi.format(shown)}
        </span>
        {kpi.spark && kpi.spark.length > 1 ? (
          <Sparkline data={kpi.spark} color={kpi.accent ?? "var(--chart-1)"} />
        ) : null}
      </div>

      {kpi.delta !== undefined || kpi.sub ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          {kpi.delta !== undefined ? (
            <span
              className={cn(
                "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-mono",
                up
                  ? "bg-success/15 text-success"
                  : "bg-destructive/15 text-destructive",
              )}
            >
              {up ? (
                <ArrowUpRight className="size-3" />
              ) : (
                <ArrowDownRight className="size-3" />
              )}
              {Math.abs(Math.round(kpi.delta))}%
            </span>
          ) : null}
          {kpi.sub ? <span className="text-muted-foreground">{kpi.sub}</span> : null}
        </div>
      ) : null}
    </div>
  );
}
