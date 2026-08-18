import fs from "node:fs";
import { stripBom, type SessionFileRef } from "@/lib/discovery/paths";
import { summariseTurnWire } from "@/lib/readers/wire";
import { normaliseTool } from "@/lib/tools/taxonomy";
import { modelDisplayName, parseModelId, priceMessage } from "@/lib/pricing/engine";
import {
  arr,
  commandLineOf,
  num,
  rec,
  textOf,
  type AnyRec,
} from "@/lib/readers/fields";
import { InsightsCollector } from "@/lib/readers/insights";
import type {
  Message,
  ModelInfo,
  Session,
  SessionStatus,
  ToolCall,
  ToolCategory,
  TokenUsage,
} from "@/lib/types";

/* ------------------------------------------------------------------ *
 * Operation-log replay
 * ------------------------------------------------------------------ */

type Op =
  | { kind: 0; v: unknown }
  | { kind: 1; k: (string | number)[]; v: unknown }
  | { kind: 2; k: (string | number)[]; v: unknown }
  | { kind: 3; k: (string | number)[] };

/**
 * VS Code 1.109+ writes chat sessions as an append-only op log; replaying it
 * yields the same object the older `.json` format stored whole.
 */
export function replaySessionFile(file: string): { obj: AnyRec; issues: number } {
  const raw = stripBom(fs.readFileSync(file, "utf8"));
  let obj: AnyRec = {};
  let issues = 0;

  // A `.json` file is the whole object already.
  if (file.endsWith(".json")) {
    try {
      return { obj: JSON.parse(raw) as AnyRec, issues: 0 };
    } catch {
      return { obj: {}, issues: 1 };
    }
  }

  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let op: Op;
    try {
      op = JSON.parse(line) as Op;
    } catch {
      issues++;
      continue;
    }
    try {
      if (op.kind === 0) obj = op.v as AnyRec;
      else if (op.kind === 1) setPath(obj, op.k, op.v);
      else if (op.kind === 2) pushPath(obj, op.k, op.v);
      else if (op.kind === 3) delPath(obj, op.k);
      else issues++;
    } catch {
      issues++;
    }
  }
  return { obj, issues };
}

function walk(o: AnyRec, k: (string | number)[], create: boolean): AnyRec | null {
  let cur: AnyRec = o;
  for (let i = 0; i < k.length - 1; i++) {
    const key = k[i] as string;
    if (cur[key] == null) {
      if (!create) return null;
      cur[key] = typeof k[i + 1] === "number" ? [] : {};
    }
    cur = cur[key] as AnyRec;
  }
  return cur;
}
function setPath(o: AnyRec, k: (string | number)[], v: unknown) {
  const p = walk(o, k, true);
  if (p) p[k[k.length - 1] as string] = v;
}
function pushPath(o: AnyRec, k: (string | number)[], v: unknown) {
  const p = walk(o, k, true);
  if (!p) return;
  const last = k[k.length - 1] as string;
  if (!Array.isArray(p[last])) p[last] = [];
  const arr = p[last] as unknown[];
  if (Array.isArray(v)) arr.push(...v);
  else arr.push(v);
}
function delPath(o: AnyRec, k: (string | number)[]) {
  const p = walk(o, k, false);
  if (p) delete p[k[k.length - 1] as string];
}

/** Rough token estimate; deliberately cheap and clearly labelled in the UI. */
function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/* ------------------------------------------------------------------ *
 * Normalisation
 * ------------------------------------------------------------------ */

const LIVE_WINDOW_MS = 15 * 60 * 1000;
const IDLE_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Tool invocations for one response.
 *
 * Replaying the op log yields the same invocation more than once — the editor
 * re-serialises a tool call as it progresses, and each write lands as another
 * array entry rather than replacing the previous one. Across the local corpus
 * that is 12,264 records for 7,578 real calls, so counting rows would overstate
 * tool usage by roughly a third.
 *
 * `toolCallId` is unique per invocation (a genuine second call of the same tool
 * gets its own id), so collapsing on it is safe. The last record wins: it is
 * the most complete, carrying the final result and past-tense message.
 */
/** Deduped invocation records as `[callId, part]`, in first-seen order. */
function dedupeToolParts(response: unknown[]): [string, AnyRec][] {
  const byId = new Map<string, AnyRec>();

  for (let i = 0; i < response.length; i++) {
    const p = response[i];
    // The replayed array can be sparse when ops set an index directly.
    if (!p || typeof p !== "object") continue;
    const part = p as AnyRec;
    if (part.kind !== "toolInvocationSerialized") continue;

    // Fall back to the index so an id-less record is never merged with another.
    const key =
      typeof part.toolCallId === "string" && part.toolCallId
        ? part.toolCallId
        : `idx-${i}`;
    byId.set(key, part);
  }

  return [...byId.entries()];
}

