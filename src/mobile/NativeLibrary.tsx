import { useMemo, useEffect, useRef, useState } from "react";
import { supabase } from "../integrations/supabase/client";
import { IPhonePlayerProvider, clearIPhoneQueue, usesIPhonePlayer } from "./iphone-player";
import { usePlayer } from "../lib/player";
import { useDownloads } from "../lib/downloads";
import { ACCENTS, BACKGROUNDS, RADII, TEXT_SIZES, useSettings } from "../lib/settings";
import { usePeople } from "./native-people";
import { useDashboard } from "./native-dashboard";
import { avatarSrc, type PublicProfile } from "../lib/library";
import { addToPlaylist, createPlaylist, removeFromPlaylist, setSaved } from "../lib/library";
import { formatTime } from "../lib/tiktok-url";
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
import { downloadActivity, isDownloading, type DownloadBatch } from "./download-activity";
import { useImportSearch } from "./use-import-search";
import { useSoundCloudSearch } from "./soundcloud-search";
import { importLink, previewLink, type ImportPreview } from "./native-import";
import { pendingPlaylistOnly, setPlaylistOnly } from "./saved-membership";
import { useReleaseUpdate } from "./use-release-update";
import { installedVersion } from "./releases";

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
  const [shared, setShared] = useState<string[]>([]),
    [blocked, setBlocked] = useState(
      () => !!owner && localStorage.getItem("tiksong-blocked:" + owner) === "1",
    );
  const [importMode, setImportMode] = useState<"link" | "soundcloud">("link");
  const [soundCloudQuery, setSoundCloudQuery] = useState("");
  const [choice, setChoice] = useState<PlaylistChoice | null>(null);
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
  const [picked, setPicked] = useState<{
    title: string;
    artist: string;
    source: string;
    provider: string;
  } | null>(null);
  const operation = useRef(false),
    previewRequest = useRef(0);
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
  const cloud = useSoundCloudSearch(
    soundCloudQuery,
    stack.includes("import") && importMode === "soundcloud" && availableOnline && !blocked,
  );
  const socialScreen = ["people", "person", "library", "search"].includes(view ?? "");
  const peopleTerm = view === "people" ? peopleQuery : query;
  const people = usePeople(
    owner,
    availableOnline && !blocked,
    socialScreen && (view === "people" || view === "person" || !!query.trim()),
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
    (view === "library" || view === "search") && !blocked ? query : "",
    availableOnline && !!owner,
    owner,
  );
  const { downloads, songs, lists } = useMemo(() => {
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
      ...catalog.lists,
    ];
    return { downloads, songs, lists };
  }, [dl.offline, catalog, owner, connected]);
  const list = lists.find((l) => l.id === arg),
    song = songs.get(arg);
  const editable = !!list?.own && list.id !== "saved";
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
    setChoice(next);
    setMessage("");
    setImportNotice("");
    push("pickPlaylist");
  }
  async function saveToPlaylist(destination: Pick<Collection, "id" | "name"> | null, newName = "") {
    const request = activeChoice.current;
    if (!request || operation.current || !availableOnline || (!destination && !newName)) return;
    operation.current = true;
    setSavingImport(true);
    setMessage("");
    setImportNotice("Adding to " + (destination?.name ?? newName) + "…");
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
      const existing = songs.get(request.trackId || "");
      // A shared track can be linked directly into a playlist. Saving a copy in
      // the listener's own library uses the normal account-scoped importer.
      const imported =
        existing && (!saved || existing.audio_path.startsWith(owner + "/"))
          ? { id: existing.id, duplicate: true }
          : await importLink(request.url, settings.quality);
      if (saved) {
        await setPlaylistOnly(owner, imported.id, false);
      } else {
        if (!imported.duplicate || pendingPlaylistOnly(owner, imported.id))
          await setPlaylistOnly(owner, imported.id, true);
        const { error } = await addToPlaylist(destination.id, imported.id);
        if (error) throw error;
      }
      if (!mounted.current) return;
      if (request.origin === "shared") {
        window.tikSongFinishShare?.(request.url);
        setShared((links) => links.filter((url) => url !== request.url));
      }
      if (request.origin === "preview") setPreview((p) => (p?.url === request.url ? null : p));
      if (request === activeChoice.current) {
        activeChoice.current = null;
        setChoice(null);
        const note = "Added to " + destination.name;
        setMessage(note);
        setImportNotice(note);
        setStack((s) => s.filter((page) => page !== "pickPlaylist"));
      }
    } catch {
      if (mounted.current && request === activeChoice.current)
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
  const playable = (t: Track) => downloads.has(t.id) || Boolean(availableOnline && t.audioUrl);
  useEffect(() => {
    if (!blocked && !player.current && player.restoreTrack)
      player.restoreTrack([...songs.values()].filter(playable));
  }, [blocked, player.current, player.restoreTrack, songs, downloads, availableOnline]);
  const artist = (t: Track) => t.artist || t.creator || "Nova";
  const count = (n: number) => n + (n === 1 ? " track" : " tracks");
  const listRow = (p: Collection): Row => ({
    kind: p.id === "saved" ? "saved" : "playlist",
    title: p.name,
    sub: count(p.track_ids.length),
    action: "list:" + p.id,
    isPublic: !!p.isPublic,
    art: playlistArt(p),
  });
  const songRow = (t: Track): Row => ({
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
    canEdit: !!(view === "list" && list?.own && availableOnline && !t.id.startsWith("device-")),
    canMove:
      view === "list" &&
      list?.id === "saved" &&
      !listFilter &&
      !deviceOnly &&
      availableOnline &&
      catalog.saved.includes(t.id),
  });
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
      lists.filter((p) => !p.own && p.isPublic !== false),
      "No public playlists from others yet.",
    );
    if (owner && !availableOnline && network && !busy) rows.push(row("Retry sync", "refresh"));
  } else if (view === "search" || view === "library") {
    title = view === "library" ? "Playlists" : "Search";
    subtitle = "LIBRARY";
    const results = lists.filter((p) => matches(p.name, query));
    if (availableOnline && query.trim().length >= 2)
      rows.push(row("Search SoundCloud", "openSoundCloud", query.trim()));
    if (results.length)
      rows.push(
        { kind: "section", title: "Playlists", action: "" },
        ...results.slice(0, limit).map(listRow),
      );
    if (here.length)
      rows.push(
        { kind: "section", title: "Songs", action: "" },
        ...here.slice(0, limit).map(songRow),
      );
    if (here.length > limit || results.length > limit) rows.push(row("Show more results", "more"));
    if (global.songs.length) {
      rows.push({ kind: "section", title: "Imported sounds", action: "" });
      global.songs.forEach((g, i) =>
        rows.push({
          ...row(g.title, "catalogHit:" + i, g.artist + " · " + g.provider),
          kind: "globalSong",
          disabled: !availableOnline,
          source: g.source,
        }),
      );
    }
    if (global.loading) rows.push({ kind: "hint", title: "Searching public sounds…", action: "" });
    if (global.failed) rows.push(row("Retry public sound search", "catalogRetry"));
    if (global.next !== null) rows.push(row("More imported sounds", "catalogMore"));
    if (people.result?.people.length)
      rows.push(
        { kind: "section", title: "People", action: "" },
        ...people.result.people.map(personRow),
      );
    if (!rows.length) rows.push(row("No matches", "", "Try another name, title or artist."));
  } else if (view === "list" && list) {
    title = list.name;
    subtitle =
      count(here.length) +
      " · " +
      Math.round(here.reduce((sum, t) => sum + (t.duration ?? 0), 0) / 60) +
      " min";
    if (!list.own && availableOnline)
      rows.push(
        row(list.bookmarked ? "Remove bookmark" : "Bookmark playlist", "bookmark:" + list.id),
      );
    const visible = here.filter(
      (t) => (!deviceOnly || downloads.has(t.id)) && matches(t.title + " " + artist(t), listFilter),
    );
    rows.push(...visible.slice(0, limit).map(songRow));
    if (here.length && !visible.length)
      rows.push(row("No matches", "", "Try another search or turn off On this device."));
    if (visible.length > limit) rows.push(row("Show more songs", "more"));
    if (!here.length) rows.push(row("No songs yet", "", "Find songs in Search or import a link."));
  } else if (view === "song" && song) {
    title = song.title;
    subtitle = artist(song);
    heroes = [song.id];
    rows.push({ ...row("Play song", "play:" + arg), disabled: !playable(song) });
    if (downloads.has(arg)) rows.push(row("Remove download", "remove:" + arg));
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
        disabled: !availableOnline && !active,
      });
    }
    const origin = stack.at(-2)?.split(":")[1];
    if (availableOnline && lists.some((p) => p.own && p.id === origin && origin !== "saved"))
      rows.push(row("Remove from playlist", "unlink:" + arg));
    if (availableOnline && !song.id.startsWith("device-"))
      rows.push(row("Add to playlist", "add:" + arg));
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
    subtitle = choice.title;
    const ownCopy = ownTracks.find((t) => t.id === choice.trackId || t.source_url === choice.url);
    for (const p of lists.filter((l) => l.own)) {
      const alreadyAdded = p.track_ids.some((id) => id === choice.trackId || id === ownCopy?.id);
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
    rows.push({
      ...row("New playlist", "newDestination"),
      prompt: "Playlist name",
      disabled: !availableOnline || savingImport,
    });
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
              ...row(hit.title, "importResult:" + hit.url, hit.artist),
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
        ...row("Add shared sound to playlist…", "shared:" + url, url),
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
  const index = player.queue.findIndex((t) => t.id === player.current?.id);
  const neighbor = (direction: number) =>
    player.shuffle || index < 0 || player.queue.length < 2
      ? ""
      : (player.queue[(index + direction + player.queue.length) % player.queue.length]?.id ?? "");
  const screen = {
    owner,
    depth: stack.length,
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
        (view === "dashboard" && network && ["owner", "admin"].includes(dashboardRole))),
    query:
      view === "import"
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
    importMode: view === "import" ? importMode : "",
    neighbors: view === "player" ? [neighbor(-1), neighbor(1)] : [],
    canSkip: player.queue.length > 1,
    shuffle: player.shuffle,
    repeat: player.repeat,
    back: stack.length > 1,
    offline: !network || (!!owner && !connected && !busy),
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
      player.error ||
      dl.storageError ||
      message,
  };
  const elapsed = Math.floor(player.time);
  useEffect(() => {
    if (player.current)
      send({
        progress: player.duration ? elapsed / player.duration : 0,
        elapsed: formatTime(elapsed),
        remaining: "-" + formatTime(Math.max(0, player.duration - elapsed)),
      });
  }, [elapsed, player.duration, page, player.current?.id]);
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
      setShared(links);
      if (links.length) {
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
  }, []);
  host.tsNative = {
    refresh: () => send({ screen: JSON.parse(snapshot.current) }),
    art: (id, large) => {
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
          setQuery(value);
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
          openChoice({ title: item.title, url: item.source_url, trackId: item.id, origin: "song" });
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
          if (player.queue.length > 1) player.skipTrack(verb === "swipeNext" ? 1 : -1);
          return;
        }
        if (verb === "next") {
          player.next();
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
          previewRequest.current++;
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
          setImportNotice("");
          setMessage("Reading link…");
          const request = ++previewRequest.current;
          try {
            const next = await previewLink(value);
            if (request === previewRequest.current) {
              setPreview({ ...next, url: value });
              setMessage("");
            }
          } catch (error) {
            if (request === previewRequest.current) throw error;
          }
          return;
        }
        if (verb === "saveHit" && view === "catalog" && picked) {
          openChoice({ title: picked.title, url: picked.source, origin: "catalog" });
          return;
        }
        if (verb === "deleteTrack" && list?.own && item) {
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
