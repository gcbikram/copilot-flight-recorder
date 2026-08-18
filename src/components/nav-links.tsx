"use client";

import { Link } from "@/webview/router";
import { usePathname } from "@/webview/router";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/", label: "Sessions" },
  { href: "/activity", label: "Activity" },
  { href: "/models", label: "Models" },
  { href: "/settings/health", label: "Health" },
];

export function NavLinks() {
  const pathname = usePathname();

  return (
    <nav className="flex items-center gap-1 text-sm">
      {NAV.map((n) => {
        const active = n.href === "/" ? pathname === "/" : pathname.startsWith(n.href);
        return (
          <Link
            key={n.href}
            href={n.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative rounded-md px-3 py-1.5 transition-colors",
              active
                ? "bg-secondary text-foreground"
                : "text-muted-foreground hover:text-foreground hover:bg-secondary/60",
            )}
          >
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}
