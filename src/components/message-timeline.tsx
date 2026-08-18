"use client";

import { useMemo, useState } from "react";
import { Bot, User } from "lucide-react";
import type { Message, ToolCall } from "@/lib/types";
import { formatCredits, formatTokens, formatUsd } from "@/lib/pricing/engine";
import { SourceBadge, TokenBar } from "@/components/token-bar";
import { TurnWirePanel } from "@/components/turn-wire";
import { LocalTime } from "@/components/time";
import { cn } from "@/lib/utils";

const CATEGORY_TONE: Record<string, string> = {
  Read: "border-series-1/40 text-series-1",
  Grep: "border-series-1/40 text-series-1",
  Glob: "border-series-1/40 text-series-1",
  Edit: "border-series-3/40 text-series-3",
  Write: "border-series-3/40 text-series-3",
  Bash: "border-series-2/40 text-series-2",
  Task: "border-series-2/40 text-series-2",
  MCP: "border-series-2/40 text-series-2",
};

export function MessageTimeline({
  messages,
  sessionId,
}: {
  messages: Message[];
  sessionId: string;
}) {
  // Running total so it is obvious where the money actually went. Computed up
  // front rather than accumulated during render, which would mutate a render
  // variable from inside a callback.
  const cumulative = useMemo(() => {
    const out: number[] = [];
    let running = 0;
    for (const m of messages) {
      if (m.role === "assistant" && m.cost?.billable && m.usage?.source !== "estimated") {
        running += m.cost.usd;
      }
      out.push(running);
    }
    return out;
  }, [messages]);

  return (
    <ol className="space-y-3">
      {messages.map((m, i) => (
        <li key={m.id}>
          {m.role === "user" ? (
            <UserTurn message={m} />
          ) : (
            <AssistantTurn
              message={m}
              cumulativeUsd={cumulative[i]}
              sessionId={sessionId}
            />
          )}
        </li>
      ))}
    </ol>
  );
}

function RoleChip({ role }: { role: Message["role"] }) {
  const isUser = role === "user";
  return (
    <span
      className={cn(
        "grid size-7 shrink-0 place-items-center rounded-md",
        isUser ? "bg-secondary text-foreground" : "bg-primary/15 text-primary",
      )}
      aria-hidden
    >
      {isUser ? <User className="size-3.5" /> : <Bot className="size-3.5" />}
    </span>
  );
}

function UserTurn({ message }: { message: Message }) {
  return (
    <div className="panel bg-surface-2/50 p-4">
      <div className="text-muted-foreground mb-2 flex items-center gap-2.5 font-mono text-[11px]">
        <RoleChip role="user" />
        <span className="text-foreground/70 tracking-wider uppercase">user</span>
        <LocalTime iso={message.timestamp} />
      </div>
      <Collapsed text={message.text} />
    </div>
  );
}

