# Copilot Flight Recorder

A local dashboard for GitHub Copilot usage: sessions, transcripts, tool calls,
models, context fill, tokens, cost and AI credits. It reads log files Copilot
has already written on this machine. Nothing leaves the laptop, and nothing is
ever written back to your editor.

A VS Code extension. TypeScript · React 19 · Tailwind v4 · shadcn/ui · esbuild.

---

## Some Highlights

The dashboard brings Copilot usage, agent activity, model metadata and telemetry
health into one local view.

| Sessions overview | Agent activity |
| --- | --- |
| ![Sessions overview showing credits, tokens, sessions, turns and tool calls](media/sessions.png) | ![Agent activity showing wait time, first-token latency, files changed, shell commands and tool rounds](media/activity.png) |

| Models and rates | Health and telemetry setup |
| --- | --- |
| ![Models and rates table showing observed models, billing source and token limits](media/models.png) | ![Health page showing debug logging setup and recent recorded sessions](media/health.png) |

### Session drill-down

![Session detail showing token meters, model context usage and the transcript](media/session-drilling.png)

The extension icon used by the dashboard is available at
[media/icon.png](media/icon.png).

---

## Quick start

Requires VS Code 1.96 or newer, Node 20 or newer to build, and at least one
Copilot Chat session recorded by VS Code, Insiders, VSCodium or Cursor.

```bash
npm install && npm run package
```

That writes `gh-copilot-dashboard-<version>.vsix`. Install it:

```bash
code --install-extension gh-copilot-dashboard-0.1.0.vsix
```

Then run **Copilot Flight Recorder: Open Dashboard** from the Command Palette.
There is no configuration step and no sign-in — the extension discovers your
editors and their session files when the panel opens. If the sessions list is
empty, the Health page tells you what it looked for and where.

Nothing is served over a port and nothing listens on the network; the panel
talks to the extension host over `postMessage`.

