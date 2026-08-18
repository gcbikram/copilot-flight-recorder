"use client";

import { useState } from "react";

export function CopyBlock({ text, collapsed = false }: { text: string; collapsed?: boolean }) {
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(!collapsed);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="panel overflow-hidden">
      <div className="bg-surface-2/60 border-border flex items-center justify-between border-b px-3 py-2">
        <button
          onClick={() => setOpen((v) => !v)}
          className="text-muted-foreground hover:text-foreground font-mono text-[11px]"
        >
          {open ? "− hide" : "+ show"}
        </button>
        <button
          onClick={copy}
          className="text-muted-foreground hover:text-foreground font-mono text-[11px]"
        >
          {copied ? "copied" : "copy"}
        </button>
      </div>
      {open ? (
        <pre className="max-h-80 overflow-auto p-3 font-mono text-[11px] whitespace-pre-wrap">
          {text}
        </pre>
      ) : null}
    </div>
  );
}
