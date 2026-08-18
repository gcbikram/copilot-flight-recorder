/**
 * The contract between the extension host and the webview.
 *
 * Both sides compile against this file, so it must stay free of anything that
 * only one of them can load: no `node:*`, no React, no DOM. Every import here
 * is `import type`, which the bundler erases — the modules they name do reach
 * for `node:fs`, and pulling one in for real would break the webview build.
 *
 * Messages cross the boundary as JSON, not structured clone, so a `Map` or a
 * `Date` does not survive the trip. Where the reader layer produces one, the
 * DTO below flattens it and the host converts on the way out.
 */
import type { DebugLog } from "@/lib/readers/debug-log";
import type { OtelCapture, OtelIndex } from "@/lib/readers/otel";
import type { OtelStatus } from "@/lib/health/otel-status";
import type { ModelCatalog } from "@/lib/readers/model-catalog";
import type { Session, SessionSummary, TurnWire } from "@/lib/types";
import type { Stats } from "@/lib/store";

/**
 * `OtelIndex` with its `bySession` map flattened to an array.
 *
 * The health page is the only consumer and it only ever spreads the values, so
 * nothing is lost by dropping the keys.
 */
export type OtelIndexDto = Omit<OtelIndex, "bySession"> & {
  sessions: OtelCapture[];
};

/** Untruncated text for one tool call. */
export type ToolCallContent = {
  name?: string;
  arguments: string;
  result?: string;
};

/**
 * Facts about the machine that the webview cannot read for itself.
 *
 * The health page renders platform-specific setup instructions, which used to
 * come from `process.platform` during a server render. In a webview there is no
 * `process`, so the host states them once at load.
 */
export type HostEnv = {
  platform: NodeJS.Platform;
  /** Ready-to-paste `settings.json` block for enabling OTel capture. */
  settingsSnippet: string;
  /** Path the CLI snippet should suggest for the export file. */
  suggestedOutfile: string;
  /** Set when `COPILOT_DASH_OTEL_FILE` is overriding discovery. */
  otelOverride?: string;
};

/**
 * Every call the webview can make, as request payload -> response payload.
 *
 * Keys mirror the routes this replaced, so the mapping back to the Next app
 * stays legible: `sessions.get` was `GET /api/sessions/[id]`, and so on.
 */
export type RpcMap = {
  "sessions.list": {
    request: void;
    response: { sessions: SessionSummary[]; stats: Stats; now: number };
  };
  "sessions.get": {
    request: { id: string };
    response: Session | null;
  };
  "sessions.wire": {
    request: { id: string; turn: number };
    response: TurnWire | null;
  };
  "sessions.tool": {
    request: { id: string; callId: string };
    response: ToolCallContent | null;
  };
  "sessions.debugLog": {
    request: { id: string };
    response: DebugLog | null;
  };
  /** Untruncated attributes for one record of a debug log. */
  "sessions.debugRecord": {
    request: { id: string; index: number };
    response: Record<string, string> | null;
  };
  "otel.index": {
    request: void;
    response: OtelIndexDto | null;
  };
  "otel.statuses": {
    request: void;
    response: OtelStatus[];
  };
  "models.catalog": {
    request: void;
    response: ModelCatalog;
  };
  "host.env": {
    request: void;
    response: HostEnv;
  };
};

export type RpcMethod = keyof RpcMap;
export type RpcRequest<M extends RpcMethod> = RpcMap[M]["request"];
export type RpcResponse<M extends RpcMethod> = RpcMap[M]["response"];

/** Webview -> host. `id` is echoed back so replies can be matched to callers. */
export type RpcCall<M extends RpcMethod = RpcMethod> = {
  kind: "rpc";
  id: number;
  method: M;
  params: RpcRequest<M>;
};

/** Host -> webview, in reply to an `RpcCall`. */
export type RpcReply =
  | { kind: "rpc-ok"; id: number; result: unknown }
  | { kind: "rpc-error"; id: number; message: string };

/**
 * Host -> webview, unprompted.
 *
 * `sessions.changed` replaces the server-sent event stream: the host watches
 * the same `stat` metadata the discovery layer already collects and pushes when
 * the newest modification time actually moves.
 */
export type HostEvent = {
  kind: "event";
  name: "sessions.changed";
  payload: { sessions: number; newestMtime: string };
};

export type HostMessage = RpcReply | HostEvent;

/**
 * True when a debug log actually recorded a conversation.
 *
 * Record count is not the test: `session_start` is written whether or not
 * logging is enabled, and reopening a session appends a second one, so a
 * two-record file is still an empty file. Only an exchange, a request or a tool
 * call proves the logger was running.
 *
 * It lives here rather than beside the reader because both sides ask it, and
 * the reader module reaches for `node:fs` — importing this from there as a
 * value would pull the filesystem into the webview bundle.
 */
export function isLogged(log: DebugLog | null | undefined): boolean {
  if (!log) return false;
  const { requests, toolCalls } = log.totals;
  return log.turns.length > 0 || requests > 0 || toolCalls > 0;
}

/** Where the webview can navigate. Kept here so the host can deep-link. */
export const ROUTES = ["/", "/activity", "/models", "/settings/health"] as const;
