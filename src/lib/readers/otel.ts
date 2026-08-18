import fs from "node:fs";
import { arr, num, rec, stripBomText, type AnyRec } from "@/lib/readers/fields";
import { MetricAccumulator, type OtelMetrics } from "@/lib/readers/otel-metrics";

/**
 * The OTel file exporter's output.
 *
 * Written against a real capture from copilot-chat 0.61 / VS Code 1.133, not
 * the published schema — the two disagree substantially:
 *
 *  - **No spans.** The docs describe `invoke_agent` / `chat` / `execute_tool`
 *    spans carrying the content. A real export contains only log records and
 *    metrics; zero spans were emitted across a full session.
 *  - **No `gen_ai.conversation.id`.** The docs name it the correlation key and
 *    call it required. It appears nowhere. Sessions are identified by
 *    `session.id` on the `copilot_chat.session.start` record, and the other
 *    per-session records are tied to it by the `spanContext.traceId` they
 *    share.
 *  - `gen_ai.client.inference.operation.details` records carry a null
 *    `spanContext`, so they cannot be attributed to a session at all — they are
 *    collected separately rather than guessed at.
 *
 * Content attributes are still read where they appear, since that is the whole
 * point of `captureContent`, but the reader no longer assumes they will.
 */

const ATTR = {
  event: "event.name",
  sessionId: "session.id",
  conversationId: "gen_ai.conversation.id",
  requestModel: "gen_ai.request.model",
  responseModel: "gen_ai.response.model",
  agentName: "gen_ai.agent.name",
  toolName: "gen_ai.tool.name",
  durationMs: "duration_ms",
  success: "success",
  turnIndex: "turn.index",
  toolCallCount: "tool_call_count",
  inputTokens: "gen_ai.usage.input_tokens",
  outputTokens: "gen_ai.usage.output_tokens",
  finishReasons: "gen_ai.response.finish_reasons",
  systemInstructions: "gen_ai.system_instructions",
  toolDefinitions: "gen_ai.tool.definitions",
  cacheRead: "gen_ai.usage.cache_read.input_tokens",
  cacheWrite: "gen_ai.usage.cache_creation.input_tokens",
  reasoning: "gen_ai.usage.reasoning.output_tokens",
} as const;

const EVENT = {
  sessionStart: "copilot_chat.session.start",
  toolCall: "copilot_chat.tool.call",
  agentTurn: "copilot_chat.agent.turn",
  inference: "gen_ai.client.inference.operation.details",
} as const;

export type ToolDefinition = {
  name: string;
  description?: string;
  schema?: string;
  chars: number;
};

export type OtelToolCall = { name: string; durationMs: number; success: boolean };
export type OtelTurn = {
  index: number;
  inputTokens: number;
  outputTokens: number;
  toolCallCount: number;
};

export type OtelCapture = {
  sessionId: string;
  traceId?: string;
  model?: string;
  agentName?: string;
  /** Only present when content capture actually produced it. */
  systemInstructions?: string;
  toolDefinitions: ToolDefinition[];
  toolDefinitionChars: number;
  toolCalls: OtelToolCall[];
  turns: OtelTurn[];
  cacheReadTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number;
  capturedAt?: string;
};

/** A model call with no session correlation — the file records none for these. */
export type OtelInference = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  finishReasons: string[];
};

export type OtelIndex = {
  bySession: Map<string, OtelCapture>;
  inference: OtelInference[];
  /** True once any content attribute has actually been seen. */
  contentAvailable: boolean;
  /** Cumulative measurements — the only figures the editor measures itself. */
  metrics: OtelMetrics | null;
  sourceFile?: string;
  sizeBytes: number;
  records: number;
  unparsed: number;
};

const EMPTY: OtelIndex = {
  bySession: new Map(),
  inference: [],
  contentAvailable: false,
  metrics: null,
  sizeBytes: 0,
  records: 0,
  unparsed: 0,
};

