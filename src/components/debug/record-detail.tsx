"use client";

import { useEffect, useState } from "react";
import { Download, X } from "lucide-react";
import type { DebugLog, DebugRecord } from "@/lib/readers/debug-log";
import { call } from "@/webview/rpc";
import { formatChars, formatMs, kindOf } from "@/components/debug/record-kind";
import { cn } from "@/lib/utils";

/**
 * Everything one record holds.
 *
 * The page carries excerpts — a single `inputMessages` attribute already runs
 * to kilobytes and a session's worth would dwarf the rest of the payload — so
 * the untruncated text is fetched when a record is actually opened. Each
 * attribute states what is being withheld until then, rather than trailing off
 * into an ellipsis that could be mistaken for the real end of the text.
 */
export function RecordDetail({
  sessionId,
  log,
  index,
  onClose,
}: {
  sessionId: string;
  log: DebugLog;
  index: number;
  onClose: () => void;
}) {
  const record = log.records[index];
  const [full, setFull] = useState<Record<string, string> | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");

  // A different record means the previously fetched text no longer applies.
  useEffect(() => {
    setFull(null);
    setState("idle");
  }, [index]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!record) return null;
  const kind = kindOf(record.type);

  const loadFull = async () => {
    setState("loading");
    try {
      const content = await call("sessions.debugRecord", { id: sessionId, index });
      if (!content) throw new Error("record not found");
      setFull(content);
      setState("idle");
    } catch {
      setState("failed");
    }
  };

  const truncated = Object.values(record.text).some((e) => e.fullLength > e.text.length);
  const entries = Object.entries(record.text);

  return (
    <aside className="panel flex h-full flex-col overflow-hidden">
      <header className="border-border/60 flex items-start gap-3 border-b px-4 py-3">
        <span
          className="mt-1 size-2 shrink-0 rounded-full"
          style={{
            background:
              record.status === "error" ? "var(--status-critical)" : kind.color,
          }}
          aria-hidden
        />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold">{record.label ?? kind.label}</h3>
          <p className="text-muted-foreground mt-0.5 font-mono text-[11px]">
            {kind.label} · {formatMs(record.durationMs)} ·{" "}
            {new Date(record.ts).toLocaleTimeString()}
            {record.status !== "ok" ? ` · ${record.status}` : ""}
          </p>
        </div>
        <button
          onClick={onClose}
          aria-label="Close record"
          className="text-muted-foreground hover:text-foreground hover:bg-secondary rounded p-1 transition-colors"
        >
          <X className="size-4" />
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
        <Meta record={record} />

        {entries.length === 0 ? (
          <p className="text-muted-foreground text-xs">
            This record carries no text attributes.
          </p>
        ) : (
          entries.map(([key, value]) => (
            <Attribute
              key={key}
              name={key}
              excerpt={value}
              full={full?.[key]}
            />
          ))
        )}

        {truncated && !full ? (
          <button
            onClick={loadFull}
            disabled={state === "loading"}
            className="text-muted-foreground hover:text-foreground border-border hover:bg-secondary flex items-center gap-1.5 rounded border px-2 py-1 font-mono text-[10px] transition-colors disabled:opacity-50"
          >
            <Download className="size-3" />
            {state === "loading" ? "loading…" : "load full content"}
          </button>
        ) : null}
        {state === "failed" ? (
          <p className="text-status-critical text-[11px]">
            Could not load the full record.
          </p>
        ) : null}
      </div>
    </aside>
  );
}

/** The identifiers, which are what make a record locatable in the raw file. */
function Meta({ record }: { record: DebugRecord }) {
  const rows: [string, string][] = [
    ["record", `#${record.index}`],
    ["span", record.spanId],
  ];
  if (record.parentSpanId) rows.push(["parent", record.parentSpanId]);

  return (
    <dl className="border-border/60 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-b pb-3">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground text-[10px] tracking-wider uppercase">
            {k}
          </dt>
          <dd className="font-mono text-[11px] break-all">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Attribute({
  name,
  excerpt,
  full,
}: {
  name: string;
  excerpt: { text: string; fullLength: number };
  full?: string;
}) {
  const text = full ?? excerpt.text;
  const withheld = full ? 0 : excerpt.fullLength - excerpt.text.length;
  const pretty = maybePretty(text);

  return (
    <section className="space-y-1">
      <div className="flex items-baseline justify-between gap-2">
        <h4 className="font-mono text-[11px] font-medium">{name}</h4>
        <span className="text-muted-foreground/70 stat-value text-[10px]">
          {formatChars(excerpt.fullLength)} chars
        </span>
      </div>
      <pre
        className={cn(
          "bg-surface-2/60 border-border/60 max-h-80 overflow-auto rounded border p-2",
          "font-mono text-[11px] leading-relaxed whitespace-pre-wrap",
        )}
      >
        {pretty}
      </pre>
      {withheld > 0 ? (
        <p className="text-muted-foreground/70 text-[10px]">
          {formatChars(withheld)} more characters not shown
        </p>
      ) : null}
    </section>
  );
}

/**
 * Several attributes are JSON serialised into a string — `requestShape`,
 * `requestOptions`, tool arguments. Re-indenting them is the difference between
 * a readable payload and one long line, and anything that is not JSON is
 * returned untouched.
 */
function maybePretty(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return text;
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return text;
  }
}
