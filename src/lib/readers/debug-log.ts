import fs from "node:fs";
import path from "node:path";
import { arr, num, rec, stripBomText, type AnyRec } from "@/lib/readers/fields";
import { normaliseTool } from "@/lib/tools/taxonomy";
import type { Excerpt, ToolCategory } from "@/lib/types";

/**
 * The Agent Debug Log.
 *
 * Written to `GitHub.copilot-chat/debug-logs/<sessionId>/` once
 * `github.copilot.chat.agentDebugLog.fileLogging.enabled` is set and the window
 * has been reloaded — the logger, like the OTel exporter, is built at startup.
 * Before that the folder still exists but `main.jsonl` holds nothing except
 * `session_start`, which is written either way — and a second one is appended
 * each time the session is reopened, so neither the file nor its record count
 * proves anything. `isLogged` is the test.
 *
 * Read against copilot-chat 0.61 / VS Code 1.133. The format is undocumented
 * but versioned — every record carries `v`, which is 1 here — and this reader
 * refuses anything it does not recognise rather than guessing.
 *
 * What makes it worth reading is everything the session files never held:
 *
 *  - **The base system prompt and the tool definitions.** Written once per
 *    session as sidecars and referenced by each request, not inlined per turn.
 *  - **`copilotUsageNanoAiu`.** Copilot's own metered usage for the request.
 *    Every other cost figure in this app is derived from token counts against a
 *    hand-maintained rate table; this is the number the vendor billed.
 *  - **`ttft`** and per-call durations, measured rather than inferred.
 *  - **Hook runs and prompt-file discovery**, which appear in no other log.
 *
 * Records form a trace: `user_message` opens a span whose id becomes the
 * `parentSpanId` of everything in that exchange, and `agent_response` ids
 * itself `agent-msg-<the request's spanId>` so a reply ties to its request.
 */

/** Types seen in a real capture. Anything else is kept but not interpreted. */
export const DEBUG_TYPES = [
  "session_start",
  "turn_start",
  "turn_end",
  "user_message",
  "llm_request",
  "agent_response",
  "tool_call",
  "hook",
  "discovery",
  "generic",
] as const;

export type DebugRecordType = (typeof DEBUG_TYPES)[number];

/**
 * Ceilings for what travels to the webview.
 *
 * The same bargain `wire.ts` makes: a session's tool results reach megabytes,
 * every excerpt states what it withheld, and the full text is one call away.
 */
const LIMITS = {
  args: 800,
  result: 1_200,
  message: 4_000,
  response: 4_000,
  reasoning: 4_000,
  details: 2_000,
  hookIo: 1_500,
  promptBlock: 40_000,
  toolDescription: 600,
} as const;

