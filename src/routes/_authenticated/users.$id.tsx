import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronLeft, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { usePeople } from "@/mobile/native-people";
import { useOnline } from "@/lib/browser-library";
import { userQuery, discoverQuery } from "@/lib/library";
import { SharedRow } from "./playlists.index";
import { AvatarImg } from "@/components/avatar-img";
import { UserRoleBadge } from "@/lib/roles";

export const Route = createFileRoute("/_authenticated/users/$id")({
  head: () => ({
    meta: [
      { title: "Listener — Nova" },
      { name: "description", content: "A Nova listener's profile." },
      { property: "og:title", content: "Listener — Nova" },
      { property: "og:description", content: "A Nova listener's profile." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: UserPage,
});

function UserPage() {
  const { id } = Route.useParams();
  const { user } = Route.useRouteContext();
  const online = useOnline();
  const people = usePeople(user.id, online, true, "", false);
  const follows = people.saved.some(p => p.id === id);
  const profile = useQuery({ ...userQuery(id), enabled: online });
  const u = profile.data ?? people.saved.find(p => p.id === id);
  const isLoading = online && profile.isLoading;
  const { data: lists = [] } = useQuery({ ...discoverQuery(id), enabled: online });
  const name = u?.display_name || u?.username || "Listener";
  return (
    <div>
      <Link to="/users" className="inline-flex items-center gap-1 pt-4 text-sm text-muted-foreground"><ChevronLeft className="h-4 w-4" /> People</Link>
      {isLoading ? null : !u ? <p className="type-meta py-10 text-center">User not found</p> : (
        <header className="flex flex-col items-center pt-6 text-center">
          <AvatarImg path={u.avatar_url} name={name} className="h-24 w-24 text-4xl" />
          <h1 className="type-large mt-3">{name}</h1>
          <UserRoleBadge id={id} />
          {u.username && <p className="type-meta">@{u.username}</p>}
          {u.bio && <p className="mt-2 max-w-xs text-sm text-muted-foreground">{u.bio}</p>}
          {id !== user.id && (people.status === "failed" && online ?
            <Button className="mt-3" variant="secondary" onClick={people.retry}>Retry follow status</Button> :
            <Button className="mt-3" variant={follows ? "secondary" : "default"} aria-pressed={follows}
              disabled={!online || people.changing || people.status !== "ready"}
              onClick={() => void people.setFollow(u, !follows).catch(() => toast.error("Couldn’t update your follows. Try again."))}>
              {follows ? <Check className="size-4"/> : <UserPlus className="size-4"/>}
              {follows ? "Following" : "Follow"}
            </Button>)}
        </header>
      )}
      {u && <section className="mt-8"><h2 className="type-section">Public playlists</h2>
        {lists.length === 0 ? <p className="type-meta mt-2">No public playlists yet.</p> : lists.map((p) => <SharedRow key={p.id} p={p} />)}</section>}
    </div>
  );
}
