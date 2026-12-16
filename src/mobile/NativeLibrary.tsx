import { useCallback, useMemo, useEffect, useRef, useState } from "react";
import { supabase } from "../integrations/supabase/client";
import { IPhonePlayerProvider, clearIPhoneQueue, usesIPhonePlayer } from "./iphone-player";
import { queueNavigation } from "./queue-navigation";
import { usePlayer } from "../lib/player";
import { useDownloads } from "../lib/downloads";
import { ACCENTS, BACKGROUNDS, RADII, TEXT_SIZES, useSettings } from "../lib/settings";
import { usePeople } from "./native-people";
import { useDashboard } from "./native-dashboard";
import { avatarSrc, type PublicProfile } from "../lib/library";
import { addToPlaylist, createPlaylist, removeFromPlaylist, setSaved } from "../lib/library";
import { extractSoundCloudUrl, extractSpotifyUrl, formatTime } from "../lib/tiktok-url";
import type { Track } from "../lib/tracks";
import {
  fetchCatalog,
  cacheCatalog,
  emptyCatalog,
  matches,
  readCatalog,
  type Collection,
} from "./native-catalog";
import { artwork, letterArtwork, host, send } from "./native-bridge";
import { cachedProfile, fetchProfile, saveProfile, savePhoto, photoFile } from "./native-profile";
import {
  cachedCovers,
  rememberCovers,
  fetchCovers,
  coverKey,
  coverUrl,
  uploadCover,
  copyCover,
  removeCover,
} from "./playlist-covers";
import {
  downloadActivity,
  isDownloading,
  playlistAvailability,
  type DownloadBatch,
} from "./download-activity";
import { useImportSearch } from "./use-import-search";
import { useSoundCloudSearch } from "./soundcloud-search";
import {
  inspectLink,
  openOriginal,
  useVersions,
  versionQuery,
  type MusicLink,
} from "./music-links";
import { mergeLinks, useLinkedSongs } from "./linked-songs";
import { importLink, previewLink, type ImportPreview } from "./native-import";
import { pendingPlaylistOnly, setPlaylistOnly } from "./saved-membership";
import { useReleaseUpdate } from "./use-release-update";
import { installedVersion } from "./releases";

const searchScopes = ["All", "Songs", "Playlists", "People", "Imports"] as const;
type SearchScope = (typeof searchScopes)[number];
type Row = {
  kind: string;
  title: string;
  action: string;
  sub?: string;
  art?: string;
  disabled?: boolean;
  more?: string;
  prompt?: string;
  confirm?: string;
  icon?: string;
  downloading?: boolean;
  value?: number;
  isPublic?: boolean;
  downloaded?: boolean;
  canEdit?: boolean;
  canMove?: boolean;
  online?: boolean;
  source?: string;
};
type PlaylistChoice = {
  title: string;
  url: string;
  trackId?: string;
  link?: MusicLink;
  sound?: MusicLink | undefined;
  sharedUrl?: string | undefined;
  origin: "song" | "catalog" | "soundcloud" | "preview" | "shared" | "link";
};
const row = (title: string, action: string, sub = ""): Row => ({
  kind: "action",
  title,
  action,
  sub,
});
export function NativeLibrary({ owner }: { owner: string }) {
  return (
    <IPhonePlayerProvider owner={owner}>
      <LibraryScreens owner={owner} />
    </IPhonePlayerProvider>
  );
}

