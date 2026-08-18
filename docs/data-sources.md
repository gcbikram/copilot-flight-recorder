# Data sources

Everything this extension shows is read from files Copilot has already written.
None of those formats are documented by Microsoft, and several of them contradict
the documentation that does exist. This page records what they actually contain,
what they only appear to contain, and how to re-derive all of it when a Copilot
release moves the ground.

Observed against **copilot-chat 0.61.0 / VS Code 1.133.0**, Windows. Treat every
claim here as expiring.

---

## Where things live

`<editor>` is `%APPDATA%\Code` on Windows, `~/Library/Application Support/Code`
on macOS, `$XDG_CONFIG_HOME/Code` on Linux — with siblings for `Code - Insiders`,
`VSCodium` and `Cursor`. Discovery is in [paths.ts](../src/lib/discovery/paths.ts).

| Source | Path | Reader |
| --- | --- | --- |
| Chat sessions | `User/workspaceStorage/<hash>/chatSessions/*.jsonl` | [vscode-session-reader.ts](../src/lib/readers/vscode-session-reader.ts) |
| Empty-window sessions | `User/globalStorage/emptyWindowChatSessions/` | same |
| Workspace names | `User/workspaceStorage/<hash>/workspace.json` | [paths.ts](../src/lib/discovery/paths.ts) |
| Tool timings | `.../GitHub.copilot-chat/transcripts/<sessionId>.jsonl` | [transcript.ts](../src/lib/readers/transcript.ts) |
| **Agent debug log** | `.../GitHub.copilot-chat/debug-logs/<sessionId>/` | [debug-log.ts](../src/lib/readers/debug-log.ts) |
| Model catalog | `.../debug-logs/<sessionId>/models.json` | [model-catalog.ts](../src/lib/readers/model-catalog.ts) |
| Editor settings | `User/settings.json` (JSONC) | [otel-status.ts](../src/lib/health/otel-status.ts) |
| OTel export | wherever `…otel.outfile` points | [otel.ts](../src/lib/readers/otel.ts) |

Three session ids exist for one conversation and they are **not** interchangeable
— the file name, `spanContext.traceId` in the OTel export, and the span a
`user_message` opens in the debug log. Only the file name is stable across
sources.

---

## Agent debug log

The richest source, and the only one carrying the base system prompt and the tool
definitions. Off by default:

```json
"github.copilot.chat.agentDebugLog.fileLogging.enabled": true
```

