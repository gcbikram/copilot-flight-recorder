"use client";

import { Activity } from "lucide-react";
import type { OtelStatus } from "@/lib/health/otel-status";
import type { HostEnv } from "@/lib/protocol";
import type { Stats } from "@/lib/store";
import { CopyBlock } from "@/components/copy-block";
import { LocalTime } from "@/components/time";
import { PageHeader } from "@/components/page-header";
import { DebugLogHealth } from "@/components/debug/debug-log-health";
import { DataGate } from "@/webview/data-gate";
import { useRpc } from "@/webview/use-rpc";
import { cn } from "@/lib/utils";

const STATE_COPY: Record<string, { label: string; tone: string }> = {
  on: { label: "Flowing", tone: "text-status-good border-status-good/40" },
  "on-no-data": { label: "No data yet", tone: "text-status-warning border-status-warning/40" },
  misconfigured: { label: "Misconfigured", tone: "text-status-warning border-status-warning/40" },
  "remote-only": { label: "Remote only", tone: "text-series-2 border-series-2/40" },
  off: { label: "Off", tone: "text-muted-foreground border-border" },
};

const CLI_SNIPPET = `$env:COPILOT_OTEL_ENABLED = "true"
$env:COPILOT_OTEL_EXPORTER_TYPE = "file"
$env:COPILOT_OTEL_FILE_EXPORTER_PATH = "$HOME\\.copilot\\otel\\copilot-otel.jsonl"
$env:OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT = "true"`;

export function HealthRoute() {
  const env = useRpc("host.env", undefined);
  const statuses = useRpc("otel.statuses", undefined);
  const list = useRpc("sessions.list", undefined);

  return (
    <DataGate state={env}>
      {(hostEnv) => (
        <DataGate state={statuses}>
          {(rows) => (
            <DataGate state={list}>
              {({ stats, sessions }) => (
                <HealthBody
                  statuses={rows}
                  stats={stats}
                  env={hostEnv}
                  recentSessionIds={sessions.slice(0, 3).map((s) => s.id)}
                />
              )}
            </DataGate>
          )}
        </DataGate>
      )}
    </DataGate>
  );
}

