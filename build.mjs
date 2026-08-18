/**
 * Builds the extension.
 *
 * Three outputs, because they run in three different places:
 *
 *   dist/host.js     the extension host — Node, CommonJS, `vscode` resolved by
 *                    the runtime rather than bundled
 *   dist/webview.js  the panel — a browser bundle with no Node builtins
 *   dist/webview.css Tailwind's output, plus the font files it points at
 *
 * `node build.mjs --watch` rebuilds on change. `--production` minifies and
 * drops the sourcemaps.
 */
import { cp, mkdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import esbuild from "esbuild";

const root = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(root, "dist");

const watch = process.argv.includes("--watch");
const production = process.argv.includes("--production");

/** `@/x` is `src/x`, the alias the whole codebase is written against. */
const alias = { "@": path.join(root, "src") };

const shared = {
  bundle: true,
  minify: production,
  sourcemap: production ? false : "linked",
  logLevel: "info",
  alias,
};

/**
 * Weights the app actually sets, copied under stable names so `fonts.css` does
 * not have to know the `@fontsource` file naming.
 */
const FONTS = [
  ["@fontsource/space-grotesk", "space-grotesk-latin-400-normal.woff2", "space-grotesk-400.woff2"],
  ["@fontsource/space-grotesk", "space-grotesk-latin-500-normal.woff2", "space-grotesk-500.woff2"],
  ["@fontsource/space-grotesk", "space-grotesk-latin-600-normal.woff2", "space-grotesk-600.woff2"],
  ["@fontsource/space-grotesk", "space-grotesk-latin-700-normal.woff2", "space-grotesk-700.woff2"],
  ["@fontsource/jetbrains-mono", "jetbrains-mono-latin-400-normal.woff2", "jetbrains-mono-400.woff2"],
  ["@fontsource/jetbrains-mono", "jetbrains-mono-latin-500-normal.woff2", "jetbrains-mono-500.woff2"],
  ["@fontsource/jetbrains-mono", "jetbrains-mono-latin-600-normal.woff2", "jetbrains-mono-600.woff2"],
];

async function copyFonts() {
  const out = path.join(dist, "fonts");
  await mkdir(out, { recursive: true });
  for (const [pkg, from, to] of FONTS) {
    const src = path.join(root, "node_modules", pkg, "files", from);
    if (!existsSync(src)) {
      throw new Error(`missing font file: ${src} — run npm install`);
    }
    await cp(src, path.join(out, to));
  }
  console.log(`  fonts    ${FONTS.length} files`);
}

/**
 * Tailwind runs as its own process rather than an esbuild plugin.
 *
 * v4 has no stable programmatic API, and the CLI is what its own docs
 * document, so shelling out is the arrangement least likely to break on a
 * minor bump.
 */
function tailwind() {
  // Invoked through `process.execPath` rather than `npx` so no shell is
  // involved — `spawn` with `shell: true` concatenates rather than escapes,
  // and these paths contain whatever the checkout is named.
  const cli = path.join(root, "node_modules", "@tailwindcss", "cli", "dist", "index.mjs");
  const args = [
    cli,
    "--input",
    path.join(root, "src", "webview", "index.css"),
    "--output",
    path.join(dist, "webview.css"),
  ];
  if (production) args.push("--minify");
  if (watch) args.push("--watch");

  const child = spawn(process.execPath, args, { stdio: "inherit" });

  if (watch) return child;

  return new Promise((resolve, reject) => {
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`tailwind exited ${code}`)),
    );
  });
}

const hostConfig = {
  ...shared,
  entryPoints: [path.join(root, "src", "host", "extension.ts")],
  outfile: path.join(dist, "host.js"),
  platform: "node",
  format: "cjs",
  target: "node20",
  // Supplied by the editor at runtime; bundling it would shadow the real one.
  external: ["vscode"],
};

const webviewConfig = {
  ...shared,
  entryPoints: [path.join(root, "src", "webview", "main.tsx")],
  outfile: path.join(dist, "webview.js"),
  platform: "browser",
  format: "iife",
  target: "es2022",
  jsx: "automatic",
  loader: { ".json": "json" },
  define: { "process.env.NODE_ENV": JSON.stringify(production ? "production" : "development") },
};

async function main() {
  await rm(dist, { recursive: true, force: true });
  await mkdir(dist, { recursive: true });
  await copyFonts();

  if (watch) {
    const contexts = await Promise.all([
      esbuild.context(hostConfig),
      esbuild.context(webviewConfig),
    ]);
    await Promise.all(contexts.map((c) => c.watch()));
    tailwind();
    console.log("watching — ctrl-c to stop");
    return;
  }

  await Promise.all([
    esbuild.build(hostConfig),
    esbuild.build(webviewConfig),
    tailwind(),
  ]);
  console.log("built");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
