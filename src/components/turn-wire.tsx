"use client";

import { useState } from "react";
import { Link } from "@/webview/router";
import { call as rpc } from "@/webview/rpc";
import { ArrowRight, ChevronRight, Cpu, Wrench } from "lucide-react";
import type {
  AgentRound,
  CapturedPrompt,
  CapturedToolDefinition,
  CaptureState,
  Excerpt,
  ToolInvocation,
  TurnWire,
  WireSummary,
} from "@/lib/types";
import { formatDuration } from "@/lib/utils";
import { cn } from "@/lib/utils";

/**
 * What the editor actually sent to the model for one turn, and what came back.
 *
 * The chat transcript shows the finished answer; this shows the work — the
 * assembled prompt, then each pass of the agent loop with the tool arguments
 * the model produced and the output it got back.
 *
 * The turn carries only its counts. The content is fetched on first expand,
 * because a heavy session holds megabytes of tool output behind panels that
 * nobody opens.
 */
export function TurnWirePanel({
  sessionId,
  summary,
}: {
  sessionId: string;
  summary: WireSummary;
}) {
  const [wire, setWire] = useState<TurnWire | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");

  async function load() {
    if (wire || state === "loading") return;
    setState("loading");
    try {
      const result = await rpc("sessions.wire", {
        id: sessionId,
        turn: summary.requestIndex,
      });
      if (!result) throw new Error("turn not found");
      setWire(result);
      setState("idle");
    } catch {
      setState("failed");
    }
  }

  const label = [
    summary.rounds > 0
      ? `${summary.rounds} round${summary.rounds === 1 ? "" : "s"}`
      : null,
    summary.toolCalls > 0
      ? `${summary.toolCalls} tool call${summary.toolCalls === 1 ? "" : "s"}`
      : null,
    summary.summaries > 0 ? `${summary.summaries} compaction` : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <div className="border-border/60 mt-3 border-t pt-2">
      <Disclosure
        label={`What was sent${label ? ` · ${label}` : ""}`}
        icon={<Cpu className="size-3" />}
        onOpen={load}
      >
        {state === "loading" ? (
          <p className="text-muted-foreground py-2 font-mono text-[11px]">loading…</p>
        ) : state === "failed" ? (
          <p className="text-status-critical py-2 text-[11px]">
            Could not load this turn.
          </p>
        ) : wire ? (
          <WireBody sessionId={sessionId} wire={wire} />
        ) : null}
      </Disclosure>

      {summary.toolNames.length > 0 ? (
        <p className="text-muted-foreground/60 pl-4 font-mono text-[10px]">
          {summary.toolNames.join(" · ")}
        </p>
      ) : null}
    </div>
  );
}

function WireBody({ sessionId, wire }: { sessionId: string; wire: TurnWire }) {
  return (
    <div className="space-y-2">
      <PromptSection wire={wire} />

      {wire.rounds.length > 0 ? (
        <Disclosure label={`Agent loop · ${wire.rounds.length} rounds`}>
          <ol className="space-y-2">
            {wire.rounds.map((r) => (
              <li key={r.index}>
                <RoundBlock sessionId={sessionId} round={r} />
              </li>
            ))}
          </ol>
        </Disclosure>
      ) : null}

      {wire.summaries.map((s, i) => (
        <Disclosure
          key={i}
          label={`Compaction · ${s.model} over ${s.numRounds} rounds, ${formatDuration(s.durationMs)}`}
        >
          <Blob excerpt={s.text} />
        </Disclosure>
      ))}
    </div>
  );
}

function PromptSection({ wire }: { wire: TurnWire }) {
  const { prompt } = wire;
  const has =
    prompt.userMessage || prompt.globalContext || prompt.modeInstructions;
  if (!has && prompt.slices.length === 0) return null;

  return (
    <Disclosure label="Prompt sent to the model">
      <div className="space-y-2.5">
        {prompt.slices.length > 0 ? <PromptSlices wire={wire} /> : null}

        <CapturedSection captured={prompt.captured} state={prompt.captureState} />

        {prompt.modeInstructions ? (
          <Labelled
            title={`Mode instructions · ${prompt.modeInstructions.name}`}
            note={prompt.modeInstructions.uri}
          >
            <Blob excerpt={prompt.modeInstructions.content} />
          </Labelled>
        ) : null}

        {prompt.globalContext ? (
          <Labelled title="Global context">
            <Blob excerpt={prompt.globalContext} />
          </Labelled>
        ) : null}

        {prompt.userMessage ? (
          <Labelled title="Rendered user message">
            <Blob excerpt={prompt.userMessage} />
          </Labelled>
        ) : null}
      </div>
    </Disclosure>
  );
}

/**
 * How the prompt was made up, as the editor measured it.
 *
 * The tool definitions are typically the overwhelming majority and their text
 * is not written to any local file, so the note is not a caveat on the chart —
 * it is the finding.
 */
