"use client";

import { useMemo, useState } from "react";
import { Coins, Cpu, MessageSquare, Repeat, Sparkles, Wrench } from "lucide-react";
import type { SessionSummary } from "@/lib/types";
import { buildAnalytics, sparkSeries } from "@/lib/analytics";
import { formatCredits, formatTokens, formatUsd } from "@/lib/pricing/engine";
import { KpiRow, type Kpi } from "@/components/kpi-row";
import { SessionTable } from "@/components/session-table";
import { ChartCard, DataTable } from "@/components/charts/chart-card";
import { ActivityArea } from "@/components/charts/area-chart";
import { BarList } from "@/components/charts/bar-list";
import { TokenStack, TOKEN_SERIES } from "@/components/charts/token-stack";
import { cn } from "@/lib/utils";

const DAY_MS = 86_400_000;

const RANGES = [
  { label: "30d", days: 30 },
  { label: "90d", days: 90 },
  { label: "1y", days: 365 },
  { label: "All", days: 0 },
];

const METRICS = [
  { key: "tokens", label: "Tokens" },
  { key: "usd", label: "Cost" },
  { key: "turns", label: "Turns" },
] as const;

type Window = {
  usd: number;
  tokens: number;
  sessions: number;
  turns: number;
  tools: number;
};

/** Percent change, or undefined when there is no baseline to divide by. */
function delta(current: number, prior?: number): number | undefined {
  if (prior === undefined || prior <= 0) return undefined;
  return ((current - prior) / prior) * 100;
}

