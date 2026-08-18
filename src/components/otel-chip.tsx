import { Link } from "@/webview/router";
import { cn } from "@/lib/utils";

/**
 * Always-visible signal of whether real telemetry is flowing.
 * Green: per-request numbers are being recorded. Amber: some figures are estimates.
 */
export function OtelChip({ flowing }: { flowing: boolean }) {
  return (
    <Link
      href="/settings/health"
      className={cn(
        "flex items-center gap-2 rounded-full border px-2.5 py-1.5 font-mono text-xs transition-colors",
        flowing
          ? "border-status-good/40 bg-status-good/10 text-status-good hover:bg-status-good/20"
          : "border-status-warning/40 bg-status-warning/10 text-status-warning hover:bg-status-warning/20",
      )}
    >
      <span
        className={cn(
          "size-1.5 rounded-full",
          flowing ? "bg-status-good live-dot" : "bg-status-warning",
        )}
        aria-hidden
      />
      <span className="hidden sm:inline">{flowing ? "otel on" : "estimates only"}</span>
    </Link>
  );
}
