"use client";

import { Shell } from "@/webview/routes/shell";
import { SessionsRoute } from "@/webview/routes/sessions";
import { ActivityRoute } from "@/webview/routes/activity";
import { ModelsRoute } from "@/webview/routes/models";
import { HealthRoute } from "@/webview/routes/health";
import { SessionDetailRoute } from "@/webview/routes/session-detail";
import { RouterProvider, usePathname } from "@/webview/router";
import { invalidateAll } from "@/webview/use-rpc";

/**
 * The route table.
 *
 * Five entries, matched in order, which is all the file-system router was
 * actually doing here. The one dynamic segment is the session id.
 */
function Routes() {
  const pathname = usePathname();

  const session = /^\/sessions\/(.+)$/.exec(pathname);
  if (session) return <SessionDetailRoute id={decodeURIComponent(session[1])} />;

  switch (pathname) {
    case "/activity":
      return <ActivityRoute />;
    case "/models":
      return <ModelsRoute />;
    case "/settings/health":
      return <HealthRoute />;
    default:
      return <SessionsRoute />;
  }
}

export function App() {
  return (
    <RouterProvider onRefresh={invalidateAll}>
      <Shell>
        <Routes />
      </Shell>
    </RouterProvider>
  );
}
