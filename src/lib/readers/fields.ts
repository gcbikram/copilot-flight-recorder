/**
 * Tolerant accessors for replayed session objects.
 *
 * The shape of a Copilot session file is not a contract — fields appear,
 * disappear and change type between editor versions. Every reader goes through
 * these so a renamed field degrades to a zero or an empty list rather than
 * throwing partway through a session.
 */

export type AnyRec = Record<string, unknown>;

/** Editor-written JSON frequently carries a BOM that `JSON.parse` rejects. */
export function stripBomText(s: string): string {
  return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
}

export function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

export function rec(v: unknown): AnyRec {
  return v && typeof v === "object" ? (v as AnyRec) : {};
}

export function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

/** Copilot stores human text as a string, `{value}`, or a markdown object. */
export function textOf(v: unknown): string {
  if (typeof v === "string") return v;
  if (!v || typeof v !== "object") return "";
  const o = v as AnyRec;
  if (typeof o.value === "string") return o.value;
  if (typeof o.text === "string") return o.text;
  if (Array.isArray(o.parts)) return o.parts.map(textOf).join("");
  return "";
}

/**
 * A filesystem path out of a serialised `URI`.
 *
 * VS Code writes these as `{ $mid, fsPath, path, external, scheme }`; `fsPath`
 * is already platform-native, so it is preferred over `path`, which carries a
 * leading slash before the drive letter on Windows.
 */
export function pathOf(v: unknown): string {
  const o = rec(v);
  if (typeof o.fsPath === "string") return o.fsPath;
  if (typeof o.path === "string") return o.path.replace(/^\/([a-zA-Z]:)/, "$1");
  return typeof v === "string" ? v : "";
}

export function basename(p: string): string {
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? p;
}

/**
 * The command line a terminal tool call actually ran.
 *
 * The editor stores this as `{ original, forDisplay, toolEdited? }`, never a
 * bare string. `toolEdited` is present when the tool rewrote the model's
 * suggestion, and that rewrite is what reached the shell.
 */
export function commandLineOf(v: unknown): string {
  if (typeof v === "string") return v;
  const o = rec(v);
  for (const key of ["toolEdited", "original", "forDisplay"]) {
    const candidate = o[key];
    if (typeof candidate === "string" && candidate) return candidate;
  }
  return textOf(v);
}

/**
 * A tool call id in the one form both logs agree on.
 *
 * The chat session file appends `__vscode-<timestamp>` to the id the model
 * produced; the transcript log keeps the bare id. Stripping the suffix takes
 * the match rate between the two from 0% to 98.9% across the local corpus.
 */
export function normaliseCallId(id: string): string {
  return id.replace(/__vscode-\d+$/, "");
}

/** Lowercased extension including the dot, or `(none)`. */
export function extname(p: string): string {
  const base = basename(p);
  const i = base.lastIndexOf(".");
  return i > 0 ? base.slice(i).toLowerCase() : "(none)";
}
