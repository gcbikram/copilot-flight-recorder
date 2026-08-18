"use client";

import { Link } from "@/webview/router";
import {
  ArrowLeft,
  Cpu,
  FolderGit2,
  MessageSquare,
  Terminal,
  Timer,
} from "lucide-react";
import type { Session } from "@/lib/types";
import { DebugLogPanel } from "@/components/debug/debug-log-panel";
import { DataGate } from "@/webview/data-gate";
import { useRpc } from "@/webview/use-rpc";
import { RadialGauge } from "@/components/charts/radial-gauge";
import { MessageTimeline } from "@/components/message-timeline";
import { TokenBar } from "@/components/token-bar";
import { LocalTime } from "@/components/time";
import { CATEGORY_ORDER } from "@/lib/tools/taxonomy";
import {
  formatCredits,
  formatTokens,
  formatUsd,
  modelDisplayName,
  modelVendor,
} from "@/lib/pricing/engine";
import { cn } from "@/lib/utils";

const STATUS_STYLES: Record<string, string> = {
  live: "border-success/25 bg-success/15 text-success",
  idle: "border-warning/25 bg-warning/15 text-warning",
  ended: "border-border bg-muted text-muted-foreground",
};

export function SessionDetailRoute({ id }: { id: string }) {
  const state = useRpc("sessions.get", { id });
  return (
    <DataGate
      state={state}
      emptyMessage="That session is no longer on disk. It may have been in a workspace that was removed."
    >
      {(session) => <SessionDetail session={session} />}
    </DataGate>
  );
}