/**
 * Whether a tool call succeeded.
 *
 * The top-level `isError` and `isConfirmed` flags are never set to a failing
 * value in these files — across the local corpus they mark 0 of 7,578 calls as
 * failed, which is plainly not what happened. The signals that do fire are
 * `resultDetails.isError` and, for shell runs, a non-zero
 * `terminalCommandState.exitCode`.
 */
function toolSucceeded(part: AnyRec, exitCode: number | undefined): boolean {
  if (rec(part.resultDetails).isError === true) return false;
  if (exitCode !== undefined && exitCode !== 0) return false;
  return part.isError !== true && part.isConfirmed !== false;
}

function toolCallOf(part: AnyRec, key: string): ToolCall {
  const rawToolId = typeof part.toolId === "string" ? part.toolId : "";
  const n = normaliseTool(rawToolId);
  const specific = rec(part.toolSpecificData);
  const state = rec(specific.terminalCommandState);
  // The field is `commandLine`, not `command`, and it is an object rather than
  // a string — reading `specific.command` yielded `undefined` every time.
  const commandLine = commandLineOf(specific.commandLine) || undefined;
  const exitCode = typeof state.exitCode === "number" ? state.exitCode : undefined;

  return {
    id: key,
    rawToolId: rawToolId || "unknown",
    name: n.name,
    category: n.category,
    isMcp: n.isMcp,
    mcpServer: n.mcpServer,
    invocation:
      textOf(part.pastTenseMessage) || textOf(part.invocationMessage) || undefined,
    command: commandLine,
    exitCode,
    durationMs: num(state.duration) || undefined,
    ok: toolSucceeded(part, exitCode),
  };
}

function extractToolCalls(parts: [string, AnyRec][]): ToolCall[] {
  return parts.map(([key, part]) => toolCallOf(part, key));
}

const STRUCTURAL_PARTS = new Set([
  "toolInvocationSerialized",
  "thinking",
  "undoStop",
  "codeblockUri",
  "textEditGroup",
  "prepareToolInvocation",
  "mcpServersStarting",
]);

/** A chunk that is nothing but a code fence, left behind by an inline edit. */
const BARE_FENCE = /^`{3,}[a-z]*$/i;

/**
 * Prose from a response, with the op log's replay artefacts removed.
 *
 * The same markdown chunk is frequently serialised twice in a row (1,187 times
 * across the local corpus), and occasionally a chunk is a longer version of the
 * one before it as the reply streamed in. Joining the array verbatim therefore
 * repeats whole sentences.
 *
 * File edits also leave a pair of empty ``` fences around a `textEditGroup`
 * whose content lives elsewhere; those render as stray backticks.
 */
function extractAssistantText(response: unknown[]): string {
  const chunks: string[] = [];

  for (const p of response) {
    if (!p || typeof p !== "object") continue;
    const part = p as AnyRec;
    if (typeof part.kind === "string" && STRUCTURAL_PARTS.has(part.kind)) continue;

    const t = textOf(part.value ?? part);
    if (!t) continue;

    const trimmed = t.trim();
    if (!trimmed || BARE_FENCE.test(trimmed)) continue;

    const prev = chunks[chunks.length - 1];
    if (prev !== undefined) {
      if (t === prev) continue;
      // A streamed chunk that extends the previous one supersedes it.
      if (t.startsWith(prev)) {
        chunks[chunks.length - 1] = t;
        continue;
      }
    }
    chunks.push(t);
  }

  return chunks.join("").trim();
}

/**
 * Token usage for one user request.
 *
 * Two distinct things live in `result.metadata` and must not be mixed:
 *
 *  - `promptTokens` / `outputTokens` describe the request's own model calls.
 *    `promptTokens` stays under the model's prompt limit, so it is also the
 *    best available measure of how full the context got.
 *  - `summaries[]` are *background compaction* calls — a separate model run
 *    that summarises the conversation when it grows too long. Their usage is
 *    genuinely billable, but it is additional to the request, not part of it.
 *    Folding their `cached_tokens` into the request's own figures inflates
 *    cache reads and makes context fill exceed 100%.
 */
