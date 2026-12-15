import { createFileRoute, Outlet, redirect, useRouterState } from "@tanstack/react-router";
import { useRouteMotion } from "@/lib/route-motion";
import { supabase } from "@/integrations/supabase/client";
import { importHandoff } from "@/lib/import-handoff";
import { PlayerProvider } from "@/lib/player";
import { DownloadsProvider } from "@/lib/downloads";
import { useQuery } from "@tanstack/react-query";
import { myStatusQuery } from "@/lib/roles";
import { BottomNav, MiniPlayer, NowPlaying } from "@/components/player-ui";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth", search: location.pathname === "/import" ? importHandoff(location.search) : {} });
    return { user: data.user };
  },
  component: Layout,
});

function Layout() {
  const path = useRouterState({ select: state => state.location.pathname });
  const panel = useRouteMotion(path);
  const { data: status } = useQuery(myStatusQuery);
  if (status?.banned) return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-8 text-center">
      <h1 className="type-large">Account banned</h1>
      <p className="type-meta">This account has been banned from tiksong.</p>
      <button onClick={() => supabase.auth.signOut()} className="rounded-xl border border-border px-4 py-2 text-sm font-semibold">Log out</button>
    </div>
  );
  return (
    <DownloadsProvider>
    <PlayerProvider>
      <div ref={panel} className="mx-auto min-h-screen max-w-xl px-5 pb-44 pt-[max(env(safe-area-inset-top),20px)]">
        <Outlet />
      </div>
      <MiniPlayer />
      <BottomNav />
      <NowPlaying />
    </PlayerProvider>
    </DownloadsProvider>
  );
}
