"use client";

import { Bot } from "lucide-react";
import type { ReactNode } from "react";
import { OtelChip } from "@/components/otel-chip";
import { LiveRefresh } from "@/components/live-refresh";
import { CommandPalette } from "@/components/command-palette";
import { NavLinks } from "@/components/nav-links";
import { ThemeToggle } from "@/components/theme-toggle";
import { Link } from "@/webview/router";
import { useRpc } from "@/webview/use-rpc";

/**
 * The chrome around every route — what `app/layout.tsx` rendered.
 *
 * The `<html>`/`<head>`/`<body>` scaffolding is gone: the host writes that
 * document, because it is where the CSP nonce and the webview asset URIs have
 * to be stamped. What is left is the header, the frame and the footer.
 *
 * The layout used to read the session list on the server so the palette could
 * search it, and noted that this cost nothing because the summaries were
 * already cached for the page. That still holds, by a different mechanism —
 * `useRpc` shares one in-flight request across every component that asks.
 */
export function Shell({ children }: { children: ReactNode }) {
  const statuses = useRpc("otel.statuses", undefined);
  const list = useRpc("sessions.list", undefined);

  const flowing = statuses.data?.some((s) => s.state === "on") ?? false;

  return (
    <div className="flex min-h-full flex-col">
      <header className="border-border/70 bg-background/80 sticky top-0 z-30 border-b backdrop-blur-xl">
        <div className="mx-auto flex h-16 w-full max-w-[1400px] items-center gap-4 px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="bg-primary/15 text-primary ring-primary/30 grid size-8 place-items-center rounded-lg ring-1">
              <Bot className="size-4" />
            </span>
            <span className="text-sm font-semibold tracking-tight">
              Copilot Flight Recorder
            </span>
          </Link>
          <div className="ml-4 hidden md:block">
            <NavLinks />
          </div>
          <div className="ml-auto flex items-center gap-2.5">
            <CommandPalette rows={list.data?.sessions ?? []} />
            <LiveRefresh />
            <OtelChip flowing={flowing} />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1400px] flex-1 px-6 py-8">{children}</main>

      <footer className="border-border/60 text-muted-foreground mx-auto w-full max-w-[1400px] border-t px-6 py-4 text-xs">
        Reads local Copilot logs only. Figures are an estimate — reconcile against
        GitHub billing before trusting them.
      </footer>
    </div>
  );
}
