import { useOnline, useOwner } from "@/lib/browser-library";
import { PlaylistArtwork, useCoverIndex, playlistPhoto } from "@/components/playlist-artwork";
import { copyCover, uploadCover, removeCover } from "@/mobile/playlist-covers";
import { useDownloads } from "@/lib/downloads";
import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Camera, Loader2, Pencil, Play, Pause, Trash2, X, Globe, Lock, Bookmark, BookmarkCheck } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { playlistsQuery, removeFromPlaylist, setPublic, sharedPlaylistQuery, savedPlaylistsQuery, setSaved } from "@/lib/library";
import { tracksQuery } from "@/lib/tracks";
import { usePlayer } from "@/lib/player";
import { Cover, DownloadButton, DownloadPlaylistButton } from "@/components/player-ui";
import { formatTime } from "@/lib/tiktok-url";
import { SavedPlaylist } from "@/components/saved-playlist";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/playlists/$id")({
  head: () => ({
    meta: [
      { title: "Playlist — Nova" },
      { name: "description", content: "A playlist of saved TikTok sounds." },
      { property: "og:title", content: "Playlist — Nova" },
      { property: "og:description", content: "A playlist of saved TikTok sounds." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PlaylistDetail,
});

function PlaylistDetail() {
  const { id } = Route.useParams();
  return id === "all" ? <SavedPlaylist /> : <CustomPlaylist id={id} />;
}

function CustomPlaylist({ id }: { id: string }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const p = usePlayer();
  const { data: lists = [], isLoading } = useQuery(playlistsQuery);
  const { data: all = [] } = useQuery(tracksQuery);
  const list = lists.find((l) => l.id === id);
  const tracks = useMemo(() => (list?.track_ids ?? []).map((tid) => all.find((t) => t.id === tid)).filter((t) => t && !t.removed) as typeof all, [list, all]);
  const owner = useOwner(), online = useOnline(), dl = useDownloads();
  const coverIndex = useCoverIndex(id,owner,!!list?.is_public);
  const oldCover = coverIndex.data?.[id];
  const [busy, setBusy] = useState(false);
  const playable = tracks.filter(t => online || dl.isOffline(t.id));
  const playingHere = p.playing && playable.some(t => t.id === p.current?.id) && p.queue.length === playable.length && p.queue.every((t,i) => t.id === playable[i]?.id);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");

  if (isLoading) return <p className="type-meta py-10 text-center">Loading…</p>;
  if (!list) return <SharedPlaylist id={id} />;

  const rename = async () => {
    const { error } = await supabase.from("playlists").update({ name: name.trim() || list.name }).eq("id", id);
    if (error) { toast.error(error.message); return; }
    setEditing(false);
    qc.invalidateQueries({ queryKey: ["playlists"] });
  };
  const del = async () => {
    if (!confirm(`Delete “${list.name}”? Songs stay in your library.`)) return;
    const { error } = await supabase.from("playlists").delete().eq("id", id).eq("user_id", owner).select("id").single();
    if (error) { toast.error("Couldn’t delete this playlist."); return; }
    if (oldCover) await removeCover(owner, oldCover, list.is_public).catch(() => undefined);
    qc.invalidateQueries({ queryKey: ["playlists"] });
    nav({ to: "/playlists" });
  };
  const togglePublic = async () => {
    let transferred: string | undefined;
    try {
      if (oldCover) transferred = await copyCover(owner,id,oldCover,!list.is_public);
    } catch { toast.error("Couldn’t move the playlist picture."); return; }
    const { error } = await setPublic(id, !list.is_public);
    if (error) { if (transferred) await removeCover(owner,transferred,!list.is_public).catch(() => undefined); toast.error(error.message); return; }
    if (oldCover && transferred) await removeCover(owner,oldCover,list.is_public).catch(() => toast.error("Couldn’t remove the old cover."));
    void qc.invalidateQueries({queryKey:["playlist-art"]});
    toast.success(list.is_public ? "Playlist is now private" : "Playlist is now public — others can find and save it");
    qc.invalidateQueries({ queryKey: ["playlists"] });
  };
  const changePicture = async (file?: File) => {
    if (!file || busy) return;
    setBusy(true);
    try {
      await uploadCover(owner,id,list.is_public,await playlistPhoto(file));
      if (oldCover) await removeCover(owner,oldCover,list.is_public);
      toast.success("Playlist picture updated");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn’t update the playlist picture."); }
    finally { await qc.invalidateQueries({queryKey:["playlist-art"]}); setBusy(false); }
  };
  const remove = async (tid: string) => {
    await removeFromPlaylist(id, tid);
    qc.invalidateQueries({ queryKey: ["playlists"] });
  };

  return (
    <div>
      <Link to="/playlists" className="mt-4 inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="h-4 w-4" /> Playlists</Link>
      <header className="mt-3 flex flex-wrap items-end justify-between gap-2">
        <label className="relative grid size-14 cursor-pointer place-items-center rounded-lg bg-secondary" title="Change playlist picture"><PlaylistArtwork id={id} ownerId={owner} shared={list.is_public}>{tracks[0] ? <Cover track={tracks[0]} className="size-14 rounded-lg" /> : <Camera className="size-5" />}</PlaylistArtwork><span className="pointer-events-none absolute bottom-0 right-0 rounded-full bg-background p-1">{busy ? <Loader2 className="size-3 animate-spin"/> : <Camera className="size-3" />}</span><input aria-label="Change playlist picture" className="absolute inset-0 w-full cursor-pointer opacity-0" type="file" accept="image/*" disabled={!online || busy} onChange={e => { void changePicture(e.target.files?.[0]); e.target.value=""; }} /></label>
        <div className="min-w-0 flex-1">
          {editing ? (
            <input aria-label="Playlist name" autoFocus value={name} onChange={(e) => setName(e.target.value)} onBlur={rename} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} className="type-large w-full rounded-lg bg-secondary px-2 outline-none" />
          ) : <h1 className="type-large truncate">{list.name}</h1>}
          <p className="type-meta mt-1">{tracks.length} tracks{list.is_public ? " · Public" : " · Private"}</p>
        </div>
        <button aria-label={list.is_public ? "Make private" : "Make public"} disabled={!online || busy || coverIndex.isLoading} onClick={togglePublic} className="rounded-full bg-secondary p-2.5">{list.is_public ? <Globe className="h-4 w-4 text-primary" /> : <Lock className="h-4 w-4" />}</button>
        <button disabled={!online || busy} aria-label="Rename" onClick={() => { setName(list.name); setEditing(true); }} className="rounded-full bg-secondary p-2.5"><Pencil className="h-4 w-4" /></button>
        <button disabled={!online || busy} aria-label="Delete playlist" onClick={del} className="rounded-full bg-secondary p-2.5 text-destructive"><Trash2 className="h-4 w-4" /></button>
      </header>
      {tracks.length > 0 && (
        <div className="mt-5 flex items-center gap-2">
          <button disabled={!playable.length} onClick={() => playingHere ? p.toggle() : playable[0] && p.playTrack(playable[0].id, playable)} className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-primary text-sm font-semibold text-primary-foreground">{playingHere ? <Pause className="size-4 fill-current"/> : <Play className="size-4 fill-current"/>} {playingHere ? "Pause" : "Play"}</button>
          <DownloadPlaylistButton tracks={tracks} name={list.name} disabled={!online} />
        </div>
      )}
      <div className="mt-3">
        {tracks.length === 0 ? <p className="type-meta py-12 text-center">Empty — add songs from Saved using the + list button.</p> : tracks.map((t) => (
          <div key={t.id} className="flex items-center gap-3 py-2">
            <button className="flex min-w-0 flex-1 items-center gap-3 text-left" disabled={!online && !dl.isOffline(t.id)} style={!online && !dl.isOffline(t.id) ? {opacity:.45} : undefined} onClick={() => p.playTrack(t.id, playable)}>
              <Cover track={t} className="h-12 w-12 shrink-0 rounded-lg" />
              <div className="min-w-0">
                <div className={cn("type-song truncate", p.current?.id === t.id && "text-primary")}>{t.title}</div>
                <div className="type-meta truncate">{t.artist ?? t.creator}{t.duration ? ` · ${formatTime(t.duration)}` : ""}</div>
              </div>
            </button>
            <DownloadButton track={t} />
            <button aria-label="Remove from playlist" onClick={() => remove(t.id)} className="p-2 text-muted-foreground"><X className="h-4 w-4" /></button>
          </div>
        ))}
      </div>
    </div>
  );
}

function SharedPlaylist({ id }: { id: string }) {
  const qc = useQueryClient();
  const p = usePlayer();
  const { data: list, isLoading } = useQuery(sharedPlaylistQuery(id));
  const { data: saved = [] } = useQuery(savedPlaylistsQuery);
  const isSaved = saved.some((s) => s.id === id);
  if (isLoading) return <p className="type-meta py-10 text-center">Loading…</p>;
  if (!list) return <div className="py-16 text-center"><p className="type-section">Playlist not found</p><Link to="/playlists" className="type-meta mt-2 underline">Back</Link></div>;
  const tracks = list.tracks;
  const owner = list.owner?.display_name || list.owner?.username || "Listener";
  const toggleSave = async () => {
    const { error } = await setSaved(id, !isSaved);
    if (error) { toast.error(error.message); return; }
    toast.success(isSaved ? "Removed from your library" : "Saved to your library");
    qc.invalidateQueries({ queryKey: ["saved-playlists"] });
  };
  return (
    <div>
      <Link to="/playlists" className="mt-4 inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="h-4 w-4" /> Playlists</Link>
      <header className="mt-3">
        <h1 className="type-large truncate">{list.name}</h1>
        <p className="type-meta mt-1">by <Link to="/users/$id" params={{ id: list.user_id }} className="underline">{owner}</Link> · {tracks.length} tracks</p>
      </header>
      <div className="mt-5 flex gap-2">
        {tracks.length > 0 && <button onClick={() => p.playTrack(tracks[0]!.id, tracks)} className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-primary text-sm font-semibold text-primary-foreground"><Play className="h-4 w-4 fill-current" /> Play</button>}
        <button onClick={toggleSave} className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-secondary text-sm font-semibold">{isSaved ? <><BookmarkCheck className="h-4 w-4 text-primary" /> Saved</> : <><Bookmark className="h-4 w-4" /> Save</>}</button>
      </div>
      <div className="mt-3">
        {tracks.map((t) => (
          <button key={t.id} className="flex w-full items-center gap-3 py-2 text-left" onClick={() => p.playTrack(t.id, tracks)}>
            <Cover track={t} className="h-12 w-12 shrink-0 rounded-lg" />
            <div className="min-w-0">
              <div className={cn("type-song truncate", p.current?.id === t.id && "text-primary")}>{t.title}</div>
              <div className="type-meta truncate">{t.artist ?? t.creator}{t.duration ? ` · ${formatTime(t.duration)}` : ""}</div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
