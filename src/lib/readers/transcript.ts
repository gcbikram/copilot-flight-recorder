import fs from "node:fs";
import { stripBom } from "@/lib/discovery/paths";
import { normaliseCallId, rec, type AnyRec } from "@/lib/readers/fields";

/**
 * The Copilot Chat transcript log.
 *
 * A flat, append-only event stream — `session.start`, `user.message`,
 * `assistant.turn_start`, `assistant.message`, `tool.execution_start`,
 * `tool.execution_complete`, `assistant.turn_end` — where every event carries
 * an `id` and a `parentId` that chain it to the one it followed.
 *
 * The chat session file already records what the model said and which tools it
 * called. What only lives here is *when*: paired start/complete events give a
 * real duration for each individual tool call, which the session file never
 * stores. So this reader extracts timings and leaves content to the other
 * reader rather than parsing the same conversation twice.
 */

export type ToolTiming = {
  startedAt: string;
  durationMs?: number;
  ok: boolean;
};

export type TranscriptFacts = {
  /** Keyed by `toolCallId`. */
  timings: Map<string, ToolTiming>;
  copilotVersion?: string;
  vscodeVersion?: string;
  /** Events that could not be parsed, surfaced the same way as session issues. */
  issues: number;
};

const EMPTY: TranscriptFacts = { timings: new Map(), issues: 0 };

export function readTranscript(file: string | undefined): TranscriptFacts {
  if (!file) return EMPTY;

  let raw: string;
  try {
    raw = stripBom(fs.readFileSync(file, "utf8"));
  } catch {
    return EMPTY;
  }

  const timings = new Map<string, ToolTiming>();
  const started = new Map<string, number>();
  let copilotVersion: string | undefined;
  let vscodeVersion: string | undefined;
  let issues = 0;

  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let event: AnyRec;
    try {
      event = JSON.parse(line) as AnyRec;
    } catch {
      issues++;
      continue;
    }

    const data = rec(event.data);
    const at = Date.parse(String(event.timestamp ?? ""));

    switch (event.type) {
      case "session.start":
        if (typeof data.copilotVersion === "string") copilotVersion = data.copilotVersion;
        if (typeof data.vscodeVersion === "string") vscodeVersion = data.vscodeVersion;
        break;

      case "tool.execution_start": {
        const id = normaliseCallId(String(data.toolCallId ?? ""));
        if (!id || !Number.isFinite(at)) break;
        started.set(id, at);
        timings.set(id, { startedAt: new Date(at).toISOString(), ok: true });
        break;
      }

      case "tool.execution_complete": {
        const id = normaliseCallId(String(data.toolCallId ?? ""));
        const entry = timings.get(id);
        if (!entry) break;
        const begin = started.get(id);
        // A call left running when the window closed has no completion event,
        // so its duration stays undefined rather than being invented.
        if (begin !== undefined && Number.isFinite(at)) {
          entry.durationMs = Math.max(0, at - begin);
        }
        entry.ok = data.success !== false;
        break;
      }

      default:
        break;
    }
  }

  return { timings, copilotVersion, vscodeVersion, issues };
}
