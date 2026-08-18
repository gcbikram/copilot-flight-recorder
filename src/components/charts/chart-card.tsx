"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export type LegendItem = { label: string; color: string };

/**
 * Shell for every chart: title, optional legend, and a table view.
 *
 * The table view is not decoration — a tooltip must never be the only way to
 * read a value, so every chart ships its WCAG-clean twin behind this toggle.
 */
export function ChartCard({
  title,
  subtitle,
  legend,
  table,
  action,
  className,
  children,
}: {
  title: string;
  subtitle?: string;
  legend?: LegendItem[];
  table?: ReactNode;
  /** Chart-specific control, shown in the header row. */
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const [showTable, setShowTable] = useState(false);

  return (
    <section className={cn("panel panel-hover p-5", className)}>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">{title}</h2>
          {subtitle ? (
            <p className="text-muted-foreground mt-0.5 text-xs">{subtitle}</p>
          ) : null}
        </div>
        <div className="flex items-center gap-3">
          {legend && legend.length > 1 ? (
            <ul className="flex flex-wrap items-center gap-3">
              {legend.map((l) => (
                <li key={l.label} className="flex items-center gap-1.5">
                  <span
                    className="size-2 rounded-full"
                    style={{ background: l.color }}
                    aria-hidden
                  />
                  <span className="text-muted-foreground text-[11px]">{l.label}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {action}
          {table ? (
            <button
              onClick={() => setShowTable((v) => !v)}
              aria-pressed={showTable}
              className="text-muted-foreground hover:text-foreground border-border hover:bg-secondary rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors"
            >
              {showTable ? "chart" : "table"}
            </button>
          ) : null}
        </div>
      </header>
      {showTable && table ? (
        <div className="max-h-72 overflow-auto">{table}</div>
      ) : (
        children
      )}
    </section>
  );
}

/** Consistent table twin for the chart data. */
export function DataTable({
  columns,
  rows,
}: {
  columns: string[];
  rows: (string | number)[][];
}) {
  return (
    <table className="w-full text-xs">
      <thead className="text-muted-foreground bg-surface sticky top-0 tracking-wider uppercase">
        <tr>
          {columns.map((c, i) => (
            <th
              key={c}
              className={cn("px-2 py-1.5 font-medium", i === 0 ? "text-left" : "text-right")}
            >
              {c}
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
                  j === 0 ? "text-left" : "stat-value text-right",
                )}
              >
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