function AssistantTurn({
  message,
  cumulativeUsd,
  sessionId,
}: {
  message: Message;
  cumulativeUsd: number;
  sessionId: string;
}) {
  const [openTool, setOpenTool] = useState<ToolCall | null>(null);

  return (
    <div
      className={cn(
        "panel p-4",
        message.error && "border-status-critical/50 bg-status-critical/5",
      )}
    >
      <div className="text-muted-foreground mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px]">
        <RoleChip role="assistant" />
        <span className="text-foreground/70 tracking-wider uppercase">assistant</span>
        {message.modelLabel ? (
          <span className="text-foreground/90">{message.modelLabel}</span>
        ) : null}
        {message.usage ? <SourceBadge source={message.usage.source} /> : null}
        {message.timeToFirstTokenMs ? (
          <span title="Time to first token">ttft {fmtMs(message.timeToFirstTokenMs)}</span>
        ) : null}
        {message.durationMs ? <span>took {fmtMs(message.durationMs)}</span> : null}
        {message.toolRounds ? <span>{message.toolRounds} rounds</span> : null}
        {message.contextTokens ? (
          <span title="Prompt size of this turn — what the context limit applies to">
            ctx {formatTokens(message.contextTokens)}
          </span>
        ) : null}
        {message.error ? (
          <span className="text-status-critical">error: {message.error}</span>
        ) : null}
      </div>

      {message.text ? <Collapsed text={message.text} /> : null}

      {message.toolCalls.length > 0 ? (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {message.toolCalls.map((t) => (
            <button
              key={t.id}
              onClick={() => setOpenTool(t)}
              className={cn(
                "rounded-md border px-1.5 py-0.5 font-mono text-[10px] transition-colors hover:bg-secondary",
                CATEGORY_TONE[t.category] ?? "border-border text-muted-foreground",
                !t.ok && "border-status-critical/50 text-status-critical",
              )}
              title={t.rawToolId}
            >
              {t.name}
            </button>
          ))}
        </div>
      ) : null}

      {message.usage ? (
        <div className="border-border/40 mt-3 flex flex-wrap items-end justify-between gap-3 border-t pt-2.5">
          <TokenBar usage={message.usage} showBar={false} className="flex-1" />
          <div className="stat-value text-right text-[11px]">
            {message.cost && message.usage.source !== "estimated" ? (
              message.cost.billable ? (
                <>
                  <span className="text-foreground">
                    {formatCredits(message.cost.credits)} cr
                  </span>
                  <span className="text-muted-foreground/70">
                    {" "}
                    · Σ {formatUsd(cumulativeUsd)}
                  </span>
                </>
              ) : (
                <span className="text-series-2">own key · {formatUsd(message.cost.usd)}</span>
              )
            ) : (
              <span className="text-muted-foreground/50">not billed / estimated</span>
            )}
          </div>
        </div>
      ) : null}

      {message.wire ? (
        <TurnWirePanel sessionId={sessionId} summary={message.wire} />
      ) : null}

      {openTool ? <ToolSheet tool={openTool} onClose={() => setOpenTool(null)} /> : null}
    </div>
  );
}

function ToolSheet({ tool, onClose }: { tool: ToolCall; onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="bg-surface border-border h-full w-full max-w-xl overflow-y-auto border-l p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="font-mono text-sm">{tool.name}</h3>
            <p className="text-muted-foreground mt-0.5 font-mono text-[11px]">
              {tool.rawToolId}
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground text-sm"
          >
            close
          </button>
        </div>

        <dl className="mt-4 space-y-2 text-xs">
          <Row k="category" v={tool.category} />
          <Row k="status" v={tool.ok ? "ok" : "failed"} />
          {tool.exitCode !== undefined ? (
            <Row k="exit code" v={String(tool.exitCode)} />
          ) : null}
          {tool.durationMs ? <Row k="ran for" v={fmtMs(tool.durationMs)} /> : null}
          {tool.isMcp ? <Row k="mcp server" v={tool.mcpServer ?? "—"} /> : null}
        </dl>

        {tool.command ? (
          <>
            <p className="text-muted-foreground mt-4 mb-1 text-xs">command</p>
            <pre className="bg-surface-2 border-border overflow-x-auto rounded-md border p-2.5 font-mono text-[11px] whitespace-pre-wrap">
              {tool.command}
            </pre>
          </>
        ) : null}

        {tool.invocation ? (
          <>
            <p className="text-muted-foreground mt-4 mb-1 text-xs">what it did</p>
            <p className="bg-surface-2 border-border rounded-md border p-2.5 text-xs">{tool.invocation}</p>
          </>
        ) : null}

        <p className="text-muted-foreground/60 mt-4 text-[11px]">
          Full arguments and results are only recorded when OTel content capture is on.
        </p>
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex gap-3">
      <dt className="text-muted-foreground w-24 shrink-0">{k}</dt>
      <dd className="font-mono">{v}</dd>
    </div>
  );
}

const CLAMP_CHARS = 900;

function Collapsed({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > CLAMP_CHARS;
  const shown = open || !long ? text : `${text.slice(0, CLAMP_CHARS)}…`;

  return (
    <div>
      <p className="text-foreground/90 text-sm leading-relaxed whitespace-pre-wrap">
        {shown}
      </p>
      {long ? (
        <button
          onClick={() => setOpen((v) => !v)}
          className="text-muted-foreground hover:text-foreground mt-1.5 font-mono text-[11px]"
        >
          {open ? "− collapse" : `+ show all ${text.length.toLocaleString()} chars`}
        </button>
      ) : null}
    </div>
  );
}

function fmtMs(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.round(ms / 60_000)}m`;
}
