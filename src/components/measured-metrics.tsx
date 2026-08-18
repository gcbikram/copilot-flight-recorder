import { Gauge } from "lucide-react";
import { mean, type OtelMetrics } from "@/lib/readers/otel-metrics";
import { formatTokens, modelDisplayName } from "@/lib/pricing/engine";
import { SectionHeader } from "@/components/page-header";
import { formatDuration } from "@/lib/utils";
import { cn } from "@/lib/utils";

/**
 * Figures the editor measured, rather than ones reconstructed from the session
 * files.
 *
 * Worth keeping visually distinct from the rest of the dashboard: this is the
 * only place tool *failures* are recorded at all, and the only place token
 * counts are guaranteed rather than sometimes estimated. It is also cumulative
 * from whenever OTel was switched on, so it does not line up with the ranges
 * the other charts are scoped by — which is exactly why it is not merged into
 * them.
 */
export function MeasuredMetrics({
  metrics,
  since,
}: {
  metrics: OtelMetrics;
  since?: string;
}) {
  const totalToolCalls = metrics.tools.reduce((n, t) => n + t.calls, 0);
  const totalFailures = metrics.tools.reduce((n, t) => n + t.failures, 0);

  return (
    <section className="space-y-3">
      <SectionHeader title="Measured by Copilot">
        cumulative since OTel was enabled
        {since ? ` · ${since}` : ""} · not scoped by the range above
      </SectionHeader>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="panel panel-hover rise p-5">
          <h3 className="mb-3 flex items-center gap-1.5 text-sm font-semibold">
            <Gauge className="text-muted-foreground size-4" /> Tool reliability
          </h3>
          {metrics.tools.length === 0 ? (
            <Empty>No tool calls measured yet.</Empty>
          ) : (
            <>
              <p className="text-muted-foreground mb-3 text-xs">
                {totalToolCalls.toLocaleString()} calls ·{" "}
                <span
                  className={cn(totalFailures > 0 && "text-status-warning")}
                >
                  {totalFailures.toLocaleString()} failed
                </span>
              </p>
              <Table
                head={["Tool", "Calls", "Failed", "Mean"]}
                rows={metrics.tools.slice(0, 12).map((t) => [
                  t.name,
                  t.calls.toLocaleString(),
                  t.failures > 0 ? (
                    <span key="f" className="text-status-warning">
                      {t.failures}
                    </span>
                  ) : (
                    "—"
                  ),
                  fmtMs(mean(t.duration)),
                ])}
              />
            </>
          )}
        </div>

        <div className="panel panel-hover rise p-5">
          <h3 className="mb-3 flex items-center gap-1.5 text-sm font-semibold">
            <Gauge className="text-muted-foreground size-4" /> Model performance
          </h3>
          {metrics.models.length === 0 ? (
            <Empty>No model calls measured yet.</Empty>
          ) : (
            <Table
              head={["Model", "Calls", "Mean", "Slowest", "Tokens"]}
              rows={metrics.models.slice(0, 12).map((m) => [
                displayName(m.model),
                m.calls.toLocaleString(),
                fmtSec(mean(m.duration)),
                fmtSec(m.duration?.max),
                formatTokens(m.inputTokens + m.outputTokens),
              ])}
            />
          )}
        </div>
      </div>

      <p className="text-muted-foreground/70 text-xs">
        Tool failures appear nowhere else — the chat session files mark every
        call as successful. Model durations are wall clock as the editor timed
        them, so they include queueing and streaming.
      </p>
    </section>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-muted-foreground py-8 text-center text-sm">{children}</p>
  );
}

function Table({
  head,
  rows,
}: {
  head: string[];
  rows: React.ReactNode[][];
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead className="text-muted-foreground border-border/60 border-b tracking-wider uppercase">
          <tr>
            {head.map((h, i) => (
              <th
                key={h}
                className={cn(
                  "px-2 py-1.5 font-medium",
                  i === 0 ? "text-left" : "text-right",
                )}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-border/40 border-t">
              {r.map((cell, j) => (
                <td
                  key={j}
                  className={cn(
                    "px-2 py-1.5",
                    j === 0
                      ? "max-w-[14rem] truncate text-left font-mono text-[11px]"
                      : "stat-value text-right",
                  )}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * A readable model name.
 *
 * OTel reports dated snapshot ids like `gpt-4o-mini-2024-07-18`, and the
 * pricing engine's own parser strips only the final `-18` from those — leaving
 * `gpt-4o-mini-2024-07`. Dropping the whole date first gets the family name it
 * can actually match.
 */
function displayName(id: string): string {
  return modelDisplayName(id.replace(/-\d{4}-\d{2}-\d{2}$/, "").replace(/-\d{8}$/, ""));
}

/** `tool.call.duration` is milliseconds. */
function fmtMs(v: number | undefined): string {
  return v === undefined ? "—" : formatDuration(v);
}

/** The model timings are seconds, unlike the tool ones. */
function fmtSec(v: number | undefined): string {
  return v === undefined ? "—" : formatDuration(v * 1000);
}