function HealthBody({
  statuses,
  stats,
  env,
  recentSessionIds,
}: {
  statuses: OtelStatus[];
  stats: Stats;
  env: HostEnv;
  recentSessionIds: string[];
}) {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={
          <>
            <Activity className="size-3" /> {statuses.length} surface
            {statuses.length === 1 ? "" : "s"}
          </>
        }
        title="Setup health"
      >
        What each Copilot surface on this machine is recording.
      </PageHeader>

      <div className="panel overflow-x-auto">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="bg-surface-2/60 text-muted-foreground border-border border-b text-xs tracking-wider uppercase">
            <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:text-left [&>th]:font-medium">
              <th>Surface</th>
              <th>OTel</th>
              <th>Content capture</th>
              <th>Settings / output</th>
              <th>Newest signal</th>
            </tr>
          </thead>
          <tbody>
            {statuses.map((s) => {
              const c = STATE_COPY[s.state] ?? STATE_COPY.off;
              return (
                <tr key={s.surface} className="border-border/50 border-b align-top last:border-0">
                  <td className="px-4 py-3.5 font-medium">{s.label}</td>
                  <td className="px-4 py-3.5">
                    <span className={cn("rounded border px-1.5 py-px font-mono text-[10px]", c.tone)}>
                      {c.label}
                    </span>
                    {s.reasons.length > 0 ? (
                      <ul className="text-muted-foreground mt-1.5 space-y-0.5 text-xs">
                        {s.reasons.map((r) => (
                          <li key={r}>{r}</li>
                        ))}
                      </ul>
                    ) : null}
                  </td>
                  <td className="px-4 py-3.5 text-xs">
                    {s.captureContent ? (
                      <span className="text-status-good">on</span>
                    ) : (
                      <span className="text-muted-foreground">off</span>
                    )}
                  </td>
                  <td className="text-muted-foreground max-w-[380px] px-4 py-3 font-mono text-[10px] break-all">
                    {s.settingsPath ? <div>{s.settingsPath}</div> : null}
                    {s.outfilePath ? (
                      <div className="mt-1">
                        {s.outfilePath}
                        {s.outfileSize != null ? ` · ${fmtBytes(s.outfileSize)}` : ""}
                      </div>
                    ) : null}
                    {!s.settingsPath && !s.outfilePath ? "—" : null}
                  </td>
                  <td className="text-muted-foreground px-4 py-3.5 font-mono text-[10px]">
                    {s.lastSignalAt ? <LocalTime iso={s.lastSignalAt} /> : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <section className="panel space-y-3 p-5">
        <h2 className="text-sm font-semibold tracking-tight">What you get without OTel</h2>
        <p className="text-muted-foreground text-sm">
          Copilot writes its own prompt and output token counts into the session
          files, so totals, cost and context fill are real for{" "}
          {stats.sessions - stats.estimatedSessions} of {stats.sessions} sessions.
          The session files also carry the rendered prompt, every tool call with its
          arguments, and the tool output — all of which the transcript view already
          reads, no OTel required.
        </p>
        <p className="text-muted-foreground text-sm">
          Two things are missing from them: the <strong>base system prompt</strong>{" "}
          and the <strong>tool definitions</strong>. Copilot records their share of
          the prompt — usually the large majority of it — but never their text.
          The <strong>agent debug log</strong> below is the way to see them, and it
          adds the cache read/write split, measured time to first token, hook runs
          and Copilot&apos;s own metered usage along with them.
        </p>
        <p className="text-status-warning text-sm">
          Content capture records your source code, file contents and prompts in
          plaintext — keep the output file local. It also cannot fill in the past:
          the {stats.estimatedSessions} session
          {stats.estimatedSessions === 1 ? "" : "s"} with no recorded counts will stay
          estimated forever.
        </p>
      </section>

      <DebugLogHealth recentSessionIds={recentSessionIds} />

      <section className="space-y-3">
        <h2 className="text-sm font-semibold tracking-tight">
          Turn it on — VS Code OpenTelemetry
        </h2>
        <ol className="text-muted-foreground list-decimal space-y-1.5 pl-5 text-sm">
          <li>
            Open the Command Palette and run{" "}
            <code className="font-mono text-xs">Preferences: Open User Settings (JSON)</code>.
          </li>
          <li>Paste the keys below into the top-level object and save.</li>
          <li>
            Run <code className="font-mono text-xs">Developer: Reload Window</code> —
            the exporter is only created at startup.
          </li>
          <li>Send one chat message, then reload this page.</li>
        </ol>
        <CopyBlock text={env.settingsSnippet} />
        <KeyTable />
        <p className="text-muted-foreground/70 text-xs">
          OTel adds measured metrics and per-call timings. It does{" "}
          <strong>not</strong> deliver the system prompt or tool definitions on
          this exporter — those ride on spans, and the{" "}
          <code className="font-mono text-xs">file</code> exporter emits none. The
          agent debug log below is what carries them.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold tracking-tight">
          Check it worked, without leaving the editor
        </h2>
        <p className="text-muted-foreground text-sm">
          Run <code className="font-mono text-xs">Developer: Show Chat Debug View</code>{" "}
          to see the system prompt, context and tool payloads for the request you
          just sent. If that view has content but this page still reports{" "}
          <span className="font-mono text-xs">off</span>, the exporter is writing
          somewhere other than the configured file.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold tracking-tight">Turn it on — Copilot CLI</h2>
        <p className="text-muted-foreground text-sm">
          Set these before starting a CLI session. Add them to your PowerShell
          profile to make it stick.
        </p>
        <CopyBlock text={CLI_SNIPPET} />
        <p className="text-muted-foreground/70 text-xs">
          This dashboard never writes to your settings or shell profile. Copy the
          block and apply it yourself.
        </p>
      </section>

      <CaptureContents />

      <section className="space-y-2">
        <h2 className="text-sm font-semibold tracking-tight">Reading an export from elsewhere</h2>
        <p className="text-muted-foreground text-sm">
          Point{" "}
          <code className="font-mono text-xs">copilotFlightRecorder.otelFile</code>{" "}
          at a specific JSONL export to read it instead of the discovered one — a
          Copilot CLI run from another machine, or a file pulled out of a
          collector. It overrides the table above and takes effect immediately, no
          reload.
        </p>
        <CopyBlock text={overrideSnippet(env)} />
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold tracking-tight">Diagnostics</h2>
        <CopyBlock text={JSON.stringify({ statuses, stats }, null, 2)} collapsed />
      </section>
    </div>
  );
}

/**
 * What the export actually contains.
 *
 * Worth its own panel because "OTel is on" and "content is being captured" turn
 * out to be different things — Copilot emits no inference details at all for a
 * bring-your-own-key endpoint, so the file fills with metrics and the prompt
 * stays invisible.
 */
function CaptureContents() {
  const { data: index } = useRpc("otel.index", undefined);
  if (!index) return null;

  // `bySession` is a Map on the host; JSON cannot carry one, so the wire form
  // flattens it to the array this was already spreading it into.
  const sessions = index.sessions;
  const toolCalls = sessions.reduce((n, s) => n + s.toolCalls.length, 0);
  const byModel = new Map<string, number>();
  for (const i of index.inference) {
    byModel.set(i.model, (byModel.get(i.model) ?? 0) + 1);
  }

  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold tracking-tight">What the export contains</h2>
      <div className="panel space-y-3 p-5">
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Records" value={index.records.toLocaleString()} />
          <Stat label="Sessions" value={String(sessions.length)} />
          <Stat label="Tool calls" value={String(toolCalls)} />
          <Stat
            label="Prompt content"
            value={index.contentAvailable ? "captured" : "none"}
            tone={index.contentAvailable ? undefined : "warning"}
          />
        </dl>

        {byModel.size > 0 ? (
          <div>
            <p className="text-muted-foreground mb-1 text-[11px] tracking-wider uppercase">
              Models with inference records
            </p>
            <ul className="space-y-0.5">
              {[...byModel.entries()]
                .sort((a, b) => b[1] - a[1])
                .map(([model, n]) => (
                  <li key={model} className="flex justify-between gap-3 text-xs">
                    <span className="truncate font-mono text-[11px]">{model}</span>
                    <span className="stat-value text-muted-foreground shrink-0">{n}</span>
                  </li>
                ))}
            </ul>
          </div>
        ) : null}

        {!index.contentAvailable ? (
          <div className="space-y-2">
            <p className="text-status-warning text-sm">
              The export is being written but carries no prompt content, and no
              amount of chatting will change that.
            </p>
            <p className="text-muted-foreground text-sm">
              Content rides on <strong>spans</strong>. The{" "}
              <code className="font-mono text-xs">file</code> exporter emits only
              log records and metrics — this export contains zero spans, and the
              extension never logs{" "}
              <code className="font-mono text-xs">
                First span batch exported successfully
              </code>
              . The log path cannot carry content either: its inference records are
              only ever handed a model name and token counts, never the messages.
            </p>
            <p className="text-muted-foreground text-sm">
              To capture the system prompt and tool definitions, switch to{" "}
              <code className="font-mono text-xs">
                &quot;exporterType&quot;: &quot;otlp-http&quot;
              </code>{" "}
              and point{" "}
              <code className="font-mono text-xs">otlpEndpoint</code> at a
              collector. To confirm the instrumentation itself works first, set{" "}
              <code className="font-mono text-xs">
                &quot;exporterType&quot;: &quot;console&quot;
              </code>
              , reload, and watch the Copilot Chat output channel for spans.
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "warning";
}) {
  return (
    <div className="border-border bg-surface-2/60 rounded-lg border px-4 py-3">
      <dt className="text-muted-foreground text-[11px] tracking-wider uppercase">
        {label}
      </dt>
      <dd
        className={cn(
          "stat-value mt-1 text-lg font-semibold",
          tone === "warning" && "text-status-warning",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

/**
 * The override, as a settings entry.
 *
 * This was an environment variable read by the dev server. An extension host
 * inherits whatever launched the editor, which is not something a user can set
 * per-window, so the host reads a setting instead and the variable stays as a
 * fallback for a shell-launched editor.
 */
function overrideSnippet(env: HostEnv): string {
  return `"copilotFlightRecorder.otelFile": ${JSON.stringify(env.suggestedOutfile)}`;
}

const KEYS: { key: string; what: string }[] = [
  {
    key: "github.copilot.chat.otel.enabled",
    what: "Starts the exporter. Nothing is recorded without it.",
  },
  {
    key: "github.copilot.chat.otel.exporterType",
    what: '"file" writes locally. "otlp" ships to a collector, which this dashboard cannot read.',
  },
  {
    key: "github.copilot.chat.otel.outfile",
    what: "Where the JSONL lands. This dashboard reads exactly this path.",
  },
  {
    key: "github.copilot.chat.otel.captureContent",
    what: "The one that matters: adds the system prompt, tool definitions, messages and tool results.",
  },
  {
    key: "github.copilot.chat.otel.maxAttributeSizeChars",
    what: "0 disables truncation. Leave it set — a clipped attribute is unparseable and gets dropped.",
  },
];

/** What each key in the snippet actually does, so it is not pasted blind. */
function KeyTable() {
  return (
    <div className="panel overflow-x-auto">
      <table className="w-full min-w-[620px] text-sm">
        <tbody>
          {KEYS.map((k) => (
            <tr key={k.key} className="border-border/50 border-b last:border-0">
              <td className="px-4 py-2.5 align-top font-mono text-[11px] whitespace-nowrap">
                {k.key.replace("github.copilot.chat.otel.", "…otel.")}
              </td>
              <td className="text-muted-foreground px-4 py-2.5 text-xs">{k.what}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
