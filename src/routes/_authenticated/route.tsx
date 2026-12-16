import { useEffect } from "react";
import { offlineSession, recordAccess, rememberLibrary, restoreLibrary, selectListener, signOutBrowser, useOnline } from "@/lib/browser-library";
import { createFileRoute, Outlet, redirect, useRouterState } from "@tanstack/react-router";
import { useRouteMotion } from "@/lib/route-motion";
import { supabase } from "@/integrations/supabase/client";
import { browserImportHandoff as importHandoff } from "@/lib/import-handoff";
import { PlayerProvider } from "@/lib/player";
import { DownloadsProvider } from "@/lib/downloads";
import { useQuery } from "@tanstack/react-query";
import { myStatusQuery } from "@/lib/roles";
import { LibrarySidebar } from "@/components/library-sidebar";
import { BrowserTransport } from "@/components/browser-transport";
import { BottomNav, NowPlaying } from "@/components/player-ui";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location, context }) => {
    const saved = navigator.onLine ? null : offlineSession();
    const id = navigator.onLine ? (await supabase.auth.getUser()).data.user?.id : saved?.id;
    selectListener(context.queryClient, id || "");
    if (!id) throw redirect({ to: "/auth", search: location.pathname === "/import" ? importHandoff(location.search) : {} });
    if (saved?.allowed) restoreLibrary(context.queryClient, id);
    return { user: { id } };
  },
  component: Layout,
});

function Layout() {
  const { queryClient, user } = Route.useRouteContext();
  const online = useOnline();
  const path = useRouterState({ select: state => state.location.pathname });
  const panel = useRouteMotion(path);
  const { data: status, refetch } = useQuery({ ...myStatusQuery, enabled: online });
  const saved = online ? null : offlineSession();
  const allowed = online ? status?.banned === false : saved?.id === user.id && saved.allowed;
  useEffect(() => {
    if (online && typeof status?.banned === "boolean") recordAccess(user.id, status.banned);
  }, [online, status, user.id]);
  useEffect(() => allowed ? rememberLibrary(queryClient, user.id) : undefined, [allowed, queryClient, user.id]);
  if (status?.banned || saved?.banned) return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-8 text-center">
      <h1 className="type-large">Account banned</h1>
      <p className="type-meta">This account has been banned from Nova.</p>
      <button onClick={() => void signOutBrowser()} className="rounded-xl border border-border px-4 py-2 text-sm font-semibold">Log out</button>
    </div>
  );
  if (!allowed) return <main className="grid min-h-screen place-content-center gap-4 px-6 text-center">
    <p>{online ? "Checking your account…" : "Go online to verify this account before listening offline."}</p>
    {online && <button onClick={() => void refetch()}>Retry</button>}
  </main>;
  return (
    <DownloadsProvider key={user.id} owner={user.id}>
    <PlayerProvider>
      <div className="nova-workspace">
      <LibrarySidebar />
      <main ref={panel} className="nova-main mx-auto min-h-screen max-w-xl px-5 pb-44 pt-[max(env(safe-area-inset-top),20px)]">
        <Outlet />
      </main>
      <BrowserTransport />
      <BottomNav />
      <NowPlaying />
      </div>
    </PlayerProvider>
    </DownloadsProvider>
  );
}
