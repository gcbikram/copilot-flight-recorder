export type Surface =
  | "vscode"
  | "vscode-insiders"
  | "vscodium"
  | "cursor"
  | "cli";

export type TokenSource = "otel" | "session-file" | "estimated";

export type TokenUsage = {
  input: number;
  output: number;
  cachedInput: number;
  cacheWrite: number;
  reasoning: number;
  source: TokenSource;
};

export type Cost = {
  usd: number;
  credits: number;
  modelId: string;
  tier: "default" | "long" | "unknown";
  estimated: boolean;
  /**
   * False for bring-your-own-key models (Azure / AI Toolkit / Foundry endpoints).
   * Those calls bill to the user's own provider account, never to Copilot,
   * so they must not be added into a Copilot credit total.
   */
  billable: boolean;
};

export type ToolCall = {
  id: string;
  rawToolId: string;
  name: string;
  category: ToolCategory;
  isMcp: boolean;
  mcpServer?: string;
  invocation?: string;
  command?: string;
  /** Shell exit status, when this call was a terminal run. */
  exitCode?: number;
  /** How long the shell command itself ran, ms. */
  durationMs?: number;
  ok: boolean;
};

export type ToolCategory =
  | "Read"
  | "Edit"
  | "Write"
  | "Bash"
  | "Grep"
  | "Glob"
  | "Task"
  | "Todo"
  | "Web"
  | "MCP"
  | "Other";

/**
 * A string that may have been shortened for transport.
 *
 * Tool results reach 589k characters and one session totals 6.4M, so the whole
 * thing cannot be shipped to the browser. The excerpt carries the original
 * length so the UI can say what it is not showing and fetch the rest on demand.
 */
export type Excerpt = {
  text: string;
  /** Length of the original — equal to `text.length` when nothing was cut. */
  fullLength: number;
};

export type ToolInvocation = {
  callId: string;
  name: string;
  rawToolId?: string;
  /** JSON arguments exactly as the model produced them. */
  arguments: Excerpt;
  /** What the tool returned. Absent when the editor recorded no result. */
  result?: Excerpt;
  ok: boolean;
  /** From the transcript event pair, when a transcript exists for the session. */
  startedAt?: string;
  durationMs?: number;
};

/** One pass of the agent loop: think, answer, call tools, repeat. */
export type AgentRound = {
  index: number;
  modelId?: string;
  phase?: string;
  thinking?: Excerpt;
  response?: Excerpt;
  toolCalls: ToolInvocation[];
};

/** One tool's schema as it was loaded into the prompt. */
export type CapturedToolDefinition = {
  name: string;
  description?: string;
  /** Pretty-printed JSON schema for the arguments. */
  schema?: Excerpt;
  /** Serialised length — what this definition costs every prompt that loads it. */
  chars: number;
};

/**
 * The parts of the prompt that exist only under OTel content capture.
 *
 * The chat session files record the *share* of the prompt the system prompt and
 * tool schemas take up, but never their text. This is the only way to see it.
 */
export type CapturedPrompt = {
  systemInstructions?: Excerpt;
  toolDefinitions: CapturedToolDefinition[];
  toolDefinitionChars: number;
  model?: string;
  capturedAt?: string;
};

/**
 * Whether the OTel-only parts of the prompt are available.
 *
 * `no-content` is its own state because it is common and confusing: the export
 * is being written, but it contains no content attributes — most often because
 * the turn ran on a bring-your-own-key endpoint, which Copilot does not emit
 * inference details for at all.
 */
export type CaptureState = "off" | "no-content" | "captured";

/**
 * What the editor actually assembled and sent for one turn.
 *
 * `slices` reports each part's share of the prompt — usually dominated by the
 * tool definitions. `captured` carries their actual text, and is present only
 * when OTel content capture was on for the session.
 */
export type PromptRender = {
  captureState: CaptureState;
  /** The rendered user message: `<context>`, `<userRequest>`, attachments. */
  userMessage?: Excerpt;
  /** `<environment_info>` and `<workspace_info>`. */
  globalContext?: Excerpt;
  /** A custom chat mode's own system prompt, when one was active. */
  modeInstructions?: { name: string; uri?: string; content: Excerpt };
  slices: PromptSlice[];
  captured?: CapturedPrompt;
};

/** Compaction that ran during a turn, with the summary it produced. */
export type TurnSummary = {
  model: string;
  numRounds: number;
  durationMs: number;
  text: Excerpt;
};

/** The full record of one turn's exchange with the model. */
export type TurnWire = {
  prompt: PromptRender;
  rounds: AgentRound[];
  summaries: TurnSummary[];
};

/**
 * Enough to label the disclosure without shipping what is behind it.
 *
 * One marathon session runs 812 tool calls, and embedding their arguments and
 * results put 3.5 MB into the page for a panel that starts collapsed. The
 * counts ride along with the turn; the content is fetched when someone opens
 * it, keyed by `requestIndex`.
 */
export type WireSummary = {
  /** Position in the session file's `requests` array — the fetch key. */
  requestIndex: number;
  rounds: number;
  toolCalls: number;
  /** Distinct tool names, for a preview line. */
  toolNames: string[];
  hasPrompt: boolean;
  summaries: number;
};