function excerpt(text: string, limit: number): Excerpt {
  return text.length <= limit
    ? { text, fullLength: text.length }
    : { text: text.slice(0, limit), fullLength: text.length };
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

export type DebugRecord = {
  /** Line position, which is also the handle for fetching the full record. */
  index: number;
  type: DebugRecordType | "unknown";
  name: string;
  ts: number;
  durationMs: number;
  spanId: string;
  parentSpanId?: string;
  status: string;
  /** Short label for a collapsed row — the tool name, the model, the category. */
  label?: string;
  /** Every text attribute, excerpted. Numbers are lifted onto the shapes below. */
  text: Record<string, Excerpt>;
};

/** One model call, lifted out for charting. */
export type DebugRequest = {
  index: number;
  spanId: string;
  ts: number;
  durationMs: number;
  model: string;
  debugName?: string;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  maxTokens: number;
  /** Milliseconds to first token, as measured by the extension. */
  ttftMs: number;
  /**
   * Copilot's metered usage, in nano-AI-units.
   *
   * Reported raw. It does not track token counts linearly — across a captured
   * session it fell as input grew, so cache discounts evidently dominate — and
   * dividing it into a credit figure would be a guess dressed as a measurement.
   */
  nanoAiu: number;
  responseId?: string;
  messageCount?: number;
  systemPromptFile?: string;
  toolsFile?: string;
};

export type DebugToolCall = {
  index: number;
  spanId: string;
  parentSpanId?: string;
  ts: number;
  durationMs: number;
  name: string;
  category: ToolCategory;
  ok: boolean;
  argChars: number;
  resultChars: number;
};

/**
 * One exchange: a user message and everything the agent did in response.
 *
 * Rooted at the span the `user_message` opened, which is what every record in
 * it is parented to. `turn_start`/`turn_end` sit *inside* an exchange and count
 * agent-loop iterations — their `turnId` restarts at 0 for each new user
 * message, so it identifies an iteration and never the exchange.
 */
export type DebugTurn = {
  /** 1-based position in the session. The only stable name an exchange has. */
  ordinal: number;
  /** Agent-loop iterations the exchange ran through. */
  iterations: number;
  spanId: string;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  /** Record indices belonging to this turn, in file order. */
  children: number[];
  requests: number;
  toolCalls: number;
  inputTokens: number;
  outputTokens: number;
  nanoAiu: number;
};

export type SystemPromptBlock = {
  type: string;
  chars: number;
  text: Excerpt;
};

export type ToolDefinition = {
  name: string;
  description: Excerpt;
  /** Serialised size of the JSON schema — what it costs in the prompt. */
  schemaChars: number;
  totalChars: number;
};

export type DebugLog = {
  sessionId: string;
  copilotVersion?: string;
  vscodeVersion?: string;
  startedAt: number;
  endedAt: number;
  records: DebugRecord[];
  turns: DebugTurn[];
  requests: DebugRequest[];
  toolCalls: DebugToolCall[];
  systemPrompt?: {
    file: string;
    blocks: SystemPromptBlock[];
    totalChars: number;
  };
  tools?: {
    file: string;
    definitions: ToolDefinition[];
    totalChars: number;
  };
  totals: {
    records: number;
    requests: number;
    toolCalls: number;
    hooks: number;
    inputTokens: number;
    cachedTokens: number;
    outputTokens: number;
    nanoAiu: number;
    wallMs: number;
  };
  /** Lines that would not parse. */
  issues: number;
};

export function readDebugLog(dir: string | undefined, sessionId: string): DebugLog | undefined {
  if (!dir) return undefined;

  let raw: string;
  try {
    raw = stripBomText(fs.readFileSync(path.join(dir, "main.jsonl"), "utf8"));
  } catch {
    return undefined;
  }

  const records: DebugRecord[] = [];
  const requests: DebugRequest[] = [];
  const toolCalls: DebugToolCall[] = [];
  let copilotVersion: string | undefined;
  let vscodeVersion: string | undefined;
  let issues = 0;
  let index = 0;

  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let row: AnyRec;
    try {
      row = JSON.parse(line) as AnyRec;
    } catch {
      issues++;
      continue;
    }

    const type = str(row.type);
    const known = (DEBUG_TYPES as readonly string[]).includes(type);
    const attrs = rec(row.attrs);
    const ts = num(row.ts);
    const durationMs = num(row.dur);
    const spanId = str(row.spanId);

    const record: DebugRecord = {
      index,
      type: known ? (type as DebugRecordType) : "unknown",
      name: str(row.name) || type,
      ts,
      durationMs,
      spanId,
      parentSpanId: str(row.parentSpanId) || undefined,
      status: str(row.status) || "ok",
      text: {},
    };

    // Text attributes are excerpted per-kind; the numeric ones are lifted onto
    // the request and tool-call shapes instead of being stringified here.
    const carry = (key: string, limit: number) => {
      const value = str(attrs[key]);
      if (value) record.text[key] = excerpt(value, limit);
    };

    switch (record.type) {
      case "session_start":
        copilotVersion = str(attrs.copilotVersion) || copilotVersion;
        vscodeVersion = str(attrs.vscodeVersion) || vscodeVersion;
        record.label = copilotVersion ? `copilot ${copilotVersion}` : undefined;
        break;

      case "user_message":
        carry("content", LIMITS.message);
        break;

      case "llm_request": {
        carry("userRequest", LIMITS.message);
        carry("inputMessages", LIMITS.message);
        carry("requestOptions", LIMITS.details);
        carry("requestShape", LIMITS.details);
        const model = str(attrs.model);
        record.label = model;
        requests.push({
          index,
          spanId,
          ts,
          durationMs,
          model,
          debugName: str(attrs.debugName) || undefined,
          inputTokens: num(attrs.inputTokens),
          cachedTokens: num(attrs.cachedTokens),
          outputTokens: num(attrs.outputTokens),
          maxTokens: num(attrs.maxTokens),
          ttftMs: num(attrs.ttft),
          nanoAiu: num(attrs.copilotUsageNanoAiu),
          responseId: str(attrs.responseId) || undefined,
          messageCount: messageCountOf(str(attrs.requestShape)),
          systemPromptFile: str(attrs.systemPromptFile) || undefined,
          toolsFile: str(attrs.toolsFile) || undefined,
        });
        break;
      }

      case "agent_response":
        carry("response", LIMITS.response);
        carry("reasoning", LIMITS.reasoning);
        break;

      case "tool_call": {
        carry("args", LIMITS.args);
        carry("result", LIMITS.result);
        const rawName = record.name === "tool_call" ? str(attrs.name) : record.name;
        const tool = normaliseTool(rawName || undefined);
        record.label = tool.name;
        toolCalls.push({
          index,
          spanId,
          parentSpanId: record.parentSpanId,
          ts,
          durationMs,
          name: tool.name,
          category: tool.category,
          ok: record.status !== "error",
          argChars: str(attrs.args).length,
          resultChars: str(attrs.result).length,
        });
        break;
      }

      case "hook":
        carry("command", LIMITS.details);
        carry("input", LIMITS.hookIo);
        carry("output", LIMITS.hookIo);
        carry("resultKind", 64);
        record.label = str(attrs.resultKind) || undefined;
        break;

      case "discovery":
      case "generic":
        carry("details", LIMITS.details);
        carry("category", 64);
        carry("source", 64);
        record.label = str(attrs.category) || undefined;
        break;

      case "turn_start":
      case "turn_end":
        record.label = `turn ${str(attrs.turnId)}`;
        break;

      default:
        // An unrecognised record still belongs in the stream; carry whatever
        // text it has so a new type shows up rather than vanishing silently.
        for (const [key, value] of Object.entries(attrs)) {
          if (typeof value === "string") record.text[key] = excerpt(value, LIMITS.details);
        }
        break;
    }

    records.push(record);
    index++;
  }

  if (records.length === 0) return undefined;

  const turns = buildTurns(records, requests, toolCalls);
  const timestamps = records.map((r) => r.ts).filter((t) => t > 0);
  const startedAt = timestamps.length ? Math.min(...timestamps) : 0;
  const endedAt = timestamps.length
    ? Math.max(...records.map((r) => r.ts + r.durationMs))
    : 0;

  return {
    sessionId,
    copilotVersion,
    vscodeVersion,
    startedAt,
    endedAt,
    records,
    turns,
    requests,
    toolCalls,
    systemPrompt: readSystemPrompt(dir, requests),
    tools: readTools(dir, requests),
    totals: {
      records: records.length,
      requests: requests.length,
      toolCalls: toolCalls.length,
      hooks: records.filter((r) => r.type === "hook").length,
      inputTokens: requests.reduce((n, r) => n + r.inputTokens, 0),
      cachedTokens: requests.reduce((n, r) => n + r.cachedTokens, 0),
      outputTokens: requests.reduce((n, r) => n + r.outputTokens, 0),
      nanoAiu: requests.reduce((n, r) => n + r.nanoAiu, 0),
      wallMs: Math.max(0, endedAt - startedAt),
    },
    issues,
  };
}

