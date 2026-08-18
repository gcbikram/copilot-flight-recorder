"use client";

import type { DebugLog, DebugRequest } from "@/lib/readers/debug-log";
import { ChartCard } from "@/components/charts/chart-card";
import { BarList } from "@/components/charts/bar-list";
import { formatMs } from "@/components/debug/record-kind";
import { formatTokens } from "@/lib/pricing/engine";
import { cn } from "@/lib/utils";

/**
 * What the log measured, as opposed to what the app infers.
 *
 * Everything here is a recorded figure: `ttft` and durations are stopwatch
 * readings from inside the extension, the cache split is the provider's own
 * accounting, and `copilotUsageNanoAiu` is what Copilot metered. The rest of
 * this dashboard derives its numbers from token counts against a rate table
 * that is maintained by hand — so where the two disagree, this side wins.
 */
export function DebugMetrics({ log }: { log: DebugLog }) {
  const { requests, totals } = log;

  if (requests.length === 0) {
    return (
      <p className="text-muted-foreground py-8 text-center text-sm">
        This log recorded no model calls.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <MeteredUsage log={log} />

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="Prompt growth"
          subtitle="Input tokens per call, and how much of it was cached"
          legend={[
            { label: "Fresh input", color: "var(--chart-2)" },
            { label: "Cached", color: "var(--chart-3)" },
            { label: "Output", color: "var(--chart-1)" },
          ]}
          table={<RequestTable requests={requests} />}
        >
          <TokenBars requests={requests} />
        </ChartCard>

        <ChartCard
          title="Latency"
          subtitle="Time to first token against total call duration"
          legend={[
            { label: "To first token", color: "var(--chart-4)" },
            { label: "Streaming", color: "var(--chart-2)" },
          ]}
          table={<LatencyTable requests={requests} />}
        >
          <LatencyBars requests={requests} />
        </ChartCard>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="Slowest tool calls"
          subtitle={`${log.toolCalls.length} calls, measured end to end`}
        >
          <BarList
            data={[...log.toolCalls]
              .sort((a, b) => b.durationMs - a.durationMs)
              .slice(0, 10)
              .map((t, i) => ({ name: `${t.name} #${i + 1}`, value: t.durationMs }))}
            format={formatMs}
          />
        </ChartCard>

        <ChartCard
          title="Context budget"
          subtitle="What the fixed overhead costs before your prompt is added"
        >
          <ContextBudget log={log} totals={totals} />
        </ChartCard>
      </div>
    </div>
  );
}

/**
 * Copilot's own meter, stated in its own unit.
 *
 * `copilotUsageNanoAiu` is not converted to credits or dollars. Across a
 * captured session it *fell* as input tokens rose, so it is not a token
 * multiple and any divisor would be reverse-engineered from a single sample —
 * a guess presented with the authority of a measurement. Showing it raw next to
 * the tokens lets the ratio be judged rather than asserted.
 */
function MeteredUsage({ log }: { log: DebugLog }) {
  const { requests, totals } = log;
  const perCall = requests.map((r) => r.nanoAiu);
  const spread =
    perCall.length > 1
      ? `${Math.min(...perCall).toLocaleString()} – ${Math.max(...perCall).toLocaleString()}`
      : null;

  return (
    <section className="panel space-y-3 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold tracking-tight">Metered by Copilot</h3>
        <span className="text-muted-foreground font-mono text-[11px]">
          {requests.length} call{requests.length === 1 ? "" : "s"}
        </span>
      </div>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Usage" value={totals.nanoAiu.toLocaleString()} unit="nano-AIU" />
        <Stat label="Input" value={formatTokens(totals.inputTokens)} unit="tokens" />
        <Stat
          label="Cached"
          value={formatTokens(totals.cachedTokens)}
          unit={
            totals.inputTokens > 0
              ? `${Math.round((totals.cachedTokens / totals.inputTokens) * 100)}% of input`
              : "tokens"
          }
        />
        <Stat label="Output" value={formatTokens(totals.outputTokens)} unit="tokens" />
      </dl>

      <p className="text-muted-foreground text-xs">
        This is the figure Copilot metered, in the unit it reported. It is not
        converted to credits: across this session it moved{" "}
        <em>against</em> input tokens{spread ? ` (${spread} nano-AIU per call)` : ""},
        so it is not a token multiple and a divisor inferred from one session
        would be a guess wearing a measurement&apos;s clothes. Compare it with the
        estimate on the session header rather than replacing one with the other.
      </p>
    </section>
  );
}

function Stat({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <div className="border-border bg-surface-2/60 rounded-lg border px-4 py-3">
      <dt className="text-muted-foreground text-[11px] tracking-wider uppercase">
        {label}
      </dt>
      <dd className="stat-value mt-1 text-lg font-semibold">{value}</dd>
      <dd className="text-muted-foreground/70 mt-0.5 text-[10px]">{unit}</dd>
    </div>
  );
}

/**
 * Stacked bars, one per call, on a shared scale.
 *
 * Cached tokens are drawn inside the input bar rather than beside it because
 * they are a *portion* of the input, not an addition to it — placing them
 * adjacent would double-count the prompt.
 */
function TokenBars({ requests }: { requests: DebugRequest[] }) {
  const max = Math.max(...requests.map((r) => r.inputTokens + r.outputTokens), 1);

  return (
    <ul className="space-y-2">
      {requests.map((r, i) => {
        const fresh = Math.max(0, r.inputTokens - r.cachedTokens);
        return (
          <li key={r.index} className="space-y-1">
            <div className="text-muted-foreground flex items-baseline justify-between font-mono text-[10px]">
              <span>
                call {i + 1} · {r.model}
              </span>
              <span className="stat-value">
                {formatTokens(r.inputTokens)} in · {formatTokens(r.outputTokens)} out
              </span>
            </div>
            <div className="bg-surface-2 flex h-4 overflow-hidden rounded-sm">
              <span
                style={{ width: `${(fresh / max) * 100}%`, background: "var(--chart-2)" }}
                title={`Fresh input ${fresh.toLocaleString()}`}
              />
              <span
                style={{
                  width: `${(r.cachedTokens / max) * 100}%`,
                  background: "var(--chart-3)",
                }}
                title={`Cached ${r.cachedTokens.toLocaleString()}`}
              />
              <span
                style={{
                  width: `${(r.outputTokens / max) * 100}%`,
                  background: "var(--chart-1)",
                }}
                title={`Output ${r.outputTokens.toLocaleString()}`}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Time to first token, with the streaming remainder behind it. */
function LatencyBars({ requests }: { requests: DebugRequest[] }) {
  const max = Math.max(...requests.map((r) => Math.max(r.durationMs, r.ttftMs)), 1);

  return (
    <ul className="space-y-2">
      {requests.map((r, i) => (
        <li key={r.index} className="space-y-1">
          <div className="text-muted-foreground flex items-baseline justify-between font-mono text-[10px]">
            <span>call {i + 1}</span>
            <span className="stat-value">
              {formatMs(r.ttftMs)} → {formatMs(r.durationMs)}
            </span>
          </div>
          <div className="bg-surface-2 flex h-4 overflow-hidden rounded-sm">
            <span
              style={{ width: `${(r.ttftMs / max) * 100}%`, background: "var(--chart-4)" }}
              title={`Time to first token ${formatMs(r.ttftMs)}`}
            />
            <span
              style={{
                width: `${(Math.max(0, r.durationMs - r.ttftMs) / max) * 100}%`,
                background: "var(--chart-2)",
              }}
              title={`Streaming ${formatMs(Math.max(0, r.durationMs - r.ttftMs))}`}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * The system prompt and tool schemas, measured in what was actually recorded.
 *
 * Both are sent on every call and neither appears in any other log, so this is
 * the first time their cost is visible at all.
 *
 * Deliberately no percentage-of-prompt figure. Characters are what the sidecars
 * give and tokens are what the request reports, and dividing one by an assumed
 * four-characters-per-token put the overhead at more than the entire prompt —
 * JSON schemas tokenise far denser than prose, and the request may not carry
 * the definitions in the form they are stored. The cached share below is a real
 * measurement and says the same thing more honestly: the fixed prefix is what
 * the cache is holding.
 */
function ContextBudget({
  log,
  totals,
}: {
  log: DebugLog;
  totals: DebugLog["totals"];
}) {
  const promptChars = log.systemPrompt?.totalChars ?? 0;
  const toolChars = log.tools?.totalChars ?? 0;
  const overhead = promptChars + toolChars;

  if (overhead === 0) {
    return (
      <p className="text-muted-foreground py-8 text-center text-sm">
        No sidecars were written for this session.
      </p>
    );
  }

  const cachedShare =
    totals.inputTokens > 0 ? (totals.cachedTokens / totals.inputTokens) * 100 : 0;

  return (
    <div className="space-y-3">
      <BarList
        data={[
          { name: "Tool definitions", value: toolChars },
          { name: "System prompt", value: promptChars },
        ]}
        format={(v) => `${(v / 1000).toFixed(1)}k chars`}
      />

      <div className="border-border/60 space-y-1.5 border-t pt-3">
        <div className="flex items-baseline justify-between text-xs">
          <span className="text-muted-foreground">Input served from cache</span>
          <span className="stat-value">{Math.round(cachedShare)}%</span>
        </div>
        <div className="bg-surface-2 h-2 overflow-hidden rounded-full">
          <span
            className="block h-full rounded-full"
            style={{ width: `${cachedShare}%`, background: "var(--chart-3)" }}
          />
        </div>
        <p className="text-muted-foreground/70 text-[10px]">
          {(overhead / 1000).toFixed(0)}k characters of fixed prefix went out with
          every one of the {totals.requests} call
          {totals.requests === 1 ? "" : "s"}. It is the part a prompt cache can
          hold, so this share is the closest honest reading of what it costs —
          converting characters to tokens would not be.
        </p>
      </div>
    </div>
  );
}

function RequestTable({ requests }: { requests: DebugRequest[] }) {
  return (
    <table className="w-full text-xs">
      <thead className="text-muted-foreground border-border border-b">
        <tr className="[&>th]:px-2 [&>th]:py-1.5 [&>th]:text-left [&>th]:font-medium">
          <th>Call</th>
          <th>Model</th>
          <th className="text-right!">Input</th>
          <th className="text-right!">Cached</th>
          <th className="text-right!">Output</th>
          <th className="text-right!">nano-AIU</th>
        </tr>
      </thead>
      <tbody>
        {requests.map((r, i) => (
          <tr key={r.index} className={cn("border-border/50 border-b last:border-0")}>
            <td className="px-2 py-1.5">{i + 1}</td>
            <td className="px-2 py-1.5 font-mono text-[11px]">{r.model}</td>
            <td className="stat-value px-2 py-1.5 text-right">
              {r.inputTokens.toLocaleString()}
            </td>
            <td className="stat-value px-2 py-1.5 text-right">
              {r.cachedTokens.toLocaleString()}
            </td>
            <td className="stat-value px-2 py-1.5 text-right">
              {r.outputTokens.toLocaleString()}
            </td>
            <td className="stat-value px-2 py-1.5 text-right">
              {r.nanoAiu.toLocaleString()}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function LatencyTable({ requests }: { requests: DebugRequest[] }) {
  return (
    <table className="w-full text-xs">
      <thead className="text-muted-foreground border-border border-b">
        <tr className="[&>th]:px-2 [&>th]:py-1.5 [&>th]:text-left [&>th]:font-medium">
          <th>Call</th>
          <th className="text-right!">First token</th>
          <th className="text-right!">Total</th>
          <th className="text-right!">Streaming</th>
        </tr>
      </thead>
      <tbody>
        {requests.map((r, i) => (
          <tr key={r.index} className="border-border/50 border-b last:border-0">
            <td className="px-2 py-1.5">{i + 1}</td>
            <td className="stat-value px-2 py-1.5 text-right">{formatMs(r.ttftMs)}</td>
            <td className="stat-value px-2 py-1.5 text-right">
              {formatMs(r.durationMs)}
            </td>
            <td className="stat-value px-2 py-1.5 text-right">
              {formatMs(Math.max(0, r.durationMs - r.ttftMs))}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
