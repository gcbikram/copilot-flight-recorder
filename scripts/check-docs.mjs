/**
 * Verifies that every link in the Markdown docs still resolves.
 *
 * Docs rot silently: a path in prose has no compiler behind it, so a file that
 * moves leaves a link that looks fine and is not. This is the compiler.
 *
 * Checks relative links point at files that exist, and in-page anchors match a
 * heading in the same document. External URLs are left alone — reaching the
 * network to lint a README would make the check flaky for no gain.
 */
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DOCS = ["README.md", "AGENTS.md", "docs/data-sources.md"];

/** GitHub's slug rules, near enough: lowercase, drop punctuation, spaces to dashes. */
function slug(heading) {
  return heading
    .toLowerCase()
    .replace(/`/g, "")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

let failures = 0;

for (const doc of DOCS) {
  const full = path.join(root, doc);
  if (!existsSync(full)) {
    console.log(`  MISSING  ${doc}`);
    failures++;
    continue;
  }

  const text = readFileSync(full, "utf8");
  const dir = path.dirname(full);
  const headings = new Set(
    [...text.matchAll(/^#{1,6} (.+)$/gm)].map((m) => slug(m[1])),
  );

  let checked = 0;
  for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^(https?:|mailto:)/.test(target)) continue;
    checked++;

    const [filePart, anchor] = target.split("#");

    if (!filePart) {
      // Same-document anchor.
      if (!headings.has(anchor)) {
        console.log(`  BROKEN   ${doc} → #${anchor}`);
        failures++;
      }
      continue;
    }

    const resolved = path.resolve(dir, filePart.replace(/:\d+$/, ""));
    if (!existsSync(resolved)) {
      console.log(`  BROKEN   ${doc} → ${filePart}`);
      failures++;
      continue;
    }

    // A cross-document anchor has to exist in that document.
    if (anchor && filePart.endsWith(".md")) {
      const otherHeadings = new Set(
        [...readFileSync(resolved, "utf8").matchAll(/^#{1,6} (.+)$/gm)].map((m) =>
          slug(m[1]),
        ),
      );
      if (!otherHeadings.has(anchor)) {
        console.log(`  BROKEN   ${doc} → ${filePart}#${anchor}`);
        failures++;
      }
    }
  }
  console.log(`  ${failures === 0 ? "ok  " : "    "}     ${doc.padEnd(24)} ${checked} links`);
}

if (failures > 0) {
  console.log(`\n${failures} broken link(s)`);
  process.exit(1);
}
console.log("\nall links resolve");
