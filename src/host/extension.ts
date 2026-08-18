/**
 * Extension entry point.
 *
 * Owns the panel's lifecycle and the message pump. Everything it serves comes
 * from `rpc.ts`, which knows nothing about the editor — this file is the only
 * one that imports `vscode`.
 */
import * as vscode from "vscode";
import { dispatch, isRpcMethod } from "@/host/rpc";
import { watchSessions } from "@/host/watcher";
import type { HostEvent, RpcCall, RpcReply } from "@/lib/protocol";

const VIEW_TYPE = "copilotFlightRecorder.dashboard";
const TITLE = "Copilot Flight Recorder";
const CONFIG_SECTION = "copilotFlightRecorder";

/** Only one panel; a second invocation reveals the existing one. */
let panel: vscode.WebviewPanel | undefined;

export function activate(context: vscode.ExtensionContext): void {
  applyOtelOverride();

  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration(`${CONFIG_SECTION}.otelFile`)) {
        applyOtelOverride();
        // The store caches the parsed export against the file it was told to
        // read, so pointing it elsewhere has to reach the webview as a change.
        post({
          kind: "event",
          name: "sessions.changed",
          payload: { sessions: 0, newestMtime: new Date().toISOString() },
        });
      }
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("copilotFlightRecorder.open", () => {
      open(context);
    }),
  );

  // Restores the panel across a window reload, with the route the webview last
  // stored — without this, reloading the window silently drops the tab.
  context.subscriptions.push(
    vscode.window.registerWebviewPanelSerializer(VIEW_TYPE, {
      async deserializeWebviewPanel(restored: vscode.WebviewPanel) {
        panel = restored;
        attach(context, restored);
      },
    }),
  );
}

export function deactivate(): void {
  panel?.dispose();
  panel = undefined;
}

/**
 * `store.ts` reads `COPILOT_DASH_OTEL_FILE` to locate an export it cannot
 * discover on its own. An extension host inherits whatever environment
 * launched the editor, which a user cannot set per-window, so the setting is
 * projected onto the variable rather than threading a second override through
 * the reader layer.
 */
function applyOtelOverride(): void {
  const configured = vscode.workspace
    .getConfiguration(CONFIG_SECTION)
    .get<string>("otelFile")
    ?.trim();

  if (configured) process.env.COPILOT_DASH_OTEL_FILE = configured;
  else delete process.env.COPILOT_DASH_OTEL_FILE;
}

function open(context: vscode.ExtensionContext): void {
  if (panel) {
    panel.reveal(panel.viewColumn ?? vscode.ViewColumn.One);
    return;
  }

  panel = vscode.window.createWebviewPanel(
    VIEW_TYPE,
    TITLE,
    vscode.ViewColumn.One,
    webviewOptions(context),
  );
  attach(context, panel);
}

function webviewOptions(context: vscode.ExtensionContext): vscode.WebviewOptions & {
  retainContextWhenHidden: boolean;
} {
  return {
    enableScripts: true,
    // `sessions.list` costs seconds on a large corpus and the webview holds the
    // parsed result; tearing it down every time the tab is backgrounded would
    // make returning to it feel broken.
    retainContextWhenHidden: true,
    localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, "dist")],
  };
}

function attach(context: vscode.ExtensionContext, target: vscode.WebviewPanel): void {
  target.webview.options = webviewOptions(context);
  target.webview.html = html(target.webview, context.extensionUri);

  const messages = target.webview.onDidReceiveMessage((message: RpcCall) => {
    handle(target, message);
  });

  const stopWatching = watchSessions((payload) => {
    post({ kind: "event", name: "sessions.changed", payload });
  });

  target.onDidDispose(() => {
    messages.dispose();
    stopWatching();
    if (panel === target) panel = undefined;
  });

  context.subscriptions.push(target);
}

function post(message: HostEvent | RpcReply): void {
  void panel?.webview.postMessage(message);
}

/**
 * Answer one call.
 *
 * Handlers are synchronous — they read files off the local disk — so this
 * blocks the extension host for the duration. That is the same bargain the
 * Next.js server made, and the alternative (a worker) buys nothing until the
 * reads themselves become async.
 */
function handle(target: vscode.WebviewPanel, message: RpcCall): void {
  if (!message || message.kind !== "rpc") return;

  const reply = (payload: RpcReply) => void target.webview.postMessage(payload);

  if (!isRpcMethod(message.method)) {
    reply({ kind: "rpc-error", id: message.id, message: `unknown method: ${message.method}` });
    return;
  }

  try {
    const result = dispatch(message.method, message.params as never);
    reply({ kind: "rpc-ok", id: message.id, result });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    console.error(`[copilot-flight-recorder] ${message.method} failed:`, err);
    reply({ kind: "rpc-error", id: message.id, message: detail });
  }
}

/**
 * The document the webview loads.
 *
 * The CSP is the reason the fonts are vendored and the bundle is self
 * contained: no origin is allowed, so a remote stylesheet, a Google font or a
 * CDN script would simply be blocked. The nonce covers the one inline script
 * — there is none today, but `script-src` without a nonce would also reject
 * anything React inlines later.
 */
function html(webview: vscode.Webview, extensionUri: vscode.Uri): string {
  const asset = (...parts: string[]) =>
    webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, "dist", ...parts));

  const nonce = makeNonce();
  const csp = [
    `default-src 'none'`,
    `img-src ${webview.cspSource} data:`,
    `font-src ${webview.cspSource}`,
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `script-src 'nonce-${nonce}'`,
  ].join("; ");

  return `<!DOCTYPE html>
<html lang="en" class="dark h-full">
  <head>
    <meta charset="UTF-8" />
    <meta http-equiv="Content-Security-Policy" content="${csp}" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <link rel="stylesheet" href="${asset("webview.css")}" />
    <title>${TITLE}</title>
  </head>
  <body class="h-full">
    <div id="root"></div>
    <script nonce="${nonce}" src="${asset("webview.js")}"></script>
  </body>
</html>`;
}

function makeNonce(): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let out = "";
  for (let i = 0; i < 32; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}
