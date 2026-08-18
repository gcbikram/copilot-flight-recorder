"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "@/webview/router";
import type { SessionSummary } from "@/lib/types";
import { formatTokens, modelDisplayName } from "@/lib/pricing/engine";
import { cn } from "@/lib/utils";

type Item = {
  id: string;
  title: string;
  hint: string;
  href: string;
  meta?: string;
};

const STATIC_ITEMS: Item[] = [
  { id: "nav-home", title: "Sessions", hint: "Go to", href: "/" },
  { id: "nav-models", title: "Models & pricing", hint: "Go to", href: "/models" },
  { id: "nav-health", title: "Setup health", hint: "Go to", href: "/settings/health" },
];

/** ⌘K / Ctrl+K jump-to-session. */
export function CommandPalette({ rows }: { rows: SessionSummary[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);

  // Resetting on close lives in the close path, not an effect watching `open`.
  const close = useCallback(() => {
    setOpen(false);
    setQ("");
    setActive(0);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      } else if (e.key === "Escape") {
        close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  const items = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const sessions: Item[] = rows
      .filter((r) =>
        needle
          ? r.title.toLowerCase().includes(needle) ||
            (r.workspaceName ?? "").toLowerCase().includes(needle)
          : true,
      )
      .slice(0, 40)
      .map((r) => ({
        id: r.id,
        title: r.title,
        hint: r.workspaceName ?? "no workspace",
        href: `/sessions/${r.id}`,
        meta: `${r.totals.turnCount} turns · ${formatTokens(
          r.totals.usage.input + r.totals.usage.output + r.totals.usage.cachedInput,
        )} · ${r.models.map((m) => modelDisplayName(m.id))[0] ?? "—"}`,
      }));

    const nav = STATIC_ITEMS.filter((s) =>
      needle ? s.title.toLowerCase().includes(needle) : true,
    );
    return [...nav, ...sessions];
  }, [rows, q]);

  const go = useCallback(
    (item: Item) => {
      close();
      router.push(item.href);
    },
    [router, close],
  );

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, items.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter" && items[active]) {
      e.preventDefault();
      go(items[active]);
    }
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="border-border text-muted-foreground hover:text-foreground hover:bg-secondary flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs transition-colors"
        aria-label="Open command palette"
      >
        <span>Jump to…</span>
        <kbd className="bg-surface-2 border-border rounded border px-1 font-mono text-[10px]">⌘K</kbd>
      </button>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-[12vh] backdrop-blur-sm"
      onClick={close}
      role="presentation"
    >
      <div
        className="panel w-full max-w-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Jump to session"
      >
        <input
          ref={(el) => el?.focus()}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          placeholder="Search sessions and pages…"
          className="placeholder:text-muted-foreground w-full bg-transparent px-4 py-3 text-sm outline-none"
        />
        <div className="border-border/60 max-h-[52vh] overflow-y-auto border-t">
          {items.length === 0 ? (
            <p className="text-muted-foreground p-6 text-center text-sm">No matches.</p>
          ) : (
            <ul>
              {items.map((it, i) => (
                <li key={it.id}>
                  <button
                    onClick={() => go(it)}
                    onPointerEnter={() => setActive(i)}
                    className={cn(
                      "flex w-full items-center gap-3 px-4 py-2 text-left transition-colors",
                      i === active ? "bg-secondary" : "hover:bg-secondary/60",
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{it.title}</span>
                      <span className="text-muted-foreground block truncate text-[11px]">
                        {it.hint}
                        {it.meta ? ` — ${it.meta}` : ""}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <footer className="border-border/60 text-muted-foreground flex gap-3 border-t px-4 py-2 font-mono text-[10px]">
          <span>↑↓ navigate</span>
          <span>↵ open</span>
          <span>esc close</span>
        </footer>
      </div>
    </div>
  );
}