function SessionDetail({ session }: { session: Session }) {
  const t = session.totals;
  const tokens = t.usage.input + t.usage.cachedInput + t.usage.output;
  const durationMs =
    new Date(session.updatedAt).getTime() - new Date(session.startedAt).getTime();

  return (
    <div className="space-y-5">
      <Link
        href="/"
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-sm transition-colors"
      >
        <ArrowLeft className="size-4" /> All sessions
      </Link>

      <header className="panel rise p-6">
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] capitalize",
                  STATUS_STYLES[session.status],
                )}
              >
                {session.status === "live" ? (
                  <span className="bg-success live-dot size-1.5 rounded-full" aria-hidden />
                ) : null}
                {session.status}
              </span>
              <span className="text-muted-foreground font-mono text-xs">{session.id}</span>
            </div>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight">{session.title}</h1>
            <div className="text-muted-foreground mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-xs">
              <span className="inline-flex items-center gap-1.5">
                <FolderGit2 className="size-3.5" />
                {session.workspaceName ?? "no workspace"}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Terminal className="size-3.5" /> {session.surface}
              </span>
              {session.models[0] ? (
                <span className="inline-flex items-center gap-1.5">
                  <Cpu className="size-3.5" /> {modelDisplayName(session.models[0].id)}
                </span>
              ) : null}
              <span className="inline-flex items-center gap-1.5">
                <Timer className="size-3.5" /> {fmtDuration(durationMs)} ·{" "}
                <LocalTime iso={session.startedAt} />
              </span>
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Metric
              label="Credits"
              value={t.billableUsd > 0 ? formatCredits(t.billableUsd / 0.01) : "—"}
              tone="primary"
            />
            <Metric label="Tokens" value={tokens ? formatTokens(tokens) : "—"} />
            <Metric label="Turns" value={String(t.turnCount)} />
            <Metric label="Tool calls" value={String(t.toolCallCount)} tone="accent" />
          </dl>
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-3">
          <TokenMeter label="Input" value={t.usage.input} total={tokens} color="var(--series-1)" />
          <TokenMeter
            label="Cached (discounted)"
            value={t.usage.cachedInput}
            total={tokens}
            color="var(--series-2)"
          />
          <TokenMeter label="Output" value={t.usage.output} total={tokens} color="var(--series-3)" />
        </div>

        {t.usage.source === "estimated" ? (
          <p className="text-status-warning mt-4 text-xs">
            No token counts were recorded for this session. Figures are estimated and
            excluded from billing totals.
          </p>
        ) : null}
      </header>

      <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
        {/* Left rail — what was loaded and what it cost. */}
        <aside className="space-y-4">
          <Panel title="Models">
            <ul className="space-y-2.5">
              {session.models.map((m) => (
                <li key={m.id} className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm">{modelDisplayName(m.id)}</span>
                    {m.isByok ? (
                      <span className="border-series-2/40 text-series-2 rounded border px-1 py-px font-mono text-[9px] uppercase">
                        own key
                      </span>
                    ) : null}
                  </div>
                  <p className="text-muted-foreground/70 font-mono text-[10px] break-all">
                    {m.id}
                  </p>
                  <div className="text-muted-foreground stat-value flex gap-3 text-[10px]">
                    <span>{modelVendor(m.id)}</span>
                    {m.maxPromptTokens ? (
                      <span>prompt {formatTokens(m.maxPromptTokens)}</span>
                    ) : null}
                    {m.maxOutputTokens ? (
                      <span>out {formatTokens(m.maxOutputTokens)}</span>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </Panel>

          {session.contextFill ? (
            <Panel title="Context">
              <RadialGauge {...session.contextFill} />
            </Panel>
          ) : null}

          <Panel title="Cost">
            <TokenBar usage={t.usage} />
            <dl className="mt-3 space-y-1.5 text-xs">
              <Row k="credits" v={t.billableUsd > 0 ? formatCredits(t.billableUsd / 0.01) : "—"} />
              <Row k="cost" v={t.billableUsd > 0 ? formatUsd(t.billableUsd) : "—"} />
              {t.byokUsd > 0 ? (
                <Row k="own key" v={formatUsd(t.byokUsd)} tone="text-series-2" />
              ) : null}
              <Row k="last activity" v="" slot={<LocalTime iso={session.updatedAt} />} />
            </dl>
          </Panel>

          {session.toolUsage.length > 0 ? (
            <Panel title={`Tools used · ${session.toolUsage.length}`}>
              <ul className="space-y-1">
                {[...session.toolUsage]
                  .sort(
                    (a, b) =>
                      CATEGORY_ORDER.indexOf(a.category) -
                        CATEGORY_ORDER.indexOf(b.category) || b.count - a.count,
                  )
                  .map((tool) => (
                    <li
                      key={tool.name}
                      className="flex items-center justify-between gap-2 font-mono text-[11px]"
                    >
                      <span className="truncate">{tool.name}</span>
                      <span className="text-muted-foreground stat-value shrink-0">
                        {tool.count}
                      </span>
                    </li>
                  ))}
              </ul>
            </Panel>
          ) : null}

          <Panel title="Source">
            <p className="text-muted-foreground/70 font-mono text-[10px] break-all">
              {session.workspacePath ?? "no folder"}
            </p>
            <p className="text-muted-foreground/70 mt-1.5 font-mono text-[10px] break-all">
              {session.sourceFile}
            </p>
            {session.parseIssues > 0 ? (
              <p className="text-status-warning mt-1.5 font-mono text-[10px]">
                {session.parseIssues} unreadable record
                {session.parseIssues === 1 ? "" : "s"} skipped
              </p>
            ) : null}
          </Panel>
        </aside>

        <section className="min-w-0">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <MessageSquare className="text-muted-foreground size-4" /> Transcript
            <span className="text-muted-foreground font-mono text-xs font-normal">
              {session.messages.length} turn{session.messages.length === 1 ? "" : "s"}
            </span>
          </h2>
          {session.messages.length === 0 ? (
            <p className="panel text-muted-foreground p-8 text-center text-sm">
              This session has no recorded turns.
            </p>
          ) : (
            <MessageTimeline messages={session.messages} sessionId={session.id} />
          )}
        </section>
      </div>

      <DebugLogPanel sessionId={session.id} />
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="panel panel-hover rise p-4">
      <h2 className="text-muted-foreground mb-3 text-[11px] font-medium tracking-[0.14em] uppercase">
        {title}
      </h2>
      {children}
    </div>
  );
}

function Metric({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "primary" | "accent";
}) {
  return (
    <div className="border-border bg-surface-2/60 rounded-lg border px-4 py-3">
      <dt className="text-muted-foreground text-[11px] tracking-wider uppercase">{label}</dt>
      <dd
        className={cn(
          "stat-value mt-1 text-xl font-semibold",
          tone === "primary" && "text-primary",
          tone === "accent" && "text-accent",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

/** One share of the token total — a labelled meter, not a chart. */
function TokenMeter({
  label,
  value,
  total,
  color,
}: {
  label: string;
  value: number;
  total: number;
  color: string;
}) {
  const pct = total ? Math.round((value / total) * 100) : 0;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="stat-value">
          {formatTokens(value)} <span className="text-muted-foreground">({pct}%)</span>
        </span>
      </div>
      <div className="bg-surface-2 mt-2 h-1.5 overflow-hidden rounded-full">
        <div
          className="h-full rounded-full transition-[width] duration-700"
          style={{
            width: `${pct}%`,
            background: color,
            transitionTimingFunction: "var(--ease-out)",
          }}
        />
      </div>
    </div>
  );
}

function Row({
  k,
  v,
  tone,
  slot,
}: {
  k: string;
  v: string;
  tone?: string;
  slot?: React.ReactNode;
}) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className={cn("stat-value", tone)}>{slot ?? v}</dd>
    </div>
  );
}

function fmtDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  const mins = Math.round(ms / 60_000);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ${mins % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}
