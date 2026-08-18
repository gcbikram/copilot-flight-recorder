"use client";

import { useState } from "react";
import { Activity, GitBranch, Layers, ListTree, ScrollText } from "lucide-react";
import type { DebugLog } from "@/lib/readers/debug-log";
import { isLogged } from "@/lib/protocol";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "@/webview/router";
import { useRpc } from "@/webview/use-rpc";
import { TraceWaterfall } from "@/components/debug/trace-waterfall";
import { RecordDetail } from "@/components/debug/record-detail";
import { DebugMetrics } from "@/components/debug/debug-metrics";
import { DebugStream } from "@/components/debug/debug-stream";
import { DebugContext } from "@/components/debug/debug-context";
import { formatMs } from "@/components/debug/record-kind";

/**
 * The Agent Debug Log for one session.
 *
 * Four views over one selection: the waterfall and the stream are two readings
 * of the same records — when versus what — and picking a row in either opens it
 * in the shared detail panel, so a span noticed in the trace can be inspected
 * without hunting for it in a list.
 *
 * Renders nothing at all when the session predates the feature being switched
 * on, rather than an empty shell: most sessions on any machine will never have
 * a log, and a permanent "no data" panel on all of them is noise.
 */
export function DebugLogPanel({ sessionId }: { sessionId: string }) {
  const { data, loading } = useRpc("sessions.debugLog", { id: sessionId });
  const [selected, setSelected] = useState<number | undefined>();

  if (loading) return <Skeleton className="h-64 rounded-xl" />;
  if (!data) return null;
  if (!isLogged(data)) return <StubNotice log={data} />;

  return (
    <section className="space-y-3">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-tight">Agent debug log</h2>
        <p className="text-muted-foreground font-mono text-[11px]">
          {data.totals.records} records · {data.turns.length} exchange
          {data.turns.length === 1 ? "" : "s"} · {formatMs(data.totals.wallMs)}
          {data.copilotVersion ? ` · copilot ${data.copilotVersion}` : ""}
          {data.issues ? ` · ${data.issues} unparseable` : ""}
        </p>
      </header>

      <Tabs defaultValue="trace">
        <TabsList>
          <TabsTrigger value="trace">
            <GitBranch className="size-3.5" /> Trace
          </TabsTrigger>
          <TabsTrigger value="metrics">
            <Activity className="size-3.5" /> Metrics
          </TabsTrigger>
          <TabsTrigger value="stream">
            <ListTree className="size-3.5" /> Events
          </TabsTrigger>
          <TabsTrigger value="context">
            <Layers className="size-3.5" /> Context
          </TabsTrigger>
        </TabsList>

        <TabsContent value="trace">
          <SplitView
            sessionId={sessionId}
            log={data}
            selected={selected}
            onClose={() => setSelected(undefined)}
          >
            <TraceWaterfall log={data} selected={selected} onSelect={setSelected} />
          </SplitView>
        </TabsContent>

        <TabsContent value="metrics">
          <div className="panel p-5">
            <DebugMetrics log={data} />
          </div>
        </TabsContent>

        <TabsContent value="stream">
          <SplitView
            sessionId={sessionId}
            log={data}
            selected={selected}
            onClose={() => setSelected(undefined)}
          >
            <DebugStream log={data} selected={selected} onSelect={setSelected} />
          </SplitView>
        </TabsContent>

        <TabsContent value="context">
          <DebugContext log={data} />
        </TabsContent>
      </Tabs>
    </section>
  );
}

/**
 * List beside detail, collapsing to list-only when nothing is selected.
 *
 * The detail pane is sticky rather than inline: a trace runs longer than a
 * viewport, and scrolling back to the top to read what you just clicked would
 * defeat the point of clicking it.
 */
function SplitView({
  sessionId,
  log,
  selected,
  onClose,
  children,
}: {
  sessionId: string;
  log: DebugLog;
  selected?: number;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <div className="panel min-w-0 p-4">{children}</div>
      {selected !== undefined ? (
        <div className="xl:sticky xl:top-20 xl:max-h-[calc(100vh-6rem)]">
          <RecordDetail
            sessionId={sessionId}
            log={log}
            index={selected}
            onClose={onClose}
          />
        </div>
      ) : null}
    </div>
  );
}

/**
 * A session whose log holds only `session_start`.
 *
 * Worth saying out loud rather than hiding, because the cause is fixable and
 * not guessable: the logger is built at window startup, so enabling the setting
 * does nothing until a reload.
 */
function StubNotice({ log }: { log: DebugLog }) {
  return (
    <section className="panel flex flex-wrap items-center gap-3 p-4">
      <ScrollText className="text-muted-foreground size-4 shrink-0" aria-hidden />
      <p className="text-muted-foreground min-w-0 flex-1 text-xs">
        A debug-log folder exists for this session but nothing was recorded in it
        — only the <code className="font-mono">session_start</code> marker, which
        is written either way.
        {log.copilotVersion ? ` Copilot ${log.copilotVersion}.` : ""}
      </p>
      <Link
        href="/settings/health"
        className="border-border hover:bg-secondary shrink-0 rounded-md border px-2.5 py-1 text-xs transition-colors"
      >
        How to turn it on
      </Link>
    </section>
  );
}
