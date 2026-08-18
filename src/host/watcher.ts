/**
 * Notices when a Copilot session file changes.
 *
 * This is the server-sent event stream from the Next app, moved into the
 * extension host. The reasoning it was written with still holds: rather than
 * holding a watcher open across the whole of `workspaceStorage` — thousands of
 * files, most of them inert — it polls the cheap `stat` metadata the discovery
 * layer already collects and fires only when the newest modification time
 * actually moves.
 */
import { discoverSessionFiles } from "@/lib/discovery/paths";

export type ChangePayload = { sessions: number; newestMtime: string };

const INTERVAL_MS = 4000;

/**
 * Poll until the returned function is called.
 *
 * The first tick establishes a baseline and does not notify — at startup every
 * file looks new, and the webview has just loaded the current state anyway.
 */
export function watchSessions(onChange: (p: ChangePayload) => void): () => void {
  let lastSignature: string | undefined;

  const tick = () => {
    let refs;
    try {
      refs = discoverSessionFiles();
    } catch {
      // A transient read error — a file being rewritten under us, a folder
      // disappearing — should not stop the watch.
      return;
    }

    let newest = 0;
    for (const r of refs) if (r.mtimeMs > newest) newest = r.mtimeMs;
    const signature = `${refs.length}:${newest}`;
    if (signature === lastSignature) return;

    const first = lastSignature === undefined;
    lastSignature = signature;
    if (first) return;

    onChange({
      sessions: refs.length,
      newestMtime: new Date(newest).toISOString(),
    });
  };

  tick();
  const timer = setInterval(tick, INTERVAL_MS);
  return () => clearInterval(timer);
}
