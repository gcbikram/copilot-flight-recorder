"use client";

import { AgentActivity } from "@/components/agent-activity";
import { MeasuredMetrics } from "@/components/measured-metrics";
import { DataGate } from "@/webview/data-gate";
import { useRpc } from "@/webview/use-rpc";

/**
 * The activity view.
 *
 * The metric snapshot used to be rendered on the server so it never travelled
 * to the client. In a webview everything travels, so that reasoning no longer
 * applies — but the payload is small and the panel is static either way.
 */
export function ActivityRoute() {
  const list = useRpc("sessions.list", undefined);
  const otel = useRpc("otel.index", undefined);

  return (
    <DataGate state={list}>
      {({ sessions, now }) => (
        <div className="space-y-4">
          <AgentActivity rows={sessions} now={now} />
          {otel.data?.metrics ? <MeasuredMetrics metrics={otel.data.metrics} /> : null}
        </div>
      )}
    </DataGate>
  );
}
