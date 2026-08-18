"use client";

import { useSyncExternalStore } from "react";
import { formatDistanceToNow } from "date-fns";

const emptySubscribe = () => () => {};

/**
 * False during server render and the hydration pass, true afterwards.
 *
 * `useSyncExternalStore` is the sanctioned way to do this: React renders the
 * server snapshot while hydrating and re-renders with the client value, so no
 * mismatch is reported. A `useState` + `useEffect` version would trip the
 * set-state-in-effect rule and still flash.
 */
function useMounted(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

/**
 * Relative time ("3 months ago").
 *
 * The relative string depends on *when* it is rendered, so the server's answer
 * and the client's are allowed to differ by the time hydration runs. Render a
 * stable absolute date first, then upgrade once mounted.
 */
export function TimeAgo({ iso }: { iso: string }) {
  const mounted = useMounted();
  return (
    <time dateTime={iso} suppressHydrationWarning>
      {mounted ? formatDistanceToNow(new Date(iso), { addSuffix: true }) : isoDate(iso)}
    </time>
  );
}

/**
 * Absolute local time. `toLocaleString` resolves against the *renderer's*
 * locale and timezone, which is the Node process on the server and the browser
 * on the client — not necessarily the same.
 */
export function LocalTime({ iso }: { iso: string }) {
  const mounted = useMounted();
  return (
    <time dateTime={iso} suppressHydrationWarning>
      {mounted ? new Date(iso).toLocaleString() : isoDateTime(iso)}
    </time>
  );
}

/** Deterministic, locale-independent fallbacks. */
function isoDate(iso: string): string {
  return iso.slice(0, 10);
}
function isoDateTime(iso: string): string {
  return iso.slice(0, 16).replace("T", " ");
}
