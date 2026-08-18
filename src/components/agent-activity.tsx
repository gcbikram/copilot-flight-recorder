"use client";

import { useMemo, useState } from "react";
import {
  CalendarClock,
  FileDiff,
  Layers,
  TerminalSquare,
  Timer,
} from "lucide-react";
import type { SessionSummary } from "@/lib/types";
import { buildAnalytics } from "@/lib/analytics";
import { formatCredits, formatTokens } from "@/lib/pricing/engine";
import { formatDuration } from "@/lib/utils";
import { KpiRow, type Kpi } from "@/components/kpi-row";
import { Segmented } from "@/components/dashboard";
import { PageHeader, SectionHeader } from "@/components/page-header";
import { ChartCard, DataTable } from "@/components/charts/chart-card";
import { BarList } from "@/components/charts/bar-list";
import { Distribution } from "@/components/charts/distribution";
import { Heatmap } from "@/components/charts/heatmap";

const RANGES = [
  { label: "30d", days: 30 },
  { label: "90d", days: 90 },
  { label: "1y", days: 365 },
  { label: "All", days: 0 },
];

const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : 0);

/**
 * Everything the session files record beyond tokens and cost.
 *
 * Kept off the cost dashboard on purpose: these answer "what did the agent do
 * and how long did it take", which is a different question from "what did it
 * spend", and interleaving the two makes neither readable.
 */
