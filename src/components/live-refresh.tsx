"use client";

import { useEffect, useState } from "react";
import { on } from "@/webview/rpc";
import { invalidateAll } from "@/webview/use-rpc";

/**
 * Refetches when a session file actually changes, so an in-flight Copilot
 * session shows up without a manual reload.
 *
 * This used to hold an `EventSource` open against `/api/stream` and call
 * `router.refresh()`. The host now polls the same `stat` metadata and pushes
 * over `postMessage`, so there is no connection to lose — the indicator
 * reports whether the host has ever spoken rather than whether a socket is up.
 */
export function LiveRefresh() {
  const [lastChange, setLastChange] = useState<string | null>(null);

  useEffect(
    () =>
      on("sessions.changed", (payload) => {
        setLastChange(payload.newestMtime);
        invalidateAll();
      }),
    [],
  );

  return (
    <span
      className="text-muted-foreground hidden items-center gap-1.5 font-mono text-[11px] lg:inline-flex"
      title={
        lastChange
          ? `Session files last changed ${new Date(lastChange).toLocaleTimeString()}`
          : "Watching session files for changes"
      }
    >
      <span className="bg-success live-dot size-1.5 rounded-full" aria-hidden />
      live
    </span>
  );
}
