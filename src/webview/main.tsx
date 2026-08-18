/**
 * Webview entry point.
 *
 * `createRoot`, not `hydrateRoot` — there is no server render to match, which
 * is why every `suppressHydrationWarning` and the inline theme script the old
 * layout carried are gone rather than ported.
 */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@/webview/app";
import { vscode } from "@/webview/rpc";
import { applyStoredTheme } from "@/components/theme-toggle";

/**
 * Restore the route the panel was last on.
 *
 * The editor keeps `setState` payloads across a panel being hidden and revealed
 * again, and across a window reload. Without this the dashboard would drop back
 * to the session list every time the tab lost its place in the background.
 */
function restoreRoute() {
  const state = vscode.getState() as { pathname?: string } | undefined;
  const pathname = state?.pathname;
  if (pathname && pathname.startsWith("/") && !window.location.hash) {
    window.location.hash = pathname;
  }
}

restoreRoute();
applyStoredTheme();

const container = document.getElementById("root");
if (!container) throw new Error("missing #root");

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
