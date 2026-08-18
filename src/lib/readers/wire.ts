import {
  arr,
  normaliseCallId,
  num,
  rec,
  textOf,
  type AnyRec,
} from "@/lib/readers/fields";
import { normaliseTool } from "@/lib/tools/taxonomy";
import type { ToolTiming } from "@/lib/readers/transcript";
import type { OtelCapture } from "@/lib/readers/otel";
import type {
  AgentRound,
  CapturedPrompt,
  Excerpt,
  PromptRender,
  PromptSlice,
  ToolInvocation,
  TurnSummary,
  TurnWire,
  WireSummary,
} from "@/lib/types";

/**
 * Reconstructs what the editor actually sent to the model for one turn.
 *
 * Everything here is read from `result.metadata`, which the pricing reader
 * already walks for token counts but otherwise discards. It holds the rendered
 * prompt, every tool call with its arguments, and every tool result — 46M
 * characters of it across the local corpus.
 *
 * What it does not hold is the base system prompt or the tool JSON schemas.
 * Those are never written to disk; `promptTokenDetails` reports their share of
 * the prompt (usually the large majority of it) and nothing more.
 */

/**
 * Ceilings for what travels to the browser.
 *
 * The per-call ones are deliberately tight: a heavy session runs 780 tool calls
 * in a single conversation, so a generous cap multiplies into megabytes. The
 * full text of any call is one fetch away, and every excerpt states what it is
 * withholding.
 */
const LIMITS = {
  prompt: 10_000,
  modeInstructions: 10_000,
  thinking: 2_500,
  response: 2_500,
  arguments: 600,
  result: 1_000,
  summary: 3_000,
  systemInstructions: 40_000,
  toolSchema: 4_000,
} as const;

export function excerpt(text: string, limit: number): Excerpt {
  return text.length <= limit
    ? { text, fullLength: text.length }
    : { text: text.slice(0, limit), fullLength: text.length };
}

function excerptOrNone(text: string, limit: number): Excerpt | undefined {
  return text ? excerpt(text, limit) : undefined;
}

/** `renderedUserMessage` and friends are arrays of `{ type, text }` chunks. */
function joinRendered(parts: unknown[]): string {
  return parts
    .map((p) => textOf(rec(p).text))
    .filter(Boolean)
    .join("\n");
}

function argumentsOf(call: AnyRec): string {
  const a = call.arguments;
  if (typeof a === "string") return a;
  if (a == null) return "";
  try {
    return JSON.stringify(a);
  } catch {
    return "";
  }
}

/**
 * Tool results are stored as a VS Code `LanguageModelToolResult` — a wrapper
 * with a `content` array of `{ value }` parts. Plain text is far more useful in
 * the UI than the envelope, so the parts are unwrapped when they are present
 * and the raw JSON is the fallback for any other shape.
 */
function resultText(value: unknown): string {
  const o = rec(value);
  const content = arr(o.content);
  if (content.length > 0) {
    const joined = content
      .map((c) => {
        const part = rec(c);
        if (typeof part.value === "string") return part.value;
        return textOf(part) || JSON.stringify(part);
      })
      .filter(Boolean)
      .join("\n");
    if (joined) return joined;
  }
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 1);
  } catch {
    return "";
  }
}

function promptSlicesOf(details: unknown[]): PromptSlice[] {
  return details
    .map((d) => {
      const s = rec(d);
      return {
        category: typeof s.category === "string" ? s.category : "Other",
        label: typeof s.label === "string" ? s.label : "Unlabelled",
        pct: num(s.percentageOfPrompt),
      };
    })
    .sort((a, b) => b.pct - a.pct);
}

/** The OTel-only parts of the prompt, trimmed for transport. */
function capturedOf(capture: OtelCapture | undefined): CapturedPrompt | undefined {
  if (!capture) return undefined;
  if (!capture.systemInstructions && capture.toolDefinitions.length === 0) {
    return undefined;
  }
  return {
    systemInstructions: capture.systemInstructions
      ? excerpt(capture.systemInstructions, LIMITS.systemInstructions)
      : undefined,
    toolDefinitions: capture.toolDefinitions.map((t) => ({
      name: t.name,
      description: t.description,
      schema: t.schema ? excerpt(t.schema, LIMITS.toolSchema) : undefined,
      chars: t.chars,
    })),
    toolDefinitionChars: capture.toolDefinitionChars,
    model: capture.model,
    capturedAt: capture.capturedAt,
  };
}

function promptOf(
  req: AnyRec,
  meta: AnyRec,
  capture: OtelCapture | undefined,
  otelOn: boolean,
): PromptRender {
  const mode = rec(rec(req.modeInfo).modeInstructions);
  const modeContent = typeof mode.content === "string" ? mode.content : "";
  const modeUri = rec(mode.uri).path;
  const captured = capturedOf(capture);

  return {
    captureState: captured ? "captured" : otelOn ? "no-content" : "off",
    captured,
    userMessage: excerptOrNone(joinRendered(arr(meta.renderedUserMessage)), LIMITS.prompt),
    globalContext: excerptOrNone(
      joinRendered(arr(meta.renderedGlobalContext)),
      LIMITS.prompt,
    ),
    modeInstructions: modeContent
      ? {
          name: typeof mode.name === "string" ? mode.name : "Custom mode",
          uri: typeof modeUri === "string" ? modeUri : undefined,
          content: excerpt(modeContent, LIMITS.modeInstructions),
        }
      : undefined,
    slices: promptSlicesOf(arr(req.promptTokenDetails)),
  };
}