**The setting alone does nothing.** The logger is constructed when the window
starts, so it takes effect only after `Developer: Reload Window`. See
[Traps](#traps) — this one is designed to mislead.

### Layout

```
debug-logs/<sessionId>/
├── main.jsonl              the event stream
├── models.json             the catalog Copilot fetched (54 models)
├── system_prompt_0.json    { content: "<json>" } → [{ type, content }]
└── tools_0.json            { content: "<json>" } → [{ type, name, description, parameters }]
```

Both sidecars wrap their real payload as a JSON string inside `content`, so they
need parsing twice. The `_0` suffix is a request index, but every request in a
captured session referenced the same pair — they are written **once per session,
not per turn**. A session is therefore ~245 KB of sidecar, not 245 KB × turns.

### `main.jsonl` records

Every line: `{ v, ts, dur, sid, type, name, spanId, parentSpanId?, status, attrs }`.
`v` was `1`. Counts below are from one 3-exchange session.

| Type | n | Attributes |
| --- | --- | --- |
| `llm_request` | 3 | `model`, `inputTokens`, `cachedTokens`, `outputTokens`, `maxTokens`, `ttft`, `copilotUsageNanoAiu`, `responseId`, `requestShape`, `requestOptions`, `userRequest`, `inputMessages`, `systemPromptFile`, `toolsFile`, `debugName` |
| `tool_call` | 7 | `args`, `result` |
| `agent_response` | 3 | `response`, `reasoning` |
| `user_message` | 2 | `content` |
| `turn_start` / `turn_end` | 3 each | `turnId` |
| `hook` | 5 | `command`, `input`, `output`, `resultKind` |
| `discovery` | 5 | `category`, `details`, `source` |
| `generic` | 5 | `category`, `details`, `source` |
| `session_start` | 1+ | `copilotVersion`, `vscodeVersion` |

### Span structure

Not a general tree. It is exactly two levels deep:

```
user_message  spanId = ae3933fc0a0dda03        ← opens an exchange
  ├── llm_request     parentSpanId = ae39…
  ├── tool_call       parentSpanId = ae39…
  ├── agent_response  parentSpanId = ae39…     spanId = agent-msg-<request spanId>
  └── generic         parentSpanId = ae39…

turn_start    spanId = turn_start-ae39…-0      ← unparented; link is in the id
turn_end      spanId = turn_end-ae39…-0
discovery     (session-level, no parent)
```

Two consequences the reader has to handle: the iteration markers are linked by
**string prefix rather than by `parentSpanId`**, and session-level `discovery`
records belong to no exchange at all — a view that only walks the exchange tree
drops them silently.

### `copilotUsageNanoAiu`

Copilot's own metered usage per request. This is the only figure anywhere on disk
that comes from the vendor's billing rather than from this app's rate table.

It is **not** a token multiple. Across one session it moved *against* input
tokens:

| Call | Input | Cached | Output | nano-AIU |
| --- | --- | --- | --- | --- |
| 1 | 27,528 | 9,985 | 95 | 2,340,000,000 |
| 2 | 40,153 | 27,519 | 719 | 2,213,715,000 |
| 3 | 48,889 | 40,144 | 1,084 | 2,036,215,000 |

Cache discounts evidently dominate. The app reports it raw and does not convert
it to credits: a divisor inferred from one session would be a guess with a
measurement's authority. Anyone wanting the conversion should calibrate against a
GitHub billing statement over a known period.

---

## OpenTelemetry export

Enabled through `github.copilot.chat.otel.*`. Useful for cumulative metrics, and
**structurally incapable** of delivering prompt content.

A 4.7 MB export with `captureContent: true` yielded:

```
702 records · 0 spans · 17 distinct attributes · 0 content attributes
12 records carry event.name; the other ~690 are metric rollups
```

The published schema describes `invoke_agent` / `chat` / `execute_tool` spans
carrying the content, and `gen_ai.conversation.id` as a required correlation key.
Neither appears. Content rides on spans; the `file` exporter emits none; so
`gen_ai.system_instructions`, `gen_ai.tool.definitions`, `gen_ai.input.messages`
and `gen_ai.tool.call.result` never arrive no matter how the flags are set.

Reaching them would need `exporterType: "otlp-http"` and a collector — and that
is worth attempting only if `exporterType: "console"` first shows
`First span batch exported successfully` in the Copilot Chat output channel. The
agent debug log makes the whole exercise mostly unnecessary.

`gen_ai.client.inference.operation.details` records carry a null `spanContext`
and cannot be attributed to a session; they are collected separately rather than
guessed at.

---

## Traps

Each of these looks like something it is not. All were found the hard way.

**`session_start` proves nothing.** It is written whether or not logging is
enabled, and *another one* is appended each time a session is reopened. A
two-record `main.jsonl` is still an empty log. Test with
[`isLogged`](../src/lib/protocol.ts), which looks for an exchange, a request or a
tool call.

**`turnId` does not number turns.** It numbers agent-loop iterations *inside* one
exchange and restarts at 0 for each new user message. Two consecutive exchanges
both report `turnId: 0`. Exchanges are identified by the span a `user_message`
opened and numbered by position.

**The debug-log folder appears before logging works.** It is created for every
session regardless of the setting, and `models.json` lands in it either way — so
the folder existing, and even having content, says nothing.

**Tool call ids differ between logs.** The chat session file appends
`__vscode-<timestamp>`; the transcript log keeps the bare id. Stripping the
suffix takes the match rate from 0% to 98.9%. See `normaliseCallId` in
[fields.ts](../src/lib/readers/fields.ts).

**`.json` and `.jsonl` can both exist for one session.** The `.jsonl` is the
newer append-only format; the `.json` is a stale leftover. Prefer the former.

**Characters are not tokens.** Dividing the 227 KB of sidecar by four put the
fixed overhead above 100% of a 27.5k-token prompt. JSON schemas tokenise far
denser than prose, and the request may not carry definitions in the form they are
stored. Use `cachedTokens` — a measurement — for anything cost-shaped.

---

## Re-deriving all of this

When a Copilot release breaks a reader, the workflow that produced this page:

```bash
node scripts/storage-diff.mjs save
```

Change the setting, reload the window, exercise the feature, then:

```bash
node scripts/storage-diff.mjs diff
```

It reports every directory that gained or changed files, ranked — a new feature
shows up as a cluster that did not exist a minute ago. It records paths, sizes
and mtimes only, never contents, which under `captureContent` are source code and
prompts.

To characterise a debug-log folder without dumping its contents:

```bash
node scripts/probe-debug-log.mjs <path-to-debug-logs/sessionId>
```

Then check the readers still hold:

```bash
npm run smoke        # all 10 RPC methods, each JSON round-tripped
npm run smoke:debug  # every session with a real debug log
```

---

## Not read

**`globalStorage/github.copilot-chat/session-store.db`** — 96 KB SQLite plus WAL,
present on this machine. Unexplored. Small enough to be metadata rather than
payloads, and reading it would add a native dependency to the host bundle for
unknown gain. Worth ten minutes with a SQLite viewer before anyone assumes it is
empty.

**`toolEmbeddings.json`** — 213 entries of `{ embedding, key }`. Vectors only, no
descriptions or schemas; the tool definitions come from the debug log instead.

**Copilot CLI sessions.** No CLI data exists on this machine to verify against.
The `Surface` type and the reader interface already accommodate one.
