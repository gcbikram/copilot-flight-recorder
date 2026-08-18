/**
 * Finds where the editor started writing something new.
 *
 * The reader layer was derived by watching which files an editor touches when
 * a feature is switched on — no schema was published for any of it. This
 * automates that: snapshot the storage tree, do the thing, snapshot again, and
 * see what appeared.
 *
 *   node scripts/storage-diff.mjs save     # before
 *   ...enable the setting, reload, send one chat message...
 *   node scripts/storage-diff.mjs diff     # after
 *
 * Records paths, sizes and mtimes only — never file contents, which under
 * `captureContent` include source code and prompts.
 */
import { readdirSync, statSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const EDITOR_DIRS = ["Code", "Code - Insiders", "VSCodium", "Cursor"];

function editorParent() {
  const home = os.homedir();
  if (process.platform === "win32") {
    return process.env.APPDATA ?? path.join(home, "AppData", "Roaming");
  }
  if (process.platform === "darwin") return path.join(home, "Library", "Application Support");
  return process.env.XDG_CONFIG_HOME ?? path.join(home, ".config");
}

/** Roots worth watching: everything an extension can persist into. */
function roots() {
  const parent = editorParent();
  const out = [];
  for (const dir of EDITOR_DIRS) {
    // Storage lives under User/; the output-channel logs are a sibling of it,
    // not inside it, and a per-window feature may write to either.
    for (const leaf of [
      ["User", "workspaceStorage"],
      ["User", "globalStorage"],
      ["logs"],
    ]) {
      const p = path.join(parent, dir, ...leaf);
      if (existsSync(p)) out.push(p);
    }
  }
  return out;
}

/**
 * Depth is capped because `workspaceStorage` fans out into thousands of
 * directories and the interesting thing is always a new folder near the top,
 * not a leaf twenty levels down.
 */
function walk(dir, depth, into) {
  if (depth < 0) return;
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      walk(full, depth - 1, into);
      continue;
    }
    try {
      const st = statSync(full);
      into.set(full, `${st.size}:${Math.round(st.mtimeMs)}`);
    } catch {
      /* vanished between readdir and stat */
    }
  }
}

function snapshot() {
  const map = new Map();
  for (const r of roots()) walk(r, 6, map);
  return map;
}

const store = path.join(
  process.env.TEMP ?? os.tmpdir(),
  "copilot-dash-storage-snapshot.json",
);

const mode = process.argv[2] ?? "diff";

if (mode === "save") {
  const snap = snapshot();
  mkdirSync(path.dirname(store), { recursive: true });
  writeFileSync(store, JSON.stringify([...snap]), "utf8");
  console.log(`baseline: ${snap.size} files across ${roots().length} roots`);
  console.log(`saved to ${store}`);
  console.log("\nnow enable the setting, reload the window, send one chat message,");
  console.log("then run:  node scripts/storage-diff.mjs diff");
} else {
  if (!existsSync(store)) {
    console.error(`no baseline — run \`node scripts/storage-diff.mjs save\` first`);
    process.exit(1);
  }
  const before = new Map(JSON.parse(readFileSync(store, "utf8")));
  const after = snapshot();

  const added = [];
  const changed = [];
  for (const [file, sig] of after) {
    const prev = before.get(file);
    if (prev === undefined) added.push(file);
    else if (prev !== sig) changed.push(file);
  }

  const show = (label, list) => {
    console.log(`\n${label}: ${list.length}`);
    // Group by directory — a new feature shows up as a cluster, not a file.
    const byDir = new Map();
    for (const f of list) {
      const d = path.dirname(f);
      byDir.set(d, (byDir.get(d) ?? 0) + 1);
    }
    for (const [dir, n] of [...byDir].sort((a, b) => b[1] - a[1]).slice(0, 25)) {
      console.log(`  ${String(n).padStart(4)}  ${dir}`);
    }
  };

  show("added", added);
  show("modified", changed);
  console.log(`\n${before.size} files before, ${after.size} after`);
}