export function Dashboard({ rows, now }: { rows: SessionSummary[]; now: number }) {
  const [days, setDays] = useState(0);
  const [metric, setMetric] = useState<(typeof METRICS)[number]["key"]>("tokens");

  // Every chart reads one analytics object, so the range control scopes them all.
  const a = useMemo(() => buildAnalytics(rows, days, now), [rows, days, now]);
  const scopedRows = useMemo(() => {
    if (days === 0) return rows;
    const cutoff = now - days * DAY_MS;
    return rows.filter((r) => new Date(r.updatedAt).getTime() >= cutoff);
  }, [rows, days, now]);

  const totals = useMemo(() => {
    let usd = 0;
    let byok = 0;
    let turns = 0;
    let tools = 0;
    let live = 0;
    for (const r of scopedRows) {
      usd += r.totals.billableUsd;
      byok += r.totals.byokUsd;
      turns += r.totals.turnCount;
      tools += r.totals.toolCallCount;
      if (r.status === "live") live++;
    }
    const tokens = a.tokenMix.input + a.tokenMix.cached + a.tokenMix.output;
    return { usd, byok, turns, tools, live, tokens };
  }, [scopedRows, a]);

  // The window immediately before the selected one, same length. "All time" has
  // nothing behind it, so the deltas are simply omitted there rather than
  // compared against a partial period.
  const prior = useMemo<Window | null>(() => {
    if (days === 0) return null;
    const end = now - days * DAY_MS;
    const start = end - days * DAY_MS;
    const w: Window = { usd: 0, tokens: 0, sessions: 0, turns: 0, tools: 0 };
    for (const r of rows) {
      const t = new Date(r.updatedAt).getTime();
      if (t < start || t >= end) continue;
      w.usd += r.totals.billableUsd;
      w.turns += r.totals.turnCount;
      w.tools += r.totals.toolCallCount;
      w.sessions += 1;
      // Estimates are excluded here exactly as they are from the token mix, so
      // both sides of the comparison count the same thing.
      const u = r.totals.usage;
      if (u.source !== "estimated") w.tokens += u.input + u.cachedInput + u.output;
    }
    return w;
  }, [rows, days, now]);

  const kpis: Kpi[] = [
    {
      label: "AI credits",
      value: totals.usd / 0.01,
      format: (v) => formatCredits(v),
      sub: `${formatUsd(totals.usd)}${totals.byok > 0 ? ` · ${formatUsd(totals.byok)} own keys` : ""}`,
      spark: sparkSeries(a.activity, "usd"),
      icon: Coins,
      delta: delta(totals.usd, prior?.usd),
      hero: true,
    },
    {
      label: "Tokens logged",
      value: totals.tokens,
      format: (v) => formatTokens(Math.round(v)),
      sub: a.peakDay ? `peak ${formatTokens(a.peakDay.tokens)} in a day` : undefined,
      spark: sparkSeries(a.activity, "tokens"),
      icon: Cpu,
      delta: delta(totals.tokens, prior?.tokens),
    },
    {
      label: "Sessions",
      value: scopedRows.length,
      format: (v) => String(Math.round(v)),
      sub: `${totals.live} live now`,
      icon: MessageSquare,
      delta: delta(scopedRows.length, prior?.sessions),
    },
    {
      label: "Turns",
      value: totals.turns,
      format: (v) => Math.round(v).toLocaleString(),
      sub: a.rangeLabel,
      spark: sparkSeries(a.activity, "turns"),
      icon: Repeat,
      delta: delta(totals.turns, prior?.turns),
    },
    {
      label: "Tool calls",
      value: totals.tools,
      format: (v) => Math.round(v).toLocaleString(),
      sub: `${(totals.tools / Math.max(totals.turns, 1)).toFixed(1)} per turn`,
      icon: Wrench,
      delta: delta(totals.tools, prior?.tools),
    },
  ];

  return (
    <div className="space-y-4">
      {/* One filter row above everything it scopes. */}
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="border-primary/25 bg-primary/10 text-primary inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium tracking-[0.14em] uppercase">
            <Sparkles className="size-3" /> {a.rangeLabel}
          </p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">
            Copilot usage overview
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Token consumption, credits and agent activity across{" "}
            {scopedRows.length.toLocaleString()} local session
            {scopedRows.length === 1 ? "" : "s"}.
          </p>
        </div>
        <Segmented
          options={RANGES.map((r) => ({ value: String(r.days), label: r.label }))}
          value={String(days)}
          onChange={(v) => setDays(Number(v))}
        />
      </div>

      <KpiRow items={kpis} />

      <ChartCard
        title="Activity"
        subtitle={`${METRICS.find((m) => m.key === metric)?.label} per day, ${a.rangeLabel}`}
        table={
          <DataTable
            columns={["Date", "Tokens", "Cost", "Sessions", "Turns"]}
            rows={a.activity
              .filter((d) => d.tokens || d.turns)
              .map((d) => [
                d.date,
                Math.round(d.tokens).toLocaleString(),
                formatUsd(d.usd),
                d.sessions,
                d.turns,
              ])}
          />
        }
        className="rise"
        action={
          <Segmented
            options={METRICS.map((m) => ({ value: m.key, label: m.label }))}
            value={metric}
            onChange={(v) => setMetric(v as typeof metric)}
          />
        }
      >
        <ActivityArea data={a.activity} metric={metric} />
      </ChartCard>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="Token mix"
          subtitle="Where the spend comes from"
          legend={TOKEN_SERIES.map((s) => ({ label: s.label, color: s.color }))}
          table={
            <DataTable
              columns={["Type", "Tokens"]}
              rows={TOKEN_SERIES.map((s) => [s.label, a.tokenMix[s.key].toLocaleString()])}
            />
          }
          className="rise"
        >
          <TokenStack mix={a.tokenMix} />
        </ChartCard>

        <ChartCard
          title="Workspaces by cost"
          subtitle="Top 8 by Copilot spend"
          table={
            <DataTable
              columns={["Workspace", "Cost", "Tokens"]}
              rows={a.topWorkspaces.map((w) => [
                w.name,
                formatUsd(w.value),
                Math.round(w.secondary ?? 0).toLocaleString(),
              ])}
            />
          }
          className="rise"
        >
          <BarList
            data={a.topWorkspaces}
            format={(v) => formatUsd(v)}
            secondaryFormat={(v) => formatTokens(v)}
            emphasiseFirst
          />
        </ChartCard>

        <ChartCard
          title="Tool usage"
          subtitle="Calls by category"
          table={
            <DataTable
              columns={["Category", "Calls"]}
              rows={a.toolCategories.map((t) => [t.name, t.value.toLocaleString()])}
            />
          }
          className="rise"
        >
          <BarList data={a.toolCategories} format={(v) => v.toLocaleString()} />
        </ChartCard>

        <ChartCard
          title="Models"
          subtitle="Turns, with Copilot spend"
          table={
            <DataTable
              columns={["Model", "Turns", "Cost"]}
              rows={a.models.map((m) => [m.name, m.value, formatUsd(m.secondary ?? 0)])}
            />
          }
          className="rise"
        >
          <BarList
            data={a.models}
            format={(v) => v.toLocaleString()}
            secondaryFormat={(v) => (v > 0 ? formatUsd(v) : "byok")}
          />
        </ChartCard>
      </div>

      <SessionTable rows={scopedRows} total={rows.length} />
    </div>
  );
}

export function Segmented({
  options,
  value,
  onChange,
}: {
  options: { value: string; label: string }[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div
      className="border-border bg-surface-2/60 inline-flex rounded-md border p-0.5"
      role="group"
    >
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={cn(
            "rounded px-2.5 py-1 font-mono text-xs transition-colors",
            value === o.value
              ? "bg-primary/15 text-primary"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