function LibraryScreens({ owner }: { owner: string }) {
  const dl = useDownloads(),
    player = usePlayer(),
    { settings, update } = useSettings(),
    release = useReleaseUpdate();
  const [catalog, setCatalog] = useState(() => readCatalog(owner));
  const [covers, setCovers] = useState(() => cachedCovers(owner));
  const [playingFrom, setPlayingFrom] = useState("");
  const [batch, setBatch] = useState<DownloadBatch | null>(null);
  const [editing, setEditing] = useState(false);
  const writingPlaylist = useRef(false);
  const playlistRevision = useRef(0);
  const transfer = downloadActivity(batch, dl.jobs);
  const [network, setNetwork] = useState(navigator.onLine),
    [connected, setConnected] = useState(false);
  const [epoch, setEpoch] = useState(0),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const [stack, setStack] = useState(["library"]),
    [query, setQuery] = useState("");
  const [scope, setScope] = useState<SearchScope>("All");
  const [shared, setShared] = useState<string[]>([]),
    [blocked, setBlocked] = useState(
      () => !!owner && localStorage.getItem("tiksong-blocked:" + owner) === "1",
    );
  const inbox = useRef<string[]>([]);
  function finishShare(url: string) {
    if (!inbox.current.includes(url)) return;
    inbox.current = inbox.current.filter((item) => item !== url);
    setShared(inbox.current);
    window.tikSongFinishShare?.(url);
  }
  const [importMode, setImportMode] = useState<"link" | "soundcloud">("link");
  const [soundCloudQuery, setSoundCloudQuery] = useState("");
  const [source, setSource] = useState<{ song: MusicLink; sharedUrl?: string | undefined }>();
  const [unavailable, setUnavailable] = useState<MusicLink>();
  const [choice, setChoice] = useState<PlaylistChoice | null>(null);
  const [destinationQuery, setDestinationQuery] = useState("");
  const activeChoice = useRef<PlaylistChoice | null>(null);
  const [savingImport, setSavingImport] = useState(false);
  const [importNotice, setImportNotice] = useState("");
  const mounted = useRef(true);
  useEffect(() => {
    if (!batch || transfer?.active) return;
    const timer = setTimeout(() => setBatch(null), 3000);
    return () => clearTimeout(timer);
  }, [batch, transfer?.active]);
  useEffect(() => {
    if (!message || message.endsWith("…")) return;
    const timer = setTimeout(() => setMessage(""), 4200);
    return () => clearTimeout(timer);
  }, [message]);
  useEffect(() => {
    if (!importNotice || savingImport) return;
    const timer = setTimeout(() => setImportNotice(""), 4200);
    return () => clearTimeout(timer);
  }, [importNotice, savingImport]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [profile, setProfile] = useState(() => cachedProfile(owner));
  const [role, setRole] = useState(profile.role || "user");
  const [listFilter, setListFilter] = useState("");
  const [peopleQuery, setPeopleQuery] = useState("");
  const [selectedPerson, setSelectedPerson] = useState<PublicProfile | null>(null);
  const [email, setEmail] = useState("");
  const [removed, setRemoved] = useState<{ id: string; title: string }[]>([]);
  useEffect(() => {
    let live = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (live) setEmail(data.session?.user.email || "");
    });
    return () => {
      live = false;
    };
  }, [owner]);
  const [deviceOnly, setDeviceOnly] = useState(false);
  const [preview, setPreview] = useState<(ImportPreview & { url: string }) | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [picked, setPicked] = useState<{
    title: string;
    artist: string;
    source: string;
    provider: string;
  } | null>(null);
  const operation = useRef(false),
    previewRequest = useRef(0);
  const invalidatePreview = useCallback(() => {
    setPreviewing(false);
    setMessage((status) => (status === "Checking track…" ? "" : status));
    return ++previewRequest.current;
  }, []);
  const page = stack.at(-1)!,
    [view, arg = ""] = page.split(":");
  const dashboard = useDashboard(owner, page, network, blocked, epoch);
  const dashboardRole = dashboard.role || role;
  const [limit, setLimit] = useState(100);
  const push = (p: string) => setStack((s) => (s.at(-1) === p ? s : [...s, p]));
  const back = () => setStack((s) => (s.length > 1 ? s.slice(0, -1) : ["library"]));
  const refresh = () => setEpoch((e) => e + 1);
  useEffect(() => {
    const sync = () => {
      setNetwork(navigator.onLine);
      refresh();
    };
    const foreground = () => {
      if (document.visibilityState === "visible" && navigator.onLine) refresh();
    };
    document.addEventListener("visibilitychange", foreground);
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    const timer = setInterval(
      () => {
        if (navigator.onLine) refresh();
      },
      30 * 60 * 1000,
    );
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", foreground);
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);
  useEffect(() => {
    let active = true;
    const revision = playlistRevision.current;
    const isCurrent = () =>
      active && !writingPlaylist.current && revision === playlistRevision.current;
    const coverRequest = new AbortController();
    if (!owner || !network) {
      setConnected(false);
      setBusy(false);
      return;
    }
    setBusy(true);
    (async () => {
      const { data, error } = await supabase.rpc("my_status");
      if (error) throw error;
      if (!active) return;
      const banned = Boolean((data as { banned?: boolean } | null)?.banned);
      setBlocked(banned);
      setRole((data as { role?: string } | null)?.role || "user");
      localStorage.setItem("tiksong-blocked:" + owner, banned ? "1" : "0");
      if (banned) {
        window.tikSongMusic?.command("pause");
        if (usesIPhonePlayer()) void clearIPhoneQueue().catch(() => {});
        localStorage.removeItem("tiksong-native-library:" + owner);
        setCatalog(emptyCatalog);
        return;
      }
      void fetchProfile(owner, (data as { role?: string } | null)?.role ?? "user")
        .then((p) => {
          if (active) setProfile(p);
        })
        .catch(() => {});
      const next = await fetchCatalog(owner);
      if (isCurrent()) {
        cacheCatalog(owner, next);
        setCatalog(next);
        setConnected(true);
        void fetchCovers(owner, next.lists, coverRequest.signal)
          .then((art) => {
            if (!isCurrent()) return;
            setCovers(art);
            rememberCovers(owner, art);
          })
          .catch(() => {});
      }
    })()
      .catch(() => {
        if (isCurrent()) {
          setConnected(false);
          setMessage("Library unavailable. Showing music on this device.");
        }
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
      coverRequest.abort();
    };
  }, [owner, network, epoch]);
  const availableOnline = network && connected;
  useEffect(() => {
    if (!availableOnline) invalidatePreview();
  }, [availableOnline, invalidatePreview]);
  const offline = !network || (!!owner && !connected && !busy);
  const linked = useLinkedSongs(owner, availableOnline && !blocked, epoch);
  const versions = view === "versions" ? source?.song : undefined;
  const cloud = useSoundCloudSearch(
    versions ? versionQuery(versions) : soundCloudQuery,
    (!!versions || (stack.includes("import") && importMode === "soundcloud")) &&
      availableOnline &&
      !blocked,
  );
  const alternatives = useVersions(versions, cloud.result?.tracks);
  const librarySearch = (view === "library" || view === "search") && !blocked;
  const showSongs = scope === "All" || scope === "Songs";
  const showImports = scope === "All" || scope === "Imports" || scope === "Songs";
  const showPeople = scope === "All" || scope === "People";
  const peopleTerm = view === "people" ? peopleQuery : query;
  const people = usePeople(
    owner,
    availableOnline && !blocked,
    view === "people" || view === "person" || (librarySearch && showPeople && !!query.trim()),
    peopleTerm,
    view !== "person",
  );
  useEffect(() => {
    if (view !== "history" || !availableOnline || !owner || blocked) return;
    let live = true;
    void supabase
      .from("tracks")
      .select("id,title")
      .eq("user_id", owner)
      .eq("removed", true)
      .order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (live) {
          if (error) setMessage(error.message);
          else setRemoved(data || []);
        }
      });
    return () => {
      live = false;
    };
  }, [view, availableOnline, owner, blocked, epoch]);
  const personRow = (p: PublicProfile): Row => ({
    ...row(
      p.display_name || p.username || "Listener",
      "person:" + p.id,
      p.username ? "@" + p.username : "",
    ),
    kind: "person",
    art: p.avatar_url ? "person-" + p.id : "",
  });
  const global = useImportSearch(
    librarySearch && showImports ? query : "",
    availableOnline && !!owner,
    owner,
  );
  const { downloads, songs, lists, availability } = useMemo(() => {
    const songs = new Map(catalog.tracks.map((t) => [t.id, t]));
    const local = dl.offline.filter(
      (t) =>
        t.id.startsWith("device-") ||
        (!!owner && (t.audio_path.startsWith(owner + "/") || songs.has(t.id))),
    );
    const downloads = new Map(local.map((t) => [t.id, t]));
    const saved = new Set(catalog.saved);
    for (const t of local) {
      if (
        !songs.has(t.id) &&
        ((!catalog.tracks.length && !connected) || t.id.startsWith("device-"))
      )
        saved.add(t.id);
      songs.set(t.id, { ...songs.get(t.id), ...t });
    }
    const lists: Collection[] = [
      { id: "saved", name: "Saved", own: true, track_ids: [...saved] },
      ...catalog.lists.map((p) => ({ ...p, track_ids: [...p.track_ids] })),
    ];
    mergeLinks(lists, songs, linked.links);
    const availability = new Map(
      lists.map((p) => [p.id, playlistAvailability(p.track_ids, songs, downloads)]),
    );
    return { downloads, songs, lists, availability };
  }, [dl.offline, catalog, owner, connected, linked.links]);
  const list = lists.find((l) => l.id === arg),
    song = songs.get(arg);
  const destinations = view === "pickPlaylist" ? lists.filter((p) => p.own) : [];
  const searchDestinations = destinations.length >= 6;
  const destinationFilter = searchDestinations ? destinationQuery : "";
  const readiness = view === "list" ? availability.get(arg) : undefined;
  const checkingDownloads = dl.loading || !!dl.storageError;
  const editable = !!list?.own && list.id !== "saved";
  const external = linked.links.find((t) => t.id === arg);
  const playlistArt = (p: Collection) =>
    covers[p.id] ? coverKey(covers[p.id]!) : p.track_ids[0] || "";
  const activePlaylist =
    view === "list" &&
    playingFrom === arg &&
    !!player.current &&
    !!list?.track_ids.includes(player.current.id);
  function startDownload(tracks: Track[], playlist?: string) {
    const todo = tracks.filter(
      (t) => !downloads.has(t.id) && t.audioUrl && !isDownloading(dl.jobs[t.id]),
    );
    if (!todo.length) return;
    const ids = todo.map((track) => track.id);
    setBatch((previous) => {
      if (previous?.ids.some((id) => isDownloading(dl.jobs[id])))
        return { ids: [...new Set([...previous.ids, ...ids])] };
      return playlist ? { ids, playlist } : { ids };
    });
    setMessage("");
    setImportNotice("");
    dl.download(todo);
  }
  const ownTracks = useMemo(
    () => catalog.tracks.filter((t) => t.audio_path.startsWith(owner + "/")),
    [catalog.tracks, owner],
  );
  async function editPlaylist(verb: string, id: string, value: string) {
    if (
      view !== "options" ||
      !list?.own ||
      list.id !== id ||
      id === "saved" ||
      writingPlaylist.current
    )
      return;
    const name = value.trim();
    if (verb === "rename" && !name) throw new Error("Enter a playlist name.");
    // A refresh that started before an edit can finish after the write.
    // Discard its list and artwork results even after the editing lock clears.
    playlistRevision.current++;
    writingPlaylist.current = true;
    setEditing(true);
    setMessage(verb === "cover" ? "Saving picture…" : "Updating playlist…");
    const shared = !!list.isPublic;
    const removing = verb === "deletePlaylist";
    const visibility = verb === "public" || verb === "private";
    const nextShared = visibility ? verb === "public" : shared;
    const next = { ...list, isPublic: nextShared };
    let newCover: string | undefined;
    try {
      const oldCover =
        covers[id] ||
        (verb !== "rename" && (await fetchCovers(owner, [list], new AbortController().signal))[id]);
      if (verb === "cover") {
        newCover = await uploadCover(owner, id, shared, photoFile(value));
      } else {
        if (visibility && oldCover && shared !== nextShared)
          newCover = await copyCover(owner, id, oldCover, nextShared);
        if (verb === "rename") next.name = name;
        const table = supabase.from("playlists");
        const change = removing
          ? table.delete()
          : table.update(visibility ? { is_public: nextShared } : { name });
        const { data, error } = await change
          .eq("id", id)
          .eq("user_id", owner)
          .select("id")
          .single();
        if (error || data?.id !== id) {
          if (newCover) await removeCover(owner, newCover, nextShared);
          throw new Error("Couldn’t update this playlist. Refresh and try again.");
        }
      }
      const updated = {
        ...catalog,
        lists: removing
          ? catalog.lists.filter((p) => p.id !== id)
          : catalog.lists.map((p) => (p.id === id ? next : p)),
      };
      const art = { ...covers };
      if (newCover) art[id] = newCover;
      if (removing) delete art[id];
      cacheCatalog(owner, updated);
      rememberCovers(owner, art);
      if (mounted.current) {
        setCatalog(updated);
        setCovers(art);
        setMessage(
          removing
            ? "Playlist deleted"
            : verb === "cover"
              ? "Picture updated"
              : verb === "rename"
                ? "Playlist renamed"
                : nextShared
                  ? "Playlist is public"
                  : "Playlist is private",
        );
        if (removing) {
          setStack((s) => s.filter((p) => p !== "options:" + id && p !== "list:" + id));
          if (playingFrom === id) setPlayingFrom("");
        } else if (verb === "rename") {
          setStack((s) => (s.at(-1) === "options:" + id ? s.slice(0, -1) : s));
        }
      }
      if (removing)
        await linked.remove(id).catch(() => {
          if (mounted.current)
            setMessage("Playlist deleted. Some private links could not be cleared.");
        });
      if (oldCover && (newCover || removing))
        await removeCover(owner, oldCover, shared).catch(() => {
          if (mounted.current)
            setMessage("Playlist updated. Couldn’t remove the previous picture.");
        });
    } finally {
      playlistRevision.current++;
      writingPlaylist.current = false;
      if (mounted.current) {
        setEditing(false);
        refresh();
      }
    }
  }
  function openChoice(next: PlaylistChoice) {
    if (!availableOnline || operation.current || activeChoice.current) return;
    activeChoice.current = next;
    setDestinationQuery("");
    setUnavailable(undefined);
    setChoice(next);
    setMessage("");
    setImportNotice("");
    push("pickPlaylist");
  }
  function showVersions(song: MusicLink, sharedUrl?: string) {
    activeChoice.current = null;
    setChoice(null);
    setUnavailable(undefined);
    setSource({ song, sharedUrl });
    setMessage("");
    setImportNotice("");
    setStack((s) => [...s.filter((p) => p !== "versions" && p !== "pickPlaylist"), "versions"]);
  }
  async function prepareSound(
    url: string,
    fallback: MusicLink | undefined,
    origin: PlaylistChoice["origin"],
  ) {
    const request = invalidatePreview();
    setMessage("Checking track…");
    // A slow public metadata lookup shouldn't block a normal SoundCloud import.
    const song = await (
      extractSoundCloudUrl(url) && fallback
        ? Promise.race([
            inspectLink(url),
            new Promise<MusicLink>((resolve) => setTimeout(() => resolve(fallback), 3500)),
          ])
        : inspectLink(url)
    ).catch(() => fallback);
    if (!mounted.current || request !== previewRequest.current) return;
    setMessage("");
    const sharedUrl = origin === "shared" ? url : undefined;
    const copy =
      song?.provider === "SoundCloud" &&
      ownTracks.find((t) => extractSoundCloudUrl(t.source_url || "") === song.url);
    if (copy) {
      openChoice({ title: copy.title, url: copy.source_url, origin, trackId: copy.id, sharedUrl });
      return;
    }
    if (song?.restricted || song?.provider === "Spotify") {
      showVersions(song, sharedUrl);
      return;
    }
    if (extractSpotifyUrl(url))
      throw new Error("Couldn't read Spotify. Share a public track link.");
    openChoice({
      title: song?.title || url,
      url: song?.url || url,
      sound: song,
      sharedUrl,
      origin,
    });
  }
  async function saveToPlaylist(destination: Pick<Collection, "id" | "name"> | null, newName = "") {
    const request = activeChoice.current;
    if (!request || operation.current || !availableOnline || (!destination && !newName)) return;
    operation.current = true;
    setSavingImport(true);
    setUnavailable(undefined);
    setMessage("");
    setImportNotice("Adding to " + (destination?.name ?? newName) + "…");
    let importingAudio = false;
    try {
      if (!destination) {
        const { data, error } = await createPlaylist(newName);
        if (error || !data) throw error || new Error("Couldn’t create the playlist.");
        destination = { id: data.id, name: newName };
        if (mounted.current)
          setCatalog((c) => ({
            ...c,
            lists: [
              ...c.lists,
              { id: data.id, name: newName, own: true, ownerId: owner, track_ids: [] },
            ],
          }));
      }
      const saved = destination.id === "saved";
      const sc = extractSoundCloudUrl(request.url);
      const existing =
        songs.get(request.trackId || "") ||
        (sc ? ownTracks.find((t) => extractSoundCloudUrl(t.source_url || "") === sc) : undefined);
      if (request.link) {
        await linked.save(destination.id, request.link);
      } else {
        // A shared track can be linked directly into a playlist. Saving a copy in
        // the listener's own library uses the normal account-scoped importer.
        importingAudio = !!sc;
        const imported =
          existing && (!saved || existing.audio_path.startsWith(owner + "/"))
            ? { id: existing.id, duplicate: true }
            : await importLink(request.url, settings.quality);
        importingAudio = false;
        if (saved) {
          await setPlaylistOnly(owner, imported.id, false);
        } else {
          if (!imported.duplicate || pendingPlaylistOnly(owner, imported.id))
            await setPlaylistOnly(owner, imported.id, true);
          const { error } = await addToPlaylist(destination.id, imported.id);
          if (error) throw error;
        }
      }
      if (!mounted.current) return;
      const sharedUrl =
        request.sharedUrl || (request.origin === "shared" ? request.url : undefined);
      if (sharedUrl) finishShare(sharedUrl);
      if (request.origin === "preview") setPreview(null);
      if (request === activeChoice.current) {
        activeChoice.current = null;
        setChoice(null);
        const note = (request.link ? "Link added to " : "Added to ") + destination.name;
        setMessage(note);
        setImportNotice(note);
        setStack((s) => s.filter((page) => page !== "pickPlaylist" && page !== "versions"));
      }
    } catch (error) {
      if (mounted.current && request === activeChoice.current && importingAudio) {
        const message = error instanceof Error ? error.message : "";
        if (/too many imports|sign in again/i.test(message)) setImportNotice(message);
        else {
          setUnavailable(
            request.sound || {
              provider: "SoundCloud",
              url: request.url,
              title: request.title,
              artist: "",
            },
          );
          setImportNotice(
            /preview|download|private|blocked/i.test(message)
              ? "Full audio is unavailable for this upload."
              : "Couldn't import this upload. Retry or choose a different version.",
          );
        }
      } else if (mounted.current && request === activeChoice.current)
        setImportNotice(
          "Couldn’t add to " + (destination?.name ?? newName) + ". Select the playlist to retry.",
        );
    } finally {
      operation.current = false;
      if (mounted.current) {
        setSavingImport(false);
        refresh();
      }
    }
  }
  const playable = useCallback(
    (t: Track) =>
      !t.id.startsWith("link-") && (downloads.has(t.id) || Boolean(availableOnline && t.audioUrl)),
    [downloads, availableOnline],
  );
  const { current: currentTrack, restoreTrack } = player;
  useEffect(() => {
    if (!blocked && !currentTrack && restoreTrack)
      restoreTrack([...songs.values()].filter(playable));
  }, [blocked, currentTrack, restoreTrack, songs, playable]);
  const artist = (t: Track) => t.artist || t.creator || "Nova";
  const count = (n: number) => n + (n === 1 ? " track" : " tracks");
  const listRow = (p: Collection): Row => ({
    kind: p.id === "saved" ? "saved" : "playlist",
    title: p.name,
    sub: checkingDownloads ? availability.get(p.id)!.summary : availability.get(p.id)!.listing,
    action: "list:" + p.id,
    isPublic: !!p.isPublic,
    art: playlistArt(p),
  });
  const songRow = (t: Track): Row =>
    t.id.startsWith("link-")
      ? {
          kind: "preview",
          title: t.title,
          art: t.id,
          action: "openLink:" + t.id,
          more: "song:" + t.id,
          sub: (extractSpotifyUrl(t.source_url) ? "Spotify" : "SoundCloud") + " ↗ · " + artist(t),
          disabled: !availableOnline,
        }
      : {
          kind: "track",
          title: t.title,
          sub: artist(t) + " · " + formatTime(t.duration ?? 0),
          action: "play:" + t.id,
          art: t.id,
          disabled: !playable(t),
          more: "song:" + t.id,
          downloaded: downloads.has(t.id),
          downloading: isDownloading(dl.jobs[t.id]),
          online: availableOnline,
          canEdit: !!(
            view === "list" &&
            list?.own &&
            availableOnline &&
            !t.id.startsWith("device-")
          ),
          canMove:
            view === "list" &&
            list?.id === "saved" &&
            !listFilter &&
            !deviceOnly &&
            availableOnline &&
            catalog.saved.includes(t.id),
        };
  const here = useMemo(
    () =>
      page.startsWith("list:") && list
        ? list.track_ids.flatMap((id) => songs.get(id) ?? [])
        : [...songs.values()].filter((t) => matches(t.title + " " + artist(t), query)),
    [page, list, songs, query],
  );
  const rows: Row[] = [];
  let title = "Your library",
    subtitle = "",
    heroes: string[] = [];
  if (blocked) {
    title = "Account unavailable";
    rows.push(row("Sign out", "logout"));
  } else if (view === "library" && !query.trim()) {
    title = "Playlists";
    subtitle = "LIBRARY";
    rows.push(...lists.filter((p) => p.own).map(listRow));
    const section = (name: string, group: Collection[], empty: string) => {
      rows.push({ kind: "section", title: name, action: "" });
      if (group.length) rows.push(...group.map(listRow));
      else rows.push({ kind: "hint", title: empty, action: "" });
    };
    section(
      "Bookmarked playlists",
      lists.filter((p) => !p.own && p.bookmarked),
      "Playlists you save from others show up here.",
    );
    section(
      "Discover",
      lists.filter((p) => !p.own && !p.bookmarked && p.isPublic !== false),
      "No more public playlists to discover.",
    );
    if (owner && !availableOnline && network && !busy) rows.push(row("Retry sync", "refresh"));
  } else if (view === "search" || view === "library") {
    title = view === "library" ? "Playlists" : "Search";
    subtitle = "LIBRARY";
    // Keep every kind of match within reach even if one section has hundreds of hits.
    const section = <T,>(
      heading: string,
      target: SearchScope,
      items: T[],
      makeRow: (item: T, index: number) => Row,
      nextPage = false,
    ) => {
      if (!items.length) return;
      const max = scope === "All" ? 4 : limit;
      rows.push(
        { kind: "section", title: heading, action: "" },
        ...items.slice(0, max).map(makeRow),
      );
      if (scope === "All" && (items.length > max || nextPage))
        rows.push({
          ...row("See all " + heading.toLowerCase(), "scope:" + target),
          kind: "seeAll",
        });
      else if (items.length > max) rows.push(row("Show more " + heading.toLowerCase(), "more"));
      else if (nextPage) rows.push(row("More imported sounds", "catalogMore"));
    };
    if (showSongs) section("Songs", "Songs", here, songRow);
    if (scope === "All" || scope === "Playlists")
      section(
        "Playlists",
        "Playlists",
        lists.filter((p) => matches(p.name, query)),
        listRow,
      );
    if (showImports) {
      section(
        "Imported sounds",
        "Imports",
        global.songs,
        (g, i) => ({
          ...row(g.title, "catalogHit:" + i, g.artist + " · " + g.provider),
          kind: "globalSong",
          disabled: !availableOnline,
          source: g.source,
        }),
        global.next !== null,
      );
      if (global.loading)
        rows.push({ kind: "hint", title: "Searching public sounds…", action: "" });
      if (global.failed) rows.push(row("Retry public sound search", "catalogRetry"));
      if (scope === "Imports" && query.trim().length < 2)
        rows.push({
          kind: "hint",
          title: "Type at least two characters to find imported sounds.",
          action: "",
        });
    }
    if (showPeople) {
      const term = query.trim().replace(/^@/, "");
      const profiles = availableOnline
        ? (people.result?.people ?? [])
        : people.saved.filter((p) => matches([p.display_name, p.username].join(" "), term));
      section("People", "People", profiles, personRow);
      if (people.result?.failed) rows.push(row("Retry people search", "peopleRetry"));
      else if (!rows.length && availableOnline && term && !people.result)
        rows.push({ kind: "hint", title: "Searching people…", action: "" });
    }
    if (!rows.length)
      rows.push(
        row(
          "No matches",
          "",
          availableOnline
            ? "Try a different name or spelling."
            : "Showing only matches saved on this device.",
        ),
      );
    if (showSongs && availableOnline && query.trim().length >= 2)
      rows.unshift({
        ...row("Search SoundCloud", "openSoundCloud", query.trim()),
        icon: "magnifying-glass",
      });
  } else if (view === "list" && list && readiness) {
    title = list.name;
    subtitle = readiness.detail;
    if (!list.own && availableOnline)
      rows.push(
        row(list.bookmarked ? "Remove bookmark" : "Bookmark playlist", "bookmark:" + list.id),
      );
    const visible = here.filter(
      (t) => (!deviceOnly || downloads.has(t.id)) && matches(t.title + " " + artist(t), listFilter),
    );
    if (here.length && !visible.length) {
      const noDownloads = deviceOnly && !readiness.downloaded && !checkingDownloads;
      rows.push({
        ...row(
          deviceOnly ? "Show all songs" : "Clear search",
          "clearListFilters",
          noDownloads ? "Nothing downloaded yet" : "No matching songs",
        ),
        icon: "arrow-left",
      });
    } else if (offline && readiness.tracks && !readiness.downloaded && !checkingDownloads) {
      rows.push({
        kind: "hint",
        title: "Go online to download songs from this playlist.",
        action: "",
      });
    }
    rows.push(...visible.slice(0, limit).map(songRow));
    if (visible.length > limit) rows.push(row("Show more songs", "more"));
    if (!here.length) {
      if (list.own && availableOnline)
        rows.push(
          {
            ...row("Import a song", "tab:import", "Use a link or search SoundCloud"),
            icon: "link-simple",
          },
          {
            ...row(
              "Search your library",
              "findSongs",
              "Choose a song, then add it to this playlist",
            ),
            icon: "magnifying-glass",
          },
        );
      else rows.push({ kind: "hint", title: "No songs in this playlist yet.", action: "" });
    }
  } else if (view === "song" && song && external) {
    title = song.title;
    subtitle = artist(song);
    heroes = [song.id];
    const origin = stack.at(-2)?.split(":")[1];
    rows.push(
      {
        ...row("Open in " + external.provider, "openLink:" + arg, "Online only"),
        disabled: !availableOnline,
      },
      { ...row("Find a playable version", "findVersion:" + arg), disabled: !availableOnline },
      { ...row("Add link to playlist…", "copyLink:" + arg), disabled: !availableOnline },
    );
    if (origin && linked.links.some((s) => s.id === arg && s.playlist === origin))
      rows.push({
        ...row("Remove link from playlist", "removeLink:" + arg),
        disabled: !availableOnline,
      });
  } else if (view === "song" && song) {
    title = song.title;
    subtitle = artist(song);
    heroes = [song.id];
    rows.push({ ...row("Play song", "play:" + arg), icon: "play", disabled: !playable(song) });
    if (availableOnline && !song.id.startsWith("device-"))
      rows.push({ ...row("Add to playlist", "add:" + arg), icon: "list-plus" });
    if (downloads.has(arg))
      rows.push({ ...row("Remove download", "remove:" + arg), icon: "check-circle" });
    else {
      const job = dl.jobs[arg];
      const active = job?.status === "queued" || job?.status === "downloading";
      rows.push({
        ...row(
          active ? "Cancel download" : job?.status === "error" ? "Retry download" : "Download song",
          (active ? "cancel:" : "download:") + arg,
          active ? (job?.status === "queued" ? "Queued" : "Downloading…") : (job?.error ?? ""),
        ),
        downloading: active,
        icon: "download-simple",
        disabled: !availableOnline && !active,
      });
    }
    const origin = stack.at(-2)?.split(":")[1];
    const parent = lists.find((p) => p.own && p.id === origin && origin !== "saved");
    if (availableOnline && parent)
      rows.push({
        ...row("Remove from playlist", "unlink:" + arg),
        icon: "trash",
        confirm: "Remove “" + song.title + "” from “" + parent.name + "”?",
      });
  } else if (view === "options" && list && editable) {
    title = list.name;
    subtitle = list.isPublic ? "Public playlist" : "Private playlist";
    const disabled = !availableOnline || editing;
    rows.push(
      { ...row("Change picture", "cover:" + arg), icon: "camera", disabled },
      {
        ...row("Rename playlist", "rename:" + arg),
        prompt: "Playlist name",
        icon: "pencil",
        disabled,
      },
      {
        ...row(
          list.isPublic ? "Make private" : "Make public",
          (list.isPublic ? "private:" : "public:") + arg,
        ),
        icon: "globe",
        disabled,
      },
      {
        ...row("Delete playlist", "deletePlaylist:" + arg),
        icon: "trash",
        confirm: "Delete “" + list.name + "”? Your songs and downloads will stay in your library.",
        disabled,
      },
    );
  } else if (view === "pickPlaylist" && choice) {
    title = "Add to playlist";
    subtitle =
      choice.title + (choice.link ? " · Private link · Opens in " + choice.link.provider : "");
    if (unavailable) {
      rows.push({
        ...row("Choose another version", "recoverAudio", "Or keep the original SoundCloud link"),
        icon: "magnifying-glass",
      });
    }
    const ownCopy = ownTracks.find((t) => t.id === choice.trackId || t.source_url === choice.url);
    const filtered = destinationFilter.trim()
      ? destinations.filter((p) => matches(p.name, destinationFilter))
      : destinations;
    if (offline)
      rows.push({ kind: "hint", title: "Connect to add this track to a playlist.", action: "" });
    rows.push({
      ...row("New playlist", "newDestination", destinationFilter.trim()),
      icon: "list-plus",
      prompt: "Playlist name",
      disabled: !availableOnline || savingImport,
    });
    if (!filtered.length) rows.push({ kind: "hint", title: "No matching playlists.", action: "" });
    for (const p of filtered) {
      const alreadyAdded = choice.link
        ? linked.links.some((s) => s.playlist === p.id && s.url === choice.link?.url)
        : p.track_ids.some((id) => id === choice.trackId || id === ownCopy?.id);
      rows.push({
        ...row(
          p.name,
          "choosePlaylist:" + p.id,
          alreadyAdded ? "Already added" : count(p.track_ids.length),
        ),
        kind: "destination",
        art: playlistArt(p),
        disabled: !availableOnline || savingImport || alreadyAdded,
      });
    }
  } else if (view === "versions" && versions) {
    title = "Choose a version";
    subtitle =
      versions.provider === "Spotify"
        ? "Save the Spotify link or choose audio to play in Nova."
        : "Keep the original link or choose another upload to play in Nova.";
    rows.push(
      {
        ...row(
          versions.title,
          "",
          [versions.artist, versions.duration && formatTime(versions.duration)]
            .filter(Boolean)
            .join(" · "),
        ),
        kind: "preview",
        art: "source-" + versions.url.split("/").slice(-2).join("-"),
      },
      {
        ...row(
          "Save " + versions.provider + " link…",
          "saveOriginal",
          "Opens in " + versions.provider + " · Online only",
        ),
        icon: "link-simple",
        disabled: !availableOnline,
      },
    );
    const local = ownTracks.filter((t) => matches(t.title, versions.title)).slice(0, 3);
    if (local.length)
      rows.push(
        { kind: "section", title: "In your library", action: "" },
        ...local.map((t) => ({
          ...row(t.title, "add:" + t.id, artist(t) + " · " + formatTime(t.duration || 0)),
          kind: "cloudResult",
          art: t.id,
          disabled: !availableOnline,
        })),
      );
    rows.push({ kind: "section", title: "SoundCloud versions", action: "" });
    if (!availableOnline) rows.push({ ...row("Connect to look for versions.", ""), kind: "hint" });
    else if (cloud.result?.error)
      rows.push(row("Try search again", "cloudRetry", cloud.result.error));
    else if (!alternatives) rows.push({ ...row("Checking available versions…", ""), kind: "hint" });
    else if (!alternatives.length)
      rows.push({ ...row("No other versions found.", ""), kind: "hint" });
    else
      for (const hit of alternatives) {
        const duration = hit.duration || hit.info?.duration;
        rows.push({
          ...row(
            hit.title,
            "version:" + hit.url,
            [
              hit.artist,
              duration && formatTime(duration),
              hit.info?.downloadable && "Downloads enabled",
            ]
              .filter(Boolean)
              .join(" · "),
          ),
          kind: "cloudResult",
          art: hit.art,
        });
      }
    if (availableOnline)
      rows.push(row("Search SoundCloud manually", "manualSearch", versions.title));
  } else if (view === "catalog" && picked) {
    title = picked.title;
    subtitle = picked.artist + " · " + picked.provider;
    rows.push({ ...row("Add to playlist…", "saveHit"), disabled: !availableOnline });
  } else if (view === "queue") {
    title = "Queue";
    subtitle = "NOW PLAYING";
    rows.push(...player.queue.map((t) => ({ ...songRow(t), action: "queued:" + t.id })));
  } else if (view === "player") {
    title = player.current?.title ?? "Now playing";
    subtitle = player.current ? artist(player.current) : "";
    heroes = player.current ? [player.current.id] : [];
    rows.push(
      { ...row("Position", "seek"), kind: "slider", value: 0, sub: formatTime(player.duration) },
      { ...row(player.playing ? "Pause" : "Play", "toggle"), kind: "transport" },
      { ...row("Volume", "volume"), kind: "slider", value: player.volume },
    );
  } else if (view === "import") {
    title = "Import audio";
    if (importMode === "link") subtitle = "TikTok, SoundCloud or Spotify track links";
    if (importMode === "link" && offline)
      rows.push({ kind: "hint", title: "Connect to preview and add a link.", action: "" });
    if (importMode === "soundcloud") {
      if (!availableOnline)
        rows.push({ ...row("Connect to search SoundCloud.", ""), kind: "hint" });
      else if (soundCloudQuery.trim().length >= 2) {
        if (!cloud.result) rows.push({ ...row("Searching SoundCloud…", ""), kind: "hint" });
        else if (cloud.result.error)
          rows.push(
            { ...row(cloud.result.error, ""), kind: "hint" },
            row("Try again", "cloudRetry"),
          );
        else if (!cloud.result.tracks.length)
          rows.push({ ...row("No matching tracks.", ""), kind: "hint" });
        else {
          for (const hit of cloud.result.tracks) {
            rows.push({
              ...row(
                hit.title,
                "importResult:" + hit.url,
                hit.artist + (hit.duration ? " · " + formatTime(hit.duration) : ""),
              ),
              kind: "cloudResult",
              art: hit.art,
              disabled: savingImport,
            });
          }
        }
      }
    }
    if (importMode === "link" && preview)
      rows.push(
        {
          ...row(preview.title, "", preview.artist || "Nova"),
          kind: "preview",
          art:
            "preview-" +
            encodeURIComponent(preview.url)
              .slice(-80)
              .replace(/[^a-zA-Z0-9_-]/g, ""),
        },
        {
          ...row("Add to playlist…", "savePreview"),
          disabled: savingImport || !availableOnline,
        },
      );
    for (const url of importMode === "link" ? shared : [])
      rows.push({
        ...row(
          extractSpotifyUrl(url) ? "Import Spotify track…" : "Add shared sound to playlist…",
          "shared:" + url,
          url,
        ),
        kind: "sharedLink",
        more: "discardShare:" + url,
        disabled: !owner || !availableOnline || savingImport,
      });
  } else if (view === "profile") {
    title = "Profile";
    if (owner) {
      if (["owner", "admin"].includes(role))
        rows.push(row(role === "owner" ? "Owner Dashboard" : "Admin Dashboard", "dashboard"));
      rows.push(row("Find people", "people"), row("History", "history"));
    }
    rows.push(row("Settings", "settings"));
  } else if (view === "dashboard") {
    title = dashboardRole === "owner" ? "Owner Dashboard" : "Admin Panel";
    rows.push(...dashboard.rows);
  } else if (view === "people") {
    title = "Find people";
    if (peopleQuery.trim()) {
      const results = availableOnline
        ? (people.result?.people ?? [])
        : people.saved.filter((p) =>
            matches([p.display_name, p.username].join(" "), peopleQuery.replace(/^@/, "")),
          );
      rows.push(...results.map(personRow));
      if (people.result?.failed) rows.push(row("Retry search", "peopleRetry"));
      else if (!results.length)
        rows.push({
          kind: "hint",
          title: availableOnline && !people.result ? "Searching…" : "No people found",
          action: "",
        });
    } else {
      rows.push(
        { kind: "section", title: "Following", action: "" },
        ...people.saved.map(personRow),
      );
      if (!people.saved.length)
        rows.push({
          kind: "hint",
          title:
            availableOnline && people.status === "loading"
              ? "Loading…"
              : "People you follow appear here.",
          action: "",
        });
    }
    if (people.status === "failed") rows.push(row("Retry following list", "peopleRetry"));
  } else if (view === "person" && selectedPerson) {
    title = selectedPerson.display_name || selectedPerson.username || "Listener";
    subtitle = [selectedPerson.username ? "@" + selectedPerson.username : "", selectedPerson.bio]
      .filter(Boolean)
      .join("\n");
    const isFollowing = people.saved.some((p) => p.id === selectedPerson.id);
    rows.push({
      ...row(isFollowing ? "Following" : "Follow", isFollowing ? "unfollow" : "follow"),
      kind: "follow",
      disabled: !availableOnline || people.status !== "ready" || people.changing,
    });
    if (people.status === "failed") rows.push(row("Retry following list", "peopleRetry"));
    rows.push({ kind: "section", title: "Public playlists", action: "" });
    const publicLists = lists.filter((p) => p.isPublic && p.ownerId === selectedPerson.id);
    rows.push(...publicLists.map(listRow));
    if (!publicLists.length)
      rows.push({ kind: "hint", title: "No public playlists yet.", action: "" });
  } else if (view === "history") {
    title = "Import history";
    const imported = [...ownTracks].sort((a, b) => b.created_at.localeCompare(a.created_at));
    rows.push(...imported.map(songRow));
    if (availableOnline && removed.length)
      rows.push(
        { kind: "section", title: "Removed from Saved", action: "" },
        ...removed.map((t) => row(t.title, "restore:" + t.id, "Restore to Saved")),
      );
    if (!rows.length) rows.push({ kind: "hint", title: "Nothing imported yet.", action: "" });
  } else if (view === "settings") {
    title = "Settings";
    subtitle = "Preferences";
    rows.push(
      row("Nova " + installedVersion, ""),
      row("Refresh library", "refresh"),
      row(
        release.version ? "Install " + release.version : "Check for updates",
        "update",
        release.status,
      ),
    );
    // Account controls are part of the native grouped settings header.
  }
  const { canSkip, neighbors } = useMemo(
    () => queueNavigation(player.queue, currentTrack?.id, playable, player.shuffle),
    [player.queue, currentTrack?.id, playable, player.shuffle],
  );
  const screen = {
    owner,
    depth: stack.length,
    searchScopes: librarySearch ? searchScopes : undefined,
    searchScope: librarySearch && query.trim() ? scope : "",
    refreshing: busy,
    canRefresh: !blocked && network && (view === "list" || view === "library"),
    page,
    tab: stack[0],
    title,
    subtitle,
    heroes,
    rows,
    playlistArt:
      (view === "list" || view === "options") && list && list.id !== "saved"
        ? playlistArt(list)
        : "",
    editAction: view === "list" && editable ? "options:" + arg : "",
    playlistPlaying: activePlaylist && player.playing,
    playlistDownloading: view === "list" && here.some((t) => isDownloading(dl.jobs[t.id])),
    playlistDownloaded: !checkingDownloads && !!readiness?.complete,
    playlistAvailability: readiness?.tracks
      ? dl.loading
        ? "Checking…"
        : dl.storageError
          ? "Unavailable"
          : readiness.downloaded + " of " + readiness.tracks + " downloaded"
      : "",
    currentDownloading: !!player.current && isDownloading(dl.jobs[player.current.id]),
    transfer: transfer && { ...transfer, progress: Math.floor(transfer.progress * 100) / 100 },
    preferences: settings,
    email: view === "settings" ? email : "",
    personArt: view === "person" && selectedPerson?.avatar_url ? "person-" + selectedPerson.id : "",
    currentDownloaded: player.current ? downloads.has(player.current.id) : false,
    currentDownloadable:
      !!player.current && availableOnline && !!songs.get(player.current.id)?.audioUrl,
    staffPreviewTarget: dashboard.user?.id || "",
    staffPlaceholder: dashboardRole === "owner" ? "Search username or email" : "Search username",
    search:
      !blocked &&
      (["search", "library", "list", "people"].includes(view ?? "") ||
        searchDestinations ||
        (view === "dashboard" && network && ["owner", "admin"].includes(dashboardRole))),
    query:
      view === "pickPlaylist"
        ? destinationFilter
        : view === "import"
          ? soundCloudQuery
          : view === "dashboard"
            ? dashboard.query
            : view === "list"
              ? listFilter
              : view === "people"
                ? peopleQuery
                : query,
    deviceOnly,
    blocked,
    online: availableOnline,
    canPlay:
      view === "list" &&
      (activePlaylist || here.some((t) => playable(t) && (!deviceOnly || downloads.has(t.id)))),
    canDownload:
      view === "list" &&
      !checkingDownloads &&
      availableOnline &&
      here.some((t) => !downloads.has(t.id) && t.audioUrl && !isDownloading(dl.jobs[t.id])),
    profile:
      view === "profile" && owner && !blocked
        ? {
            name: profile.display_name || profile.username || "You",
            display_name: profile.display_name || "",
            username: profile.username || "",
            bio: profile.bio || "",
            role,
            art: profile.avatar_url
              ? "avatar-" +
                profile.avatar_url
                  .split("/")
                  .pop()
                  ?.replace(/[^a-zA-Z0-9_-]/g, "")
              : "",
            songs: ownTracks.length,
            playlists: catalog.lists.filter((l) => l.own).length,
            minutes: Math.round(ownTracks.reduce((n, t) => n + (t.duration ?? 0), 0) / 60),
          }
        : null,
    importForm: view === "import" && !!owner && !blocked,
    previewing: view === "import" && previewing,
    importMode: view === "import" ? importMode : versions ? "soundcloud" : "",
    playerSource: view === "player" ? (lists.find((p) => p.id === playingFrom)?.name ?? "") : "",
    neighbors: view === "player" ? neighbors : [],
    canSkip,
    shuffle: player.shuffle,
    repeat: player.repeat,
    back: stack.length > 1,
    offline,
    coverAccent: settings.accent === "cover",
    mini: player.current
      ? {
          title: player.current.title,
          id: player.current.id,
          artist: artist(player.current),
          playing: player.playing,
        }
      : null,
    notice:
      ((view === "import" || view === "pickPlaylist") && importNotice) ||
      (view === "import" && previewing && "Reading link…") ||
      player.error ||
      dl.storageError ||
      message,
  };
  const elapsed = Math.floor(player.time),
    currentId = currentTrack?.id;
  useEffect(() => {
    if (currentId)
      send({
        progress: player.duration ? elapsed / player.duration : 0,
        trackId: currentId,
        duration: player.duration,
        elapsed: formatTime(elapsed),
        remaining: "-" + formatTime(Math.max(0, player.duration - elapsed)),
      });
  }, [elapsed, player.duration, page, currentId]);
  const serial = JSON.stringify(screen, (key, v) =>
    key === "value" && typeof v === "number" ? Math.round(v * 100) / 100 : v,
  );
  // Progress is independent of the list so a playing song cannot reset scrolling or keyboard focus.
  const snapshot = useRef(serial);
  snapshot.current = serial;
  useEffect(() => {
    send({ screen: JSON.parse(serial) });
  }, [serial]);
  useEffect(() => {
    const receive = (links: string[]) => {
      // iOS redelivers the entire inbox on foreground. Do not abandon an open picker.
      const unique = [...new Set(links)];
      const incoming = unique.some((link) => !inbox.current.includes(link));
      inbox.current = unique;
      setShared(unique);
      if (incoming && !activeChoice.current && !operation.current) {
        invalidatePreview();
        activeChoice.current = null;
        setChoice(null);
        setImportNotice("");
        setImportMode("link");
        setStack(["import"]);
      }
      return true;
    };
    window.tikSongReceiveShares = receive;
    send({ system: "ready" });
    return () => {
      delete window.tikSongReceiveShares;
    };
  }, [invalidatePreview]);
  host.tsNative = {
    refresh: () => send({ screen: JSON.parse(snapshot.current) }),
    art: (id, large) => {
      if (id.startsWith("source-") && source) {
        const link = source.song;
        if (link.coverUrl) artwork(id, link.coverUrl, large, owner);
        else letterArtwork(id, link.artist || link.title, large, owner);
        return;
      }
      if (id.startsWith("playlist-")) {
        const p = catalog.lists.find((l) => covers[l.id] && coverKey(covers[l.id]!) === id);
        if (p?.ownerId && network)
          void coverUrl(p, covers[p.id]!)
            .then((url) => {
              if (url && mounted.current) artwork(id, url, large, owner);
            })
            .catch(() => {});
        return;
      }
      if (id.startsWith("sc-")) {
        const cover = cloud.result?.tracks.find((track) => track.art === id)?.cover;
        if (cover) artwork(id, cover, false, owner);
        return;
      }
      if (id === screen.profile?.art && profile.avatar) {
        artwork(id, profile.avatar, true, owner);
        return;
      }
      if (id.startsWith("staff-")) {
        const path = dashboard.avatar(id);
        if (path)
          void avatarSrc(path)
            .then((url) => {
              if (url) artwork(id, url, false, owner);
            })
            .catch(() => {});
        return;
      }
      if (id.startsWith("person-")) {
        const p = [selectedPerson, ...people.saved, ...(people.result?.people || [])].find(
          (p) => p && "person-" + p.id === id,
        );
        if (p?.avatar_url)
          void avatarSrc(p.avatar_url)
            .then((url) => {
              if (url) artwork(id, url, large, owner);
            })
            .catch(() => {});
        return;
      }
      if (id.startsWith("preview-") && preview?.coverUrl) {
        artwork(id, preview.coverUrl, large, owner);
        return;
      }
      const t = songs.get(id) ?? (player.current?.id === id ? player.current : null);
      if (t?.coverUrl) artwork(id, t.coverUrl, large, owner);
      else if (t && !t.cover_path) letterArtwork(id, artist(t), large, owner);
    },
    act: (action, value = "") => {
      const idx = action.indexOf(":"),
        verb = idx < 0 ? action : action.slice(0, idx),
        id = idx < 0 ? "" : action.slice(idx + 1);
      const item = songs.get(id);
      const run = async () => {
        if (
          ["tab", "back", "importMode", "cloudQuery"].includes(verb) ||
          (view === "import" && (verb === "player" || verb === "shared"))
        ) {
          invalidatePreview();
          setMessage("");
        }
        if ((verb === "back" && view === "pickPlaylist") || verb === "tab") {
          activeChoice.current = null;
          setChoice(null);
          setImportNotice("");
        }
        if (verb === "back") {
          back();
          return;
        }
        if (verb === "tab") {
          setStack([id]);
          setMessage("");
          return;
        }
        if (verb === "more") {
          setLimit((n) => n + 100);
          return;
        }
        if (verb === "listQuery") {
          setLimit(100);
          setListFilter(value);
          return;
        }
        if (verb === "clearListFilters" && view === "list") {
          setLimit(100);
          setListFilter("");
          setDeviceOnly(false);
          return;
        }
        if (verb === "deviceOnly") {
          setLimit(100);
          setDeviceOnly(!deviceOnly);
          return;
        }
        if (verb === "catalogRetry") {
          global.retry();
          return;
        }
        if (verb === "catalogMore") {
          global.more();
          return;
        }
        if (verb === "catalogHit") {
          const hit = global.songs[Number(id)];
          if (hit) {
            setPicked(hit);
            push("catalog");
          }
          return;
        }
        if (verb === "query") {
          setLimit(100);
          if (!value.trim()) setScope("All");
          setQuery(value);
          return;
        }
        if (verb === "scope" && librarySearch && query.trim()) {
          const next = searchScopes.find((s) => s === id);
          if (next) {
            setLimit(100);
            setScope(next);
          }
          return;
        }
        if (verb === "logout") {
          window.tikSongMusic?.command("pause");
          if (usesIPhonePlayer()) void clearIPhoneQueue().catch(() => {});
          const { error } = await supabase.auth.signOut({ scope: "local" });
          if (error) throw error;
          return;
        }
        if (blocked) return;
        if (verb === "discardShare" && view === "import" && !savingImport) {
          finishShare(id);
          return;
        }
        if (verb === "findSongs" && view === "list") {
          setQuery("");
          setScope("All");
          setStack(["library"]);
          return;
        }
        if (availableOnline && view === "pickPlaylist" && verb === "recoverAudio" && unavailable) {
          showVersions(unavailable, choice?.sharedUrl);
          return;
        }
        if (availableOnline && versions && view === "versions") {
          if (verb === "saveOriginal") {
            openChoice({
              title: versions.title,
              url: versions.url,
              origin: "preview",
              link: versions,
              sharedUrl: source?.sharedUrl,
            });
            return;
          }
          if (verb === "version") {
            const hit = alternatives?.find((h) => h.url === id);
            if (hit)
              openChoice({
                title: hit.title,
                url: hit.url,
                origin: "soundcloud",
                sharedUrl: source?.sharedUrl,
                sound: hit.info || { ...hit, provider: "SoundCloud", coverUrl: hit.cover },
              });
            return;
          }
          if (verb === "cloudRetry") {
            cloud.retry();
            return;
          }
          if (verb === "manualSearch") {
            setSoundCloudQuery(versions.title.slice(0, 120));
            setImportMode("soundcloud");
            setStack(["import"]);
            return;
          }
        }
        if (availableOnline && id.startsWith("link-") && item) {
          const song = linked.links.find((t) => t.id === id);
          if (!song) return;
          if (verb === "openLink") {
            if (player.playing) player.toggle();
            await openOriginal(song);
            return;
          }
          if (verb === "findVersion") {
            showVersions(song);
            return;
          }
          if (verb === "copyLink") {
            openChoice({ title: song.title, url: song.url, link: song, origin: "song" });
            return;
          }
          if (verb === "removeLink" && view === "song" && id === arg) {
            const origin = stack.at(-2)?.split(":")[1];
            if (origin && lists.some((p) => p.own && p.id === origin)) {
              await linked.remove(origin, id);
              back();
              setMessage("Link removed");
            }
            return;
          }
        }
        if (
          verb === "openSoundCloud" &&
          availableOnline &&
          (view === "library" || view === "search") &&
          query.trim().length >= 2
        ) {
          setSoundCloudQuery(query.trim().slice(0, 120));
          setImportMode("soundcloud");
          setImportNotice("");
          setMessage("");
          push("import");
          return;
        }
        if (view === "import") {
          if (verb === "emptyPaste") {
            setImportNotice("Copy a song link first.");
            return;
          }
          if (verb === "importMode" && (id === "link" || id === "soundcloud")) {
            setImportMode(id);
            setImportNotice("");
            setMessage("");
            return;
          }
          if (verb === "cloudQuery") {
            setSoundCloudQuery(value.slice(0, 120));
            setImportNotice("");
            return;
          }
          if (verb === "cloudRetry") {
            cloud.retry();
            return;
          }
        }
        if (verb === "add" && item && !item.id.startsWith("device-")) {
          openChoice({
            title: item.title,
            url: item.source_url,
            trackId: item.id,
            origin: "song",
            sharedUrl: versions ? source?.sharedUrl : undefined,
          });
          return;
        }
        if (view === "pickPlaylist" && verb === "destinationQuery") {
          if (searchDestinations) setDestinationQuery(value);
          return;
        }
        if (view === "pickPlaylist" && (verb === "choosePlaylist" || verb === "newDestination")) {
          if (verb === "newDestination") await saveToPlaylist(null, value.trim());
          else {
            const target = lists.find((p) => p.own && p.id === id);
            if (target && rows.some((r) => r.action === action && !r.disabled))
              await saveToPlaylist(target);
          }
          return;
        }
        if (["list", "song", "player", "options", "queue", "settings"].includes(verb)) {
          if (
            verb === "options" &&
            (!editable || id !== arg || view !== "list" || !availableOnline)
          )
            return;
          if (verb === "list") {
            setListFilter("");
            setDeviceOnly(false);
            setLimit(100);
          }
          push(action);
          return;
        }
        if (verb === "people" || verb === "history") {
          if (verb === "people") setPeopleQuery("");
          push(verb);
          return;
        }
        if (verb === "peopleQuery") {
          setPeopleQuery(value);
          return;
        }
        if (verb === "peopleRetry") {
          people.retry();
          return;
        }
        if (verb === "person") {
          const person = [...people.saved, ...(people.result?.people || [])].find(
            (p) => p.id === id,
          );
          if (person) {
            setSelectedPerson(person);
            push(action);
          }
          return;
        }
        if (verb === "follow" || verb === "unfollow") {
          if (selectedPerson) await people.setFollow(selectedPerson, verb === "follow");
          return;
        }
        if (verb === "dashboard" && ["owner", "admin"].includes(role)) {
          dashboard.search("");
          setMessage("");
          push("dashboard");
          return;
        }
        if (
          verb === "staff" &&
          view === "dashboard" &&
          dashboard.rows.some((r) => r.action === action)
        ) {
          setMessage("");
          dashboard.toggle(id);
          return;
        }
        if (verb === "staffQuery" && view === "dashboard") {
          dashboard.search(value);
          return;
        }
        if (verb === "staffRetry") {
          dashboard.retry();
          return;
        }
        if (verb.startsWith("moderate-") || verb === "staffPreview") {
          await dashboard.perform(verb, id, value, () => {
            if (player.playing) player.toggle();
          });
          return;
        }
        if (verb === "restore" && availableOnline && owner && removed.some((t) => t.id === id)) {
          await setPlaylistOnly(owner, id, false);
          const { error } = await supabase
            .from("tracks")
            .update({ removed: false })
            .eq("user_id", owner)
            .eq("id", id);
          if (error) throw error;
          refresh();
          return;
        }
        if (verb === "pref") {
          if (id === "theme" && (value === "dark" || value === "light" || value === "system"))
            update({ theme: value });
          if (id === "background" && BACKGROUNDS.some((v) => v.id === value))
            update({ background: value });
          if (id === "radius" && RADII.some((v) => v.id === value)) update({ radius: value });
          if (id === "textSize" && TEXT_SIZES.some((v) => v.id === value))
            update({ textSize: value });
          if (id === "accent" && (value === "cover" || ACCENTS.some((v) => v.id === value)))
            update({ accent: value });
          if (id === "playerColor" && (!value || /^#[0-9a-f]{6}$/i.test(value)))
            update({ playerColor: value || null });
          if (id === "resumePosition") update({ resumePosition: value === "on" });
          if (id === "crossfade") update({ crossfade: value === "on" });
          if (id === "quality" && (value === "high" || value === "standard"))
            update({ quality: value });
          return;
        }
        if (verb === "refresh") {
          refresh();
          return;
        }
        if (verb === "mix") {
          const options = here.filter((t) => playable(t) && (!deviceOnly || downloads.has(t.id)));
          if (options.length) {
            setPlayingFrom(view === "list" ? arg : "");
            if (!player.shuffle) player.toggleShuffle();
            player.playTrack(options[Math.floor(Math.random() * options.length)]!.id, options);
          }
          return;
        }
        if (verb === "downloadList" && availableOnline && view === "list" && list) {
          startDownload(here, list.name);
          return;
        }
        if (verb === "play" || verb === "first") {
          if (verb === "first" && activePlaylist) {
            player.toggle();
            return;
          }
          const origin = view === "song" ? stack.at(-2) : page;
          const source = origin?.startsWith("list:")
            ? lists.find((p) => p.id === origin.slice(5))
            : undefined;
          const context =
            source && view === "song"
              ? source.track_ids.flatMap((key) => songs.get(key) ?? [])
              : here;
          const queue = context.filter(
              (t) => playable(t) && (!source || !deviceOnly || downloads.has(t.id)),
            ),
            track = verb === "first" ? queue[0] : item;
          if (track && playable(track)) {
            setPlayingFrom(source?.id || "");
            player.playTrack(track.id, queue.some((t) => t.id === track.id) ? queue : [track]);
          }
          return;
        }
        if (verb === "queued") {
          const track = player.queue.find((t) => t.id === id);
          if (track && playable(track)) player.playTrack(id, player.queue.filter(playable));
          return;
        }
        if (verb === "toggle") {
          player.toggle();
          return;
        }
        if (verb === "swipeNext" || verb === "swipePrevious") {
          if (canSkip) player.skipTrack(verb === "swipeNext" ? 1 : -1);
          return;
        }
        if (verb === "next") {
          if (canSkip) player.next();
          return;
        }
        if (verb === "previous") {
          player.prev();
          return;
        }
        if (verb === "shuffle") {
          player.toggleShuffle();
          return;
        }
        if (verb === "repeat") {
          player.cycleRepeat();
          return;
        }
        if (verb === "seek") {
          player.seek(Number(value) * player.duration);
          return;
        }
        if (verb === "volume") {
          player.setVolume(Number(value));
          return;
        }
        if (verb === "fade") {
          update({ crossfade: !settings.crossfade });
          return;
        }
        if (verb === "accent") {
          update({ accent: settings.accent === "cover" ? "mint" : "cover" });
          return;
        }
        if (verb === "fadeTime") {
          update({ crossfadeSeconds: Math.max(1, Math.round(Number(value) * 12)) });
          return;
        }
        if (verb === "update") {
          if (release.version) send({ system: "update", version: release.version });
          else await release.check(true);
          return;
        }
        if (verb === "cancel") {
          dl.cancel(id);
          return;
        }
        if (verb === "remove") {
          await dl.remove(id);
          return;
        }
        if (verb === "clearPreview") {
          invalidatePreview();
          setMessage("");
          setImportNotice("");
          setPreview(null);
          return;
        }
        if (!availableOnline || !owner) return;
        if (["rename", "cover", "deletePlaylist", "public", "private"].includes(verb)) {
          await editPlaylist(verb, id, value);
          return;
        }
        if (verb === "saveProfile" || verb === "photo") {
          if (verb === "photo") await savePhoto(value);
          else await saveProfile(owner, value);
          setProfile(await fetchProfile(owner, role));
          setMessage("Profile saved");
          return;
        }
        if (verb === "preview") {
          if (view !== "import" || importMode !== "link" || previewing || !value.trim()) return;
          value = value.trim();
          setPreview(null);
          setImportNotice("");
          setMessage("");
          setPreviewing(true);
          const request = ++previewRequest.current;
          try {
            const spotify = extractSpotifyUrl(value),
              sc = extractSoundCloudUrl(value);
            if (!spotify && /(?:open\.spotify\.com\/|spotify:)/i.test(value))
              throw new Error("Paste a Spotify song link. Albums and playlists aren't supported.");
            const info = spotify
              ? await inspectLink(spotify)
              : sc
                ? await inspectLink(sc).catch(() => undefined)
                : undefined;
            if (!mounted.current || request !== previewRequest.current) return;
            if (info && (info.provider === "Spotify" || info.restricted)) {
              showVersions(info);
              return;
            }
            const next = info || (await previewLink(value));
            if (mounted.current && request === previewRequest.current) {
              setPreview({ ...next, url: info?.url || sc || value });
              setMessage("");
            }
          } catch (error) {
            if (mounted.current && request === previewRequest.current) throw error;
          } finally {
            if (mounted.current && request === previewRequest.current) setPreviewing(false);
          }
          return;
        }
        if (verb === "saveHit" && view === "catalog" && picked) {
          if (extractSoundCloudUrl(picked.source)) {
            await prepareSound(
              picked.source,
              {
                provider: "SoundCloud",
                title: picked.title,
                artist: picked.artist,
                url: picked.source,
              },
              "catalog",
            );
            return;
          }
          openChoice({ title: picked.title, url: picked.source, origin: "catalog" });
          return;
        }
        if (
          verb === "deleteTrack" &&
          view === "list" &&
          list?.own &&
          item &&
          list.track_ids.includes(id)
        ) {
          if (list.id === "saved" && catalog.saved.includes(id)) {
            if (lists.some((p) => p.own && p.id !== "saved" && p.track_ids.includes(id))) {
              await setPlaylistOnly(owner, id, true);
            } else {
              const { error } = await supabase
                .from("tracks")
                .update({ removed: true })
                .eq("user_id", owner)
                .eq("id", id);
              if (error) throw error;
            }
          } else if (list.id !== "saved") {
            const { error } = await removeFromPlaylist(list.id, id);
            if (error) throw error;
          }
          setMessage("Removed from " + list.name);
          refresh();
          return;
        }
        if (
          verb === "moveTrack" &&
          list?.id === "saved" &&
          catalog.saved.includes(id) &&
          catalog.saved.includes(value) &&
          id !== value
        ) {
          const order = catalog.saved.filter((s) => s !== id),
            to = catalog.saved.indexOf(value);
          order.splice(to, 0, id);
          const before = songs.get(order[to - 1] ?? "")?.position,
            after = songs.get(order[to + 1] ?? "")?.position;
          const position =
            before === undefined
              ? (after ?? 1) - 1
              : after === undefined
                ? before + 1
                : (before + after) / 2;
          const { error } = await supabase
            .from("tracks")
            .update({ position })
            .eq("id", id)
            .eq("user_id", owner);
          if (error) throw error;
          setCatalog((c) => ({
            ...c,
            saved: order,
            tracks: c.tracks.map((t) => (t.id === id ? { ...t, position } : t)),
          }));
          refresh();
          return;
        }
        if (verb === "download" && item) {
          startDownload([item]);
          return;
        }
        if (
          view === "import" &&
          ["savePreview", "shared", "importResult", "importLink"].includes(verb)
        ) {
          const url =
            verb === "importResult"
              ? cloud.result?.tracks.find((hit) => hit.url === id)?.url
              : verb === "savePreview"
                ? preview?.url
                : verb === "shared"
                  ? shared.find((link) => link === id)
                  : value;
          if (!url) return;
          const hit =
            verb === "importResult"
              ? cloud.result?.tracks.find((track) => track.url === url)
              : null;
          if (extractSpotifyUrl(url) || extractSoundCloudUrl(url)) {
            const fallback: MusicLink | undefined = hit
              ? {
                  provider: "SoundCloud",
                  title: hit.title,
                  artist: hit.artist,
                  url: hit.url,
                  coverUrl: hit.cover,
                  duration: hit.duration,
                }
              : verb === "savePreview" && preview
                ? {
                    provider: "SoundCloud",
                    title: preview.title,
                    artist: preview.artist || "",
                    url,
                    coverUrl: preview.coverUrl || undefined,
                    duration: preview.duration || undefined,
                  }
                : undefined;
            await prepareSound(
              url,
              fallback,
              hit
                ? "soundcloud"
                : verb === "shared"
                  ? "shared"
                  : verb === "savePreview"
                    ? "preview"
                    : "link",
            );
            return;
          }
          openChoice({
            title: hit?.title || (verb === "savePreview" ? preview?.title : "") || url,
            url,
            origin: hit
              ? "soundcloud"
              : verb === "shared"
                ? "shared"
                : verb === "savePreview"
                  ? "preview"
                  : "link",
          });
          return;
        } else if (verb === "create") {
          if (!value.trim()) return;
          const { error, data } = await createPlaylist(value.trim());
          if (error) throw error;
          if (data) {
            setCatalog((c) => ({
              ...c,
              lists: [
                ...c.lists,
                {
                  id: data.id,
                  name: value.trim(),
                  own: true,
                  ownerId: owner,
                  track_ids: [],
                },
              ],
            }));
            push("list:" + data.id);
          }
        } else if (verb === "unlink") {
          const origin = stack.at(-2)?.split(":")[1];
          if (origin) {
            const r = await removeFromPlaylist(origin, arg);
            if (r.error) throw r.error;
          }
          back();
        } else if (verb === "bookmark") {
          const l = lists.find((p) => p.id === id);
          if (!l) return;
          const { error } = await setSaved(id, !l.bookmarked);
          if (error) throw error;
        }
        refresh();
      };
      void run().catch((e) =>
        setMessage(e?.message || "Couldn’t complete that action. Try again."),
      );
    },
  };
  return null;
}
