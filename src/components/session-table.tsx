"use client";

import { useMemo, useState } from "react";
import { Link } from "@/webview/router";
import { ArrowUpDown, ChevronRight, Search, X } from "lucide-react";
import type { SessionSummary } from "@/lib/types";
import { TimeAgo } from "@/components/time";
import { formatCredits, formatTokens, modelDisplayName } from "@/lib/pricing/engine";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const ALL = "all";

const STATUS_STYLES: Record<string, string> = {
  live: "border-success/25 bg-success/15 text-success",
  idle: "border-warning/25 bg-warning/15 text-warning",
  ended: "border-border bg-muted text-muted-foreground",
};

type SortKey = "updated" | "credits" | "tokens" | "turns" | "tools";

export function SessionTable({
  rows,
  total,
}: {
  rows: SessionSummary[];
  /** Unscoped session count, so the footer can say "N of M". */
  total?: number;
}) {
  const [q, setQ] = useState("");
  const [workspace, setWorkspace] = useState(ALL);
  const [model, setModel] = useState(ALL);
  const [status, setStatus] = useState(ALL);
  const [sort, setSort] = useState<SortKey>("updated");
  const [desc, setDesc] = useState(true);

  const workspaces = useMemo(
    () => [...new Set(rows.map((r) => r.workspaceName).filter(Boolean))].sort() as string[],
    [rows],
  );
  const models = useMemo(() => {
    const s = new Set<string>();
    for (const r of rows) for (const m of r.models) s.add(modelDisplayName(m.id));
    return [...s].sort();
  }, [rows]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = rows.filter((r) => {
      if (status !== ALL && r.status !== status) return false;
      if (workspace !== ALL && r.workspaceName !== workspace) return false;
      if (model !== ALL && !r.models.some((m) => modelDisplayName(m.id) === model))
        return false;
      if (!needle) return true;
      return (
        r.title.toLowerCase().includes(needle) ||
        (r.workspaceName ?? "").toLowerCase().includes(needle) ||
        r.surface.toLowerCase().includes(needle)
      );
    });

    const val = (r: SessionSummary) => {
      switch (sort) {
        case "credits":
          return r.totals.billableUsd;
        case "tokens":
          return totalTokens(r);
        case "turns":
          return r.totals.turnCount;
        case "tools":
          return r.totals.toolCallCount;
        default:
          return new Date(r.updatedAt).getTime();
      }
    };
    return out.sort((a, b) => (desc ? val(b) - val(a) : val(a) - val(b)));
  }, [rows, q, workspace, model, status, sort, desc]);

  const anyFilter = workspace !== ALL || model !== ALL || status !== ALL || q !== "";

  const toggleSort = (key: SortKey) => {
    if (sort === key) setDesc((d) => !d);
    else {
      setSort(key);
      setDesc(true);
    }
  };

  return (
    <section className="panel overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 p-4">
        <div className="relative min-w-[220px] flex-1">
          <Search className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search sessions, workspaces, surfaces…"
            className="bg-background/60 h-9 pl-9 font-mono text-xs"
          />
        </div>
        <FilterSelect value={workspace} onChange={setWorkspace} label="Workspace" options={workspaces} />
        <FilterSelect value={model} onChange={setModel} label="Model" options={models} />
        <FilterSelect
          value={status}
          onChange={setStatus}
          label="Status"
          allLabel="All statuses"
          options={["live", "idle", "ended"]}
        />
        {anyFilter ? (
          <button
            onClick={() => {
              setQ("");
              setWorkspace(ALL);
              setModel(ALL);
              setStatus(ALL);
            }}
            className="text-muted-foreground hover:text-foreground hover:bg-secondary inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-xs transition-colors"
          >
            <X className="size-3.5" /> Clear
          </button>
        ) : null}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] text-sm">
          <thead className="border-border bg-surface-2/60 text-muted-foreground border-y text-xs tracking-wider uppercase">
            <tr>
              <th className="px-4 py-3 text-left font-medium">Session</th>
              <th className="px-4 py-3 text-left font-medium">Models</th>
              <th className="px-4 py-3 text-left font-medium">Status</th>
              <SortHead label="Tokens" k="tokens" sort={sort} desc={desc} onToggle={toggleSort} />
              <SortHead label="Credits" k="credits" sort={sort} desc={desc} onToggle={toggleSort} />
              <SortHead label="Turns" k="turns" sort={sort} desc={desc} onToggle={toggleSort} />
              <SortHead label="Tools" k="tools" sort={sort} desc={desc} onToggle={toggleSort} />
              <SortHead label="Activity" k="updated" sort={sort} desc={desc} onToggle={toggleSort} />
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => (
              <tr key={r.id} className="group border-border/50 border-b last:border-0">
                <td className="max-w-[360px] px-4 py-3">
                  <Link href={`/sessions/${r.id}`} className="block">
                    <span
                      className="group-hover:text-primary block truncate font-medium transition-colors"
                      title={r.title}
                    >
                      {r.title}
                    </span>
                    <span className="text-muted-foreground mt-0.5 block truncate font-mono text-xs">
                      {r.workspaceName ?? "no workspace"} · {r.surface}
                    </span>
                  </Link>
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {r.models.slice(0, 2).map((m) => (
                      <span
                        key={m.id}
                        className={cn(
                          "font-mono text-xs",
                          m.isByok ? "text-series-2" : "text-accent",
                        )}
                        title={m.isByok ? `${m.id} — your own key, not Copilot-billed` : m.id}
                      >
                        {modelDisplayName(m.id)}
                      </span>
                    ))}
                    {r.models.length > 2 ? (
                      <span className="text-muted-foreground text-[11px]">
                        +{r.models.length - 2}
                      </span>
                    ) : null}
                    {r.models.length === 0 ? (
                      <span className="text-muted-foreground/50 text-xs">—</span>
                    ) : null}
                  </div>
                </td>
                <td className="px-4 py-3">
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] capitalize",
                      STATUS_STYLES[r.status],
                    )}
                  >
                    {r.status === "live" ? (
                      <span className="bg-success live-dot size-1.5 rounded-full" aria-hidden />
                    ) : null}
                    {r.status}
                  </span>
                </td>
                <td className="stat-value px-4 py-3 text-right">
                  {totalTokens(r) ? formatTokens(totalTokens(r)) : "—"}
                  {r.totals.usage.cachedInput > 0 ? (
                    <span className="text-muted-foreground mt-0.5 block text-[11px]">
                      {formatTokens(r.totals.usage.cachedInput)} cached
                    </span>
                  ) : null}
                </td>
                <td className="stat-value text-primary px-4 py-3 text-right">
                  {r.totals.billableUsd > 0 ? (
                    formatCredits(r.totals.billableUsd / 0.01)
                  ) : r.totals.byokUsd > 0 ? (
                    <span className="text-series-2" title="Bring-your-own-key: not Copilot-billed">
                      byok
                    </span>
                  ) : (
                    <span className="text-muted-foreground/50">—</span>
                  )}
                </td>
                <td className="stat-value px-4 py-3 text-right">{r.totals.turnCount}</td>
                <td className="stat-value text-muted-foreground px-4 py-3 text-right">
                  {r.totals.toolCallCount}
                </td>
                <td className="stat-value text-muted-foreground px-4 py-3 text-right">
                  <TimeAgo iso={r.updatedAt} />
                </td>
                <td className="pr-3">
                  <Link href={`/sessions/${r.id}`} aria-label={`Open ${r.title}`}>
                    <ChevronRight className="text-muted-foreground group-hover:text-primary size-4 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </td>
              </tr>
            ))}
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={9} className="text-muted-foreground px-4 py-16 text-center text-sm">
                  No sessions match those filters.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="text-muted-foreground flex items-center justify-between px-4 py-3 font-mono text-xs">
        <span>
          {filtered.length} of {total ?? rows.length} sessions
        </span>
        <span className="hidden sm:inline">
          sort: {sort} {desc ? "↓" : "↑"}
        </span>
      </div>
    </section>
  );
}

