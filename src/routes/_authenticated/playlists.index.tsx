import { LibrarySearch } from "@/components/library-search";
import { PlaylistArtwork } from "@/components/playlist-artwork";
import { useOwner,useSavedExclusions } from "@/lib/browser-library";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, ListMusic, Library, Globe } from "lucide-react";
import { toast } from "sonner";
import { playlistsQuery, createPlaylist, savedPlaylistsQuery, discoverQuery, type SharedPlaylist } from "@/lib/library";
import { tracksQuery } from "@/lib/tracks";
import { Cover } from "@/components/player-ui";

export const Route = createFileRoute("/_authenticated/playlists/")({
  head: () => ({
    meta: [
      { title: "Playlists — Nova" },
      { name: "description", content: "Your playlists of saved music." },
      { property: "og:title", content: "Playlists — Nova" },
      { property: "og:description", content: "Your playlists of saved music." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PlaylistsPage,
});

function PlaylistsPage() {
  const qc = useQueryClient(), owner = useOwner();
  const { data = [], isLoading } = useQuery(playlistsQuery);
  const { data: tracks = [] } = useQuery(tracksQuery);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const excluded = useSavedExclusions();
  const savedCount = tracks.filter(t => !t.removed && !excluded?.has(t.id)).length;
  const create = async () => {
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    try {
      const { error } = await createPlaylist(name.trim());
      if (error) throw error;
      setName("");
      setCreating(false);
      await qc.invalidateQueries({ queryKey: ["playlists"] });
    } catch { toast.error("Couldn’t create the playlist. Try again."); }
    finally { setSubmitting(false); }
  };
  return (
    <div>
      <header className="playlist-heading pt-6">
        <div>
        <div className="type-caption">Library</div>
        <h1 className="type-large mt-1">Playlists</h1>
        </div>
        <button className="playlist-compose" aria-expanded={creating} aria-controls="playlist-create" onClick={() => setCreating(!creating)}>{creating ? "Cancel" : "New playlist"}</button>
      </header>
      <LibrarySearch />
      {creating && <form id="playlist-create" className="mt-5 flex gap-2" onSubmit={(event) => { event.preventDefault(); void create(); }}>
        <input autoFocus aria-label="New playlist name" value={name} onChange={(e) => setName(e.target.value)} placeholder="New playlist name" className="h-11 min-w-0 flex-1 rounded-xl bg-secondary px-3 text-sm font-medium outline-none placeholder:text-muted-foreground" />
        <button disabled={!name.trim() || submitting} className="flex h-11 items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50"><Plus className="h-4 w-4" /> Create</button>
      </form>}
      <div className="mt-4">
        <Link to="/playlists/$id" params={{ id: "all" }} className="saved-feature flex items-center gap-3">
          <div className="flex h-14 w-14 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Library className="h-6 w-6" /></div>
          <div className="min-w-0"><div className="type-song truncate">Saved</div><div className="type-meta">{savedCount} {savedCount === 1 ? "track" : "tracks"} · Default</div></div>
        </Link>
        {isLoading ? <p className="type-meta py-10 text-center">Loading…</p> : data.length === 0 ? (
          <div className="py-16 text-center">
            <ListMusic className="mx-auto h-8 w-8 text-muted-foreground" />
            <p className="type-section mt-3">No custom playlists yet</p>
            <p className="type-meta mt-1">Create one, then add songs with the + list button on any track.</p>
          </div>
        ) : data.map((p) => {
          const first = tracks.find((t) => t.id === p.track_ids[0]);
          return (
            <Link key={p.id} to="/playlists/$id" params={{ id: p.id }} className="flex items-center gap-3 rounded-xl py-2">
              <PlaylistArtwork id={p.id} ownerId={owner} shared={p.is_public}>{first ? <Cover track={first} className="h-14 w-14 rounded-lg" /> : <div className="flex h-14 w-14 items-center justify-center rounded-lg bg-secondary"><ListMusic className="h-5 w-5 text-muted-foreground" /></div>}</PlaylistArtwork>
              <div className="min-w-0">
                <div className="type-song flex items-center gap-1.5 truncate">{p.name}{p.is_public && <Globe className="h-3.5 w-3.5 text-primary" />}</div>
                <div className="type-meta">{p.track_ids.length} {p.track_ids.length === 1 ? "track" : "tracks"}</div>
              </div>
            </Link>
          );
        })}
      </div>
      <SharedSection title="Bookmarked playlists" q={savedPlaylistsQuery} empty="Playlists you save from others show up here." />
      <SharedSection title="Discover" q={discoverQuery()} empty="No public playlists from others yet." />
    </div>
  );
}

function SharedSection({ title, q, empty }: { title: string; q: { queryKey: readonly unknown[]; queryFn?: any }; empty: string }) {
  const { data = [] } = useQuery(q as any) as { data?: SharedPlaylist[] };
  return (
    <section className="mt-8">
      <h2 className="type-section">{title}</h2>
      {data.length === 0 ? <p className="type-meta mt-2">{empty}</p> : data.map((p) => <SharedRow key={p.id} p={p} />)}
    </section>
  );
}

export function SharedRow({ p }: { p: SharedPlaylist }) {
  const first = p.tracks[0];
  return (
    <Link to="/playlists/$id" params={{ id: p.id }} className="flex items-center gap-3 rounded-xl py-2">
      <PlaylistArtwork id={p.id} ownerId={p.user_id} shared={p.is_public}>{first ? <Cover track={first} className="h-14 w-14 rounded-lg" /> : <div className="flex h-14 w-14 items-center justify-center rounded-lg bg-secondary"><ListMusic className="h-5 w-5 text-muted-foreground" /></div>}</PlaylistArtwork>
      <div className="min-w-0">
        <div className="type-song truncate">{p.name}</div>
        <div className="type-meta truncate">by {p.owner?.display_name || p.owner?.username || "Listener"} · {p.tracks.length} tracks</div>
      </div>
    </Link>
  );
}
