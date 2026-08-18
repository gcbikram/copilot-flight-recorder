import type { SessionSummary, ToolCategory, TurnOutcome } from "@/lib/types";
import { modelDisplayName } from "@/lib/pricing/engine";

export type ActivityPoint = {
  date: string; // YYYY-MM-DD
  tokens: number;
  usd: number;
  sessions: number;
  turns: number;
};

export type NamedValue = { name: string; value: number; secondary?: number };

/** Wall-clock spent waiting on the model, and how it was distributed. */
export type LatencyStats = {
  /** Sum of every recorded turn duration, ms. */
  totalWaitMs: number;
  ttftP50: number;
  ttftP90: number;
  durationP50: number;
  durationP90: number;
  durationMax: number;
  /** Turns that recorded a duration at all. */
  sampled: number;
  ttftBuckets: NamedValue[];
  durationBuckets: NamedValue[];
  /** Median turn duration per model; `secondary` is the turn count. */
  byModel: NamedValue[];
};

export type EditStats = {
  edits: number;
  undos: number;
  files: number;
  /** `value` is edits, `secondary` is undos. */
  byExtension: NamedValue[];
  hottest: NamedValue[];
};

export type TerminalSummary = {
  runs: number;
  failed: number;
  autoApproved: number;
  backgrounded: number;
  totalMs: number;
  /** `value` is runs, `secondary` is failures. */
  verbs: NamedValue[];
  /** `value` is total seconds spent in that command. */
  slowestVerbs: NamedValue[];
};

export type LoopStats = {
  rounds: number;
  p50: number;
  p90: number;
  max: number;
  retries: number;
  buckets: NamedValue[];
};

export type CompactionSummary = {
  count: number;
  tokens: number;
  ms: number;
  sessions: number;
};

export type TodoSummary = {
  completed: number;
  inProgress: number;
  notStarted: number;
  completionPct: number;
};

export type Analytics = {
  activity: ActivityPoint[];
  tokenMix: { input: number; cached: number; output: number };
  topWorkspaces: NamedValue[];
  toolCategories: NamedValue[];
  models: NamedValue[];
  contextBuckets: NamedValue[];
  peakDay: ActivityPoint | null;
  rangeLabel: string;
  latency: LatencyStats;
  edits: EditStats;
  terminal: TerminalSummary;
  loop: LoopStats;
  compaction: CompactionSummary;
  /** Turn outcomes other than `ok`, most frequent first. */
  failures: NamedValue[];
  okTurns: number;
  promptSlices: NamedValue[];
  subagents: NamedValue[];
  todos: TodoSummary;
  /** 7 x 24 grid of turn counts, row-major from Sunday. */
  heatmap: number[];
  heatmapPeak: number;
  versions: NamedValue[];
  thinkingChars: number;
  systemInitiated: number;
};

const DAY_MS = 86_400_000;

function dayKey(iso: string): string {
  return iso.slice(0, 10);
}

/**
 * Aggregates for the dashboard.
 *
 * `days = 0` means the whole observed history. Every chart on the page reads
 * from one call, so a single range control scopes all of them consistently.
 */
