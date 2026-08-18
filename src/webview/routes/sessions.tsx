"use client";

import { SetupBanner } from "@/components/setup-banner";
import { Dashboard } from "@/components/dashboard";
import { DataGate } from "@/webview/data-gate";
import { useRpc } from "@/webview/use-rpc";

/**
 * The session list — what `app/page.tsx` rendered on the server.
 *
 * `now` comes from the host alongside the rows rather than being read here.
 * That was true before too, for a different reason: the server read the clock
 * once so the render and the hydration scoped time ranges identically. The
 * hydration mismatch is gone, but the property it bought is still worth having
 * — every "live" and "today" boundary on the page agrees with the totals the
 * host computed against the same instant.
 */
export function SessionsRoute() {
  const list = useRpc("sessions.list", undefined);
  const statuses = useRpc("otel.statuses", undefined);

  return (
    <DataGate state={list}>
      {({ sessions, stats, now }) => (
        <div className="space-y-4">
          {statuses.data ? (
            <SetupBanner
              statuses={statuses.data}
              estimatedSessions={stats.estimatedSessions}
            />
          ) : null}
          <Dashboard rows={sessions} now={now} />
        </div>
      )}
    </DataGate>
  );
}