| Script | What it does |
| --- | --- |
| `npm run compile` | Build `dist/` once |
| `npm run dev` | Rebuild on change |
| `npm run package` | Production build, then `vsce package` |
| `npm run harness` | Run the webview in a browser on `127.0.0.1:5175` |
| `npm run smoke` | Exercise every RPC handler without an editor |
| `npm run smoke:debug` | Same, for the agent debug log reader |
| `npm run check:docs` | Verify every link in the Markdown resolves |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm run icon` | Regenerate `media/icon.png` |

Press <kbd>F5</kbd> in this repo to launch an Extension Development Host with
the extension loaded.

### Architecture

| Piece | Where | What it does |
| --- | --- | --- |
| Extension host | `src/host/` | Reads the files, answers RPC, watches for changes |
| Webview | `src/webview/` | The UI, a router, and a shared request cache |
| Readers | `src/lib/` | Unchanged by the port — plain Node, no editor API |
| Contract | `src/lib/protocol.ts` | The ten methods both sides compile against |

Messages cross as JSON, so anything the readers produce that JSON cannot carry
(a `Map`, a `Date`) is flattened in `protocol.ts` on the way out.

---

## Releasing a new version

### Don't package to iterate

Packaging is the slow path. `npm run dev` watches and rebuilds into `dist/`;
press <kbd>F5</kbd> to launch an Extension Development Host against it.
`Ctrl+R` in that window picks up host changes, and closing and reopening the
panel picks up webview changes. For UI-only work, `npm run harness` skips VS Code
entirely. Package only when you actually want to install a build.

### The loop

**1. Bump the version.** VS Code identifies an extension by
`publisher.name` — here `bikramgc.gh-copilot-dashboard` — and only the version
distinguishes builds, so this step is not optional.

```bash
npm version minor --no-git-tag-version
```

`patch` for fixes, `minor` for new capability, `major` for a break. Drop the flag
to get a version commit and a git tag as well. `npx vsce package minor` does the
bump and the packaging in one step, but it calls `npm version` internally, so it
creates a commit and a tag and needs a clean working tree.

**2. Package.**

```bash
npm run package
```

Writes `gh-copilot-dashboard-<version>.vsix`. The `vscode:prepublish` hook runs
the production build first, so a stale `dist/` cannot ship.

**3. Install over the old one.**

```bash
code --install-extension gh-copilot-dashboard-0.2.0.vsix --force
```

**4. Reload.** `Developer: Reload Window` — an upgraded extension host is not
swapped into a running window.

Installing the same version twice reports "already installed" and does nothing;
`--force` overrides that. Bumping is still more reliable, because a real version
change stops the panel's cached webview state disagreeing with the code running
behind it. To start clean:

```bash
code --uninstall-extension bikramgc.gh-copilot-dashboard
```

### Before shipping

```bash
npm run typecheck && npm run lint && npm run smoke && npm run check:docs
```

### Not set up yet

- **No `CHANGELOG.md`.** vsce renders one as a tab on the extension detail page.
- **No `LICENSE` file.** `package.json` claims MIT with nothing backing it;
  vsce warns, and the Marketplace rejects it.
- **`publisher` is a placeholder.** Publishing needs a publisher ID registered
  against an Azure DevOps organisation and a PAT, then `vsce publish`. Installing
  a `.vsix` locally needs none of that.
- **No git tags.** `*.vsix` is gitignored, so there is currently no way back from
  a built extension to the source that produced it. Letting
  `npm version` create the tag fixes that.

---

## What it reads

Everything comes from files already on disk. All reading happens in the
extension host; the webview receives only what a panel is about to render, and
the heaviest payloads (full tool output, the per-turn wire) are fetched on
demand rather than shipped with the page.

| Source | Path | What it provides |
| --- | --- | --- |
| **Chat session files** | `<editor>/User/workspaceStorage/<hash>/chatSessions/*.jsonl` | The primary source: turns, tokens, models, tool calls, prompts, tool output |
| **Empty-window sessions** | `<editor>/User/globalStorage/emptyWindowChatSessions/` | Sessions from a window opened with no folder |
| **Workspace names** | `workspaceStorage/<hash>/workspace.json` | Resolves a storage hash back to a readable folder name |
| **Transcripts** | `workspaceStorage/<hash>/GitHub.copilot-chat/transcripts/*.jsonl` | Per-tool-call start times and durations. Only some extension versions write these; absent is normal |
| **Model catalog** | `models.json` in the extension's debug-log folder | The rates and limits Copilot itself fetched, used to flag drift in this repo's rate table |
| **Agent debug log** | `workspaceStorage/<hash>/GitHub.copilot-chat/debug-logs/<sessionId>/` | Opt-in. The base system prompt, the tool definitions, measured time to first token, the cache split, hook runs, and Copilot's own metered usage |
| **Editor settings** | `<editor>/User/settings.json` | OTel configuration, for the Health page |
| **OTel export** | Whatever `…otel.outfile` points at | Optional. Cache read/write split, per-call timings, system prompt and tool schemas |

`<editor>` is `%APPDATA%\Code` on Windows, `~/Library/Application Support/Code`
on macOS and `$XDG_CONFIG_HOME/Code` on Linux, with sibling folders for
`Code - Insiders`, `VSCodium` and `Cursor`.

None of these formats are documented, and several contradict the documentation
that does exist. [docs/data-sources.md](docs/data-sources.md) records what they
actually contain, the traps that cost the most time, and how to re-derive all of
it when a Copilot release moves the ground.

When a session exists as both `.json` (pre-1.109) and `.jsonl`, the `.jsonl`
wins — the older file is a stale leftover.

---

## Pages

### Sessions — `#/`

The landing page. A range control (30d / 90d / 1y / All) scopes every figure and
chart on it at once.

**KPI row** — AI credits (with the USD equivalent and any bring-your-own-key
spend alongside), tokens logged, sessions, turns and tool calls. Credits, tokens
and turns carry a sparkline; all five carry a percentage delta against the
immediately preceding window of the same length. "All" has no baseline behind
it, so its deltas are omitted rather than compared against a partial period.

**Charts**

| Chart | Answers |
| --- | --- |
| Activity | Tokens, cost or turns over time — switchable |
| Token mix | Where the spend comes from: fresh input, cached input, output |
| Workspaces by cost | Which projects consume the budget (top 8) |
| Tool usage | Calls by category — Read, Edit, Bash, MCP, … |
| Models | Turns per model, with Copilot spend alongside |

**Session table** — free-text search over title, workspace and surface, plus
filters for workspace, model and status, and sorting by last update, credits,
tokens, turns or tool calls.

A setup banner appears above all of this whenever some Copilot surface is not
recording per-request telemetry, naming the surface and the specific reason. It
is dismissible, and stays dismissed until the set of surface states actually
changes — a banner that reappears every load stops being read.

### Activity — `#/activity`

The same sessions read for a different question: not what the agent *spent*, but
what it *did* and how long it took. Also range-scoped.

- **Latency** — turn duration and time-to-first-token distributions, slowest
  models by median (models with 3+ turns only), and agent loop depth in
  tool-call rounds per turn.
- **What changed** — files by extension with rollbacks shown alongside edits,
  and the most-rewritten files across every workspace. An undone edit is a
  quality signal, not just churn.
- **Shell** — commands grouped by verb with non-zero exit counts, and total
  execution time by command.
- **Reliability** — turns that did not finish cleanly, broken down by outcome
  (cancelled, rate-limited, quota exceeded, length, filtered, failed); what
  filled the prompt; context compaction; subagent runs; plan completion; and
  model effort.
- **Rhythm** — a weekday × hour heatmap of when you actually work, and which
  Copilot Chat extension versions were seen.

When an OTel export exists, a measured-metrics panel is appended with figures
taken from the export's own histograms rather than derived from the session
files.

### Session detail — `#/sessions/<id>`

**Header** — status (live / idle / ended), workspace, surface, model, duration,
and the session's credits, tokens, turns and tool calls, with input / cached /
output token meters. A session is **live** if touched in the last 15 minutes,
**idle** within 24 hours, **ended** after that.

**Left rail** — every model used with its prompt and output limits and a
bring-your-own-key marker; a radial context-fill gauge; the cost breakdown; the
tools used with call counts; and the source file path, including a count of any
unreadable records that were skipped.

**Transcript** — the turn-by-turn exchange. Each assistant turn shows its model,
tokens, cost, time-to-first-token, duration, prompt size and tool-call rounds.
Behind a disclosure on each turn:

- **What was sent** — the rendered user message, global context, any custom chat
  mode instructions, and each part's share of the prompt.
- **Agent loop** — each round's thinking, response and tool calls, with full
  arguments and results.
- **Compaction** — when the conversation was summarised mid-turn, which model
  did it and what it produced.

Tool arguments and results are excerpted in the page and fetched in full only
when you open one. A single tool result reaches 589k characters and one session
totals 6.4M, so shipping it all up front would put megabytes behind panels that
start collapsed.

**Agent debug log** — present only for sessions recorded with
[file logging on](#githubcopilotchatagentdebuglogfileloggingenabled). Four views
over one selection; picking a row in the trace or the event stream opens it in
the same detail panel.

- **Trace** — every span on one session-wide time axis, grouped by exchange.
  Position carries as much as length: a gap between bars is the agent thinking.
- **Metrics** — per-call token stack with the cached share drawn inside the
  input bar, time-to-first-token against total duration, slowest tool calls, and
  the fixed context overhead. Includes `copilotUsageNanoAiu`, Copilot's own
  metered usage, reported in its own unit rather than converted — see
  [Accuracy](#accuracy).
- **Events** — the chronological record stream, filterable by type and
  searchable across attribute text.
- **Context** — the base system prompt, and every tool definition ranked by what
  it costs. A single MCP server can outweigh the entire system prompt.

Record attributes are excerpted the same way tool output is, with the full text
one call away.

### Models — `#/models`

Three tables:

1. **Seen on this machine** — every model observed, its raw id, whether it bills
   to Copilot credits or your own key, its prompt and output limits, and turn
   count. Limits come from the editor's own model metadata in the session files,
   so this works offline with no Copilot API token.
2. **Copilot model catalog** — the catalog Copilot itself fetched, when
   `models.json` is present. Any rate that differs from what this dashboard is
   actually charging with is highlighted in amber with the configured value in
   brackets — a fast way to spot that `model-pricing.json` has gone stale.
3. **Rate table** — the rates this repo prices with, per 1M tokens.

### Health — `#/settings/health`

What each Copilot surface on this machine is recording, and how to change it.
Per surface: OTel state (`off`, `misconfigured`, `on-no-data`, `remote-only`,
`on`) with the specific reason, whether content capture is on, the settings and
output paths, and the newest signal time.

Below that: what you get without OTel, copy-paste setup blocks for VS Code and
the Copilot CLI, a table explaining what each setting key does, a breakdown of
what the export actually contains, and a diagnostics dump.

This page never writes to your settings or shell profile. It shows you the block
and you apply it yourself.

### Everywhere

- **⌘K / Ctrl+K** — command palette; jump to any session by title, or to the
  Sessions, Models and Health pages.
- **Live indicator** — the extension host watches session files and pushes when
  one changes, which drops the cached data and refetches, so an in-flight Copilot
  session appears without a manual reload.
- **Theme toggle** — cycles auto / graphite / daylight. On auto it follows the
  editor's light-dark preference and switches with it; an explicit choice pins
  and persists to `localStorage`.

---

## Host RPC

The panel holds no data of its own. Everything it renders it asks the extension
host for over `postMessage`, against the contract in
[protocol.ts](src/lib/protocol.ts) — which both sides compile against, and which
carries no runtime imports so the webview bundle can include it.

| Method | Returns |
| --- | --- |
| `sessions.list` | `{ sessions, stats, now }` — every summary (no message bodies), aggregates, and one clock read |
| `sessions.get` | One full `Session`, message bodies included. `null` if unknown |
| `sessions.wire` | Rendered prompt, agent rounds and tool payloads for one turn |
| `sessions.tool` | Untruncated arguments and result for one tool call |
| `sessions.debugLog` | The parsed agent debug log: trace, requests, tool calls, sidecars |
| `sessions.debugRecord` | Untruncated attributes for one debug-log record |
| `otel.index` | The parsed OTel export |
| `otel.statuses` | OTel configuration per editor surface |
| `models.catalog` | The model catalog Copilot itself fetched |
| `host.env` | Platform facts the webview cannot read for itself |

The host also pushes `sessions.changed` unprompted when a session file moves. It
polls the `stat` metadata the discovery layer already collects every 4 seconds
rather than holding a watcher over the whole of `workspaceStorage`, which is
thousands of files and mostly inert.

Messages cross as **JSON, not structured clone** — a `Map` or a `Date` does not
survive. `OtelIndex.bySession` is flattened on the way out for exactly this
reason. The heaviest payloads (full tool output, one turn's wire, one debug
record) are fetched on demand rather than shipped with the page: a single
session reaches 6.4M characters of tool output.

`npm run smoke` exercises all ten methods against the local corpus and asserts
each response survives a JSON round trip.

The `Session` and `SessionSummary` shapes are defined in
[types.ts](src/lib/types.ts).

---

## Configuration

There is no config file to write. One setting, a handful of environment
variables the CLI already uses, and one JSON file are all that exist.

### `github.copilot.chat.agentDebugLog.fileLogging.enabled`

Not a setting of this extension — it belongs to Copilot Chat, and it is the one
worth turning on. It writes an event stream per session, with the base system
prompt and the full tool definitions as sidecars beside it. Those two are the
things the session files never record, and the OTel `file` exporter cannot
deliver either: content rides on spans and that exporter emits none.

```json
"github.copilot.chat.agentDebugLog.fileLogging.enabled": true
```

The logger is constructed when the window starts, so this does nothing until
**Developer: Reload Window**. A `session_start` record is written either way,
which makes an un-reloaded window look like it is working — the Health page
reports the three most recent sessions so the difference is visible.

### `copilotFlightRecorder.otelFile`

Read a specific OTel JSONL export instead of the discovered one — a Copilot CLI
run from another machine, a file pulled out of a collector, or a fixture. It
overrides the surface table on the Health page and takes effect without a
reload.

```json
"copilotFlightRecorder.otelFile": "C:\copilot-otel\copilot-otel.jsonl"
```

`COPILOT_DASH_OTEL_FILE` still works for the `npm run harness` and
`npm run smoke` paths, which run outside the editor. Inside the editor the
setting wins, because an extension host cannot be given a per-window
environment.

### Copilot CLI OTel variables

Read from the process environment to determine CLI status:
`COPILOT_OTEL_ENABLED`, `COPILOT_OTEL_EXPORTER_TYPE`,
`COPILOT_OTEL_FILE_EXPORTER_PATH`, `OTEL_EXPORTER_OTLP_ENDPOINT`,
`OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT`.

### `src/config/model-pricing.json`

Rates as data, not code. `effectiveFrom` dates the table, `creditUsd` sets the
credit conversion (currently `0.01`), and each model entry carries a `match`
prefix, vendor, display name and one or more tiers. A tier may set `maxInput` to
mark a long-context threshold with its own rates.

Add a model by adding an entry. The Models page will flag it if your value
disagrees with the catalog Copilot fetched.

---

## How the numbers are derived

**Tokens come from Copilot itself.** Each request records
`result.metadata.promptTokens` and `outputTokens`. Model limits are embedded in
each session's `inputState.selectedModel.metadata`. So tokens, cost and context
fill are real without OTel and without a Copilot API token.

**When a session has no recorded counts**, a cheap character heuristic fills in,
the figures are labelled estimated in the UI, and they are **excluded from every
billing total**. Estimates structurally miss the system prompt and tool schemas,
so they read low no matter how exact the tokenizer is — precision there would be
false comfort.

**Bring-your-own-key turns are separated.** Models served through
`aitk-foundry/…` or `azure/…` endpoints bill to your own provider account, never
to Copilot. They are priced with the public rate for that model as a reference
figure, shown separately, and kept out of the credit total.

**Context fill measures `promptTokens`**, which is per-request and stays under
the model's prompt limit — not the billed total, which accumulates.

**Caching is in-process**, keyed on path + mtime + size, which changes exactly
when a file does. A cold parse of ~167 files is roughly 1.8s, warm roughly 30ms.
Session summaries are cached unbounded; full sessions carry message bodies, so
only 12 stay resident.

### Accuracy

These numbers are an estimate and will not match a GitHub invoice exactly. Known
gaps:

- Without OTel or a debug log the cache split of a request's own prompt is
  unknown, so it is all attributed to uncached input — the **most expensive**
  reading, so cost skews high rather than flattering.
- Cache **writes** are never recorded without OTel.
- Code completions and next-edit suggestions are not billed as AI credits and
  are not in these files.
- Copilot code review does not disclose its model.
- BYOK figures depend on your actual Azure/Foundry contract.

Cross-check against `/usage` in the Copilot CLI before trusting any figure.

**One figure here is not an estimate.** The agent debug log records
`copilotUsageNanoAiu` per request — Copilot's own meter, the only vendor-sourced
cost figure anywhere on disk. It is shown raw rather than folded into the credit
totals, because it is not a token multiple: across a captured session it moved
*against* input tokens, so cache discounts evidently dominate and a divisor
inferred from one session would be a guess with a measurement's authority. If you
want the conversion, calibrate it against a billing statement over a known
period; the per-call figures are in the Metrics tab and the reasoning is in
[data-sources.md](docs/data-sources.md#copilotusagenanoaiu).

---

## What OpenTelemetry adds

OTel is **optional**. The dashboard's core — tokens, cost, context fill,
transcripts, tool calls and their output — works without it. Turning it on adds:

- the cache read/write split of each prompt,
- per-tool-call timings,
- the **base system prompt** and **tool definition schemas**, which the session
  files never record the text of, only the share of the prompt they occupy,
- measured metric histograms on the Activity page.

The Health page walks through enabling it. Two caveats worth knowing before you
do: content capture records your source code and prompts in plaintext, so keep
the output file local; and it cannot fill in the past — sessions already
recorded without counts stay estimated forever.

Note that the `file` exporter emits only log records and metrics, never spans —
and prompt content rides on spans. To actually capture the system prompt and
tool definitions you need `"exporterType": "otlp-http"` pointed at a collector.
The Health page detects this exact case and says so.

---

## Layout

```
src/
├── host/                                 # extension host — Node, has `vscode`
│   ├── extension.ts                      # panel lifecycle, CSP, message pump
│   ├── rpc.ts                            # the ten handlers
│   └── watcher.ts                        # session-file change polling
├── webview/                              # the panel — a browser, no Node
│   ├── main.tsx                          # mount, route restore, theme
│   ├── app.tsx                           # route table
│   ├── router.tsx                        # hash router (usePathname, Link)
│   ├── use-rpc.ts                        # shared request cache
│   ├── data-gate.tsx                     # loading / error / empty states
│   ├── globals.css  fonts.css  index.css
│   └── routes/                           # shell, sessions, activity, models,
│                                         # session-detail, health
├── lib/
│   ├── protocol.ts                       # the contract both sides compile to
│   ├── discovery/paths.ts                # per-OS editor + session discovery
│   ├── readers/
│   │   ├── vscode-session-reader.ts      # op-log replay + normalisation
│   │   ├── debug-log.ts                  # agent debug log: trace + sidecars
│   │   ├── wire.ts                       # prompt render, rounds, tool payloads
│   │   ├── insights.ts                   # edits, shell, loop depth, outcomes
│   │   ├── transcript.ts                 # per-tool timings, when written
│   │   ├── otel.ts  otel-metrics.ts      # OTel export index + histograms
│   │   ├── model-catalog.ts              # Copilot's own models.json
│   │   └── fields.ts                     # defensive field access
│   ├── pricing/engine.ts                 # model id parsing, tiers, credits
│   ├── tools/taxonomy.ts                 # raw tool id -> name -> category
│   ├── health/otel-status.ts             # OTel detection per surface
│   ├── analytics.ts                      # range scoping + chart aggregation
│   ├── store.ts                          # caching, stats, request clock
│   └── types.ts                          # Session, Message, TokenUsage, …
├── components/
│   ├── debug/                            # trace waterfall, record detail,
│   │                                     # metrics, event stream, context
│   ├── charts/                           # area, bar list, distribution,
│   │                                     # heatmap, radial gauge, sparkline,
│   │                                     # token stack, chart card
│   └── ui/                               # shadcn primitives
└── config/model-pricing.json             # rates as data, with effectiveFrom

build.mjs                                 # esbuild × 2 + tailwind + fonts
scripts/                                  # harness, smoke tests, format probes
```

`src/lib/` is read by the host. Only `protocol.ts` is imported by both — a
*value* imported from a reader into a webview component drags `node:fs` into the
browser bundle and the build fails. Types are fine; `import type` is erased.

---

## Implementation notes

Traps in the file format. All of these cost real debugging time and are easy to
get wrong if you touch the reader.

1. **The op log repeats records — counting rows overstates usage.** The editor
   re-serialises a part as it progresses, appending each write rather than
   replacing the previous entry. Across a 167-session corpus that is **12,264
   tool invocation records for 7,578 real calls** (a 38% overstatement) and
   1,187 duplicated prose chunks, which render as repeated sentences. Tool calls
   are collapsed on `toolCallId` (unique per invocation, so a genuine repeat
   keeps its own id) and adjacent identical text chunks are dropped. A chunk
   that is a longer version of the one before it supersedes it rather than being
   appended.

2. **`summaries[]` are background compaction calls, not per-round usage.** When
   the conversation outgrows the window, Copilot runs a separate model call to
   summarise it and records that call's own usage. It is genuinely billable, but
   folding its `cached_tokens` into the request inflates cache reads and pushes
   context fill over 100%. It is counted as additional usage, separately.

3. **Replayed arrays can be sparse.** A `kind:1` op can set an index past the
   current array length, leaving holes. Iterating without a null guard throws.

4. **File edits leave empty ``` fences.** An inline edit writes a pair of bare
   code fences around a `textEditGroup` whose content lives elsewhere; rendered
   verbatim they show up as stray backticks.

### Rendering

There is no server render, so the hydration hazards this app was originally
built around are gone — `createRoot`, not `hydrateRoot`, and no
`suppressHydrationWarning` anywhere. What replaced them is the opposite problem:
every route now starts empty and fills in, so each needs a first paint and a
failure path. That lives in [data-gate.tsx](src/webview/data-gate.tsx) rather
than being scattered through the routes.

`sessions.list` costs seconds on a large corpus and nearly every view wants it,
so [use-rpc.ts](src/webview/use-rpc.ts) shares one in-flight request across
every component that asks. That is what replaces the single server pass which
used to memoise it across the layout and the page.

Timestamps still go through [time.tsx](src/components/time.tsx): `now` is read
once by the host and handed to the client, so every "live" and "today" boundary
on a page agrees with the totals computed against the same instant.

Counters animate via `requestAnimationFrame` **with a timer fallback** — rAF is
suspended in a background or non-compositing tab, which would otherwise strand
every figure at zero. The same reasoning applies to the theme-switch class.

### Design system

The chrome is deliberately futuristic: deep cool surfaces, glass panels, an
ambient aurora, staggered entrance motion, a ⌘K palette. The **data marks are
deliberately not** — glow, gradients and saturation stop at the edge of a chart,
because a bloom around a bar changes its apparent size.

Series colours are the validated categorical slots in fixed order — blue
`#3987e5` → orange `#d95926` → aqua `#199e70` — checked with a palette validator
against this app's own dark surface, not chosen by eye. The obvious "futuristic"
pick (sky/violet/amber) **fails**: violet↔blue separate by only ΔE 5.2 under
deuteranopia, and all three sit outside the dark lightness band. The shipped
order clears every gate with a worst adjacent CVD ΔE of 9.4.

Rules the charts hold to:

- Colour follows the entity, never its rank — filtering never repaints
  survivors.
- One series → one colour. Nominal categories (tools, workspaces) get a single
  hue, never a value-ramp, which would double-encode length as colour.
- Status colours (`good` / `warning` / `critical`) are reserved for state and
  are never reused as a series colour.
- 2px surface gaps separate stacked segments; no borders drawn around marks.
- Hairline solid gridlines, never dashed. Labels wear text tokens, not series
  colours.
- Every chart has a table view — a tooltip is never the only way to read a
  value.
- All motion is disabled under `prefers-reduced-motion`.

---

## Design decisions worth knowing

- **No Copilot CLI reader.** There is no CLI data on this machine to parse or
  verify against (no `session-state/`, no `session-store.db`), and shipping an
  unexercised parser for a format that changes between releases is worse than
  not shipping one. The reader interface and the `Surface` type already
  accommodate it; [lib/readers/](src/lib/readers/) is where it goes.
- **No `better-sqlite3` / SQLite cache.** `state.vscdb` only holds titles and
  timestamps, both already in the `.jsonl`. A
  `globalStorage/github.copilot-chat/session-store.db` *does* exist (96 KB plus
  WAL) and has not been explored — see
  [Not read](docs/data-sources.md#not-read). Staying out of SQLite keeps a
  native build step out of the extension bundle.
- **Estimation is a character heuristic, not `gpt-tokenizer`.** See
  [How the numbers are derived](#how-the-numbers-are-derived).

## Status

Built and verified against real local data — 173 sessions across 28 workspaces:
discovery, VS Code reader, transcripts and tool payloads, sessions list, session
detail, activity, models and catalog, pricing, OTel health and metrics, live
refresh, and the agent debug log with its trace, metrics, event stream and
context views.

Not built: **Copilot CLI reader** — no CLI data exists on this machine to verify
against. **OTel span reader** — the `file` exporter emits no spans, so there is
nothing to test against; the agent debug log supersedes the need. **Session-list
badging for debug logs** — telling which of 173 sessions have one means parsing
each `main.jsonl`, so the Health page reports the three most recent instead.

Not published to the Marketplace: `publisher` in `package.json` is a placeholder.
Installing the `.vsix` locally needs nothing further.
