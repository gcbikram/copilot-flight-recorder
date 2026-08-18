/**
 * Describes the shape of an Agent Debug Log session folder.
 *
 * Prints record types, attribute names, counts and sizes — never values. The
 * files hold the system prompt, tool schemas and tool output, which is source
 * code and prompts; the shape is the only part worth reading into a terminal.
 *
 *   node scripts/probe-debug-log.mjs <path-to-debug-logs/<sessionId>>
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const dir = process.argv[2];
if (!dir) {
  console.error("usage: node scripts/probe-debug-log.mjs <sessionDir>");
  process.exit(1);
}

const files = readdirSync(dir);
console.log(`${path.basename(dir)} — ${files.length} files\n`);

// ---- main.jsonl ---------------------------------------------------------
const mainPath = path.join(dir, "main.jsonl");
const lines = readFileSync(mainPath, "utf8").split(/\r?\n/).filter(Boolean);

const byType = new Map();
const topKeys = new Set();
const attrKeys = new Set();
const attrsByType = new Map();
let withSpan = 0;
let withParent = 0;

for (const line of lines) {
  let r;
  try {
    r = JSON.parse(line);
  } catch {
    continue;
  }
  const type = r.type ?? r.name ?? "(none)";
  byType.set(type, (byType.get(type) ?? 0) + 1);
  for (const k of Object.keys(r)) topKeys.add(k);
  if (r.spanId) withSpan++;
  if (r.parentSpanId) withParent++;

  const a = r.attrs ?? {};
  let set = attrsByType.get(type);
  if (!set) attrsByType.set(type, (set = new Set()));
  for (const k of Object.keys(a)) {
    attrKeys.add(k);
    set.add(k);
  }
}

console.log(`main.jsonl — ${lines.length} records`);
console.log(`  top-level keys: ${[...topKeys].sort().join(", ")}`);
console.log(`  spanId on ${withSpan}, parentSpanId on ${withParent}\n`);
console.log("  record types:");
for (const [t, n] of [...byType].sort((a, b) => b[1] - a[1])) {
  const attrs = [...(attrsByType.get(t) ?? [])].sort();
  console.log(`    ${String(n).padStart(3)}  ${t}`);
  if (attrs.length) console.log(`         attrs: ${attrs.join(", ")}`);
}

console.log(`\n  all attribute names (${attrKeys.size}):`);
for (const k of [...attrKeys].sort()) console.log(`    ${k}`);

// ---- the sidecar payloads ----------------------------------------------
function describe(value, depth = 0) {
  if (Array.isArray(value)) {
    return `array[${value.length}]${value.length ? " of " + describe(value[0], depth + 1) : ""}`;
  }
  if (value && typeof value === "object") {
    if (depth > 2) return "object";
    return `{ ${Object.keys(value).slice(0, 10).join(", ")} }`;
  }
  return typeof value === "string" ? `string(${value.length})` : typeof value;
}

for (const f of files.filter((f) => f !== "main.jsonl" && f.endsWith(".json"))) {
  const full = path.join(dir, f);
  const kb = (statSync(full).size / 1024).toFixed(1);
  let j;
  try {
    j = JSON.parse(readFileSync(full, "utf8"));
  } catch (err) {
    console.log(`\n${f} (${kb} KB) — unparseable: ${err.message}`);
    continue;
  }
  console.log(`\n${f} (${kb} KB) — ${describe(j)}`);
  if (Array.isArray(j) && j.length) {
    const keys = new Set();
    for (const e of j) if (e && typeof e === "object") for (const k of Object.keys(e)) keys.add(k);
    console.log(`  element keys: ${[...keys].sort().join(", ")}`);
    // For tool definitions specifically, the names are the useful part.
    const named = j.filter((e) => e && typeof e.name === "string").map((e) => e.name);
    if (named.length) {
      console.log(`  names (${named.length}): ${named.slice(0, 20).join(", ")}${named.length > 20 ? " …" : ""}`);
    }
  } else if (j && typeof j === "object") {
    for (const [k, v] of Object.entries(j).slice(0, 12)) {
      console.log(`  ${k}: ${describe(v, 1)}`);
    }
  }
}
