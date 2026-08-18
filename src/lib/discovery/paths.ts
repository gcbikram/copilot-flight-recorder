import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Surface } from "@/lib/types";

export type EditorRoot = {
  surface: Surface;
  /** The VS Code "User" directory. */
  userDir: string;
  settingsPath: string;
  workspaceStorageDir: string;
  emptyWindowDir: string;
};

const EDITOR_DIRS: { surface: Surface; dirName: string }[] = [
  { surface: "vscode", dirName: "Code" },
  { surface: "vscode-insiders", dirName: "Code - Insiders" },
  { surface: "vscodium", dirName: "VSCodium" },
  { surface: "cursor", dirName: "Cursor" },
];

/** Platform-specific parent of the per-editor config folder. */
function editorParent(): string {
  const home = os.homedir();
  if (process.platform === "win32") {
    return process.env.APPDATA ?? path.join(home, "AppData", "Roaming");
  }
  if (process.platform === "darwin") {
    return path.join(home, "Library", "Application Support");
  }
  return process.env.XDG_CONFIG_HOME ?? path.join(home, ".config");
}

export function discoverEditorRoots(): EditorRoot[] {
  const parent = editorParent();
  const roots: EditorRoot[] = [];
  for (const { surface, dirName } of EDITOR_DIRS) {
    const userDir = path.join(parent, dirName, "User");
    if (!safeIsDir(userDir)) continue;
    roots.push({
      surface,
      userDir,
      settingsPath: path.join(userDir, "settings.json"),
      workspaceStorageDir: path.join(userDir, "workspaceStorage"),
      emptyWindowDir: path.join(userDir, "globalStorage", "emptyWindowChatSessions"),
    });
  }
  return roots;
}

export type SessionFileRef = {
  surface: Surface;
  file: string;
  sessionId: string;
  workspaceHash?: string;
  workspacePath?: string;
  workspaceName?: string;
  size: number;
  mtimeMs: number;
};

/** Resolve a workspaceStorage hash back to a human-readable folder. */
function readWorkspaceJson(dir: string): { uri?: string; name?: string } {
  try {
    const raw = fs.readFileSync(path.join(dir, "workspace.json"), "utf8");
    const j = JSON.parse(stripBom(raw)) as {
      folder?: string;
      workspace?: string;
    };
    const uri = j.folder ?? j.workspace;
    if (!uri) return {};
    return { uri: uriToPath(uri), name: basenameOfUri(uri) };
  } catch {
    return {};
  }
}

export function uriToPath(uri: string): string {
  try {
    let p = decodeURIComponent(uri.replace(/^file:\/\/\//, "").replace(/^file:\/\//, ""));
    // "c:/Users/..." -> "c:\Users\..."
    if (process.platform === "win32") {
      p = p.replace(/\//g, "\\");
      if (/^[a-z]:/.test(p)) p = p[0].toUpperCase() + p.slice(1);
    } else if (!p.startsWith("/")) {
      p = `/${p}`;
    }
    return p;
  } catch {
    return uri;
  }
}

function basenameOfUri(uri: string): string {
  const p = uriToPath(uri);
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? p;
}

export function stripBom(s: string): string {
  return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
}

function safeIsDir(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function listFiles(dir: string): fs.Dirent[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

/**
 * Every chat session file on this machine.
 *
 * When a session exists as both `.json` (pre-1.109) and `.jsonl`, the `.jsonl`
 * wins — it is the newer append-only format and the `.json` is a stale leftover.
 */
export function discoverSessionFiles(): SessionFileRef[] {
  const out: SessionFileRef[] = [];

  for (const root of discoverEditorRoots()) {
    for (const entry of listFiles(root.workspaceStorageDir)) {
      if (!entry.isDirectory()) continue;
      const wsDir = path.join(root.workspaceStorageDir, entry.name);
      const chatDir = path.join(wsDir, "chatSessions");
      if (!safeIsDir(chatDir)) continue;
      const ws = readWorkspaceJson(wsDir);
      collect(chatDir, root.surface, out, {
        workspaceHash: entry.name,
        workspacePath: ws.uri,
        workspaceName: ws.name,
      });
    }
    // Windows opened with no folder — sessions still count.
    if (safeIsDir(root.emptyWindowDir)) {
      collect(root.emptyWindowDir, root.surface, out, {
        workspaceName: "(no folder)",
      });
    }
  }

  return dedupe(out);
}

function collect(
  dir: string,
  surface: Surface,
  out: SessionFileRef[],
  meta: { workspaceHash?: string; workspacePath?: string; workspaceName?: string },
) {
  for (const f of listFiles(dir)) {
    if (!f.isFile()) continue;
    if (!/\.jsonl?$/.test(f.name)) continue;
    const full = path.join(dir, f.name);
    let st: fs.Stats;
    try {
      st = fs.statSync(full);
    } catch {
      continue;
    }
    out.push({
      surface,
      file: full,
      sessionId: f.name.replace(/\.jsonl?$/, ""),
      size: st.size,
      mtimeMs: st.mtimeMs,
      ...meta,
    });
  }
}

/**
 * The Copilot Chat transcript that pairs with a session file, if one exists.
 *
 * The extension writes an event-sourced log of the agent loop alongside the
 * chat session, under its own storage folder in the same workspace directory.
 * Only some sessions have one — it depends on the extension version that was
 * running — so a missing file is normal rather than an error.
 */
export function transcriptFileFor(ref: SessionFileRef): string | undefined {
  if (!ref.workspaceHash) return undefined;
  for (const root of discoverEditorRoots()) {
    if (root.surface !== ref.surface) continue;
    const file = path.join(
      root.workspaceStorageDir,
      ref.workspaceHash,
      "GitHub.copilot-chat",
      "transcripts",
      `${ref.sessionId}.jsonl`,
    );
    try {
      if (fs.statSync(file).isFile()) return file;
    } catch {
      /* not written for this session */
    }
  }
  return undefined;
}

/**
 * The Agent Debug Log folder for a session, if one exists.
 *
 * A sibling of `transcripts/` under the same workspace hash, keyed by chat
 * session id — the same lookup `transcriptFileFor` does, against a different
 * leaf. The folder is created for every session regardless of the setting, so
 * its existence says nothing about whether anything was logged; only the record
 * count in `main.jsonl` does.
 */
export function debugLogDirFor(ref: SessionFileRef): string | undefined {
  if (!ref.workspaceHash) return undefined;
  for (const root of discoverEditorRoots()) {
    if (root.surface !== ref.surface) continue;
    const dir = path.join(
      root.workspaceStorageDir,
      ref.workspaceHash,
      "GitHub.copilot-chat",
      "debug-logs",
      ref.sessionId,
    );
    try {
      if (fs.statSync(path.join(dir, "main.jsonl")).isFile()) return dir;
    } catch {
      /* logging was never switched on for this session */
    }
  }
  return undefined;
}

/** Prefer `.jsonl` over a same-id `.json`. */
function dedupe(refs: SessionFileRef[]): SessionFileRef[] {
  const best = new Map<string, SessionFileRef>();
  for (const r of refs) {
    const key = `${r.surface}:${r.workspaceHash ?? "-"}:${r.sessionId}`;
    const prev = best.get(key);
    if (!prev || (r.file.endsWith(".jsonl") && !prev.file.endsWith(".jsonl"))) {
      best.set(key, r);
    }
  }
  return [...best.values()];
}