function usageForRequest(req: AnyRec): { usage: TokenUsage; contextTokens: number } {
  const meta = rec(rec(req.result).metadata);
  const promptTokens = num(meta.promptTokens);
  const outputTokens = num(meta.outputTokens) || num(req.completionTokens);

  let summaryInput = 0;
  let summaryCached = 0;
  let summaryOutput = 0;
  let reasoning = 0;

  for (const s of arr(meta.summaries)) {
    const u = rec(rec(s).usage);
    const prompt = num(u.prompt_tokens);
    const cached = num(rec(u.prompt_tokens_details).cached_tokens);
    summaryCached += cached;
    summaryInput += Math.max(0, prompt - cached);
    summaryOutput += num(u.completion_tokens);
    reasoning += num(rec(u.completion_tokens_details).reasoning_tokens);
  }

  // Thinking tokens are already counted inside the completion totals; track
  // them for display only so they are never billed twice.
  for (const r of arr(meta.toolCallRounds)) {
    reasoning += num(rec(rec(r).thinking).tokens);
  }

  if (promptTokens > 0 || outputTokens > 0) {
    return {
      usage: {
        // The cache split of the request's own prompt is not recorded without
        // OTel, so it is all attributed to uncached input.
        input: promptTokens + summaryInput,
        output: outputTokens + summaryOutput,
        cachedInput: summaryCached,
        cacheWrite: 0,
        reasoning,
        source: "session-file",
      },
      contextTokens: promptTokens,
    };
  }

  // Nothing recorded — fall back to a labelled estimate.
  const userText = textOf(rec(req.message).text || req.message);
  const respText = extractAssistantText(arr(req.response));
  return {
    usage: {
      input: estimateTokens(userText),
      output: estimateTokens(respText),
      cachedInput: 0,
      cacheWrite: 0,
      reasoning: 0,
      source: "estimated",
    },
    contextTokens: 0,
  };
}

function selectedModelInfo(obj: AnyRec): ModelInfo | null {
  const sm = rec(rec(obj.inputState).selectedModel);
  const meta = rec(sm.metadata);
  const id = typeof sm.identifier === "string" ? sm.identifier : undefined;
  if (!id) return null;
  const parsed = parseModelId(id);
  return {
    id,
    family: typeof meta.family === "string" ? meta.family : parsed.family,
    vendor: typeof meta.vendor === "string" ? meta.vendor : parsed.provider,
    isByok: meta.isBYOK === true || parsed.isByok,
    maxPromptTokens: num(meta.maxInputTokens) || undefined,
    maxOutputTokens: num(meta.maxOutputTokens) || undefined,
    limitSource: num(meta.maxInputTokens) ? "session-file" : "unknown",
  };
}

