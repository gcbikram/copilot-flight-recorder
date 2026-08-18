import type { DebugRecordType } from "@/lib/readers/debug-log";

/**
 * How each record type is named and coloured, in one place.
 *
 * Colour here is categorical, not sequential — a record type has no magnitude,
 * so the series slots are assigned once and every view reads them from here.
 * Two views that coloured `tool_call` differently would read as two different
 * things happening.
 *
 * `var(--chart-N)` rather than a literal: the palette is tuned as a set and
 * inverts correctly between the graphite and daylight themes, which a hardcoded
 * oklch would not.
 */
export type RecordKind = {
  label: string;
  /** One-line explanation, shown where the stream is filtered. */
  hint: string;
  color: string;
  /** Types that consume wall-clock time get a duration bar in the waterfall. */
  timed: boolean;
};

export const RECORD_KINDS: Record<DebugRecordType | "unknown", RecordKind> = {
  llm_request: {
    label: "Model call",
    hint: "A request to the model, with tokens and time to first token",
    color: "var(--chart-2)",
    timed: true,
  },
  tool_call: {
    label: "Tool call",
    hint: "A tool the agent invoked, with arguments and result",
    color: "var(--chart-1)",
    timed: true,
  },
  agent_response: {
    label: "Response",
    hint: "What the model replied, and its reasoning",
    color: "var(--chart-4)",
    timed: false,
  },
  user_message: {
    label: "User message",
    hint: "What you asked — opens the exchange every other record hangs off",
    color: "var(--chart-3)",
    timed: false,
  },
  hook: {
    label: "Hook",
    hint: "A configured hook that ran, with its command and result",
    color: "var(--chart-5)",
    timed: true,
  },
  discovery: {
    label: "Discovery",
    hint: "Prompt files, agents and instructions the editor located",
    color: "var(--series-2)",
    timed: false,
  },
  generic: {
    label: "Event",
    hint: "Everything the extension logged that has no richer type",
    color: "var(--series-3)",
    timed: false,
  },
  turn_start: {
    label: "Iteration start",
    hint: "Start of one pass round the agent loop",
    color: "var(--series-4)",
    timed: false,
  },
  turn_end: {
    label: "Iteration end",
    hint: "End of one pass round the agent loop",
    color: "var(--series-4)",
    timed: false,
  },
  session_start: {
    label: "Session start",
    hint: "Written whether or not logging is on, and again on reopen",
    color: "var(--muted-foreground)",
    timed: false,
  },
  unknown: {
    label: "Unrecognised",
    hint: "A record type this reader has not seen before",
    color: "var(--muted-foreground)",
    timed: false,
  },
};

export function kindOf(type: string): RecordKind {
  return RECORD_KINDS[type as DebugRecordType] ?? RECORD_KINDS.unknown;
}

/** `1.2s`, `340ms` — durations here span microseconds to minutes. */
export function formatMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const m = Math.floor(ms / 60_000);
  return `${m}m ${Math.round((ms % 60_000) / 1000)}s`;
}

export function formatChars(n: number): string {
  if (n < 1000) return `${n}`;
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}
