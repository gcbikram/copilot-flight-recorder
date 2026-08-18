/**
 * Runs the webview in a plain browser.
 *
 * `npm run harness` — serves `dist/` and answers RPC calls over HTTP with the
 * same `dispatch` the extension host uses. It exists because the alternative
 * for checking a UI change is launching an Extension Development Host, and
 * that has no devtools worth the name and no way to drive it from a script.
 *
 * The only thing it fakes is `acquireVsCodeApi`. Everything else — the bundle,
 * the stylesheet, the fonts, the router, the handlers — is what ships.
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dispatch, isRpcMethod } from "@/host/rpc";
import type { RpcCall } from "@/lib/protocol";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const port = Number(process.env.PORT ?? 5175);

const TYPES: Record<string, string> = {
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2",
  ".map": "application/json",
};

/**
 * The page, rebuilt per request.
 *
 * Asset URLs carry a cache-busting token because `no-store` alone was not
 * enough — a browser that already has `webview.js` in memory will reuse it
 * across a same-URL navigation, which silently shows the previous build and
 * reads as the change not working.
 *
 * `vscode-dark` is what the editor stamps on `<body>`; the theme code reads it
 * to decide light or dark, so the harness has to claim one.
 */
const index = (token: string) => `<!DOCTYPE html>
<html lang="en" class="dark h-full">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <link rel="stylesheet" href="/webview.css?v=${token}" />
    <title>Copilot Flight Recorder — harness</title>
  </head>
  <body class="vscode-dark h-full">
    <div id="root"></div>
    <script>
      // Stands in for the editor's bridge. Calls go out over fetch and come
      // back as window messages, which is the shape rpc.ts already listens for.
      window.acquireVsCodeApi = function () {
        return {
          postMessage: function (message) {
            if (!message || message.kind !== "rpc") return;
            fetch("/rpc", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(message),
            })
              .then(function (r) { return r.json(); })
              .then(function (reply) { window.postMessage(reply, "*"); })
              .catch(function (err) {
                window.postMessage(
                  { kind: "rpc-error", id: message.id, message: String(err) },
                  "*",
                );
              });
          },
          getState: function () {
            try { return JSON.parse(sessionStorage.getItem("harness.state") || "null"); }
            catch (e) { return null; }
          },
          setState: function (state) {
            try { sessionStorage.setItem("harness.state", JSON.stringify(state)); }
            catch (e) {}
          },
        };
      };
    </script>
    <script src="/webview.js?v=${token}"></script>
  </body>
</html>`;

function readBody(req: import("node:http").IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => (data += chunk));
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${port}`);

  if (req.method === "POST" && url.pathname === "/rpc") {
    const message = JSON.parse(await readBody(req)) as RpcCall;
    res.setHeader("content-type", "application/json");
    try {
      if (!isRpcMethod(message.method)) throw new Error(`unknown method: ${message.method}`);
      const result = dispatch(message.method, message.params as never);
      res.end(JSON.stringify({ kind: "rpc-ok", id: message.id, result }));
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      console.error(`  ${message.method} failed: ${detail}`);
      res.end(JSON.stringify({ kind: "rpc-error", id: message.id, message: detail }));
    }
    return;
  }

  if (url.pathname === "/" || url.pathname === "/index.html") {
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.setHeader("cache-control", "no-store, must-revalidate");
    res.end(index(String(Date.now())));
    return;
  }

  // Everything else is a build artefact. `path.join` on a normalised pathname
  // cannot escape `dist`, and this only ever listens on localhost.
  const file = path.join(dist, path.normalize(url.pathname).replace(/^[\\/]+/, ""));
  if (!file.startsWith(dist)) {
    res.statusCode = 403;
    res.end("forbidden");
    return;
  }

  try {
    const body = await readFile(file);
    res.setHeader("content-type", TYPES[path.extname(file)] ?? "application/octet-stream");
    // The whole point of this server is to look at a rebuild. A cached bundle
    // silently shows the previous one, which reads as the change not working.
    res.setHeader("cache-control", "no-store, must-revalidate");
    res.end(body);
  } catch {
    res.statusCode = 404;
    res.end(`not found: ${url.pathname} — run \`npm run compile\` first`);
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`harness on http://127.0.0.1:${port}`);
});
