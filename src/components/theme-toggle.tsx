"use client";

import { useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";

export type Theme = "graphite" | "daylight";
/** `null` means "whatever the editor is using". */
export type ThemeChoice = Theme | null;

export const THEME_STORAGE_KEY = "copilot-dash.theme";

/**
 * Theme resolution, inside an editor.
 *
 * The dashboard has its own two-theme design system, and every colour in it is
 * an oklch token tuned as a set. Rebinding those tokens to `--vscode-*` would
 * hand the palette to whatever theme the user runs and lose the tuning, so the
 * editor is followed at the only granularity that matters — light or dark —
 * and the palette stays ours.
 *
 * VS Code stamps `vscode-light` / `vscode-dark` / `vscode-high-contrast` onto
 * `<body>` and rewrites them when the colour theme changes, so that class is
 * the signal. An explicit choice from the toggle overrides it; clearing the
 * choice goes back to following.
 */
function editorPrefersDark(): boolean {
  const list = document.body.classList;
  if (list.contains("vscode-light") || list.contains("vscode-high-contrast-light")) {
    return false;
  }
  // Dark, high-contrast dark, and the no-class case (outside a webview) all
  // land on the design's default.
  return true;
}

export function storedChoice(): ThemeChoice {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    return raw === "daylight" || raw === "graphite" ? raw : null;
  } catch {
    return null;
  }
}

function resolve(choice: ThemeChoice): Theme {
  if (choice) return choice;
  return editorPrefersDark() ? "graphite" : "daylight";
}

// The two classes are set together everywhere so the document is never in a
// state where neither — or both — theme is claimed.
function setThemeClasses(theme: Theme) {
  const root = document.documentElement;
  root.classList.toggle("theme-daylight", theme === "daylight");
  root.classList.toggle("dark", theme !== "daylight");
}

/**
 * Applied before the first render rather than in an effect.
 *
 * There is no server render to match any more, but the reason the old inline
 * `<head>` script existed still applies: the document ships with `class="dark"`
 * and painting graphite for a frame before flipping to daylight reads as a bug.
 */
export function applyStoredTheme(): void {
  setThemeClasses(resolve(storedChoice()));
}

const listeners = new Set<() => void>();

function notify() {
  for (const fn of listeners) fn();
}

function subscribe(fn: () => void) {
  listeners.add(fn);

  // Following the editor means reacting when the user switches colour theme,
  // which arrives as a class swap on <body> and nothing else.
  const observer = new MutationObserver(() => {
    if (storedChoice() !== null) return;
    setThemeClasses(resolve(null));
    notify();
  });
  observer.observe(document.body, { attributes: true, attributeFilter: ["class"] });

  window.addEventListener("storage", fn);
  return () => {
    listeners.delete(fn);
    observer.disconnect();
    window.removeEventListener("storage", fn);
  };
}

// The <html> class list is the source of truth — `applyStoredTheme` owns it
// before React exists, so React reads it rather than keeping a second copy
// that could disagree.
function readTheme(): Theme {
  return document.documentElement.classList.contains("theme-daylight")
    ? "daylight"
    : "graphite";
}

/**
 * Both halves of the state, in one comparable value.
 *
 * `useSyncExternalStore` re-renders only when the snapshot changes by
 * `Object.is`, so the resolved theme alone is not enough: pinning daylight and
 * then releasing back to auto while the editor is light leaves the theme
 * identical and the button label stale. The choice has to be in here too.
 */
function snapshot(): string {
  return `${storedChoice() ?? "auto"}|${readTheme()}`;
}

function parse(snap: string): { choice: ThemeChoice; theme: Theme } {
  const [choice, theme] = snap.split("|");
  return {
    choice: choice === "auto" ? null : (choice as Theme),
    theme: theme as Theme,
  };
}

function apply(theme: Theme) {
  const root = document.documentElement;
  // Every token changes at once; without this the page runs one colour
  // transition per element and the swap arrives as a smear.
  root.classList.add("theme-switching");
  setThemeClasses(theme);
  // Two frames: one for the new colours to be painted, one to hand transitions
  // back for ordinary hover work. rAF is suspended in a background tab, so a
  // timer guarantees the class is dropped either way — otherwise hover
  // animations would stay dead for the rest of the session.
  const restore = () => root.classList.remove("theme-switching");
  const timer = setTimeout(restore, 200);
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      clearTimeout(timer);
      restore();
    });
  });
  notify();
}

function store(choice: ThemeChoice) {
  try {
    if (choice) localStorage.setItem(THEME_STORAGE_KEY, choice);
    else localStorage.removeItem(THEME_STORAGE_KEY);
  } catch {
    /* storage blocked — the choice simply does not persist */
  }
}

const CHOICES: ThemeChoice[] = [null, "graphite", "daylight"];

/**
 * Cycles follow-the-editor -> graphite -> daylight.
 *
 * Three states rather than the old two, because "follow the editor" is the one
 * a user in an editor most likely wants and there is nowhere else to express
 * it.
 */
export function ThemeToggle() {
  const { choice, theme } = parse(
    useSyncExternalStore(subscribe, snapshot, () => "auto|graphite"),
  );

  const next = CHOICES[(CHOICES.indexOf(choice) + 1) % CHOICES.length];
  const label = choice ?? "auto";

  const advance = () => {
    store(next);
    apply(resolve(next));
    // `apply` notifies, but only after setting classes that may not have
    // changed; the choice did change either way and the label reads it.
    notify();
  };

  const Icon = choice === null ? Monitor : theme === "daylight" ? Sun : Moon;

  return (
    <button
      type="button"
      onClick={advance}
      aria-label={`Theme: ${label}. Switch to ${next ?? "auto"}.`}
      title={
        choice === null
          ? "Following the editor theme"
          : `Pinned to ${choice} — click to cycle`
      }
      className="border-border text-muted-foreground hover:bg-secondary hover:text-foreground flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs transition-colors"
    >
      <Icon className="size-3.5" />
      <span className="hidden font-mono sm:inline">{label}</span>
    </button>
  );
}