function PromptSlices({ wire }: { wire: TurnWire }) {
  const slices = wire.prompt.slices;
  const total = slices.reduce((n, s) => n + s.pct, 0) || 1;

  return (
    <div>
      <p className="text-muted-foreground mb-1.5 text-[11px] tracking-wider uppercase">
        Prompt composition
      </p>
      <div className="flex h-5 w-full gap-[2px] overflow-hidden rounded">
        {slices.map((s, i) => (
          <span
            key={`${s.category}/${s.label}`}
            className="first:rounded-l last:rounded-r"
            style={{
              width: `${(s.pct / total) * 100}%`,
              background: `var(--chart-${(i % 5) + 1})`,
            }}
            title={`${s.label}: ${s.pct.toFixed(1)}%`}
          />
        ))}
      </div>
      <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
        {slices.map((s, i) => (
          <li
            key={`${s.category}/${s.label}`}
            className="text-muted-foreground flex items-center gap-1.5 text-[11px]"
          >
            <span
              className="size-2 rounded-[2px]"
              style={{ background: `var(--chart-${(i % 5) + 1})` }}
              aria-hidden
            />
            {s.label} <span className="stat-value">{s.pct.toFixed(0)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The system prompt and tool schemas, or how to get them.
 *
 * These are the two pieces the chat session files never record. Rather than
 * leaving a silent hole where most of the prompt actually went, the panel says
 * so and links to the one setting that fills it.
 */
function CapturedSection({
  captured,
  state,
}: {
  captured?: CapturedPrompt;
  state: CaptureState;
}) {
  if (!captured) {
    return (
      <div className="border-border/60 bg-surface-2/40 rounded-md border border-dashed p-2.5">
        {state === "no-content" ? (
          <p className="text-muted-foreground text-[11px] leading-relaxed">
            OTel is exporting, but carries no prompt content. Content rides on
            spans, and the <span className="font-mono">file</span> exporter emits
            none — only log records and metrics. Capturing the system prompt needs{" "}
            <span className="font-mono">exporterType: &quot;otlp-http&quot;</span>{" "}
            pointed at a collector.
          </p>
        ) : (
          <p className="text-muted-foreground text-[11px] leading-relaxed">
            The <strong>base system prompt</strong> and the{" "}
            <strong>tool definitions</strong> are not written to any local file, so
            the largest part of this prompt cannot be shown. Turning on OTel content
            capture records both.
          </p>
        )}
        <Link
          href="/settings/health"
          className="text-primary mt-1.5 inline-flex items-center gap-1 text-[11px] hover:underline"
        >
          {state === "no-content" ? "Why, and how to check" : "How to turn it on"}{" "}
          <ArrowRight className="size-3" />
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {captured.systemInstructions ? (
        <Labelled title="System prompt" note={captured.model}>
          <Blob excerpt={captured.systemInstructions} />
        </Labelled>
      ) : null}

      {captured.toolDefinitions.length > 0 ? (
        <Disclosure
          label={`Tool definitions · ${captured.toolDefinitions.length} tools, ${captured.toolDefinitionChars.toLocaleString()} chars`}
        >
          <ul className="space-y-1.5">
            {[...captured.toolDefinitions]
              .sort((a, b) => b.chars - a.chars)
              .map((t) => (
                <li key={t.name}>
                  <ToolDefinitionRow definition={t} />
                </li>
              ))}
          </ul>
        </Disclosure>
      ) : null}
    </div>
  );
}

function ToolDefinitionRow({ definition }: { definition: CapturedToolDefinition }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-border/50 bg-surface rounded border">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="hover:bg-secondary/50 flex w-full items-center gap-2 px-2 py-1.5 text-left transition-colors"
      >
        <ChevronRight
          className={cn(
            "text-muted-foreground size-3 shrink-0 transition-transform",
            open && "rotate-90",
          )}
          aria-hidden
        />
        <span className="font-mono text-[11px]">{definition.name}</span>
        <span className="text-muted-foreground/70 min-w-0 flex-1 truncate text-[10px]">
          {definition.description}
        </span>
        <span className="text-muted-foreground stat-value shrink-0 text-[10px]">
          {definition.chars.toLocaleString()}
        </span>
      </button>
      {open ? (
        <div className="px-2 pb-2">
          {definition.description ? (
            <p className="text-muted-foreground mb-1.5 text-[11px] leading-relaxed">
              {definition.description}
            </p>
          ) : null}
          {definition.schema ? (
            <Blob excerpt={definition.schema} />
          ) : (
            <p className="text-muted-foreground/70 text-[11px]">
              No argument schema recorded.
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}

function RoundBlock({
  sessionId,
  round,
}: {
  sessionId: string;
  round: AgentRound;
}) {
  return (
    <div className="border-border/50 bg-surface-2/30 rounded-md border p-2.5">
      <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px]">
        <span className="text-foreground/70">round {round.index + 1}</span>
        {round.phase ? <span>{round.phase}</span> : null}
        {round.modelId ? <span className="truncate">{round.modelId}</span> : null}
      </div>

      {round.thinking ? (
        <Labelled title="Reasoning" className="mt-2">
          <Blob excerpt={round.thinking} tone="muted" />
        </Labelled>
      ) : null}

      {round.response ? (
        <Labelled title="Model text" className="mt-2">
          <Blob excerpt={round.response} />
        </Labelled>
      ) : null}

      {round.toolCalls.length > 0 ? (
        <ul className="mt-2 space-y-1.5">
          {round.toolCalls.map((t) => (
            <li key={t.callId}>
              <ToolCallRow sessionId={sessionId} call={t} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

type FullContent = { arguments: string; result?: string };

function ToolCallRow({
  sessionId,
  call,
}: {
  sessionId: string;
  call: ToolInvocation;
}) {
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState<FullContent | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const truncated =
    call.arguments.fullLength > call.arguments.text.length ||
    (call.result != null && call.result.fullLength > call.result.text.length);

  async function loadFull() {
    setLoading(true);
    setFailed(false);
    try {
      const content = await rpc("sessions.tool", {
        id: sessionId,
        callId: call.callId,
      });
      if (!content) throw new Error("tool call not found");
      setFull(content);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="border-border/50 bg-surface rounded border">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="hover:bg-secondary/50 flex w-full items-center gap-2 px-2 py-1.5 text-left transition-colors"
      >
        <ChevronRight
          className={cn(
            "text-muted-foreground size-3 shrink-0 transition-transform",
            open && "rotate-90",
          )}
          aria-hidden
        />
        <Wrench className="text-muted-foreground size-3 shrink-0" aria-hidden />
        <span className="font-mono text-[11px]">{call.name}</span>
        {!call.ok ? (
          <span className="text-status-critical font-mono text-[10px]">failed</span>
        ) : null}
        <span className="text-muted-foreground/70 min-w-0 flex-1 truncate font-mono text-[10px]">
          {call.arguments.text.slice(0, 90)}
        </span>
        {call.durationMs !== undefined ? (
          <span className="text-muted-foreground stat-value shrink-0 text-[10px]">
            {formatDuration(call.durationMs)}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="space-y-2 px-2 pb-2">
          <Labelled title="Arguments">
            <Blob
              excerpt={
                full
                  ? { text: full.arguments, fullLength: full.arguments.length }
                  : call.arguments
              }
            />
          </Labelled>

          {call.result ? (
            <Labelled title="Result">
              <Blob
                excerpt={
                  full?.result != null
                    ? { text: full.result, fullLength: full.result.length }
                    : call.result
                }
              />
            </Labelled>
          ) : (
            <p className="text-muted-foreground/70 text-[11px]">
              No result recorded for this call.
            </p>
          )}

          {truncated && !full ? (
            <button
              onClick={loadFull}
              disabled={loading}
              className="text-muted-foreground hover:text-foreground border-border hover:bg-secondary rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors disabled:opacity-50"
            >
              {loading ? "loading…" : "load full content"}
            </button>
          ) : null}
          {failed ? (
            <p className="text-status-critical text-[11px]">
              Could not load the full content.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Disclosure({
  label,
  icon,
  onOpen,
  children,
}: {
  label: string;
  icon?: React.ReactNode;
  /** Fired the first time the panel is opened, for lazy content. */
  onOpen?: () => void;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        onClick={() => {
          if (!open) onOpen?.();
          setOpen((v) => !v);
        }}
        aria-expanded={open}
        className="text-muted-foreground hover:text-foreground flex w-full items-center gap-1.5 py-1 text-left font-mono text-[11px] transition-colors"
      >
        <ChevronRight
          className={cn("size-3 shrink-0 transition-transform", open && "rotate-90")}
          aria-hidden
        />
        {icon}
        {label}
      </button>
      {open ? <div className="mt-1.5 pl-4">{children}</div> : null}
    </div>
  );
}

function Labelled({
  title,
  note,
  className,
  children,
}: {
  title: string;
  note?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={className}>
      <p className="text-muted-foreground mb-1 text-[10px] tracking-wider uppercase">
        {title}
        {note ? (
          <span className="text-muted-foreground/60 ml-1.5 normal-case">{note}</span>
        ) : null}
      </p>
      {children}
    </div>
  );
}

/** A block of recorded text, scrollable and honest about what it is not showing. */
function Blob({ excerpt, tone }: { excerpt: Excerpt; tone?: "muted" }) {
  const cut = excerpt.fullLength - excerpt.text.length;
  return (
    <div>
      <pre
        className={cn(
          "bg-surface-2 border-border max-h-72 overflow-auto rounded border p-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap",
          tone === "muted" && "text-muted-foreground",
        )}
      >
        {excerpt.text}
      </pre>
      {cut > 0 ? (
        <p className="text-muted-foreground/70 mt-1 font-mono text-[10px]">
          showing {excerpt.text.length.toLocaleString()} of{" "}
          {excerpt.fullLength.toLocaleString()} chars
        </p>
      ) : null}
    </div>
  );
}
