import {
  arr,
  basename,
  commandLineOf,
  extname,
  num,
  pathOf,
  rec,
  textOf,
  type AnyRec,
} from "@/lib/readers/fields";
import type {
  CompactionStats,
  FileEdit,
  PromptSlice,
  SessionInsights,
  SubagentRun,
  TerminalRun,
  TerminalStats,
  TodoStats,
  TurnOutcome,
  TurnRecord,
} from "@/lib/types";

/**
 * Everything the session files record beyond tokens and cost.
 *
 * This is kept apart from the token/pricing reader deliberately: none of it
 * feeds a billing figure, so a parsing mistake here can never corrupt a cost.
 * Feed it one request at a time, then call `finish()`.
 */
export class InsightsCollector {
  private turns: TurnRecord[] = [];
  private files = new Map<string, FileEdit>();
  private verbs = new Map<string, { count: number; failed: number; totalMs: number }>();
  private runs: TerminalRun[] = [];
  private subagents: SubagentRun[] = [];
  private versions = new Set<string>();
  private promptTotals = new Map<string, { category: string; label: string; pct: number }>();
  private promptSamples = 0;
  private todos: TodoStats = { snapshots: 0, completed: 0, inProgress: 0, notStarted: 0 };
  private compaction: CompactionStats = {
    count: 0,
    tokens: 0,
    ms: 0,
    models: [],
    background: 0,
  };
  private compactionModels = new Set<string>();
  private toolInputRetries = 0;
  private thinkingChars = 0;

  /** `parts` is the deduped tool-invocation list for this request. */
  addRequest(req: AnyRec, parts: AnyRec[], at: number, modelId: string | undefined) {
    const result = rec(req.result);
    const meta = rec(result.metadata);
    const timings = rec(result.timings);
    const rounds = arr(meta.toolCallRounds);

    this.turns.push({
      at,
      modelId,
      durationMs: num(timings.totalElapsed) || num(req.elapsedMs) || undefined,
      ttftMs: num(timings.firstProgress) || undefined,
      rounds: rounds.length || undefined,
      outcome: outcomeOf(rec(result.errorDetails)),
      systemInitiated: req.isSystemInitiated === true,
    });

    const version = rec(req.agent).extensionVersion;
    if (typeof version === "string" && version) this.versions.add(version);

    this.addEditedFiles(arr(req.editedFileEvents));
    this.addPromptSlices(arr(req.promptTokenDetails));
    this.addRounds(rounds);
    this.addSummaries(arr(meta.summaries));
    this.addToolParts(parts);
  }

  /**
   * `eventKind` 1 is a change the agent made and 3 is the user undoing one.
   * Anything else is a move or rename, which is churn but not authorship, so it
   * counts toward neither.
   */
  private addEditedFiles(events: unknown[]) {
    for (const e of events) {
      const ev = rec(e);
      const p = pathOf(ev.uri);
      if (!p) continue;
      const cur = this.files.get(p) ?? { path: p, ext: extname(p), edits: 0, undos: 0 };
      if (num(ev.eventKind) === 3) cur.undos++;
      else if (num(ev.eventKind) === 1) cur.edits++;
      this.files.set(p, cur);
    }
  }

  /**
   * `percentageOfPrompt` is a share of one request, so shares are summed and
   * divided by the number of contributing requests rather than added up.
   */
  private addPromptSlices(details: unknown[]) {
    if (details.length === 0) return;
    this.promptSamples++;
    for (const d of details) {
      const slice = rec(d);
      const category = typeof slice.category === "string" ? slice.category : "Other";
      const label = typeof slice.label === "string" ? slice.label : "Unlabelled";
      const key = `${category}/${label}`;
      const cur = this.promptTotals.get(key) ?? { category, label, pct: 0 };
      cur.pct += num(slice.percentageOfPrompt);
      this.promptTotals.set(key, cur);
    }
  }

  private addRounds(rounds: unknown[]) {
    for (const r of rounds) {
      const round = rec(r);
      this.toolInputRetries += num(round.toolInputRetry);
      // `thinking.tokens` is always zero in these files, so the reasoning text
      // itself is the only measure of how much the model thought.
      this.thinkingChars += textOf(rec(round.thinking).text).length;
    }
  }

  private addSummaries(summaries: unknown[]) {
    for (const s of summaries) {
      const sum = rec(s);
      const usage = rec(sum.usage);
      this.compaction.count++;
      this.compaction.tokens += num(usage.prompt_tokens) + num(usage.completion_tokens);
      this.compaction.ms += num(sum.durationMs);
      if (sum.source === "background") this.compaction.background++;
      if (typeof sum.model === "string" && sum.model) this.compactionModels.add(sum.model);
    }
  }

  private addToolParts(parts: AnyRec[]) {
    for (const part of parts) {
      const specific = rec(part.toolSpecificData);
      if (specific.kind === "terminal") this.addTerminalRun(specific);
      else if (specific.kind === "subagent") this.addSubagent(specific);
      else if (specific.kind === "todoList") this.addTodoList(arr(specific.todoList));
    }
  }

