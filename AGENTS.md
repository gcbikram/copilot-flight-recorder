# Copilot Flight Recorder

A VS Code extension. Two bundles, built by `build.mjs`, running in two places
that share no globals:

- `src/host/` — the extension host. Node. Has `fs`, has `vscode`, has no DOM.
- `src/webview/` — the panel. A browser. Has the DOM, has no Node builtins.

`src/lib/` is read by the host. `src/lib/protocol.ts` is the one module both
sides import, so it must stay free of `node:*`, React and the DOM — every
import in it is `import type`, which the bundler erases. Adding a value import
there breaks the webview build.

## Working on it

```bash
npm run compile     # build dist/ once
npm run dev         # rebuild on change
npm run typecheck   # tsc --noEmit
npm run lint
```

To see a UI change, use `npm run harness` — it serves the real bundle in a
browser against the real handlers, and can be driven from a script. An
Extension Development Host (<kbd>F5</kbd>) is the fallback when the change is
in `src/host/`.

`npm run smoke` exercises every RPC handler against the local corpus and
asserts each response survives a JSON round trip. `npm run smoke:debug` does the
same for the agent debug log and prints what the reader made of each session.
Run both after touching anything under `src/lib/readers/`.

`npm run check:docs` verifies every link in the Markdown still resolves — file
paths in prose have no compiler behind them, so a moved file leaves a link that
looks fine and is not.

The formats the readers parse are undocumented by Microsoft and several
contradict the docs that do exist. What they actually contain, and how to
re-derive it when a release breaks a reader, is in
[docs/data-sources.md](docs/data-sources.md). Read it before changing a reader.

## Things that will bite

- Messages cross as JSON, not structured clone. A `Map` or a `Date` silently
  becomes `{}` or a string. `protocol.ts` flattens the ones that occur.
- The webview CSP admits no remote origin. Fonts, images and scripts must be
  bundled and referenced through `asWebviewUri`.
- Reading `GitHub.copilot-chat`'s storage is unsupported by VS Code — there is
  no API for another extension's chat sessions. It can break on any Copilot
  release.
- A value imported from `src/lib/readers/*` into a webview component drags
  `node:fs` into the browser bundle and the build fails. Types are fine —
  `import type` is erased. Shared predicates belong in `protocol.ts`.
- In the agent debug log, `session_start` is written whether or not logging is
  enabled and again on reopen, and `turnId` numbers agent-loop iterations rather
  than exchanges. Both look like something they are not; see `debug-log.ts`.
- Declared `extensionKind: ["workspace"]`. In a remote window it runs on the
  remote host and reads that machine's sessions, which is the intent.