export function buildAnalytics(
  rows: SessionSummary[],
  days: number,
  now: number,
): Analytics {
  // `now` is passed in rather than read here: this runs during both the server
  // render and hydration of a client component, and two different clocks would
  // scope the range differently and mismatch.
  const cutoff = days > 0 ? now - days * DAY_MS : 0;
  const scoped = rows.filter((r) => new Date(r.updatedAt).getTime() >= cutoff);

  // ---- activity, bucketed by day with no gaps -------------------------------
  const byDay = new Map<string, ActivityPoint>();
  for (const r of scoped) {
    const key = dayKey(r.updatedAt);
    const u = r.totals.usage;
    const cur =
      byDay.get(key) ?? { date: key, tokens: 0, usd: 0, sessions: 0, turns: 0 };
    cur.tokens += u.input + u.cachedInput + u.output;
    cur.usd += r.totals.billableUsd;
    cur.sessions += 1;
    cur.turns += r.totals.turnCount;
    byDay.set(key, cur);
  }

  const keys = [...byDay.keys()].sort();
  const activity: ActivityPoint[] = [];
  if (keys.length > 0) {
    // Fill empty days so the x-axis is a real timeline, not a list of events.
    const start = new Date(`${keys[0]}T00:00:00Z`).getTime();
    const end = new Date(`${keys[keys.length - 1]}T00:00:00Z`).getTime();
    const span = Math.round((end - start) / DAY_MS);
    // Guard against a pathological range blowing up the series.
    if (span >= 0 && span < 800) {
      for (let t = start; t <= end; t += DAY_MS) {
        const key = new Date(t).toISOString().slice(0, 10);
        activity.push(
          byDay.get(key) ?? { date: key, tokens: 0, usd: 0, sessions: 0, turns: 0 },
        );
      }
    } else {
      for (const k of keys) activity.push(byDay.get(k)!);
    }
  }

  // ---- token mix ------------------------------------------------------------
  const tokenMix = { input: 0, cached: 0, output: 0 };
  for (const r of scoped) {
    const u = r.totals.usage;
    if (u.source === "estimated") continue; // never mix estimates into real totals
    tokenMix.input += u.input;
    tokenMix.cached += u.cachedInput;
    tokenMix.output += u.output;
  }

  // ---- workspaces by spend --------------------------------------------------
  const wsMap = new Map<string, { usd: number; tokens: number }>();
  for (const r of scoped) {
    const name = r.workspaceName ?? "(no folder)";
    const cur = wsMap.get(name) ?? { usd: 0, tokens: 0 };
    const u = r.totals.usage;
    cur.usd += r.totals.billableUsd;
    cur.tokens += u.input + u.cachedInput + u.output;
    wsMap.set(name, cur);
  }
  const topWorkspaces = [...wsMap.entries()]
    .map(([name, v]) => ({ name, value: v.usd, secondary: v.tokens }))
    .filter((w) => w.value > 0 || w.secondary > 0)
    .sort((a, b) => b.value - a.value || b.secondary - a.secondary)
    .slice(0, 8);

  // ---- tool categories ------------------------------------------------------
  const catMap = new Map<ToolCategory, number>();
  for (const r of scoped) {
    for (const t of r.toolUsage) {
      catMap.set(t.category, (catMap.get(t.category) ?? 0) + t.count);
    }
  }
  const toolCategories = [...catMap.entries()]
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value);

  // ---- models ---------------------------------------------------------------
  const modelMap = new Map<string, { turns: number; usd: number }>();
  for (const r of scoped) {
    for (const m of r.modelUsage) {
      const label = modelDisplayName(m.modelId);
      const cur = modelMap.get(label) ?? { turns: 0, usd: 0 };
      cur.turns += m.turns;
      cur.usd += m.billable ? m.usd : 0;
      modelMap.set(label, cur);
    }
  }
  const models = [...modelMap.entries()]
    .map(([name, v]) => ({ name, value: v.turns, secondary: v.usd }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);

  // ---- how full the context got --------------------------------------------
  const buckets = [
    { name: "0–25%", value: 0 },
    { name: "25–50%", value: 0 },
    { name: "50–75%", value: 0 },
    { name: "75–90%", value: 0 },
    { name: "90–100%", value: 0 },
  ];
  for (const r of scoped) {
    if (!r.contextFill) continue;
    const pct = (r.contextFill.used / r.contextFill.limit) * 100;
    const i = pct < 25 ? 0 : pct < 50 ? 1 : pct < 75 ? 2 : pct < 90 ? 3 : 4;
    buckets[i].value++;
  }

  const peakDay =
    activity.length > 0
      ? activity.reduce((a, b) => (b.tokens > a.tokens ? b : a), activity[0])
      : null;

  return {
    activity,
    tokenMix,
    topWorkspaces,
    toolCategories,
    models,
    contextBuckets: buckets,
    peakDay,
    rangeLabel: days > 0 ? `last ${days} days` : "all time",
    ...buildInsightAnalytics(scoped),
  };
}

/* ------------------------------------------------------------------ *
 * Everything the session files record beyond tokens and cost.
 * ------------------------------------------------------------------ */

type InsightAnalytics = Pick<
  Analytics,
  | "latency"
  | "edits"
  | "terminal"
  | "loop"
  | "compaction"
  | "failures"
  | "okTurns"
  | "promptSlices"
  | "subagents"
  | "todos"
  | "heatmap"
  | "heatmapPeak"
  | "versions"
  | "thinkingChars"
  | "systemInitiated"
>;

/** Sorted-sample quantile; `q` in 0..1. Returns 0 for an empty sample. */
function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

/** Count samples into half-open buckets defined by their upper edges. */
function bucketise(
  values: number[],
  edges: { label: string; max: number }[],
): NamedValue[] {
  const out = edges.map((e) => ({ name: e.label, value: 0 }));
  for (const v of values) {
    const i = edges.findIndex((e) => v < e.max);
    out[i === -1 ? out.length - 1 : i].value++;
  }
  return out;
}

const TTFT_EDGES = [
  { label: "<2s", max: 2_000 },
  { label: "2–5s", max: 5_000 },
  { label: "5–15s", max: 15_000 },
  { label: "15–60s", max: 60_000 },
  { label: "≥60s", max: Infinity },
];