/** Attribute values are JSON strings; a truncated one simply yields nothing. */
function parseAttr(value: unknown): unknown {
  if (typeof value !== "string") return value ?? undefined;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function systemTextOf(value: unknown): string | undefined {
  const parsed = parseAttr(value);
  if (parsed === undefined) return undefined;
  if (typeof parsed === "string") return parsed;

  const text = arr(parsed)
    .map((p) => {
      if (typeof p === "string") return p;
      const o = rec(p);
      if (typeof o.content === "string") return o.content;
      if (typeof o.text === "string") return o.text;
      return "";
    })
    .filter(Boolean)
    .join("\n");
  return text || undefined;
}

function toolDefinitionsOf(value: unknown): ToolDefinition[] {
  return arr(parseAttr(value))
    .map((t): ToolDefinition | null => {
      const o = rec(t);
      // Both the bare shape and OpenAI's `{ type, function: {...} }` wrapper.
      const fn = Object.keys(rec(o.function)).length > 0 ? rec(o.function) : o;
      const name = typeof fn.name === "string" ? fn.name : "";
      if (!name) return null;
      const schema = fn.parameters ?? fn.input_schema;
      let pretty: string | undefined;
      try {
        pretty = schema === undefined ? undefined : JSON.stringify(schema, null, 2);
      } catch {
        pretty = undefined;
      }
      return {
        name,
        description: typeof fn.description === "string" ? fn.description : undefined,
        schema: pretty,
        chars: JSON.stringify(t)?.length ?? 0,
      };
    })
    .filter((t): t is ToolDefinition => t !== null);
}

/** Log records carry `hrTime`; a span would carry `startTime`. */
function timeOf(record: AnyRec): string | undefined {
  const hr = record.hrTime ?? record.startTime;
  if (Array.isArray(hr) && hr.length === 2) {
    return new Date(num(hr[0]) * 1000 + num(hr[1]) / 1e6).toISOString();
  }
  return undefined;
}

function blank(sessionId: string): OtelCapture {
  return {
    sessionId,
    toolDefinitions: [],
    toolDefinitionChars: 0,
    toolCalls: [],
    turns: [],
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    reasoningTokens: 0,
  };
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v ? v : undefined;
}

export function readOtelFile(file: string | undefined): OtelIndex {
  if (!file) return EMPTY;

  let raw: string;
  try {
    raw = stripBomText(fs.readFileSync(file, "utf8"));
  } catch {
    return EMPTY;
  }

  const metrics = new MetricAccumulator();
  const bySession = new Map<string, OtelCapture>();
  // Records other than `session.start` name only a trace, so the trace has to
  // be resolved to a session before they can be attached.
  const sessionByTrace = new Map<string, string>();
  const pending: { traceId: string; record: AnyRec }[] = [];
  const inference: OtelInference[] = [];
  let contentAvailable = false;
  let records = 0;
  let unparsed = 0;

  const attach = (traceId: string, record: AnyRec) => {
    const sessionId = sessionByTrace.get(traceId);
    if (!sessionId) {
      pending.push({ traceId, record });
      return;
    }
    const capture = bySession.get(sessionId);
    if (capture) absorbSessionRecord(capture, record);
  };

  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    records++;
    let record: AnyRec;
    try {
      record = JSON.parse(line) as AnyRec;
    } catch {
      unparsed++;
      continue;
    }

    if (record.scopeMetrics !== undefined) {
      metrics.add(record);
      continue;
    }

    const attrs = rec(record.attributes);
    if (Object.keys(attrs).length === 0) continue;

    if (attrs[ATTR.systemInstructions] || attrs[ATTR.toolDefinitions]) {
      contentAvailable = true;
    }

    const event = str(attrs[ATTR.event]);
    const traceId = str(rec(record.spanContext).traceId);

    if (event === EVENT.sessionStart) {
      // `session.id` here is the chat session id the rest of the app keys on.
      const sessionId =
        str(attrs[ATTR.sessionId]) ?? str(attrs[ATTR.conversationId]);
      if (!sessionId) continue;
      const capture = bySession.get(sessionId) ?? blank(sessionId);
      capture.traceId ??= traceId;
      capture.model ??= str(attrs[ATTR.requestModel]);
      capture.agentName ??= str(attrs[ATTR.agentName]);
      capture.capturedAt ??= timeOf(record);
      bySession.set(sessionId, capture);
      if (traceId) sessionByTrace.set(traceId, sessionId);
      continue;
    }

    if (event === EVENT.inference) {
      inference.push({
        model:
          str(attrs[ATTR.responseModel]) ?? str(attrs[ATTR.requestModel]) ?? "unknown",
        inputTokens: num(attrs[ATTR.inputTokens]),
        outputTokens: num(attrs[ATTR.outputTokens]),
        finishReasons: arr(attrs[ATTR.finishReasons]).map(String),
      });
      // Content, when it ever appears, rides on this record — but it has no
      // session correlation, so it can only be attached via the trace.
      if (traceId) attach(traceId, record);
      continue;
    }

    if (traceId) attach(traceId, record);
  }

  // A record seen before its session.start is resolvable once the file is read.
  for (const { traceId, record } of pending) {
    const sessionId = sessionByTrace.get(traceId);
    if (!sessionId) continue;
    const capture = bySession.get(sessionId);
    if (capture) absorbSessionRecord(capture, record);
  }

  return {
    bySession,
    inference,
    contentAvailable,
    metrics: metrics.empty ? null : metrics.finish(),
    sourceFile: file,
    sizeBytes: raw.length,
    records,
    unparsed,
  };
}

function absorbSessionRecord(capture: OtelCapture, record: AnyRec) {
  const attrs = rec(record.attributes);
  const event = str(attrs[ATTR.event]);

  if (event === EVENT.toolCall) {
    capture.toolCalls.push({
      name: str(attrs[ATTR.toolName]) ?? "unknown",
      durationMs: num(attrs[ATTR.durationMs]),
      success: attrs[ATTR.success] !== false,
    });
    return;
  }

  if (event === EVENT.agentTurn) {
    capture.turns.push({
      index: num(attrs[ATTR.turnIndex]),
      inputTokens: num(attrs[ATTR.inputTokens]),
      outputTokens: num(attrs[ATTR.outputTokens]),
      toolCallCount: num(attrs[ATTR.toolCallCount]),
    });
    return;
  }

  capture.systemInstructions ??= systemTextOf(attrs[ATTR.systemInstructions]);
  if (capture.toolDefinitions.length === 0) {
    const defs = toolDefinitionsOf(attrs[ATTR.toolDefinitions]);
    if (defs.length > 0) {
      capture.toolDefinitions = defs;
      capture.toolDefinitionChars = defs.reduce((n, d) => n + d.chars, 0);
    }
  }
  capture.cacheReadTokens += num(attrs[ATTR.cacheRead]);
  capture.cacheWriteTokens += num(attrs[ATTR.cacheWrite]);
  capture.reasoningTokens += num(attrs[ATTR.reasoning]);
}