/** `{"api":"messages","messageCount":3}` — the only field worth lifting. */
function messageCountOf(shape: string): number | undefined {
  if (!shape) return undefined;
  try {
    const parsed = rec(JSON.parse(shape));
    const n = parsed.messageCount;
    return typeof n === "number" ? n : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Group records into turns.
 *
 * A `user_message` opens the span that everything in its turn is parented to,
 * so it — not `turn_start` — is what identifies a turn. `turn_start` and
 * `turn_end` are unparented and only supply the boundary timestamps, which they
 * carry in their span ids rather than as a link.
 */
function buildTurns(
  records: DebugRecord[],
  requests: DebugRequest[],
  toolCalls: DebugToolCall[],
): DebugTurn[] {
  const byParent = new Map<string, number[]>();
  for (const r of records) {
    if (!r.parentSpanId) continue;
    const list = byParent.get(r.parentSpanId);
    if (list) list.push(r.index);
    else byParent.set(r.parentSpanId, [r.index]);
  }

  const requestBySpan = new Map(requests.map((r) => [r.spanId, r]));
  const toolBySpan = new Map(toolCalls.map((t) => [t.spanId, t]));

  const turns: DebugTurn[] = [];
  for (const opener of records.filter((r) => r.type === "user_message")) {
    const children = byParent.get(opener.spanId) ?? [];
    const bounds = boundsFor(records, opener.spanId, children);

    let requestCount = 0;
    let toolCallCount = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    let nanoAiu = 0;

    for (const childIndex of children) {
      const child = records[childIndex];
      const req = requestBySpan.get(child.spanId);
      if (req) {
        requestCount++;
        inputTokens += req.inputTokens;
        outputTokens += req.outputTokens;
        nanoAiu += req.nanoAiu;
      }
      if (toolBySpan.has(child.spanId)) toolCallCount++;
    }

    turns.push({
      ordinal: turns.length + 1,
      iterations: iterationsFor(records, opener.spanId),
      spanId: opener.spanId,
      startedAt: bounds.start,
      endedAt: bounds.end,
      durationMs: Math.max(0, bounds.end - bounds.start),
      children,
      requests: requestCount,
      toolCalls: toolCallCount,
      inputTokens,
      outputTokens,
      nanoAiu,
    });
  }

  return turns;
}

/**
 * How many agent-loop iterations an exchange ran.
 *
 * `turn_start` is unparented and names its exchange inside its span id —
 * `turn_start-<exchangeSpan>-<iteration>` — so the link has to be read back out
 * of the string.
 */
function iterationsFor(records: DebugRecord[], spanId: string): number {
  return records.filter(
    (r) => r.type === "turn_start" && r.spanId.startsWith(`turn_start-${spanId}-`),
  ).length;
}

function boundsFor(
  records: DebugRecord[],
  spanId: string,
  children: number[],
): { start: number; end: number } {
  const starts = records.filter(
    (r) => r.type === "turn_start" && r.spanId.startsWith(`turn_start-${spanId}-`),
  );
  const ends = records.filter(
    (r) => r.type === "turn_end" && r.spanId.startsWith(`turn_end-${spanId}-`),
  );

  const start = starts[0]?.ts ?? records.find((r) => r.spanId === spanId)?.ts ?? 0;

  // The last iteration's end is the exchange's end; earlier ones close their
  // own loop, not the exchange.
  const explicitEnd = ends[ends.length - 1]?.ts;
  if (explicitEnd) return { start, end: explicitEnd };

  // A turn interrupted by the window closing has no end marker; the last thing
  // it did is a truer boundary than pretending it never finished.
  let end = start;
  for (const i of children) {
    const r = records[i];
    end = Math.max(end, r.ts + r.durationMs);
  }
  return { start, end };
}

/** `{ content: "<json>" }` where the JSON is an array of typed text blocks. */
function readSystemPrompt(
  dir: string,
  requests: DebugRequest[],
): DebugLog["systemPrompt"] {
  const file = requests.find((r) => r.systemPromptFile)?.systemPromptFile;
  const parsed = readSidecar(dir, file);
  if (!parsed) return undefined;

  const blocks: SystemPromptBlock[] = [];
  let totalChars = 0;
  for (const raw of arr(parsed)) {
    const block = rec(raw);
    const text = str(block.content);
    totalChars += text.length;
    blocks.push({
      type: str(block.type) || "text",
      chars: text.length,
      text: excerpt(text, LIMITS.promptBlock),
    });
  }
  return blocks.length ? { file: file!, blocks, totalChars } : undefined;
}

/**
 * `{ content: "<json>" }` where the JSON is the tool array sent to the model.
 *
 * Each definition is measured as well as read: the schema is usually the bulk
 * of it, and knowing which tools dominate is the point — 133 definitions came
 * to 178k characters in the captured session, which is most of a prompt.
 */
function readTools(dir: string, requests: DebugRequest[]): DebugLog["tools"] {
  const file = requests.find((r) => r.toolsFile)?.toolsFile;
  const parsed = readSidecar(dir, file);
  if (!parsed) return undefined;

  const definitions: ToolDefinition[] = [];
  let totalChars = 0;
  for (const raw of arr(parsed)) {
    const def = rec(raw);
    const name = str(def.name);
    if (!name) continue;
    const description = str(def.description);
    const schemaChars = def.parameters === undefined ? 0 : JSON.stringify(def.parameters).length;
    const total = name.length + description.length + schemaChars;
    totalChars += total;
    definitions.push({
      name,
      description: excerpt(description, LIMITS.toolDescription),
      schemaChars,
      totalChars: total,
    });
  }
  definitions.sort((a, b) => b.totalChars - a.totalChars);
  return definitions.length ? { file: file!, definitions, totalChars } : undefined;
}

/** Both sidecars wrap their real payload as a JSON string inside `content`. */
function readSidecar(dir: string, file: string | undefined): unknown {
  if (!file) return undefined;
  // The name comes out of the log, so it is constrained to a bare filename
  // rather than trusted as a path.
  if (file.includes("/") || file.includes("\\") || file.includes("..")) return undefined;
  try {
    const outer = JSON.parse(stripBomText(fs.readFileSync(path.join(dir, file), "utf8")));
    const content = rec(outer).content;
    return typeof content === "string" ? JSON.parse(content) : content;
  } catch {
    return undefined;
  }
}

/**
 * Everything one record holds, untruncated.
 *
 * Served on demand for the same reason `wire.ts` serves tool content that way:
 * a single `inputMessages` attribute already runs to kilobytes and a session's
 * worth would dwarf everything else on the page.
 */
export function readDebugRecord(
  dir: string | undefined,
  index: number,
): Record<string, string> | null {
  if (!dir || !Number.isInteger(index) || index < 0) return null;
  let raw: string;
  try {
    raw = stripBomText(fs.readFileSync(path.join(dir, "main.jsonl"), "utf8"));
  } catch {
    return null;
  }

  const line = raw.split(/\r?\n/).filter((l) => l.trim())[index];
  if (!line) return null;

  try {
    const attrs = rec(rec(JSON.parse(line)).attrs);
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(attrs)) {
      out[key] = typeof value === "string" ? value : JSON.stringify(value);
    }
    return out;
  } catch {
    return null;
  }
}
