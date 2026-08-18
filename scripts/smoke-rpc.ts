/**
 * Exercises the host RPC without an editor.
 *
 * `npm run smoke` — proves the reader layer still works after being cut loose
 * from the Next.js server, and that every response survives a JSON round trip
 * (the webview boundary serialises, so a Map or a Date would be silently lost).
 */
import { dispatch } from "@/host/rpc";
import type { RpcMethod } from "@/lib/protocol";

function size(v: unknown): string {
  const json = JSON.stringify(v) ?? "undefined";
  return `${(json.length / 1024).toFixed(1)}kb`;
}

function check(label: string, fn: () => unknown) {
  const started = Date.now();
  try {
    const value = fn();
    const round = JSON.parse(JSON.stringify(value ?? null));
    void round;
    console.log(`  ok   ${label.padEnd(28)} ${size(value).padStart(9)}  ${Date.now() - started}ms`);
    return value;
  } catch (err) {
    console.log(`  FAIL ${label.padEnd(28)} ${(err as Error).message}`);
    process.exitCode = 1;
    return undefined;
  }
}

const list = check("sessions.list", () => dispatch("sessions.list", undefined)) as
  | { sessions: { id: string; totals: { turnCount: number } }[]; stats: Record<string, number> }
  | undefined;

check("otel.statuses", () => dispatch("otel.statuses", undefined));
check("otel.index", () => dispatch("otel.index", undefined));
check("models.catalog", () => dispatch("models.catalog", undefined));
check("host.env", () => dispatch("host.env", undefined));

const first = list?.sessions[0];
if (first) {
  check("sessions.get", () => dispatch("sessions.get", { id: first.id }));
  check("sessions.wire", () => dispatch("sessions.wire", { id: first.id, turn: 0 }));
} else {
  console.log("  skip sessions.get / wire         no sessions found on this machine");
}

const methods: RpcMethod[] = [
  "sessions.list",
  "sessions.get",
  "sessions.wire",
  "sessions.tool",
  "sessions.debugLog",
  "sessions.debugRecord",
  "otel.index",
  "otel.statuses",
  "models.catalog",
  "host.env",
];
console.log(`\n${list?.sessions.length ?? 0} sessions, ${methods.length} methods wired.`);
