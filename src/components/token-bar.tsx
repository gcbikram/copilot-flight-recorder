import { formatTokens } from "@/lib/pricing/engine";
import type { TokenUsage } from "@/lib/types";
import { cn } from "@/lib/utils";

const SEGMENTS = [
  { key: "input", label: "in", color: "bg-series-1", text: "text-series-1" },
  { key: "cachedInput", label: "cached", color: "bg-series-2", text: "text-series-2" },
  { key: "output", label: "out", color: "bg-series-3", text: "text-series-3" },
] as const;

/** Compact in / cached / out strip shown under each assistant turn. */
export function TokenBar({
  usage,
  className,
  showBar = true,
}: {
  usage: TokenUsage;
  className?: string;
  showBar?: boolean;
}) {
  const total = usage.input + usage.cachedInput + usage.output || 1;

  return (
    <div className={cn("space-y-1.5", className)}>
      {showBar ? (
        <div className="bg-surface-2 flex h-1.5 overflow-hidden rounded-full">
          {SEGMENTS.map((s) => {
            const v = usage[s.key];
            if (!v) return null;
            return (
              <div
                key={s.key}
                className={s.color}
                style={{ width: `${(v / total) * 100}%` }}
                title={`${s.label}: ${v.toLocaleString()}`}
              />
            );
          })}
        </div>
      ) : null}
      <div className="stat-value flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
        {SEGMENTS.map((s) => (
          <span key={s.key} className={usage[s.key] ? s.text : "text-muted-foreground/40"}>
            {s.label} {formatTokens(usage[s.key])}
          </span>
        ))}
        {usage.reasoning > 0 ? (
          <span className="text-muted-foreground">think {formatTokens(usage.reasoning)}</span>
        ) : null}
      </div>
    </div>
  );
}

export function SourceBadge({ source }: { source: TokenUsage["source"] }) {
  if (source === "estimated") {
    return (
      <span className="border-status-warning/40 text-status-warning rounded border px-1.5 py-px font-mono text-[10px] uppercase">
        estimated
      </span>
    );
  }
  return (
    <span className="border-border text-muted-foreground rounded border px-1.5 py-px font-mono text-[10px] uppercase">
      {source === "otel" ? "otel" : "logged"}
    </span>
  );
}