  private addTerminalRun(specific: AnyRec) {
    const state = rec(specific.terminalCommandState);
    const commandLine = commandLineOf(specific.commandLine);
    const exitCode = typeof state.exitCode === "number" ? state.exitCode : undefined;
    const durationMs = num(state.duration) || undefined;
    const failed = exitCode !== undefined && exitCode !== 0;
    const cwd = pathOf(specific.cwd);

    const run: TerminalRun = {
      commandLine,
      verb: verbOf(commandLine),
      cwd: cwd ? basename(cwd) : undefined,
      exitCode,
      durationMs,
      isBackground: specific.isBackground === true,
      // The presence of a reason is the signal — its text names which rule
      // fired, which the session view shows but the rollup does not need.
      autoApproved: Boolean(textOf(specific.autoApproveInfo)),
    };
    this.runs.push(run);

    const cur = this.verbs.get(run.verb) ?? { count: 0, failed: 0, totalMs: 0 };
    cur.count++;
    if (failed) cur.failed++;
    cur.totalMs += durationMs ?? 0;
    this.verbs.set(run.verb, cur);
  }

  private addSubagent(specific: AnyRec) {
    this.subagents.push({
      agentName: typeof specific.agentName === "string" ? specific.agentName : "unnamed",
      modelName: typeof specific.modelName === "string" ? specific.modelName : undefined,
      credits: num(specific.credits),
    });
  }

  private addTodoList(list: unknown[]) {
    this.todos.snapshots++;
    // Only the last snapshot of a session describes the final plan, but every
    // snapshot is counted: the question these answer is how much of the work
    // the agent planned actually got closed out, across the whole session.
    for (const t of list) {
      const status = rec(t).status;
      if (status === "completed") this.todos.completed++;
      else if (status === "in-progress") this.todos.inProgress++;
      else this.todos.notStarted++;
    }
  }

  finish(): SessionInsights {
    const runs = this.runs;
    const terminal: TerminalStats = {
      runs: runs.length,
      failed: runs.filter((r) => r.exitCode !== undefined && r.exitCode !== 0).length,
      backgrounded: runs.filter((r) => r.isBackground).length,
      autoApproved: runs.filter((r) => r.autoApproved).length,
      totalMs: runs.reduce((sum, r) => sum + (r.durationMs ?? 0), 0),
      verbs: [...this.verbs.entries()]
        .map(([verb, v]) => ({ verb, ...v }))
        .sort((a, b) => b.count - a.count),
      slowest: [...runs]
        .filter((r) => (r.durationMs ?? 0) > 0)
        .sort((a, b) => (b.durationMs ?? 0) - (a.durationMs ?? 0))
        .slice(0, 5),
    };

    const promptSlices: PromptSlice[] =
      this.promptSamples === 0
        ? []
        : [...this.promptTotals.values()]
            .map((s) => ({ ...s, pct: s.pct / this.promptSamples }))
            .sort((a, b) => b.pct - a.pct);

    return {
      turns: this.turns,
      fileEdits: [...this.files.values()].sort(
        (a, b) => b.edits + b.undos - (a.edits + a.undos),
      ),
      terminal,
      compaction: { ...this.compaction, models: [...this.compactionModels] },
      promptSlices,
      subagents: this.subagents,
      todos: this.todos,
      toolInputRetries: this.toolInputRetries,
      thinkingChars: this.thinkingChars,
      extensionVersions: [...this.versions],
    };
  }
}

function outcomeOf(errorDetails: AnyRec): TurnOutcome {
  if (Object.keys(errorDetails).length === 0) return "ok";
  if (errorDetails.isQuotaExceeded === true) return "quotaExceeded";
  if (errorDetails.isRateLimited === true) return "rateLimited";

  const code = typeof errorDetails.code === "string" ? errorDetails.code : "";
  switch (code) {
    case "canceled":
      return "canceled";
    case "rateLimited":
      return "rateLimited";
    case "quota_exceeded":
      return "quotaExceeded";
    case "length":
      return "length";
    case "filtered":
    case "responsibleAiPolicyViolation":
      return "filtered";
    default:
      break;
  }
  // A cancellation is often recorded with only a message.
  return /^cancel/i.test(textOf(errorDetails.message)) ? "canceled" : "failed";
}

/** Navigation, not work — almost every command in the corpus is prefixed with it. */
const NAVIGATION = new Set(["cd", "set-location", "sl", "pushd", "popd", "chdir"]);

/**
 * The tool a command line is really invoking.
 *
 * These are overwhelmingly chained PowerShell one-liners — `Set-Location …;
 * terraform validate; terraform plan` — so the first token is usually `cd` and
 * tells you nothing. The line is split into segments and the first segment that
 * is neither navigation nor an assignment wins, which keeps the counts summing
 * to the number of runs while naming something useful.
 */
function verbOf(commandLine: string): string {
  const line = commandLine.trim();
  if (!line) return "(empty)";

  let fallback = "";
  for (const segment of line.split(/[;|&\n]+/)) {
    const token = segment.trim().split(/\s+/)[0] ?? "";
    const t = token.replace(/^[("'`{]+/, "").toLowerCase();
    if (!t) continue;
    // An assignment, a comment, or a bare variable is never the verb.
    if (t.startsWith("$") || t.startsWith("#") || t.includes("=")) continue;
    if (!fallback) fallback = t;
    if (NAVIGATION.has(t)) continue;
    return t;
  }
  return fallback || "(empty)";
}
