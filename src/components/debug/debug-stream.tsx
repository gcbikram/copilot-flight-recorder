"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { DebugLog } from "@/lib/readers/debug-log";
import { formatMs, kindOf } from "@/components/debug/record-kind";
import { cn } from "@/lib/utils";

/**
 * The event stream, in the order it happened.
 *
 * The waterfall answers "when, and for how long"; this answers "what, exactly,
 * and in what order" — including the record types that have no duration and so
 * barely register there. Filters are additive chips rather than a dropdown
 * because the useful question is usually "hooks and discovery only", not "one
 * type at a time".
 *
 * Selecting a row here selects it in the waterfall too: one selection, two
 * views onto it.
 */
export function DebugStream({
  log,
  selected,
  onSelect,
}: {
  log: DebugLog;
  selected?: number;
  onSelect: (index: number) => void;
}) {
  const [active, setActive] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of log.records) map.set(r.type, (map.get(r.type) ?? 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [log.records]);

  const needle = query.trim().toLowerCase();
  const rows = log.records.filter((r) => {
    if (active.size > 0 && !active.has(r.type)) return false;
    if (!needle) return true;
    if (r.label?.toLowerCase().includes(needle)) return true;
    if (r.type.toLowerCase().includes(needle)) return true;
    return Object.values(r.text).some((e) => e.text.toLowerCase().includes(needle));
  });

  const toggle = (type: string) =>
    setActive((prev) => {
      const next = new Set(prev);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {counts.map(([type, n]) => {
          const kind = kindOf(type);
          const on = active.has(type);
          return (
            <button
              key={type}
              onClick={() => toggle(type)}
              aria-pressed={on}
              title={kind.hint}
              className={cn(
                "flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] transition-colors",
                on
                  ? "border-primary/40 bg-primary/10 text-foreground"
                  : "border-border text-muted-foreground hover:bg-secondary/60",
              )}
            >
              <span
                className="size-1.5 rounded-full"
                style={{ background: kind.color }}
                aria-hidden
              />
              {kind.label}
              <span className="stat-value opacity-60">{n}</span>
            </button>
          );
        })}
        {active.size > 0 ? (
          <button
            onClick={() => setActive(new Set())}
            className="text-muted-foreground hover:text-foreground text-[11px] underline underline-offset-2"
          >
            clear
          </button>
        ) : null}
      </div>

      <label className="border-border bg-surface-2/60 flex items-center gap-2 rounded-md border px-2.5 py-1.5">
        <Search className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search labels and attribute text…"
          className="placeholder:text-muted-foreground/60 min-w-0 flex-1 bg-transparent text-xs outline-none"
        />
        <span className="text-muted-foreground stat-value shrink-0 text-[10px]">
          {rows.length}/{log.records.length}
        </span>
      </label>

      {rows.length === 0 ? (
        <p className="text-muted-foreground py-8 text-center text-sm">
          Nothing matches those filters.
        </p>
      ) : (
        <ol className="border-border/60 divide-border/40 divide-y rounded-lg border">
          {rows.map((r) => {
            const kind = kindOf(r.type);
            const preview = Object.values(r.text)[0]?.text ?? "";
            return (
              <li key={r.index}>
                <button
                  onClick={() => onSelect(r.index)}
                  aria-current={selected === r.index ? "true" : undefined}
                  className={cn(
                    "hover:bg-secondary/60 flex w-full items-center gap-2.5 px-2.5 py-1.5 text-left transition-colors",
                    selected === r.index && "bg-secondary",
                  )}
                >
                  <span
                    className="size-1.5 shrink-0 rounded-full"
                    style={{
                      background:
                        r.status === "error" ? "var(--status-critical)" : kind.color,
                    }}
                    aria-hidden
                  />
                  <span className="text-muted-foreground/70 stat-value w-8 shrink-0 text-[10px]">
                    #{r.index}
                  </span>
                  <span className="w-28 shrink-0 truncate font-mono text-[11px]">
                    {r.label ?? kind.label}
                  </span>
                  <span className="text-muted-foreground/70 min-w-0 flex-1 truncate font-mono text-[10px]">
                    {preview.replace(/\s+/g, " ").slice(0, 140)}
                  </span>
                  <span className="text-muted-foreground stat-value w-14 shrink-0 text-right text-[10px]">
                    {r.durationMs > 0 ? formatMs(r.durationMs) : ""}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
