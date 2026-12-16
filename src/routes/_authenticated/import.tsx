import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CloudSearch } from "@/components/cloud-search";
import { addToPlaylist, playlistsQuery } from "@/lib/library";
import { tracksQuery } from "@/lib/tracks";
import { useSettings } from "@/lib/settings";
import { readSpotifyTitle } from "@/lib/provider-search.functions";
import { beginPlaylistOnly, pendingPlaylistOnly, setPlaylistOnly } from "@/mobile/saved-membership";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Check, ClipboardPaste, Loader2, Pause, Play, X } from "lucide-react";
import { importTikTok } from "@/lib/tiktok.functions";
import { importSoundCloud, previewSoundCloud } from "@/lib/soundcloud.functions";
import { resolveTikTok, type Resolved } from "@/lib/tiktok-resolve";
import { supabase } from "@/integrations/supabase/client";
import { extractSoundCloudUrl, extractSpotifyUrl, extractTikTokUrl, formatTime } from "@/lib/tiktok-url";
import { Button } from "@/components/ui/button";
import { browserImportHandoff as importHandoff } from "@/lib/import-handoff";

export const Route = createFileRoute("/_authenticated/import")({
  validateSearch: importHandoff,
  head: () => ({
    meta: [
      { title: "Import audio — Nova" },
      { name: "description", content: "Search and play SoundCloud tracks, or add music from a shared link to a playlist." },
      { property: "og:title", content: "Import audio — Nova" },
      { property: "og:description", content: "Search and play SoundCloud tracks, or add music from a shared link to a playlist." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ImportPage,
});

type Preview = Omit<Resolved, "audioUrl"> & { audioUrl: string | null; alreadyImported: boolean; source: "tiktok" | "soundcloud" };

async function preview(url: string, quality: "high" | "standard"): Promise<Preview> {
  const r = await resolveTikTok(url, quality);
  const { data: session } = await supabase.auth.getUser();
  if (!session.user) throw new Error("Please sign in again to import audio.");
  const { data: existing, error } = await supabase.from("tracks").select("id, removed").eq("tiktok_id", r.tiktokId).eq("user_id", session.user.id).maybeSingle();
  if (error) throw new Error("Couldn't check your library. Please try again.");
  return { ...r, alreadyImported: !!existing && !existing.removed, source: "tiktok" };
}

function ImportPage() {
  const qc = useQueryClient();
  const { settings } = useSettings();
  const { data: playlists = [] } = useQuery(playlistsQuery);
  const { data: library = [] } = useQuery(tracksQuery);
  const readSpotify = useServerFn(readSpotifyTitle);
  const [mode, setMode] = useState<"search" | "link">("link");
  const [initialSearch, setInitialSearch] = useState("");
  const [spotifySearch, setSpotifySearch] = useState(false);
  const [destination, setDestination] = useState("");
  const destinationName = destination === "all" ? "Saved" : playlists.find(p => p.id === destination)?.name;
  const doImport = useServerFn(importTikTok);
  const scPreview = useServerFn(previewSoundCloud);
  const scImport = useServerFn(importSoundCloud);
  const { url: initialUrl } = Route.useSearch();
  const [text, setText] = useState(initialUrl ?? "");
  const [stage, setStage] = useState<"idle" | "reading" | "preview" | "saving" | "done">("idle");
  const [data, setData] = useState<Preview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const request = useRef(0);
  const scUrl = extractSoundCloudUrl(text);
  const spotifyUrl = extractSpotifyUrl(text);
  const url = extractTikTokUrl(text) ?? scUrl ?? spotifyUrl;

  useEffect(() => () => { request.current += 1; audio.current?.pause(); }, []);

  const stopPreview = () => {
    audio.current?.pause();
    audio.current = null;
    setPreviewPlaying(false);
  };

  const changeText = (value: string) => {
    request.current += 1;
    stopPreview();
    setText(value); setStage("idle"); setData(null); setErr(null);
  };

  const paste = async () => {
    try {
      changeText(await navigator.clipboard.readText());
    } catch {
      toast.error("Clipboard access was blocked — long-press the field to paste.");
    }
  };

  const fetchPreview = async () => {
    if (!url || stage === "reading" || stage === "saving") return;
    const version = ++request.current;
    stopPreview();
    setErr(null);
    setStage("reading");
    try {
      if (spotifyUrl) {
        const title = await readSpotify({ data: spotifyUrl });
        if (version === request.current) {
          setInitialSearch(title); setSpotifySearch(true); setStage("idle"); setMode("search");
        }
        return;
      }
      const d: Preview = scUrl ? { ...(await scPreview({ data: { url: scUrl } })), audioUrl: null, source: "soundcloud" } : await preview(url, settings.quality);
      if (version !== request.current) return;
      setData(d);
      setStage("preview");
    } catch (e) {
      if (version !== request.current) return;
      setErr((e as Error).message);
      setStage("idle");
    }
  };

  const togglePreview = () => {
    if (!data?.audioUrl) return;
    if (!audio.current) {
      audio.current = new Audio(data.audioUrl);
      audio.current.onended = () => setPreviewPlaying(false);
    }
    if (audio.current.paused) {
      audio.current.play().then(() => setPreviewPlaying(true)).catch(() => toast.error("Preview unavailable — you can still import."));
    } else {
      audio.current.pause();
      setPreviewPlaying(false);
    }
  };

  const confirm = async () => {
    if (!data || !destination || stage === "saving") return;
    audio.current?.pause();
    setPreviewPlaying(false);
    setStage("saving");
    try {
      const { alreadyImported: _a, source, audioUrl, ...rest } = data;
      if (source === "tiktok" && !audioUrl) throw new Error("Audio unavailable. Read the link again.");
      const { data: session } = await supabase.auth.getSession();
      const owner = session.session?.user.id;
      if (!owner) throw new Error("Please sign in again to import audio.");
      const existing = library.find(t => !t.removed && t.audio_path.startsWith(owner + "/") && (
        t.source_url === data.sourceUrl || (!!data.tiktokId && t.tiktok_id === data.tiktokId)
      ));
      const r = existing ? { id: existing.id, duplicate: true }
        : source === "soundcloud" ? await scImport({ data: { url: data.sourceUrl } })
        : audioUrl ? await doImport({ data: { ...rest, audioUrl } }) : null;
      if (!r) throw new Error("Couldn’t import that recording.");
      if (destination === "all") await setPlaylistOnly(owner, r.id, false);
      else {
        if (!r.duplicate) beginPlaylistOnly(owner, r.id);
        const { error } = await addToPlaylist(destination, r.id);
        if (error) throw error;
        if (!r.duplicate || pendingPlaylistOnly(owner, r.id)) await setPlaylistOnly(owner, r.id, true);
      }
      await Promise.all(["tracks", "playlists", "playlist-only"].map(key => qc.invalidateQueries({ queryKey: [key] })));
      toast.success("Added to " + destinationName);
      setStage("done");
    } catch (e) {
      setErr((e as Error).message);
      setStage("preview");
    }
  };

  const reset = () => { changeText(""); setDestination(""); };
  const switchMode = (next: "link" | "search") => { reset(); setMode(next); setSpotifySearch(false); setInitialSearch(""); };

  return (
    <div className="import-page pt-6">
      <h1 className="type-large mt-1">{mode === "search" ? "Search music" : "Import audio"}</h1>
      <div className="flex gap-2 mt-4">
        <Button type="button" disabled={stage === "saving"} variant={mode === "link" ? "default" : "secondary"} aria-pressed={mode === "link"} onClick={() => switchMode("link")}>Paste link</Button>
        <Button type="button" disabled={stage === "saving"} variant={mode === "search" ? "default" : "secondary"} aria-pressed={mode === "search"} onClick={() => switchMode("search")}>SoundCloud</Button>
      </div>
      {mode === "search" && !data && <CloudSearch initial={initialSearch} spotify={spotifySearch} select={hit => {
        setData({ title: hit.title, artist: hit.artist, creator: hit.artist, source: "soundcloud",
          audioUrl: null, sourceUrl: hit.url, coverUrl: hit.cover || null, duration: hit.duration || null, alreadyImported: false, tiktokId: "" });
        setStage("preview"); setErr(null);
      }}/>}
      {mode === "link" && <form onSubmit={(event) => { event.preventDefault(); if (stage === "idle") void fetchPreview(); }}>
      <div className="mt-6 rounded-2xl bg-card p-2 border border-border">
        <div className="flex items-center gap-2">
          <input
            value={text}
            onChange={(e) => changeText(e.target.value)}
            aria-label="TikTok, SoundCloud or Spotify link"
            disabled={stage === "saving"}
            placeholder="TikTok, SoundCloud or Spotify link"
            inputMode="url"
            className="h-11 min-w-0 flex-1 bg-transparent px-3 text-sm font-medium outline-none placeholder:text-muted-foreground"
          />
          {text ? (
            <Button type="button" variant="ghost" size="icon" aria-label={stage === "reading" ? "Cancel reading" : "Clear"} disabled={stage === "saving"} onClick={reset} className="text-muted-foreground"><X className="h-4 w-4" /></Button>
          ) : (
            <Button type="button" variant="secondary" onClick={paste} className="h-9 gap-1.5 rounded-lg px-3 text-xs font-semibold">
              <ClipboardPaste className="h-3.5 w-3.5" /> Paste
            </Button>
          )}
        </div>
      </div>
      {text && !url && <p className="mt-2 px-1 type-meta text-destructive">Paste a TikTok, SoundCloud or Spotify track link.</p>}

      {stage === "idle" || stage === "reading" ? (
        <Button
          type="submit"
          disabled={!url || stage === "reading"}
          className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary text-[0.9375rem] font-semibold text-primary-foreground disabled:opacity-40"
        >
          {stage === "reading" ? <><Loader2 className="h-4 w-4 animate-spin" /> Reading link…</> : "Preview sound"}
        </Button>
      ) : null}
      </form>}

      {err && <p role="alert" className="mt-4 rounded-xl bg-destructive/10 p-3 type-meta text-destructive">{err}</p>}

      {data && stage !== "idle" && stage !== "reading" && (
        <div className="mt-6 overflow-hidden rounded-2xl bg-card border border-border animate-in fade-in slide-in-from-bottom-2">
          <div className="flex gap-4 p-4">
            <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-secondary">
              {data.coverUrl && <img src={data.coverUrl} alt="" className="h-full w-full object-cover" />}
              {data.audioUrl && <Button variant="ghost" aria-label={previewPlaying ? "Pause preview" : "Play preview"} onClick={togglePreview} disabled={stage === "saving"} className="absolute inset-0 h-full w-full p-0 bg-background/30">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-foreground text-background">
                  {previewPlaying ? <Pause className="h-4 w-4 fill-current" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}
                </span>
              </Button>}
            </div>
            <div className="min-w-0 flex-1">
              <div className="type-song line-clamp-2">{data.title}</div>
              <div className="type-meta mt-1 truncate">{data.artist}</div>
              <div className="type-meta truncate">{data.source === "soundcloud" ? "SoundCloud · " : "from "}@{data.creator}</div>
              <div className="type-time mt-2">{data.duration ? formatTime(data.duration) : "—"} · {data.source === "soundcloud" ? "SoundCloud" : "MP3"}</div>
            </div>
          </div>
          <div className="border-t border-border p-3">
            {stage !== "done" && <label className="mb-3 block type-meta">Add to playlist
              <select value={destination} disabled={stage === "saving"} onChange={event => setDestination(event.target.value)}
                className="mt-1 block w-full rounded-xl bg-secondary px-3 py-3 text-foreground">
                <option value="" disabled>Choose a playlist</option>
                <option value="all">Saved</option>
                {playlists.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>}
            {stage === "done" ? (
               <div className="flex flex-wrap gap-2">
                 <div role="status" className="flex h-11 w-full items-center justify-center gap-2 text-sm font-semibold text-primary"><Check className="h-4 w-4" /> Added to {destinationName}</div>
                 <Button asChild variant="secondary" className="h-11 flex-1"><Link to="/playlists/$id" params={{ id: destination }}>Open playlist</Link></Button>
                 <Button onClick={reset} className="h-11 flex-1 text-sm font-semibold">Import another</Button>
              </div>
            ) : (
              <Button
                onClick={confirm}
                disabled={!destination || stage === "saving"}
                className="flex min-h-11 h-auto w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold whitespace-normal"
              >
                {stage === "saving" ? <><Loader2 className="h-4 w-4 animate-spin" /> Saving audio…</> : err ? "Try again" : destinationName ? "Add to " + destinationName : "Add to playlist"}
              </Button>
            )}
          </div>
        </div>
      )}

    </div>
  );
}
