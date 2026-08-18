/**
 * React binding for the host RPC, with a shared cache.
 *
 * The cache is not an optimisation detail — it is what replaces the server
 * render. Under Next.js the layout and the page were rendered in one pass and
 * `getSessionSummaries()` was memoised across both. Here they are separate
 * components mounting at different times, and `sessions.list` takes seconds on
 * a large corpus, so without a shared entry the header and the page would each
 * pay for it, and every navigation would pay again.
 *
 * Entries are invalidated as a set when the host reports a file change, which
 * is the same granularity the old `router.refresh()` had.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { call, on } from "@/webview/rpc";
import type { RpcMethod, RpcRequest, RpcResponse } from "@/lib/protocol";

type Entry = {
  promise: Promise<unknown>;
  value?: unknown;
  error?: Error;
  settled: boolean;
};

const cache = new Map<string, Entry>();
const subscribers = new Set<() => void>();

function keyOf(method: string, params: unknown): string {
  return params === undefined ? method : `${method}:${JSON.stringify(params)}`;
}

function load(method: RpcMethod, params: unknown, key: string): Entry {
  const existing = cache.get(key);
  if (existing) return existing;

  const entry: Entry = { settled: false } as Entry;
  entry.promise = call(method, params as never).then(
    (value) => {
      entry.value = value;
      entry.settled = true;
      return value;
    },
    (error: Error) => {
      entry.error = error;
      entry.settled = true;
      throw error;
    },
  );
  // An unhandled rejection here would surface as a console error even though
  // every consumer reads `entry.error` instead.
  entry.promise.catch(() => {});
  cache.set(key, entry);
  return entry;
}

/**
 * Drop everything and tell every mounted hook to re-read.
 *
 * Called when a session file changes. Coarse on purpose: the host's watcher
 * reports that *something* moved, not what, and re-deriving which cached
 * entries that invalidates would cost more than refetching them.
 */
export function invalidateAll(): void {
  cache.clear();
  for (const fn of subscribers) fn();
}

export type RpcState<M extends RpcMethod> = {
  data: RpcResponse<M> | undefined;
  error: Error | undefined;
  /** True until the first response arrives; stays false across refreshes. */
  loading: boolean;
  refresh: () => void;
};

export function useRpc<M extends RpcMethod>(
  method: M,
  params: RpcRequest<M>,
): RpcState<M> {
  const key = keyOf(method, params);
  const [, bump] = useState(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Re-render this hook whenever the cache is cleared.
  useEffect(() => {
    const fn = () => {
      if (mounted.current) bump((n) => n + 1);
    };
    subscribers.add(fn);
    return () => {
      subscribers.delete(fn);
    };
  }, []);

  const entry = load(method, params, key);

  // A pending entry has to wake this component when it settles; a settled one
  // already has its value and must not schedule anything.
  useEffect(() => {
    if (entry.settled) return;
    let live = true;
    entry.promise
      .catch(() => {})
      .then(() => {
        if (live && mounted.current) bump((n) => n + 1);
      });
    return () => {
      live = false;
    };
  }, [entry]);

  const refresh = useCallback(() => {
    cache.delete(key);
    bump((n) => n + 1);
  }, [key]);

  return {
    data: entry.value as RpcResponse<M> | undefined,
    error: entry.error,
    loading: !entry.settled,
    refresh,
  };
}

/**
 * Wire the host's change notifications into the cache.
 *
 * Mounted once, at the root. This is what `LiveRefresh`'s `EventSource` plus
 * `router.refresh()` used to do between them.
 */
export function useLiveInvalidation(): boolean {
  const [changedAt, setChangedAt] = useState<number | null>(null);

  useEffect(
    () =>
      on("sessions.changed", () => {
        setChangedAt(Date.now());
        invalidateAll();
      }),
    [],
  );

  return changedAt !== null;
}