const DURATION_EDGES = [
  { label: "<15s", max: 15_000 },
  { label: "15–60s", max: 60_000 },
  { label: "1–5m", max: 300_000 },
  { label: "5–15m", max: 900_000 },
  { label: "15–60m", max: 3_600_000 },
  { label: "≥1h", max: Infinity },
];

const ROUND_EDGES = [
  { label: "1", max: 2 },
  { label: "2–3", max: 4 },
  { label: "4–7", max: 8 },
  { label: "8–15", max: 16 },
  { label: "16–31", max: 32 },
  { label: "32–63", max: 64 },
  { label: "≥64", max: Infinity },
];

const OUTCOME_LABELS: Record<Exclude<TurnOutcome, "ok">, string> = {
  canceled: "Cancelled",
  rateLimited: "Rate limited",
  quotaExceeded: "Quota exceeded",
  length: "Hit length limit",
  filtered: "Filtered",
  failed: "Failed",
};

function buildInsightAnalytics(scoped: SessionSummary[]): InsightAnalytics {
  const ttft: number[] = [];
  const durations: number[] = [];
  const rounds: number[] = [];
  const perModel = new Map<string, number[]>();
  const heatmap = new Array<number>(7 * 24).fill(0);

  const extMap = new Map<string, { edits: number; undos: number }>();
  const fileMap = new Map<string, { edits: number; undos: number }>();
  let edits = 0;
  let undos = 0;

  const verbMap = new Map<string, { count: number; failed: number; totalMs: number }>();
  const terminal: TerminalSummary = {
    runs: 0,
    failed: 0,
    autoApproved: 0,
    backgrounded: 0,
    totalMs: 0,
    verbs: [],
    slowestVerbs: [],
  };

  const compaction: CompactionSummary = { count: 0, tokens: 0, ms: 0, sessions: 0 };
  const outcomeMap = new Map<TurnOutcome, number>();
  const sliceMap = new Map<string, { total: number; n: number }>();
  const agentMap = new Map<string, { calls: number; credits: number }>();
  const versionMap = new Map<string, number>();
  const todos: TodoSummary = {
    completed: 0,
    inProgress: 0,
    notStarted: 0,
    completionPct: 0,
  };

  let retries = 0;
  let thinkingChars = 0;
  let systemInitiated = 0;

  for (const r of scoped) {
    const ins = r.insights;
    // Sessions cached before this field existed, and any session the reader
    // could only partially parse, simply contribute nothing.
    if (!ins) continue;

    for (const t of ins.turns) {
      if (t.ttftMs) ttft.push(t.ttftMs);
      if (t.durationMs) {
        durations.push(t.durationMs);
        const label = modelDisplayName(t.modelId);
        const list = perModel.get(label);
        if (list) list.push(t.durationMs);
        else perModel.set(label, [t.durationMs]);
      }
      if (t.rounds) rounds.push(t.rounds);
      if (t.systemInitiated) systemInitiated++;
      outcomeMap.set(t.outcome, (outcomeMap.get(t.outcome) ?? 0) + 1);
      if (t.at > 0) {
        const d = new Date(t.at);
        heatmap[d.getDay() * 24 + d.getHours()]++;
      }
    }

    for (const f of ins.fileEdits) {
      edits += f.edits;
      undos += f.undos;
      const ext = extMap.get(f.ext) ?? { edits: 0, undos: 0 };
      ext.edits += f.edits;
      ext.undos += f.undos;
      extMap.set(f.ext, ext);
      // Keyed by basename: the same file in two clones of a repo is the same
      // file for the purpose of "what does the agent keep rewriting".
      const name = f.path.split(/[\\/]/).pop() ?? f.path;
      const hot = fileMap.get(name) ?? { edits: 0, undos: 0 };
      hot.edits += f.edits;
      hot.undos += f.undos;
      fileMap.set(name, hot);
    }

    terminal.runs += ins.terminal.runs;
    terminal.failed += ins.terminal.failed;
    terminal.autoApproved += ins.terminal.autoApproved;
    terminal.backgrounded += ins.terminal.backgrounded;
    terminal.totalMs += ins.terminal.totalMs;
    for (const v of ins.terminal.verbs) {
      const cur = verbMap.get(v.verb) ?? { count: 0, failed: 0, totalMs: 0 };
      cur.count += v.count;
      cur.failed += v.failed;
      cur.totalMs += v.totalMs;
      verbMap.set(v.verb, cur);
    }

    if (ins.compaction.count > 0) {
      compaction.sessions++;
      compaction.count += ins.compaction.count;
      compaction.tokens += ins.compaction.tokens;
      compaction.ms += ins.compaction.ms;
    }

    for (const s of ins.promptSlices) {
      const cur = sliceMap.get(s.label) ?? { total: 0, n: 0 };
      cur.total += s.pct;
      cur.n++;
      sliceMap.set(s.label, cur);
    }

    for (const a of ins.subagents) {
      const cur = agentMap.get(a.agentName) ?? { calls: 0, credits: 0 };
      cur.calls++;
      cur.credits += a.credits;
      agentMap.set(a.agentName, cur);
    }

    for (const v of ins.extensionVersions) {
      versionMap.set(v, (versionMap.get(v) ?? 0) + 1);
    }

    todos.completed += ins.todos.completed;
    todos.inProgress += ins.todos.inProgress;
    todos.notStarted += ins.todos.notStarted;
    retries += ins.toolInputRetries;
    thinkingChars += ins.thinkingChars;
  }

  const sortedTtft = [...ttft].sort((a, b) => a - b);
  const sortedDur = [...durations].sort((a, b) => a - b);
  const sortedRounds = [...rounds].sort((a, b) => a - b);

  terminal.verbs = [...verbMap.entries()]
    .map(([name, v]) => ({ name, value: v.count, secondary: v.failed }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 10);
  terminal.slowestVerbs = [...verbMap.entries()]
    .filter(([, v]) => v.totalMs > 0)
    .map(([name, v]) => ({ name, value: Math.round(v.totalMs / 1000), secondary: v.count }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);

  const todoTotal = todos.completed + todos.inProgress + todos.notStarted;
  todos.completionPct = todoTotal ? (todos.completed / todoTotal) * 100 : 0;

  return {
    latency: {
      totalWaitMs: durations.reduce((a, b) => a + b, 0),
      ttftP50: quantile(sortedTtft, 0.5),
      ttftP90: quantile(sortedTtft, 0.9),
      durationP50: quantile(sortedDur, 0.5),
      durationP90: quantile(sortedDur, 0.9),
      durationMax: sortedDur[sortedDur.length - 1] ?? 0,
      sampled: durations.length,
      ttftBuckets: bucketise(ttft, TTFT_EDGES),
      durationBuckets: bucketise(durations, DURATION_EDGES),
      byModel: [...perModel.entries()]
        // A model with one slow turn is noise, not a trend.
        .filter(([, xs]) => xs.length >= 3)
        .map(([name, xs]) => ({
          name,
          value: quantile([...xs].sort((a, b) => a - b), 0.5),
          secondary: xs.length,
        }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 8),
    },
    edits: {
      edits,
      undos,
      files: fileMap.size,
      byExtension: [...extMap.entries()]
        .map(([name, v]) => ({ name, value: v.edits, secondary: v.undos }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 10),
      hottest: [...fileMap.entries()]
        .map(([name, v]) => ({ name, value: v.edits, secondary: v.undos }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 10),
    },
    terminal,
    loop: {
      rounds: rounds.reduce((a, b) => a + b, 0),
      p50: quantile(sortedRounds, 0.5),
      p90: quantile(sortedRounds, 0.9),
      max: sortedRounds[sortedRounds.length - 1] ?? 0,
      retries,
      buckets: bucketise(rounds, ROUND_EDGES),
    },
    compaction,
    failures: [...outcomeMap.entries()]
      .filter(([code]) => code !== "ok")
      .map(([code, value]) => ({
        name: OUTCOME_LABELS[code as Exclude<TurnOutcome, "ok">] ?? code,
        value,
      }))
      .sort((a, b) => b.value - a.value),
    okTurns: outcomeMap.get("ok") ?? 0,
    promptSlices: [...sliceMap.entries()]
      .map(([name, v]) => ({ name, value: v.total / v.n }))
      .sort((a, b) => b.value - a.value),
    subagents: [...agentMap.entries()]
      .map(([name, v]) => ({ name, value: v.calls, secondary: v.credits }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8),
    todos,
    heatmap,
    heatmapPeak: Math.max(...heatmap, 0),
    versions: [...versionMap.entries()]
      .map(([name, value]) => ({ name, value }))
      // Version strings sort naturally enough for a release timeline.
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
    thinkingChars,
    systemInitiated,
  };
}

/** Compact 12-point series for a stat tile sparkline. */
export function sparkSeries(
  activity: ActivityPoint[],
  key: "tokens" | "usd" | "turns",
  points = 12,
): number[] {
  if (activity.length === 0) return [];
  const tail = activity.slice(-points * 3);
  const size = Math.max(1, Math.ceil(tail.length / points));
  const out: number[] = [];
  for (let i = 0; i < tail.length; i += size) {
    out.push(tail.slice(i, i + size).reduce((sum, p) => sum + p[key], 0));
  }
  return out.slice(-points);
}
