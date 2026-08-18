"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import type { DebugLog, ToolDefinition } from "@/lib/readers/debug-log";
import { formatChars } from "@/components/debug/record-kind";
import { cn } from "@/lib/utils";

/**
 * The fixed overhead: the base system prompt and the tool definitions.
 *
 * These are the two things the Health page spent its life explaining were
 * unobtainable — the session files record their *share* of the prompt and never
 * their text. They are written once per session as sidecars and referenced by
 * every request, so this is the whole of what precedes your first word on every
 * call the agent makes.
 */
export function DebugContext({ log }: { log: DebugLog }) {
  if (!log.systemPrompt && !log.tools) {
    return (
      <p className="text-muted-foreground py-8 text-center text-sm">
        No system prompt or tool sidecars were written for this session.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {log.tools ? <ToolCatalog tools={log.tools} /> : null}
      {log.systemPrompt ? <SystemPrompt prompt={log.systemPrompt} /> : null}
    </div>
  );
}

/**
 * Tool definitions, ranked by what they cost.
 *
 * Sorted by size rather than name because the actionable question is which
 * tools are consuming the prompt — a single MCP server can contribute more
 * characters than the entire system prompt, and that only becomes visible when
 * the heaviest float to the top.
 */
function ToolCatalog({ tools }: { tools: NonNullable<DebugLog["tools"]> }) {
  const [open, setOpen] = useState<string | null>(null);
  const max = tools.definitions[0]?.totalChars ?? 1;

  return (
    <section className="panel space-y-3 p-5">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold tracking-tight">Tool definitions</h3>
          <p className="text-muted-foreground mt-0.5 text-xs">
            {tools.definitions.length} tools ·{" "}
            {formatChars(tools.totalChars)} characters, sent on every call
          </p>
        </div>
        <span className="text-muted-foreground/70 font-mono text-[10px]">
          {tools.file}
        </span>
      </header>

      <ol className="divide-border/40 border-border/60 divide-y rounded-lg border">
        {tools.definitions.map((tool) => (
          <ToolRow
            key={tool.name}
            tool={tool}
            max={max}
            open={open === tool.name}
            onToggle={() => setOpen(open === tool.name ? null : tool.name)}
          />
        ))}
      </ol>
    </section>
  );
}

function ToolRow({
  tool,
  max,
  open,
  onToggle,
}: {
  tool: ToolDefinition;
  max: number;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <li>
      <button
        onClick={onToggle}
        aria-expanded={open}
        className="hover:bg-secondary/50 flex w-full items-center gap-2 px-2.5 py-1.5 text-left transition-colors"
      >
        <ChevronRight
          className={cn(
            "text-muted-foreground size-3 shrink-0 transition-transform",
            open && "rotate-90",
          )}
          aria-hidden
        />
        <span className="w-64 shrink-0 truncate font-mono text-[11px]">{tool.name}</span>
        <span className="bg-surface-2 h-1.5 min-w-0 flex-1 overflow-hidden rounded-full">
          <span
            className="block h-full rounded-full"
            style={{
              width: `${(tool.totalChars / max) * 100}%`,
              background: "var(--chart-1)",
            }}
          />
        </span>
        <span className="stat-value text-muted-foreground w-14 shrink-0 text-right text-[10px]">
          {formatChars(tool.totalChars)}
        </span>
      </button>

      {open ? (
        <div className="space-y-2 px-2.5 pt-1 pb-3 pl-8">
          <p className="text-muted-foreground text-xs whitespace-pre-wrap">
            {tool.description.text}
            {tool.description.fullLength > tool.description.text.length ? "…" : ""}
          </p>
          <p className="text-muted-foreground/70 font-mono text-[10px]">
            schema {formatChars(tool.schemaChars)} chars · description{" "}
            {formatChars(tool.description.fullLength)} chars
          </p>
        </div>
      ) : null}
    </li>
  );
}

function SystemPrompt({ prompt }: { prompt: NonNullable<DebugLog["systemPrompt"]> }) {
  return (
    <section className="panel space-y-3 p-5">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold tracking-tight">System prompt</h3>
          <p className="text-muted-foreground mt-0.5 text-xs">
            {prompt.blocks.length} block{prompt.blocks.length === 1 ? "" : "s"} ·{" "}
            {formatChars(prompt.totalChars)} characters
          </p>
        </div>
        <span className="text-muted-foreground/70 font-mono text-[10px]">
          {prompt.file}
        </span>
      </header>

      {prompt.blocks.map((block, i) => (
        <div key={i} className="space-y-1">
          {prompt.blocks.length > 1 ? (
            <p className="text-muted-foreground font-mono text-[10px]">
              {block.type} · {formatChars(block.chars)} chars
            </p>
          ) : null}
          <pre className="bg-surface-2/60 border-border/60 max-h-[32rem] overflow-auto rounded border p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap">
            {block.text.text}
          </pre>
          {block.text.fullLength > block.text.text.length ? (
            <p className="text-muted-foreground/70 text-[10px]">
              {formatChars(block.text.fullLength - block.text.text.length)} more
              characters not shown
            </p>
          ) : null}
        </div>
      ))}
    </section>
  );
}
