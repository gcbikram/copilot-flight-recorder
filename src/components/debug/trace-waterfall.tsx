"use client";

import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { DebugLog, DebugRecord } from "@/lib/readers/debug-log";
import { formatMs, kindOf } from "@/components/debug/record-kind";
import { cn } from "@/lib/utils";

/**
 * The trace, as a waterfall.
 *
 * Every row shares one time axis spanning the session, so a bar's *position*
 * carries as much as its length: a gap between two bars is the agent thinking,
 * and overlapping bars are work that happened concurrently. That is the whole
 * reason this is a waterfall rather than a list with durations printed on it.
 *
 * Rows are grouped by exchange, because the log's own parent links are — every
 * record is parented to the span its `user_message` opened, and nothing nests
 * deeper than that. Inventing a deeper tree would be drawing a hierarchy the
 * data does not have.
 *
 * Records with no duration (`user_message`, `discovery`, the iteration
 * markers) get a tick at their instant rather than a zero-width bar, so they
 * remain findable without implying they took time.
 */
export function TraceWaterfall({
  log,
  selected,
  onSelect,
}: {
  log: DebugLog;
  selected?: number;
  onSelect: (index: number) => void;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  // The axis spans the whole session so exchanges stay comparable; scaling each
  // exchange to its own width would make a 5s one look like a 30s one.
  const { start, span } = useMemo(() => {
    const from = log.startedAt;
    const to = Math.max(log.endedAt, from + 1);
    return { start: from, span: to - from };
  }, [log.startedAt, log.endedAt]);

  const position = (ts: number, durationMs: number) => {
    const left = ((ts - start) / span) * 100;
    const width = (durationMs / span) * 100;
    return {
      left: `${Math.max(0, Math.min(100, left))}%`,
      // Sub-pixel bars are invisible; a floor keeps a fast tool call findable
      // without misrepresenting it, since the number is printed beside it.
      width: `${Math.max(width, 0.4)}%`,
    };
  };

  const toggle = (spanId: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(spanId)) next.delete(spanId);
      else next.add(spanId);
      return next;
    });

  return (
    <div className="space-y-4">
      <TimeAxis span={span} />

      {log.turns.map((turn) => {
        const isCollapsed = collapsed.has(turn.spanId);
        return (
          <section key={turn.spanId} className="space-y-1">
            <button
              onClick={() => toggle(turn.spanId)}
              aria-expanded={!isCollapsed}
              className="hover:bg-secondary/50 flex w-full items-center gap-2 rounded px-1 py-1 text-left transition-colors"
            >
              <ChevronRight
                className={cn(
                  "text-muted-foreground size-3.5 shrink-0 transition-transform",
                  !isCollapsed && "rotate-90",
                )}
                aria-hidden
              />
              <span className="text-sm font-medium">Exchange {turn.ordinal}</span>
              <span className="text-muted-foreground font-mono text-[11px]">
                {formatMs(turn.durationMs)} · {turn.iterations} iteration
                {turn.iterations === 1 ? "" : "s"} · {turn.requests} call
                {turn.requests === 1 ? "" : "s"} · {turn.toolCalls} tool
                {turn.toolCalls === 1 ? "" : "s"}
              </span>
            </button>

            {isCollapsed ? null : (
              <ol className="space-y-px">
                {turn.children.map((index) => (
                  <Row
                    key={index}
                    record={log.records[index]}
                    position={position}
                    selected={selected === index}
                    onSelect={onSelect}
                  />
                ))}
              </ol>
            )}
          </section>
        );
      })}

      <OrphanRows log={log} position={position} selected={selected} onSelect={onSelect} />
    </div>
  );
}

function Row({
  record,
  position,
  selected,
  onSelect,
}: {
  record: DebugRecord;
  position: (ts: number, durationMs: number) => { left: string; width: string };
  selected: boolean;
  onSelect: (index: number) => void;
}) {
  const kind = kindOf(record.type);
  const failed = record.status === "error";
  const style = position(record.ts, record.durationMs);

  return (
    <li>
      <button
        onClick={() => onSelect(record.index)}
        aria-current={selected ? "true" : undefined}
        className={cn(
          "hover:bg-secondary/60 group flex w-full items-center gap-2 rounded px-1 py-1 text-left transition-colors",
          selected && "bg-secondary",
        )}
      >
        <span className="flex w-[190px] shrink-0 items-center gap-1.5 overflow-hidden">
          <span
            className="size-1.5 shrink-0 rounded-full"
            style={{ background: failed ? "var(--status-critical)" : kind.color }}
            aria-hidden
          />
          <span className="text-muted-foreground truncate font-mono text-[11px]">
            {record.label ?? kind.label}
          </span>
        </span>

        <span className="relative h-4 min-w-0 flex-1 overflow-hidden rounded-sm">
          <span
            className="absolute inset-y-[3px] rounded-[2px]"
            style={{
              ...style,
              background: failed ? "var(--status-critical)" : kind.color,
              opacity: record.durationMs > 0 ? 0.85 : 1,
            }}
            aria-hidden
          />
        </span>

        <span className="stat-value text-muted-foreground w-16 shrink-0 text-right text-[11px]">
          {record.durationMs > 0 ? formatMs(record.durationMs) : ""}
        </span>
      </button>
    </li>
  );
}

/**
 * Records that belong to no exchange.
 *
 * Session-level discovery runs before any user message and is parented to
 * nothing, so it would silently vanish if only the exchange tree were drawn.
 */
function OrphanRows({
  log,
  position,
  selected,
  onSelect,
}: {
  log: DebugLog;
  position: (ts: number, durationMs: number) => { left: string; width: string };
  selected?: number;
  onSelect: (index: number) => void;
}) {
  const claimed = useMemo(() => {
    const set = new Set<number>();
    for (const turn of log.turns) for (const i of turn.children) set.add(i);
    // The opener is drawn as the exchange header, not as one of its own rows.
    for (const turn of log.turns) {
      const opener = log.records.find((r) => r.spanId === turn.spanId);
      if (opener) set.add(opener.index);
    }
    return set;
  }, [log]);

  const orphans = log.records.filter(
    (r) => !claimed.has(r.index) && r.type !== "turn_start" && r.type !== "turn_end",
  );
  if (orphans.length === 0) return null;

  return (
    <section className="space-y-1">
      <h3 className="text-muted-foreground px-1 text-xs font-medium">
        Session level · {orphans.length} record{orphans.length === 1 ? "" : "s"}
      </h3>
      <ol className="space-y-px">
        {orphans.map((r) => (
          <Row
            key={r.index}
            record={r}
            position={position}
            selected={selected === r.index}
            onSelect={onSelect}
          />
        ))}
      </ol>
    </section>
  );
}

/** Four ticks; more would compete with the bars for attention. */
function TimeAxis({ span }: { span: number }) {
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  return (
    <div className="flex items-center gap-2 px-1">
      <span className="w-[190px] shrink-0" />
      <div className="relative h-4 min-w-0 flex-1">
        {ticks.map((t) => (
          <span
            key={t}
            className="text-muted-foreground/70 absolute top-0 font-mono text-[10px]"
            style={{
              left: `${t * 100}%`,
              transform: t === 1 ? "translateX(-100%)" : t === 0 ? "none" : "translateX(-50%)",
            }}
          >
            {formatMs(span * t)}
          </span>
        ))}
      </div>
      <span className="w-16 shrink-0" />
    </div>
  );
}