export function AgentActivity({
  rows,
  now,
}: {
  rows: SessionSummary[];
  now: number;
}) {
  const [days, setDays] = useState(0);
  const a = useMemo(() => buildAnalytics(rows, days, now), [rows, days, now]);

  const { latency, edits, terminal, loop, compaction, todos } = a;
  const failedTurns = a.failures.reduce((sum, f) => sum + f.value, 0);
  const totalTurns = a.okTurns + failedTurns;

  const kpis: Kpi[] = [
    {
      label: "Time waiting",
      value: latency.totalWaitMs,
      format: (v) => formatDuration(v),
      sub: `${latency.sampled.toLocaleString()} timed turns · median ${formatDuration(latency.durationP50)}`,
      icon: Timer,
      hero: true,
    },
    {
      label: "First token",
      value: latency.ttftP50,
      format: (v) => formatDuration(v),
      sub: `p90 ${formatDuration(latency.ttftP90)}`,
      icon: Timer,
    },
    {
      label: "Files changed",
      value: edits.files,
      format: (v) => Math.round(v).toLocaleString(),
      sub: `${edits.edits.toLocaleString()} edits · ${edits.undos.toLocaleString()} undone`,
      icon: FileDiff,
    },
    {
      label: "Shell commands",
      value: terminal.runs,
      format: (v) => Math.round(v).toLocaleString(),
      sub:
        terminal.runs > 0
          ? `${pct(terminal.failed, terminal.runs).toFixed(1)}% non-zero exit`
          : undefined,
      icon: TerminalSquare,
    },
    {
      label: "Tool rounds",
      value: loop.rounds,
      format: (v) => Math.round(v).toLocaleString(),
      sub: `median ${loop.p50}/turn · deepest ${loop.max}`,
      icon: Layers,
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={
          <>
            <CalendarClock className="size-3" /> {a.rangeLabel}
          </>
        }
        title="Agent activity"
        action={
          <Segmented
            options={RANGES.map((r) => ({ value: String(r.days), label: r.label }))}
            value={String(days)}
            onChange={(v) => setDays(Number(v))}
          />
        }
      >
        What the agent actually did — how long it took, what it changed, what it
        ran, and how often it got interrupted.
      </PageHeader>

      <KpiRow items={kpis} />

      {/* ---- latency -------------------------------------------------- */}
      <SectionHeader title="Latency">
        {latency.sampled > 0
          ? `turn p50 ${formatDuration(latency.durationP50)} · p90 ${formatDuration(latency.durationP90)} · longest ${formatDuration(latency.durationMax)}`
          : "no timings recorded"}
      </SectionHeader>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="Turn duration"
          subtitle="End-to-end wall clock per turn"
          table={
            <DataTable
              columns={["Bucket", "Turns"]}
              rows={latency.durationBuckets.map((b) => [b.name, b.value])}
            />
          }
          className="rise"
        >
          <Distribution data={latency.durationBuckets} />
        </ChartCard>

        <ChartCard
          title="Time to first token"
          subtitle="How long before the reply starts"
          table={
            <DataTable
              columns={["Bucket", "Turns"]}
              rows={latency.ttftBuckets.map((b) => [b.name, b.value])}
            />
          }
          className="rise"
        >
          <Distribution data={latency.ttftBuckets} />
        </ChartCard>

        <ChartCard
          title="Slowest models"
          subtitle="Median turn duration, models with 3+ turns"
          table={
            <DataTable
              columns={["Model", "Median", "Turns"]}
              rows={latency.byModel.map((m) => [
                m.name,
                formatDuration(m.value),
                m.secondary ?? 0,
              ])}
            />
          }
          className="rise"
        >
          <BarList
            data={latency.byModel}
            format={(v) => formatDuration(v)}
            secondaryFormat={(v) => `${v} turns`}
            emphasiseFirst
          />
        </ChartCard>

        <ChartCard
          title="Agent loop depth"
          subtitle="Tool-call rounds per turn"
          table={
            <DataTable
              columns={["Rounds", "Turns"]}
              rows={loop.buckets.map((b) => [b.name, b.value])}
            />
          }
          className="rise"
        >
          <Distribution data={loop.buckets} />
        </ChartCard>
      </div>

      {/* ---- what changed --------------------------------------------- */}
      <SectionHeader title="What changed">
        {edits.edits.toLocaleString()} edits across {edits.files.toLocaleString()}{" "}
        files
        {edits.edits > 0
          ? ` · ${pct(edits.undos, edits.edits + edits.undos).toFixed(1)}% rolled back`
          : ""}
      </SectionHeader>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="Files by type"
          subtitle="Edits, with rollbacks alongside"
          table={
            <DataTable
              columns={["Extension", "Edits", "Undone"]}
              rows={edits.byExtension.map((e) => [e.name, e.value, e.secondary ?? 0])}
            />
          }
          className="rise"
        >
          <BarList
            data={edits.byExtension}
            format={(v) => v.toLocaleString()}
            secondaryFormat={(v) => (v > 0 ? `${v} undone` : "")}
          />
        </ChartCard>

        <ChartCard
          title="Most-rewritten files"
          subtitle="By filename, across every workspace"
          table={
            <DataTable
              columns={["File", "Edits", "Undone"]}
              rows={edits.hottest.map((e) => [e.name, e.value, e.secondary ?? 0])}
            />
          }
          className="rise"
        >
          <BarList
            data={edits.hottest}
            format={(v) => v.toLocaleString()}
            secondaryFormat={(v) => (v > 0 ? `${v} undone` : "")}
            emphasiseFirst
          />
        </ChartCard>
      </div>

      {/* ---- shell ----------------------------------------------------- */}
      <SectionHeader title="Shell">
        {terminal.runs.toLocaleString()} commands · {formatDuration(terminal.totalMs)}{" "}
        of execution ·{" "}
        {terminal.runs > 0
          ? `${pct(terminal.autoApproved, terminal.runs).toFixed(0)}% auto-approved`
          : "none recorded"}
      </SectionHeader>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="Commands by tool"
          subtitle="Runs, with non-zero exits alongside"
          table={
            <DataTable
              columns={["Command", "Runs", "Failed"]}
              rows={terminal.verbs.map((v) => [v.name, v.value, v.secondary ?? 0])}
            />
          }
          className="rise"
        >
          <BarList
            data={terminal.verbs}
            format={(v) => v.toLocaleString()}
            secondaryFormat={(v) => (v > 0 ? `${v} failed` : "")}
            emphasiseFirst
          />
        </ChartCard>

        <ChartCard
          title="Time spent in the shell"
          subtitle="Total execution time by command"
          table={
            <DataTable
              columns={["Command", "Seconds", "Runs"]}
              rows={terminal.slowestVerbs.map((v) => [
                v.name,
                v.value.toLocaleString(),
                v.secondary ?? 0,
              ])}
            />
          }
          className="rise"
        >
          <BarList
            data={terminal.slowestVerbs}
            format={(v) => formatDuration(v * 1000)}
            secondaryFormat={(v) => `${v} runs`}
            emphasiseFirst
          />
        </ChartCard>
      </div>

      {/* ---- reliability ----------------------------------------------- */}
      <SectionHeader title="Reliability">
        {totalTurns > 0
          ? `${pct(failedTurns, totalTurns).toFixed(1)}% of ${totalTurns.toLocaleString()} turns ended early`
          : "no turns in range"}
      </SectionHeader>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="Interrupted turns"
          subtitle="Turns that did not finish cleanly"
          table={
            <DataTable
              columns={["Outcome", "Turns"]}
              rows={a.failures.map((f) => [f.name, f.value])}
            />
          }
          className="rise"
        >
          {a.failures.length > 0 ? (
            <BarList data={a.failures} format={(v) => v.toLocaleString()} />
          ) : (
            <p className="text-muted-foreground py-12 text-center text-sm">
              Every turn in this range completed.
            </p>
          )}
        </ChartCard>

        <ChartCard
          title="What filled the prompt"
          subtitle="Mean share of the prompt, where the editor recorded it"
          table={
            <DataTable
              columns={["Slice", "Share"]}
              rows={a.promptSlices.map((s) => [s.name, `${s.value.toFixed(1)}%`])}
            />
          }
          className="rise"
        >
          {a.promptSlices.length > 0 ? (
            <BarList
              data={a.promptSlices}
              format={(v) => `${v.toFixed(0)}%`}
              emphasiseFirst
            />
          ) : (
            <p className="text-muted-foreground py-12 text-center text-sm">
              No prompt breakdown recorded in this range.
            </p>
          )}
        </ChartCard>
      </div>

      {/* ---- overheads --------------------------------------------------- */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Panel
          title="Context compaction"
          hint="Summarising the conversation to stay under the context limit. Its tokens are already inside your cost totals."
        >
          <Figure value={String(compaction.count)} unit="compactions" />
          <Rows
            rows={[
              ["tokens", formatTokens(compaction.tokens)],
              ["wall clock", formatDuration(compaction.ms)],
              ["sessions affected", String(compaction.sessions)],
            ]}
          />
        </Panel>

        <Panel
          title="Subagents"
          hint="Nested agent runs, billed separately by the editor."
        >
          {a.subagents.length > 0 ? (
            <>
              <Figure
                value={String(a.subagents.reduce((s, x) => s + x.value, 0))}
                unit="runs"
              />
              <Rows
                rows={a.subagents.map((s) => [
                  s.name,
                  // `credits` is the editor's own figure for the nested run, so
                  // it is shown as recorded rather than re-priced here.
                  `${s.value} · ${formatCredits(s.secondary ?? 0)} cr`,
                ])}
              />
            </>
          ) : (
            <p className="text-muted-foreground text-sm">None in this range.</p>
          )}
        </Panel>

        <Panel
          title="Plan completion"
          hint="Todo items the agent opened versus closed out."
        >
          <Figure value={`${todos.completionPct.toFixed(0)}%`} unit="completed" />
          <Rows
            rows={[
              ["completed", todos.completed.toLocaleString()],
              ["in progress", todos.inProgress.toLocaleString()],
              ["not started", todos.notStarted.toLocaleString()],
            ]}
          />
        </Panel>

        <Panel
          title="Model effort"
          hint="The editor records every reasoning block's token count as zero, so this is measured from the text itself and is an estimate."
        >
          <Figure
            value={`~${formatTokens(Math.round(a.thinkingChars / 4))}`}
            unit="reasoning tokens"
          />
          <Rows
            rows={[
              ["characters", a.thinkingChars.toLocaleString()],
              ["tool-arg retries", loop.retries.toLocaleString()],
            ]}
          />
        </Panel>
      </div>

      {/* ---- rhythm ------------------------------------------------------ */}
      <SectionHeader title="Rhythm">
        {a.systemInitiated > 0
          ? `${a.systemInitiated} turns the editor started on its own`
          : "when the turns happened"}
      </SectionHeader>

      <ChartCard
        title="When you work"
        subtitle="Turns by weekday and hour, local time"
        className="rise"
      >
        <Heatmap data={a.heatmap} peak={a.heatmapPeak} />
      </ChartCard>

      {a.versions.length > 1 ? (
        <ChartCard
          title="Copilot Chat versions"
          subtitle="Sessions seen per extension version"
          table={
            <DataTable
              columns={["Version", "Sessions"]}
              rows={a.versions.map((v) => [v.name, v.value])}
            />
          }
          className="rise"
        >
          <BarList data={a.versions} format={(v) => v.toLocaleString()} />
        </ChartCard>
      ) : null}
    </div>
  );
}

function Panel({
  title,
  hint,
  children,
}: {
  title: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <section className="panel panel-hover rise p-5">
      <h2 className="text-muted-foreground text-[11px] font-medium tracking-[0.14em] uppercase">
        {title}
      </h2>
      <div className="mt-3">{children}</div>
      <p className="text-muted-foreground/70 mt-4 text-[11px] leading-relaxed">{hint}</p>
    </section>
  );
}

function Figure({ value, unit }: { value: string; unit: string }) {
  return (
    <p className="flex items-baseline gap-1.5">
      <span className="stat-value text-2xl font-semibold">{value}</span>
      <span className="text-muted-foreground text-xs">{unit}</span>
    </p>
  );
}

function Rows({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="mt-3 space-y-1.5 text-xs">
      {rows.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-2">
          <dt className="text-muted-foreground truncate">{k}</dt>
          <dd className="stat-value shrink-0">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
