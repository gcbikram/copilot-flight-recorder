"use client";

import { AlertTriangle } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import type { RpcMethod } from "@/lib/protocol";
import type { RpcState } from "@/webview/use-rpc";

/**
 * The states a server render never had to have.
 *
 * Under Next.js a page component received its data already resolved — there was
 * no moment where `rows` was undefined. In the webview every route starts empty
 * and fills in, so each one needs a first paint and a failure path. Rather than
 * scattering that, routes wrap their body in this and receive non-null data.
 *
 * `sessions.list` is the slow one — seconds on a large corpus — so the pending
 * state is a skeleton rather than a spinner: the layout it settles into is
 * known, and reserving it stops the page jumping when the data lands.
 */
export function DataGate<M extends RpcMethod>({
  state,
  children,
  skeleton,
  emptyMessage,
}: {
  state: RpcState<M>;
  children: (data: NonNullable<RpcState<M>["data"]>) => React.ReactNode;
  skeleton?: React.ReactNode;
  /** Shown when the host replies with null — "no such session", not a failure. */
  emptyMessage?: string;
}) {
  if (state.error) {
    return (
      <div className="panel border-destructive/40 space-y-3 p-6">
        <p className="text-destructive flex items-center gap-2 text-sm font-medium">
          <AlertTriangle className="size-4" />
          Could not read that from disk
        </p>
        <p className="text-muted-foreground font-mono text-xs break-all">
          {state.error.message}
        </p>
        <button
          onClick={state.refresh}
          className="border-border hover:bg-secondary rounded-md border px-3 py-1.5 text-xs transition-colors"
        >
          Try again
        </button>
      </div>
    );
  }

  if (state.loading) {
    return <>{skeleton ?? <DefaultSkeleton />}</>;
  }

  if (state.data == null) {
    return (
      <div className="panel text-muted-foreground p-6 text-sm">
        {emptyMessage ?? "Nothing to show."}
      </div>
    );
  }

  return <>{children(state.data as NonNullable<RpcState<M>["data"]>)}</>;
}

function DefaultSkeleton() {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-72 rounded-xl" />
    </div>
  );
}