export function normaliseSession(ref: SessionFileRef): Session | null {
  let replayed;
  try {
    replayed = replaySessionFile(ref.file);
  } catch {
    return null;
  }
  const { obj, issues } = replayed;
  const requests = arr(obj.requests);
  if (requests.length === 0 && !obj.sessionId) return null;

  const messages: Message[] = [];
  const modelsById = new Map<string, ModelInfo>();
  const toolCounts = new Map<string, { category: ToolCategory; count: number }>();
  const insights = new InsightsCollector();

  const totals: TokenUsage = {
    input: 0,
    output: 0,
    cachedInput: 0,
    cacheWrite: 0,
    reasoning: 0,
    source: "session-file",
  };
  let usd = 0;
  let billableUsd = 0;
  let byokUsd = 0;
  let anyEstimated = false;
  let anyReal = false;
  let peakInput = 0;
  let peakInputModel = "";
  let toolCallCount = 0;
  let lastTs = 0;
  const modelUsage = new Map<
    string,
    { modelId: string; turns: number; usd: number; billable: boolean }
  >();

  const selected = selectedModelInfo(obj);
  if (selected) modelsById.set(selected.id, selected);

  for (let reqIndex = 0; reqIndex < requests.length; reqIndex++) {
    const raw = requests[reqIndex];
    if (!raw || typeof raw !== "object") continue;
    const req = raw as AnyRec;
    const ts = num(req.timestamp) || num(obj.creationDate);
    lastTs = Math.max(lastTs, ts);

    const modelId = typeof req.modelId === "string" ? req.modelId : undefined;
    if (modelId && !modelsById.has(modelId)) {
      const parsed = parseModelId(modelId);
      modelsById.set(modelId, {
        id: modelId,
        family: parsed.family,
        vendor: parsed.provider,
        isByok: parsed.isByok,
        maxPromptTokens: selected?.id === modelId ? selected.maxPromptTokens : undefined,
        maxOutputTokens: selected?.id === modelId ? selected.maxOutputTokens : undefined,
        limitSource: "unknown",
      });
    }

    const response = arr(req.response);
    const parts = dedupeToolParts(response);
    const tools = extractToolCalls(parts);
    insights.addRequest(
      req,
      parts.map(([, part]) => part),
      ts,
      modelId,
    );
    toolCallCount += tools.length;
    for (const t of tools) {
      const prev = toolCounts.get(t.name);
      if (prev) prev.count++;
      else toolCounts.set(t.name, { category: t.category, count: 1 });
    }

    const { usage, contextTokens } = usageForRequest(req);
    if (usage.source === "estimated") anyEstimated = true;
    else anyReal = true;

    const cost = priceMessage(usage, modelId);

    const mkey = modelId ?? "unknown";
    const mprev = modelUsage.get(mkey);
    const mturn = { turns: 1, usd: usage.source === "estimated" ? 0 : cost.usd };
    if (mprev) {
      mprev.turns += mturn.turns;
      mprev.usd += mturn.usd;
    } else {
      modelUsage.set(mkey, {
        modelId: mkey,
        turns: mturn.turns,
        usd: mturn.usd,
        billable: cost.billable,
      });
    }
    // Estimates must never contaminate a billing figure.
    if (usage.source !== "estimated") {
      totals.input += usage.input;
      totals.output += usage.output;
      totals.cachedInput += usage.cachedInput;
      totals.cacheWrite += usage.cacheWrite;
      totals.reasoning += usage.reasoning;
      usd += cost.usd;
      if (cost.billable) billableUsd += cost.usd;
      else byokUsd += cost.usd;

      // Context fill is about a single call's prompt, not the billed total.
      if (contextTokens > peakInput) {
        peakInput = contextTokens;
        peakInputModel = modelId ?? "";
      }
    }

    const meta = rec(rec(req.result).metadata);
    const timings = rec(rec(req.result).timings);
    const errDetails = rec(rec(req.result).errorDetails);

    const userText = textOf(rec(req.message).text ?? req.message);
    if (userText) {
      messages.push({
        id: `${String(req.requestId ?? messages.length)}-u`,
        role: "user",
        text: userText,
        timestamp: new Date(ts).toISOString(),
        toolCalls: [],
      });
    }

    messages.push({
      id: `${String(req.requestId ?? messages.length)}-a`,
      role: "assistant",
      text: extractAssistantText(response),
      timestamp: new Date(ts).toISOString(),
      modelId,
      modelLabel: modelDisplayName(modelId),
      usage,
      cost,
      contextTokens: contextTokens || undefined,
      toolCalls: tools,
      toolRounds: arr(meta.toolCallRounds).length || undefined,
      thinkingTokens: usage.reasoning || undefined,
      timeToFirstTokenMs: num(timings.firstProgress) || undefined,
      durationMs: num(timings.totalElapsed) || num(req.elapsedMs) || undefined,
      error: typeof errDetails.message === "string" ? errDetails.message : undefined,
      wire: summariseTurnWire(req, reqIndex),
    });
  }

  const createdAt = num(obj.creationDate) || ref.mtimeMs;
  const updatedAt = Math.max(lastTs || 0, ref.mtimeMs);
  const age = Date.now() - updatedAt;
  const status: SessionStatus =
    age < LIVE_WINDOW_MS ? "live" : age < IDLE_WINDOW_MS ? "idle" : "ended";

  totals.source = anyReal ? "session-file" : anyEstimated ? "estimated" : "session-file";

  // Context fill uses the peak single-call input against that model's prompt limit.
  const peakModel = modelsById.get(peakInputModel) ?? selected ?? null;
  const limit = peakModel?.maxPromptTokens;
  const contextFill =
    peakInput > 0 && limit
      ? { used: peakInput, limit, modelId: peakModel!.id }
      : undefined;

  const title =
    (typeof obj.customTitle === "string" && obj.customTitle) ||
    firstLine(messages.find((m) => m.role === "user")?.text) ||
    "Untitled session";

  return {
    id: (typeof obj.sessionId === "string" && obj.sessionId) || ref.sessionId,
    surface: ref.surface,
    title,
    workspacePath: ref.workspacePath,
    workspaceName: ref.workspaceName,
    workspaceHash: ref.workspaceHash,
    startedAt: new Date(createdAt).toISOString(),
    updatedAt: new Date(updatedAt).toISOString(),
    status,
    models: [...modelsById.values()],
    messages,
    totals: {
      usage: totals,
      usd,
      credits: usd / 0.01,
      billableUsd,
      byokUsd,
      turnCount: requests.length,
      toolCallCount,
    },
    modelUsage: [...modelUsage.values()].sort((a, b) => b.turns - a.turns),
    contextFill,
    toolUsage: [...toolCounts.entries()]
      .map(([name, v]) => ({ name, category: v.category, count: v.count }))
      .sort((a, b) => b.count - a.count),
    insights: insights.finish(),
    sourceFile: ref.file,
    parseIssues: issues,
  };
}

function firstLine(s: string | undefined): string | undefined {
  if (!s) return undefined;
  const line = s.split("\n").find((l) => l.trim());
  if (!line) return undefined;
  return line.length > 90 ? `${line.slice(0, 90)}…` : line;
}
