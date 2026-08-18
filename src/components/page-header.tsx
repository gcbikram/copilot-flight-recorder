import type { ReactNode } from "react";

/**
 * The standard page opener: an eyebrow pill, the title, and one line of
 * orientation. Every page uses it so the fold looks the same everywhere.
 */
export function PageHeader({
  eyebrow,
  title,
  children,
  action,
}: {
  eyebrow: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="border-primary/25 bg-primary/10 text-primary inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium tracking-[0.14em] uppercase">
          {eyebrow}
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">{title}</h1>
        {children ? (
          <p className="text-muted-foreground mt-1 max-w-2xl text-sm">{children}</p>
        ) : null}
      </div>
      {action}
    </div>
  );
}

/** Section heading inside a page — one step down from the page title. */
export function SectionHeader({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="text-sm font-semibold tracking-tight">{title}</h2>
      {children ? (
        <p className="text-muted-foreground text-xs">{children}</p>
      ) : null}
    </div>
  );
}
