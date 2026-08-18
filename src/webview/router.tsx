/**
 * The router.
 *
 * A webview has no address bar and no history API worth using — `pushState`
 * works, but the panel is recreated from scratch on reload, so a path the
 * editor cannot restore is a path that breaks. Location lives in the hash,
 * which survives a reload and which `webview.setState` can persist.
 *
 * The surface is deliberately the subset of `next/navigation` the components
 * already used — `usePathname`, `useRouter().push`, and a `Link` — so the call
 * sites needed an import swap and nothing more.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type AnchorHTMLAttributes,
  type ReactNode,
} from "react";
import { vscode } from "@/webview/rpc";

const HOME = "/";

function pathFromHash(): string {
  const raw = window.location.hash.replace(/^#/, "");
  return raw.startsWith("/") ? raw : HOME;
}

type RouterValue = {
  pathname: string;
  push: (href: string) => void;
  back: () => void;
  /** Kept for parity with `next/navigation`; refetches instead of re-rendering. */
  refresh: () => void;
};

const RouterContext = createContext<RouterValue | null>(null);

export function RouterProvider({
  children,
  onRefresh,
}: {
  children: ReactNode;
  onRefresh?: () => void;
}) {
  const [pathname, setPathname] = useState(pathFromHash);
  // History is a stack the webview keeps itself; nothing renders it, so only
  // the setter is bound.
  const [, setStack] = useState<string[]>([]);

  useEffect(() => {
    const onHashChange = () => setPathname(pathFromHash());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  // The editor restores this when the panel is revealed after being hidden, so
  // reopening the dashboard lands where it was left.
  useEffect(() => {
    vscode.setState({ pathname });
  }, [pathname]);

  const push = useCallback((href: string) => {
    setStack((s) => [...s, pathFromHash()]);
    window.location.hash = href;
  }, []);

  const back = useCallback(() => {
    setStack((s) => {
      const previous = s[s.length - 1];
      window.location.hash = previous ?? HOME;
      return s.slice(0, -1);
    });
  }, []);

  const value = useMemo<RouterValue>(
    () => ({ pathname, push, back, refresh: () => onRefresh?.() }),
    [pathname, push, back, onRefresh],
  );

  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

function useRouterValue(): RouterValue {
  const value = useContext(RouterContext);
  if (!value) throw new Error("useRouter must be used inside <RouterProvider>");
  return value;
}

export function useRouter(): RouterValue {
  return useRouterValue();
}

export function usePathname(): string {
  return useRouterValue().pathname;
}

/**
 * `next/link`'s stand-in.
 *
 * Renders a real anchor so middle-click, focus order and screen readers behave,
 * but navigates through the router rather than letting the webview follow the
 * href — a top-level navigation inside a webview unloads the panel.
 */
export function Link({
  href,
  children,
  onClick,
  ...rest
}: { href: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  const { push } = useRouter();
  return (
    <a
      href={`#${href}`}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented) return;
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        push(href);
      }}
      {...rest}
    >
      {children}
    </a>
  );
}

export { HOME };
