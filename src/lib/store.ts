import fs from "node:fs";
import {
  debugLogDirFor,
  discoverSessionFiles,
  transcriptFileFor,
  type SessionFileRef,
} from "@/lib/discovery/paths";
import { getOtelStatuses } from "@/lib/health/otel-status";
import {
  readOtelFile,
  type OtelCapture,
  type OtelIndex,
} from "@/lib/readers/otel";
import {
  normaliseSession,
  replaySessionFile,
} from "@/lib/readers/vscode-session-reader";
import {
  readDebugLog,
  readDebugRecord,
  type DebugLog,
} from "@/lib/readers/debug-log";
import { readTranscript } from "@/lib/readers/transcript";
import { buildTurnWire, findToolCallContent } from "@/lib/readers/wire";
import type { Session, SessionSummary } from "@/lib/types";

/**
 * Parsing every session on every request is wasteful — the files are immutable
 * apart from the handful being appended to right now. Cache on
 * path + mtime + size, which changes exactly when a file does.
 */
type CacheEntry = { key: string; summary: SessionSummary };
const summaryCache = new Map<string, CacheEntry>();

/** Full sessions carry message bodies, so keep only a few resident. */
const DETAIL_LIMIT = 12;
const detailCache = new Map<string, { key: string; session: Session }>();

function cacheKey(ref: SessionFileRef): string {
  return `${ref.mtimeMs}:${ref.size}`;
}

function toSummary(s: Session): SessionSummary {
  const { messages: _messages, ...rest } = s;
  void _messages;
  return rest;
}

