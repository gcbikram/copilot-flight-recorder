"use client";

import { Coins } from "lucide-react";
import pricing from "@/config/model-pricing.json";
import type { CatalogModel } from "@/lib/readers/model-catalog";
import { formatTokens, modelDisplayName, parseModelId } from "@/lib/pricing/engine";
import { PageHeader, SectionHeader } from "@/components/page-header";
import { LocalTime } from "@/components/time";
import { DataGate } from "@/webview/data-gate";
import { useRpc } from "@/webview/use-rpc";
import type { SessionSummary } from "@/lib/types";
import { cn } from "@/lib/utils";

type Tier = {
  tier: string;
  maxInput?: number;
  input: number;
  cached: number;
  cacheWrite: number;
  output: number;
};
type Entry = { match: string; vendor: string; display: string; tiers: Tier[] };

export function ModelsRoute() {
  const list = useRpc("sessions.list", undefined);
  return (
    <DataGate state={list}>
      {({ sessions }) => <ModelsBody rows={sessions} />}
    </DataGate>
  );
}

function ModelsBody({ rows }: { rows: SessionSummary[] }) {
  // Observed limits come from the editor's own model metadata in the session
  // files, so no Copilot API token is needed for the common case.
  const observed = new Map<
    string,
    { id: string; uses: number; isByok: boolean; maxPrompt?: number; maxOutput?: number }
  >();
  for (const r of rows) {
    for (const m of r.models) {
      const prev = observed.get(m.id);
      if (prev) {
        prev.uses += r.totals.turnCount;
        prev.maxPrompt ??= m.maxPromptTokens;
        prev.maxOutput ??= m.maxOutputTokens;
      } else {
        observed.set(m.id, {
          id: m.id,
          uses: r.totals.turnCount,
          isByok: m.isByok,
          maxPrompt: m.maxPromptTokens,
          maxOutput: m.maxOutputTokens,
        });
      }
    }
  }
  const seen = [...observed.values()].sort((a, b) => b.uses - a.uses);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={
          <>
            <Coins className="size-3" /> effective {pricing.effectiveFrom}
          </>
        }
        title="Models & rates"
      >
        Rates are per 1M tokens. 1 AI credit = {pricing.creditUsd.toFixed(2)} USD.
      </PageHeader>

      <section className="space-y-3">
        <SectionHeader title="Seen on this machine">
          {seen.length} model{seen.length === 1 ? "" : "s"} observed
        </SectionHeader>
        <div className="panel overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="bg-surface-2/60 text-muted-foreground border-border border-b text-xs tracking-wider uppercase">
              <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:text-left [&>th]:font-medium">
                <th>Model</th>
                <th>Raw id</th>
                <th>Billing</th>
                <th className="text-right!">Prompt limit</th>
                <th className="text-right!">Output limit</th>
                <th className="text-right!">Turns</th>
              </tr>
            </thead>
            <tbody>
              {seen.map((m) => (
                <tr key={m.id} className="border-border/50 border-b last:border-0">
                  <td className="px-4 py-3">{modelDisplayName(m.id)}</td>
                  <td className="text-muted-foreground px-4 py-3 font-mono text-[11px]">
                    {m.id}
                  </td>
                  <td className="px-4 py-3">
                    {m.isByok ? (
                      <span className="text-series-2 text-xs">your own key</span>
                    ) : (
                      <span className="text-muted-foreground text-xs">Copilot credits</span>
                    )}
                  </td>
                  <td className="stat-value px-4 py-3 text-right">
                    {m.maxPrompt ? formatTokens(m.maxPrompt) : "—"}
                  </td>
                  <td className="stat-value px-4 py-3 text-right">
                    {m.maxOutput ? formatTokens(m.maxOutput) : "—"}
                  </td>
                  <td className="stat-value px-4 py-3 text-right">{m.uses}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-muted-foreground/70 text-xs">
          Limits are read from the editor&apos;s own model metadata stored in each
          session. A dash means that session never recorded one.
        </p>
      </section>

      <CatalogSection />

      <section className="space-y-3">
        <SectionHeader title="Rate table">
          per 1M tokens · maintained by hand in this repo
        </SectionHeader>
        <div className="panel overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="bg-surface-2/60 text-muted-foreground border-border border-b text-xs tracking-wider uppercase">
              <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:text-left [&>th]:font-medium">
                <th>Model</th>
                <th>Vendor</th>
                <th>Tier</th>
                <th className="text-right!">Input</th>
                <th className="text-right!">Cached</th>
                <th className="text-right!">Cache write</th>
                <th className="text-right!">Output</th>
              </tr>
            </thead>
            <tbody>
              {(pricing.models as Entry[]).map((m) =>
                m.tiers.map((t, i) => (
                  <tr key={`${m.match}-${t.tier}`} className="border-border/50 border-b last:border-0">
                    <td className="px-4 py-3">{i === 0 ? m.display : ""}</td>
                    <td className="text-muted-foreground px-4 py-3 text-xs">
                      {i === 0 ? m.vendor : ""}
                    </td>
                    <td className="text-muted-foreground px-4 py-3 font-mono text-[11px]">
                      {t.maxInput ? `≤ ${formatTokens(t.maxInput)}` : t.tier}
                    </td>
                    <td className="stat-value px-4 py-3 text-right">${t.input.toFixed(2)}</td>
                    <td className="stat-value px-4 py-3 text-right">${t.cached.toFixed(3)}</td>
                    <td className="stat-value text-muted-foreground px-4 py-3 text-right">
                      {t.cacheWrite ? `$${t.cacheWrite.toFixed(2)}` : "—"}
                    </td>
                    <td className="stat-value px-4 py-3 text-right">${t.output.toFixed(2)}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

/**
 * The catalog Copilot itself fetched, read from `models.json` in the debug-log
 * folder. It supersedes the hand-maintained table below it, so the rate the
 * dashboard is actually charging with is shown alongside for comparison — a
 * mismatch means the config has gone stale.
 */
function CatalogSection() {
  const { data: catalog } = useRpc("models.catalog", undefined);
  // Absent while the read is in flight, and the section is supplementary — the
  // rate table above it stands on its own, so nothing is held back for it.
  if (!catalog) return null;
  if (catalog.models.length === 0) {
    return (
      <section className="space-y-3">
        <SectionHeader title="Copilot model catalog">not found locally</SectionHeader>
        <p className="panel text-muted-foreground p-5 text-sm">
          No <span className="font-mono text-xs">models.json</span> was found in
          workspace storage. The extension writes one alongside its debug logs; open
          a chat session in VS Code and it should appear.
        </p>
      </section>
    );
  }

  return (
    <section className="space-y-3">
      <SectionHeader title="Copilot model catalog">
        {catalog.models.length} models · captured{" "}
        {catalog.capturedAt ? <LocalTime iso={catalog.capturedAt} /> : "unknown"}
      </SectionHeader>
      <div className="panel overflow-x-auto">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="bg-surface-2/60 text-muted-foreground border-border border-b text-xs tracking-wider uppercase">
            <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:text-left [&>th]:font-medium">
              <th>Model</th>
              <th>Vendor</th>
              <th className="text-right!">Input</th>
              <th className="text-right!">Cached</th>
              <th className="text-right!">Output</th>
              <th className="text-right!">Context</th>
              <th className="text-right!">Max out</th>
              <th>Plans</th>
            </tr>
          </thead>
          <tbody>
            {catalog.models.map((m) => (
              <CatalogRow key={m.id} model={m} />
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-muted-foreground/70 text-xs">
        Rates are per 1M tokens, converted from the hundredths-of-a-dollar the file
        stores. A rate highlighted in amber differs from the configured rate this
        dashboard prices with — the value in brackets.
      </p>
    </section>
  );
}

type ConfigEntry = { match: string; tiers: { input: number; output: number }[] };

/** The configured rate this dashboard actually bills with, for the same family. */
function configuredRate(id: string): { input: number; output: number } | null {
  const { family } = parseModelId(id);
  let best: ConfigEntry | undefined;
  for (const m of pricing.models as ConfigEntry[]) {
    if (family === m.match || family.startsWith(m.match)) {
      if (!best || m.match.length > best.match.length) best = m;
    }
  }
  const tier = best?.tiers[0];
  return tier ? { input: tier.input, output: tier.output } : null;
}

function CatalogRow({ model }: { model: CatalogModel }) {
  const tier = model.tiers[0];
  const configured = configuredRate(model.id);
  // A tenth of a cent of float noise is not drift worth flagging.
  const drifted = (a: number, b?: number) =>
    b !== undefined && Math.abs(a - b) > 0.001;

  return (
    <tr className="border-border/50 border-b last:border-0">
      <td className="px-4 py-3">
        <span>{model.name}</span>
        {model.preview ? (
          <span className="border-series-2/40 text-series-2 ml-1.5 rounded border px-1 py-px font-mono text-[9px] uppercase">
            preview
          </span>
        ) : null}
        <p className="text-muted-foreground/70 font-mono text-[10px]">{model.id}</p>
      </td>
      <td className="text-muted-foreground px-4 py-3 text-xs">{model.vendor}</td>
      <Rate value={tier?.input} other={configured?.input} drifted={drifted} />
      <Rate value={tier?.cacheRead} />
      <Rate value={tier?.output} other={configured?.output} drifted={drifted} />
      <td className="stat-value px-4 py-3 text-right">
        {model.maxContextWindowTokens ? formatTokens(model.maxContextWindowTokens) : "—"}
      </td>
      <td className="stat-value px-4 py-3 text-right">
        {model.maxOutputTokens ? formatTokens(model.maxOutputTokens) : "—"}
      </td>
      <td className="text-muted-foreground/70 px-4 py-3 text-[10px]">
        {model.restrictedTo.length > 0 ? model.restrictedTo.join(", ") : "all"}
      </td>
    </tr>
  );
}

function Rate({
  value,
  other,
  drifted,
}: {
  value?: number;
  other?: number;
  drifted?: (a: number, b?: number) => boolean;
}) {
  if (value === undefined) return <td className="px-4 py-3 text-right">—</td>;
  const off = drifted?.(value, other) ?? false;
  return (
    <td
      className={cn(
        "stat-value px-4 py-3 text-right",
        off && "text-status-warning",
      )}
    >
      ${value.toFixed(2)}
      {off ? (
        <span className="text-muted-foreground/70 ml-1 text-[10px]">
          (${other?.toFixed(2)})
        </span>
      ) : null}
    </td>
  );
}
