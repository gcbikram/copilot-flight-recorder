/**
 * The webview's half of the protocol.
 *
 * Replaces `fetch` against the API routes. The shape is deliberately similar —
 * `call("sessions.get", { id })` where there used to be
 * `fetch("/api/sessions/" + id)` — so the call sites read the same, but the
 * transport is `postMessage` and there is no HTTP involved.
 */
import type {
  HostEvent,
  HostMessage,
  RpcMethod,
  RpcRequest,
  RpcResponse,
} from "@/lib/protocol";

type VsCodeApi = {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
};

declare function acquireVsCodeApi(): VsCodeApi;

/**
 * `acquireVsCodeApi` may be called exactly once per webview load — a second
 * call throws — so the handle is taken here and shared.
 */
export const vscode: VsCodeApi = acquireVsCodeApi();

type Pending = {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
};

const pending = new Map<number, Pending>();
let nextId = 1;

type EventName = HostEvent["name"];
const listeners = new Map<EventName, Set<(payload: never) => void>>();

window.addEventListener("message", (event: MessageEvent<HostMessage>) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;

  if (msg.kind === "event") {
    for (const fn of listeners.get(msg.name) ?? []) {
      (fn as (p: HostEvent["payload"]) => void)(msg.payload);
    }
    return;
  }

  const waiter = pending.get(msg.id);
  if (!waiter) return;
  pending.delete(msg.id);
  if (msg.kind === "rpc-ok") waiter.resolve(msg.result);
  else waiter.reject(new Error(msg.message));
});

/**
 * Ask the host for something.
 *
 * There is no timeout. The host is in-process with the editor and a hung reply
 * means the extension host itself is wedged, which a rejected promise here
 * would only disguise — `sessions.list` legitimately takes seconds on a large
 * corpus, and racing that would be worse than waiting.
 */
export function call<M extends RpcMethod>(
  method: M,
  params: RpcRequest<M>,
): Promise<RpcResponse<M>> {
  const id = nextId++;
  return new Promise<RpcResponse<M>>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    vscode.postMessage({ kind: "rpc", id, method, params });
  });
}

/** Subscribe to an unprompted host message. Returns an unsubscribe function. */
export function on<N extends EventName>(
  name: N,
  fn: (payload: Extract<HostEvent, { name: N }>["payload"]) => void,
): () => void {
  let set = listeners.get(name);
  if (!set) listeners.set(name, (set = new Set()));
  set.add(fn as (payload: never) => void);
  return () => {
    set.delete(fn as (payload: never) => void);
  };
}