function summariesOf(meta: AnyRec): TurnSummary[] {
  return arr(meta.summaries).map((s) => {
    const sum = rec(s);
    return {
      model: typeof sum.model === "string" ? sum.model : "unknown",
      numRounds: num(sum.numRounds),
      durationMs: num(sum.durationMs),
      text: excerpt(textOf(sum.text), LIMITS.summary),
    };
  });
}

function roundsOf(
  meta: AnyRec,
  results: AnyRec,
  timings: Map<string, ToolTiming>,
): AgentRound[] {
  return arr(meta.toolCallRounds).map((r, index) => {
    const round = rec(r);
    const calls = arr(round.toolCalls).map((c): ToolInvocation => {
      const call = rec(c);
      const callId = typeof call.id === "string" ? call.id : `round-${index}`;
      const rawToolId = typeof call.name === "string" ? call.name : undefined;
      // Timings are keyed by the bare id the transcript uses.
      const timing = timings.get(normaliseCallId(callId));
      // A result is keyed by the call id, but only for calls whose result the
      // editor kept — long-running ones are frequently absent.
      const raw = results[callId];

      return {
        callId,
        name: normaliseTool(rawToolId).name,
        rawToolId,
        arguments: excerpt(argumentsOf(call), LIMITS.arguments),
        result: raw === undefined ? undefined : excerpt(resultText(raw), LIMITS.result),
        ok: timing?.ok ?? rec(raw).isError !== true,
        startedAt: timing?.startedAt,
        durationMs: timing?.durationMs,
      };
    });

    return {
      index,
      modelId:
        typeof round.modelId === "string"
          ? round.modelId
          : typeof round.phaseModelId === "string"
            ? round.phaseModelId
            : undefined,
      phase: typeof round.phase === "string" ? round.phase : undefined,
      thinking: excerptOrNone(textOf(rec(round.thinking).text), LIMITS.thinking),
      response: excerptOrNone(textOf(round.response), LIMITS.response),
      toolCalls: calls,
    };
  });
}

export function buildTurnWire(
  req: AnyRec,
  timings: Map<string, ToolTiming>,
  capture?: OtelCapture,
  otelOn = false,
): TurnWire | undefined {
  const meta = rec(rec(req.result).metadata);
  const wire: TurnWire = {
    prompt: promptOf(req, meta, capture, otelOn),
    rounds: roundsOf(meta, rec(meta.toolCallResults), timings),
    summaries: summariesOf(meta),
  };
  return isEmpty(wire) ? undefined : wire;
}

/** A turn with nothing recorded should not render an empty shell. */
function isEmpty(wire: TurnWire): boolean {
  return (
    wire.rounds.length === 0 &&
    wire.summaries.length === 0 &&
    !wire.prompt.userMessage &&
    !wire.prompt.globalContext &&
    !wire.prompt.modeInstructions
  );
}

/**
 * The counts that ride along with a turn, without the content behind them.
 *
 * Deliberately cheap — it reads lengths and names only, so the session list and
 * the first paint of a session page never pay for the megabytes of tool output
 * sitting in `toolCallResults`.
 */
export function summariseTurnWire(
  req: AnyRec,
  requestIndex: number,
): WireSummary | undefined {
  const meta = rec(rec(req.result).metadata);
  const rounds = arr(meta.toolCallRounds);
  const names = new Set<string>();
  let toolCalls = 0;

  for (const r of rounds) {
    for (const c of arr(rec(r).toolCalls)) {
      toolCalls++;
      const raw = rec(c).name;
      names.add(normaliseTool(typeof raw === "string" ? raw : undefined).name);
    }
  }

  const hasPrompt =
    arr(meta.renderedUserMessage).length > 0 ||
    arr(meta.renderedGlobalContext).length > 0 ||
    typeof rec(rec(req.modeInfo).modeInstructions).content === "string";

  const summaries = arr(meta.summaries).length;
  if (rounds.length === 0 && summaries === 0 && !hasPrompt) return undefined;

  return {
    requestIndex,
    rounds: rounds.length,
    toolCalls,
    toolNames: [...names].slice(0, 6),
    hasPrompt,
    summaries,
  };
}

/**
 * The untruncated text for one tool call, for the on-demand endpoint.
 *
 * Re-reads from the replayed session object rather than caching full results:
 * one session reaches 6.4M characters of tool output, which is not worth
 * holding resident to serve the occasional expand.
 */
export function findToolCallContent(
  requests: unknown[],
  callId: string,
): { name?: string; arguments: string; result?: string } | null {
  for (const raw of requests) {
    const req = rec(raw);
    const meta = rec(rec(req.result).metadata);
    for (const r of arr(meta.toolCallRounds)) {
      for (const c of arr(rec(r).toolCalls)) {
        const call = rec(c);
        if (call.id !== callId) continue;
        const results = rec(meta.toolCallResults);
        const stored = results[callId];
        return {
          name: typeof call.name === "string" ? call.name : undefined,
          arguments: argumentsOf(call),
          result: stored === undefined ? undefined : resultText(stored),
        };
      }
    }
  }
  return null;
}
