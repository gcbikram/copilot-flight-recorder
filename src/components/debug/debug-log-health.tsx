"use client";

import { ScrollText } from "lucide-react";
import { CopyBlock } from "@/components/copy-block";
import { Link } from "@/webview/router";
import { useRpc } from "@/webview/use-rpc";
import { isLogged } from "@/lib/protocol";
import { formatChars } from "@/components/debug/record-kind";

export const DEBUG_LOG_SETTING = "github.copilot.chat.agentDebugLog.fileLogging.enabled";

const SNIPPET = `{
  "${DEBUG_LOG_SETTING}": true
}`;

/**
 * Setup and status for the agent debug log.
 *
 * Given its own section rather than folded into the OTel table because it is a
 * different mechanism with a different failure mode. The one that catches
 * people: the logger is constructed when the window starts, so setting the flag
 * changes nothing until a reload — and the folder and its `session_start`
 * record appear either way, which makes it look like it is working.
 */
export function DebugLogHealth({ recentSessionIds }: { recentSessionIds: string[] }) {
  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight">
        <ScrollText className="text-muted-foreground size-4" /> Agent debug log
      </h2>

      <p className="text-muted-foreground text-sm">
        The one source on this machine that carries the{" "}
        <strong>base system prompt</strong> and the <strong>tool definitions</strong> —
        written as sidecars next to the event stream, once per session. It also
        records measured time to first token, the cache split, hook runs, prompt
        file discovery, and{" "}
        <code className="font-mono text-xs">copilotUsageNanoAiu</code>: Copilot&apos;s
        own metered usage, where every cost figure elsewhere in this dashboard is
        estimated from a rate table maintained by hand.
      </p>

      <ol className="text-muted-foreground list-decimal space-y-1.5 pl-5 text-sm">
        <li>
          Add the key below to your user{" "}
          <code className="font-mono text-xs">settings.json</code>.
        </li>
        <li>
          Run <code className="font-mono text-xs">Developer: Reload Window</code>.{" "}
          <strong>This step is not optional</strong> — the logger is built at
          startup, so until you reload, nothing is recorded and the folder still
          fills with the <code className="font-mono text-xs">session_start</code>{" "}
          marker that is written either way.
        </li>
        <li>Send one chat message, then open that session here.</li>
      </ol>

      <CopyBlock text={SNIPPET} />

      <RecentStatus ids={recentSessionIds} />

      <p className="text-status-warning text-sm">
        The log records your prompts, the model&apos;s replies and every tool
        result in plaintext, under your workspace storage. Like content capture it
        cannot fill in the past — sessions that ran before you switched it on stay
        empty forever.
      </p>
    </section>
  );
}

/**
 * Whether the most recent sessions actually recorded anything.
 *
 * The setting being present proves nothing, so this reports the outcome instead
 * — which is the only way to tell "enabled" from "enabled and reloaded".
 */
function RecentStatus({ ids }: { ids: string[] }) {
  const results = [
    useRpc("sessions.debugLog", { id: ids[0] ?? "" }),
    useRpc("sessions.debugLog", { id: ids[1] ?? "" }),
    useRpc("sessions.debugLog", { id: ids[2] ?? "" }),
  ];

  if (ids.length === 0) return null;
  if (results.some((r) => r.loading)) return null;

  const rows = ids.slice(0, 3).map((id, i) => ({ id, log: results[i].data ?? null }));
  const anyLogged = rows.some((r) => isLogged(r.log));

  return (
    <div className="panel space-y-2 p-4">
      <p className="text-muted-foreground text-[11px] tracking-wider uppercase">
        Your three most recent sessions
      </p>
      <ul className="space-y-1">
        {rows.map(({ id, log }) => (
          <li key={id} className="flex items-center justify-between gap-3 text-xs">
            <Link
              href={`/sessions/${id}`}
              className="text-muted-foreground hover:text-foreground min-w-0 truncate font-mono text-[11px] transition-colors"
            >
              {id}
            </Link>
            <span className="shrink-0 font-mono text-[11px]">
              {isLogged(log) ? (
                <span className="text-status-good">
                  {log!.totals.records} records ·{" "}
                  {log!.tools ? `${log!.tools.definitions.length} tools` : "no sidecars"}
                  {log!.systemPrompt
                    ? ` · ${formatChars(log!.systemPrompt.totalChars)} prompt`
                    : ""}
                </span>
              ) : log ? (
                <span className="text-status-warning">stub only</span>
              ) : (
                <span className="text-muted-foreground">no folder</span>
              )}
            </span>
          </li>
        ))}
      </ul>
      {!anyLogged ? (
        <p className="text-status-warning text-xs">
          Nothing recorded yet. If you have already added the setting, the reload
          is the step that was missed.
        </p>
      ) : null}
    </div>
  );
}