function SortHead({
  label,
  k,
  sort,
  desc,
  onToggle,
}: {
  label: string;
  k: SortKey;
  sort: SortKey;
  desc: boolean;
  onToggle: (k: SortKey) => void;
}) {
  const active = sort === k;
  return (
    <th
      className="px-4 py-3 text-right font-medium"
      aria-sort={active ? (desc ? "descending" : "ascending") : undefined}
    >
      <button
        onClick={() => onToggle(k)}
        className={cn(
          "hover:text-foreground inline-flex items-center gap-1 transition-colors",
          active && "text-foreground",
        )}
      >
        {label}
        <ArrowUpDown className={cn("size-3", active && "text-primary")} />
      </button>
    </th>
  );
}

function totalTokens(r: SessionSummary): number {
  const u = r.totals.usage;
  return u.input + u.output + u.cachedInput;
}

function FilterSelect({
  value,
  onChange,
  label,
  options,
  allLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  options: string[];
  /** Overrides the naive plural for labels that do not just take an "s". */
  allLabel?: string;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      className="border-input bg-background/60 text-muted-foreground hover:text-foreground focus-visible:border-ring h-9 max-w-[170px] rounded-lg border px-2.5 font-mono text-xs outline-none"
    >
      <option value={ALL}>{allLabel ?? `All ${label.toLowerCase()}s`}</option>
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  );
}