export type Message = {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: string;
  modelId?: string;
  modelLabel?: string;
  usage?: TokenUsage;
  cost?: Cost;
  /** Prompt size of this turn's model call — what the context limit applies to. */
  contextTokens?: number;
  toolCalls: ToolCall[];
  toolRounds?: number;
  thinkingTokens?: number;
  timeToFirstTokenMs?: number;
  durationMs?: number;
  error?: string;
  /** Assistant turns only. The content itself is fetched on demand. */
  wire?: WireSummary;
};

export type ModelInfo = {
  id: string;
  family: string;
  vendor: string;
  isByok: boolean;
  maxPromptTokens?: number;
  maxOutputTokens?: number;
  maxContextWindowTokens?: number;
  limitSource: "session-file" | "capi" | "fallback" | "unknown";
};

export type SessionStatus = "live" | "idle" | "ended";

/**
 * How a turn finished.
 *
 * `ok` covers every turn the editor did not record an `errorDetails` for. The
 * rest come straight from that record's `code`, so a turn the user cancelled is
 * distinguishable from one the service rejected.
 */
export type TurnOutcome =
  | "ok"
  | "canceled"
  | "rateLimited"
  | "quotaExceeded"
  | "length"
  | "filtered"
  | "failed";

/**
 * One row per request — the per-turn facts the dashboard aggregates.
 *
 * These live on the summary rather than being derived from `messages`, because
 * the session list omits message bodies and still needs to chart latency,
 * agent-loop depth and outcomes.
 */
export type TurnRecord = {
  /** Epoch ms. */
  at: number;
  modelId?: string;
  /** Wall clock for the whole turn, ms. */
  durationMs?: number;
  /** Time to first token, ms. */
  ttftMs?: number;
  /** Tool-call rounds — how deep the agent loop went. */
  rounds?: number;
  outcome: TurnOutcome;
  /** Started by the editor itself, e.g. a background terminal task. */
  systemInitiated: boolean;
};

/** A file the agent changed, counted across the session. */
export type FileEdit = {
  path: string;
  /** Lowercased extension including the dot, or `(none)`. */
  ext: string;
  edits: number;
  /** Edits the user rolled back — a quality signal, not just churn. */
  undos: number;
};

export type TerminalRun = {
  commandLine: string;
  /** First word of the command line, lowercased. */
  verb: string;
  cwd?: string;
  exitCode?: number;
  durationMs?: number;
  isBackground: boolean;
  autoApproved: boolean;
};

export type TerminalStats = {
  runs: number;
  /** Non-zero exit status. */
  failed: number;
  backgrounded: number;
  autoApproved: number;
  totalMs: number;
  verbs: { verb: string; count: number; failed: number; totalMs: number }[];
  /** A few worst offenders, for the session view. */
  slowest: TerminalRun[];
};

/**
 * Background conversation summarisation.
 *
 * Its tokens are already inside the session totals — this records it separately
 * so the cost of staying under the context limit is legible on its own.
 */
export type CompactionStats = {
  count: number;
  tokens: number;
  ms: number;
  models: string[];
  background: number;
};

/** One slice of what filled the prompt, as a share of it. */
export type PromptSlice = { category: string; label: string; pct: number };

export type SubagentRun = { agentName: string; modelName?: string; credits: number };

export type TodoStats = {
  snapshots: number;
  completed: number;
  inProgress: number;
  notStarted: number;
};

/**
 * Everything the session files record beyond tokens and cost.
 *
 * Grouped rather than spread across `Session` so the extra surface stays
 * obviously separable from the billing figures it sits next to.
 */
export type SessionInsights = {
  turns: TurnRecord[];
  fileEdits: FileEdit[];
  terminal: TerminalStats;
  compaction: CompactionStats;
  promptSlices: PromptSlice[];
  subagents: SubagentRun[];
  todos: TodoStats;
  /** Rounds where the model malformed its own tool arguments and retried. */
  toolInputRetries: number;
  /**
   * Length of the model's reasoning text. The recorded `thinking.tokens` is
   * always zero in these files, so length is the only measure available.
   */
  thinkingChars: number;
  extensionVersions: string[];
};

export type Session = {
  id: string;
  surface: Surface;
  title: string;
  workspacePath?: string;
  workspaceName?: string;
  workspaceHash?: string;
  startedAt: string;
  updatedAt: string;
  status: SessionStatus;
  models: ModelInfo[];
  messages: Message[];
  totals: {
    usage: TokenUsage;
    usd: number;
    credits: number;
    billableUsd: number;
    byokUsd: number;
    turnCount: number;
    toolCallCount: number;
  };
  /** Per-model turn and spend split, so a mixed-model session attributes correctly. */
  modelUsage: { modelId: string; turns: number; usd: number; billable: boolean }[];
  contextFill?: { used: number; limit: number; modelId: string };
  toolUsage: { name: string; category: ToolCategory; count: number }[];
  insights: SessionInsights;
  sourceFile: string;
  parseIssues: number;
};

/**
 * Row shape for the sessions list and dashboard aggregates — everything except
 * the message bodies, which dominate the payload.
 */
export type SessionSummary = Omit<Session, "messages">;