export function getSessionSummaries(): SessionSummary[] {
  const refs = discoverSessionFiles();
  const out: SessionSummary[] = [];

  for (const ref of refs) {
    const key = cacheKey(ref);
    const hit = summaryCache.get(ref.file);
    if (hit && hit.key === key) {
      out.push(hit.summary);
      continue;
    }
    const session = normaliseSession(ref);
    if (!session) continue;
    const summary = toSummary(session);
    summaryCache.set(ref.file, { key, summary });
    out.push(summary);
  }

  // Drop entries for files that no longer exist.
  const live = new Set(refs.map((r) => r.file));
  for (const k of summaryCache.keys()) if (!live.has(k)) summaryCache.delete(k);

  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getSession(id: string): Session | null {
  const ref = discoverSessionFiles().find((r) => r.sessionId === id);
  if (!ref) return null;

  const key = cacheKey(ref);
  const hit = detailCache.get(ref.file);
  if (hit && hit.key === key) return hit.session;

  const session = normaliseSession(ref);
  if (!session) return null;

  if (detailCache.size >= DETAIL_LIMIT) {
    const oldest = detailCache.keys().next().value;
    if (oldest) detailCache.delete(oldest);
  }
  detailCache.set(ref.file, { key, session });
  return session;
}

/**
 * The full exchange with the model for one turn.
 *
 * Fetched when someone opens a turn rather than embedded in the page: a single
 * heavy session holds megabytes of tool output behind panels that start
 * collapsed. Per-tool durations come from the transcript log when the extension
 * wrote one for this session.
 */
export function getTurnWire(sessionId: string, requestIndex: number) {
  const ref = discoverSessionFiles().find((r) => r.sessionId === sessionId);
  if (!ref) return null;
  try {
    const { obj } = replaySessionFile(ref.file);
    const requests = Array.isArray(obj.requests) ? obj.requests : [];
    const req = requests[requestIndex];
    if (!req || typeof req !== "object") return null;
    const { timings } = readTranscript(transcriptFileFor(ref));
    return (
      buildTurnWire(
        req as Record<string, unknown>,
        timings,
        getOtelCapture(sessionId),
        otelOutfile() !== undefined,
      ) ?? null
    );
  } catch {
    return null;
  }
}

/**
 * OTel content capture for one conversation, when it is switched on.
 *
 * The export file grows without bound, so it is parsed once and cached against
 * its size and mtime — the same trick the session cache uses, and for the same
 * reason: it changes exactly when the editor appends to it.
 */
let otelCache: { key: string; index: OtelIndex } | null = null;

/**
 * Which OTel export to read.
 *
 * `COPILOT_DASH_OTEL_FILE` wins when set, which covers the exports this app
 * cannot discover on its own — a Copilot CLI run on another machine, a file
 * pulled out of a collector, or a fixture. Otherwise the first surface that
 * reports capture actually running is used.
 */
export function otelOutfile(): string | undefined {
  const override = process.env.COPILOT_DASH_OTEL_FILE;
  if (override) return override;
  return getOtelStatuses().find(
    (s) => s.state === "on" && s.captureContent && s.outfilePath,
  )?.outfilePath;
}

/** The whole parsed export, for the health page's diagnostics. */
export function getOtelIndex(): OtelIndex | undefined {
  const outfile = otelOutfile();
  if (!outfile) return undefined;
  return loadOtelIndex(outfile);
}

export function getOtelCapture(sessionId: string): OtelCapture | undefined {
  const outfile = otelOutfile();
  if (!outfile) return undefined;

  // `session.id` on the session.start record is the chat session id.
  return loadOtelIndex(outfile)?.bySession.get(sessionId);
}

function loadOtelIndex(outfile: string): OtelIndex | undefined {
  let key: string;
  try {
    const st = fs.statSync(outfile);
    key = `${outfile}:${st.mtimeMs}:${st.size}`;
  } catch {
    return undefined;
  }
  if (!otelCache || otelCache.key !== key) {
    otelCache = { key, index: readOtelFile(outfile) };
  }
  return otelCache.index;
}

/**
 * Untruncated arguments and result for a single tool call.
 *
 * Served on demand rather than shipped with the session: tool output reaches
 * 589k characters for one call and 6.4M for one session, so the page carries
 * excerpts and asks for the rest only when someone opens a call.
 */
export function getToolCallContent(sessionId: string, callId: string) {
  const ref = discoverSessionFiles().find((r) => r.sessionId === sessionId);
  if (!ref) return null;
  try {
    const { obj } = replaySessionFile(ref.file);
    return findToolCallContent(
      Array.isArray(obj.requests) ? obj.requests : [],
      callId,
    );
  } catch {
    return null;
  }
}

/**
 * The Agent Debug Log for one session.
 *
 * Cached the same way sessions are — on the size and mtime of `main.jsonl`,
 * which changes exactly when the extension appends to it. Only a couple are
 * kept resident: the log carries the rendered prompt and every tool result, so
 * a handful of them is already more memory than the session cache holds.
 */
const DEBUG_LIMIT = 4;
const debugCache = new Map<string, { key: string; log: DebugLog }>();

function debugLogDir(sessionId: string): string | undefined {
  const ref = discoverSessionFiles().find((r) => r.sessionId === sessionId);
  return ref ? debugLogDirFor(ref) : undefined;
}

export function getDebugLog(sessionId: string): DebugLog | null {
  const dir = debugLogDir(sessionId);
  if (!dir) return null;

  let key: string;
  try {
    const st = fs.statSync(`${dir}/main.jsonl`);
    key = `${st.mtimeMs}:${st.size}`;
  } catch {
    return null;
  }

  const hit = debugCache.get(dir);
  if (hit && hit.key === key) return hit.log;

  const log = readDebugLog(dir, sessionId);
  if (!log) return null;

  if (debugCache.size >= DEBUG_LIMIT) {
    const oldest = debugCache.keys().next().value;
    if (oldest) debugCache.delete(oldest);
  }
  debugCache.set(dir, { key, log });
  return log;
}

/** Untruncated attributes for one record, for the drill-down. */
export function getDebugRecord(sessionId: string, index: number) {
  return readDebugRecord(debugLogDir(sessionId), index);
}

/**
 * One clock read per request, handed to the client so the server render and
 * hydration scope time ranges identically. Time-dependent logic belongs in this
 * layer alongside `computeStats` and the live/idle rule, not in a component body.
 */
export function requestNow(): number {
  return Date.now();
}

export type Stats = {
  sessions: number;
  live: number;
  turns: number;
  toolCalls: number;
  tokensAll: number;
  tokensToday: number;
  creditsAll: number;
  creditsToday: number;
  creditsMonth: number;
  billableUsd: number;
  byokUsd: number;
  estimatedSessions: number;
  parseIssues: number;
};

export function computeStats(rows: SessionSummary[]): Stats {
  const now = new Date();
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();

  const s: Stats = {
    sessions: rows.length,
    live: 0,
    turns: 0,
    toolCalls: 0,
    tokensAll: 0,
    tokensToday: 0,
    creditsAll: 0,
    creditsToday: 0,
    creditsMonth: 0,
    billableUsd: 0,
    byokUsd: 0,
    estimatedSessions: 0,
    parseIssues: 0,
  };

  for (const r of rows) {
    if (r.status === "live") s.live++;
    s.turns += r.totals.turnCount;
    s.toolCalls += r.totals.toolCallCount;
    s.billableUsd += r.totals.billableUsd;
    s.byokUsd += r.totals.byokUsd;
    s.parseIssues += r.parseIssues;
    if (r.totals.usage.source === "estimated") s.estimatedSessions++;

    const u = r.totals.usage;
    const tokens = u.input + u.output + u.cachedInput;
    s.tokensAll += tokens;
    s.creditsAll += r.totals.billableUsd / 0.01;
    if (r.updatedAt >= dayStart) {
      s.tokensToday += tokens;
      s.creditsToday += r.totals.billableUsd / 0.01;
    }
    if (r.updatedAt >= monthStart) s.creditsMonth += r.totals.billableUsd / 0.01;
  }
  return s;
}
