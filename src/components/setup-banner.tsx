"use client";

import { useCallback, useSyncExternalStore } from "react";
import { Link } from "@/webview/router";
import { TriangleAlert } from "lucide-react";
import type { OtelStatus } from "@/lib/health/otel-status";

const DISMISS_KEY = "copilot-dash.otel-dismissed";

const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  window.addEventListener("storage", fn);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", fn);
  };
}
function readDismissed(): string | null {
  try {
    return window.localStorage.getItem(DISMISS_KEY);
  } catch {
    return null;
  }
}

/**
 * Shown only while telemetry is not flowing, and only once per distinct state —
 * a banner that reappears every load stops being read.
 */
export function SetupBanner({
  statuses,
  estimatedSessions,
}: {
  statuses: OtelStatus[];
  estimatedSessions: number;
}) {
  const worst = statuses.find((s) => s.state !== "on");
  const hash = statuses.map((s) => `${s.surface}:${s.state}`).join("|");

  // Server render has no localStorage; treat it as dismissed so the banner
  // never flashes in before hydration decides.
  const dismissedHash = useSyncExternalStore(subscribe, readDismissed, () => hash);

  const dismiss = useCallback(() => {
    try {
      window.localStorage.setItem(DISMISS_KEY, hash);
    } catch {
      /* private mode — the banner simply returns next load */
    }
    for (const fn of listeners) fn();
  }, [hash]);

  if (!worst || dismissedHash === hash) return null;

  return (
    <div className="panel border-status-warning/40 bg-status-warning/5 p-5">
      <div className="flex items-start gap-3">
        <span
          className="bg-status-warning/15 text-status-warning ring-status-warning/30 grid size-8 shrink-0 place-items-center rounded-lg ring-1"
          aria-hidden
        >
          <TriangleAlert className="size-4" />
        </span>
        <div className="flex-1 space-y-2">
          <p className="text-sm font-medium">
            Per-request telemetry is off for {worst.label}.
          </p>
          <p className="text-muted-foreground text-sm">
            {worst.reasons[0]} Sessions still report their own token totals, so most
            numbers here are real — but cache splits, per-call timings and loaded tool
            schemas need OTel.
          </p>
          <p className="text-muted-foreground/80 text-xs">
            Turning it on now does nothing for the {estimatedSessions} session
            {estimatedSessions === 1 ? "" : "s"} that already ran without token data.
            Those stay estimated permanently.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <Link
              href="/settings/health"
              className="border-status-warning/50 text-status-warning hover:bg-status-warning/10 rounded-md border px-2.5 py-1 text-xs transition-colors"
            >
              How to turn it on
            </Link>
            <button
              onClick={dismiss}
              className="border-border text-muted-foreground hover:text-foreground rounded-md border px-2.5 py-1 text-xs transition-colors"
            >
              Dismiss
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
