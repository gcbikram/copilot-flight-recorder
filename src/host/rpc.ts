/**
 * The extension host's half of the protocol.
 *
 * This is the only place the reader layer is called from. It runs in the
 * extension host, which is plain Node, so `store.ts` and everything under it
 * work exactly as they did behind the Next.js server — the handlers below are
 * the same one-line delegates the API routes were.
 *
 * Nothing here knows about `vscode`. Keeping the dispatch free of the editor
 * API means it can be driven from a script, which is how it is tested.
 */
import { getOtelStatuses, VSCODE_SETTINGS_SNIPPET } from "@/lib/health/otel-status";
import { getModelCatalog } from "@/lib/readers/model-catalog";
import {
  computeStats,
  getDebugLog,
  getDebugRecord,
  getOtelIndex,
  getSession,
  getSessionSummaries,
  getToolCallContent,
  getTurnWire,
  requestNow,
} from "@/lib/store";
import type {
  HostEnv,
  OtelIndexDto,
  RpcMethod,
  RpcRequest,
  RpcResponse,
} from "@/lib/protocol";

type Handlers = {
  [M in RpcMethod]: (params: RpcRequest<M>) => RpcResponse<M>;
};

const handlers: Handlers = {
  "sessions.list": () => {
    const sessions = getSessionSummaries();
    return { sessions, stats: computeStats(sessions), now: requestNow() };
  },

  "sessions.get": ({ id }) => getSession(id),

  "sessions.wire": ({ id, turn }) => {
    if (!Number.isInteger(turn) || turn < 0) return null;
    return getTurnWire(id, turn);
  },

  "sessions.tool": ({ id, callId }) => getToolCallContent(id, callId),

  "sessions.debugLog": ({ id }) => getDebugLog(id),

  "sessions.debugRecord": ({ id, index }) => getDebugRecord(id, index),

  "otel.index": () => {
    const index = getOtelIndex();
    if (!index) return null;
    // A Map does not survive JSON, and the only consumer spreads the values.
    const { bySession, ...rest } = index;
    const dto: OtelIndexDto = { ...rest, sessions: [...bySession.values()] };
    return dto;
  },

  "otel.statuses": () => getOtelStatuses(),

  "models.catalog": () => getModelCatalog(),

  "host.env": (): HostEnv => ({
    platform: process.platform,
    settingsSnippet: VSCODE_SETTINGS_SNIPPET,
    suggestedOutfile:
      process.platform === "win32"
        ? "C:\\copilot-otel\\copilot-otel.jsonl"
        : "/tmp/copilot-otel.jsonl",
    otelOverride: process.env.COPILOT_DASH_OTEL_FILE,
  }),
};

/**
 * Run one call.
 *
 * Reader failures are already swallowed inside `store.ts`, which returns null
 * rather than throwing. Anything that escapes is a real defect, so it is left
 * to propagate to the caller rather than being flattened into a null the
 * webview would render as "not found".
 */
export function dispatch<M extends RpcMethod>(
  method: M,
  params: RpcRequest<M>,
): RpcResponse<M> {
  const handler = handlers[method];
  if (!handler) throw new Error(`unknown method: ${method}`);
  return handler(params);
}

export function isRpcMethod(value: unknown): value is RpcMethod {
  return typeof value === "string" && value in handlers;
}
