import { useMemo, useEffect, useRef, useState } from "react";
import { supabase } from "../integrations/supabase/client";
import { IPhonePlayerProvider, clearIPhoneQueue, usesIPhonePlayer } from "./iphone-player";
import { usePlayer } from "../lib/player";
import { useDownloads } from "../lib/downloads";
import { useSettings } from "../lib/settings";
import {
  addToPlaylist,
  createPlaylist,
  removeFromPlaylist,
  setSaved,
  setPublic,
} from "../lib/library";
import { formatTime } from "../lib/tiktok-url";
import type { Track } from "../lib/tracks";
import {
  fetchCatalog,
  emptyCatalog,
  matches,
  readCatalog,
  type Collection,
} from "./native-catalog";
import { artwork, host, send } from "./native-bridge";
import { cachedProfile, fetchProfile, saveProfile, savePhoto } from "./native-profile";
import { useImportSearch } from "./use-import-search";
import { importLink, previewLink, type ImportPreview } from "./native-import";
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
  value?: number;
  isPublic?: boolean;
  downloaded?: boolean;
  canEdit?: boolean;
  canMove?: boolean;
  online?: boolean;
  source?: string;
};
const row = (title: string, action: string, sub = ""): Row => ({
  kind: "action",
  title,
  action,
  sub,
});
function localOwner() {
  const key =
    "sb-" + new URL(import.meta.env["VITE_SUPABASE_URL"]).hostname.split(".")[0] + "-auth-token";
  try {
    return String(JSON.parse(localStorage.getItem(key) || "null")?.user?.id ?? "");
  } catch {
    return "";
  }
}

export function NativeLibrary() {
  const [owner, setOwner] = useState(localOwner);
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      setOwner(session?.user.id ?? (event === "SIGNED_OUT" ? "" : localOwner()));
    });
    return () => data.subscription.unsubscribe();
  }, []);
  return (
    <IPhonePlayerProvider key={owner} owner={owner}>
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
  const [profile, setProfile] = useState(() => cachedProfile(owner));
  const [listFilter, setListFilter] = useState("");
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
  const [limit, setLimit] = useState(100);
  const push = (p: string) => setStack((s) => (s.at(-1) === p ? s : [...s, p]));
  const back = () => setStack((s) => (s.length > 1 ? s.slice(0, -1) : ["library"]));
  const refresh = () => setEpoch((e) => e + 1);
  useEffect(() => {
    const sync = () => {
      setNetwork(navigator.onLine);
      refresh();
    };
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
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);
  useEffect(() => {
    let active = true;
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
      if (active) {
        setCatalog(next);
        setConnected(true);
        setMessage("");
      }
    })()
      .catch(() => {
        if (active) {
          setConnected(false);
          setMessage("Library unavailable. Showing music on this device.");
        }
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [owner, network, epoch]);
  const availableOnline = network && connected;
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
  const playable = (t: Track) => downloads.has(t.id) || Boolean(availableOnline && t.audioUrl);
  const artist = (t: Track) => t.artist || t.creator || "TikSong";
  const count = (n: number) => n + (n === 1 ? " track" : " tracks");
  const listRow = (p: Collection): Row => ({
    kind: p.id === "saved" ? "saved" : "playlist",
    title: p.name,
    sub: count(p.track_ids.length) + (p.id === "saved" ? " · Default" : ""),
    action: "list:" + p.id,
    isPublic: !!p.isPublic,
    art: p.track_ids[0] ?? "",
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
    if (!owner)
      rows.push(
        row("Continue with Google", "login"),
        row("Sign in with email", "email"),
        row("Create account", "signup"),
      );
    if (owner && !availableOnline && network && !busy) rows.push(row("Retry sync", "refresh"));
  } else if (view === "search" || view === "library") {
    title = view === "library" ? "Playlists" : "Search";
    subtitle = "LIBRARY";
    const results = lists.filter((p) => matches(p.name, query));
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
    if (!rows.length) rows.push(row("No matches", "", "Try another title or artist."));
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
    if (list.own && list.id !== "saved" && availableOnline)
      rows.push(row("Playlist options", "options:" + list.id));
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
          active ? Math.round((job?.progress ?? 0) * 100) + "% downloaded" : (job?.error ?? ""),
        ),
        disabled: !availableOnline && !active,
      });
    }
    const origin = stack.at(-2)?.split(":")[1];
    if (availableOnline && lists.some((p) => p.own && p.id === origin && origin !== "saved"))
      rows.push(row("Remove from playlist", "unlink:" + arg));
    if (availableOnline) rows.push(row("Add to playlist", "add:" + arg));
  } else if (view === "options" && list) {
    title = list.name;
    rows.push(
      { ...row("Rename playlist", "rename:" + arg), prompt: "Playlist name" },
      row("Make public", "public:" + arg),
      row("Make private", "private:" + arg),
    );
  } else if (view === "add") {
    title = "Add to playlist";
    rows.push(
      ...lists.filter((l) => l.own && l.id !== "saved").map((l) => row(l.name, "into:" + l.id)),
    );
    if (!rows.length) rows.push({ ...row("New playlist", "createAdd"), prompt: "Playlist name" });
  } else if (view === "catalog" && picked) {
    title = picked.title;
    subtitle = picked.artist + " · " + picked.provider;
    rows.push({ ...row("Add to Saved", "saveHit"), disabled: !availableOnline });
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
    subtitle = "Preview a TikTok or SoundCloud link, then add its sound to Saved.";
    if (!owner) rows.push(row("Continue with Google", "login"), row("Sign in with email", "email"));
    if (preview)
      rows.push(
        {
          ...row(preview.title, "", preview.artist || "TikSong"),
          kind: "preview",
          art:
            "preview-" +
            encodeURIComponent(preview.url)
              .slice(-80)
              .replace(/[^a-zA-Z0-9_-]/g, ""),
        },
        row("Add to Saved", "savePreview"),
      );
    for (const url of shared)
      rows.push({
        ...row("Save shared sound", "shared:" + url, url),
        disabled: !owner || !availableOnline || operation.current,
      });
  } else if (view === "profile") {
    title = "Profile";
    if (!owner)
      rows.push(
        row("Continue with Google", "login"),
        row("Sign in with email", "email"),
        row("Create account", "signup"),
      );
    rows.push(row("Settings", "settings"));
  } else if (view === "settings") {
    title = "Settings";
    subtitle = "TikSong " + installedVersion;
    if (!owner) rows.push(row("Continue with Google", "login"), row("Sign in with email", "email"));
    rows.push(
      row("Match song cover", "accent", settings.accent === "cover" ? "On" : "Off"),
      row("Fade out", "fade", settings.crossfade ? "On" : "Off"),
      {
        ...row("Fade duration", "fadeTime", settings.crossfadeSeconds + " seconds"),
        kind: "slider",
        value: settings.crossfadeSeconds / 12,
      },
      row("Refresh library", "refresh"),
      row(
        release.version ? "Install " + release.version : "Check for updates",
        "update",
        release.status,
      ),
    );
    if (owner) rows.push(row("Sign out", "logout"));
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
    search: !blocked && ["search", "library", "list"].includes(view ?? ""),
    query: view === "list" ? listFilter : query,
    deviceOnly,
    blocked,
    online: availableOnline,
    canPlay: view === "list" && here.some(playable),
    canDownload:
      view === "list" && availableOnline && here.some((t) => !downloads.has(t.id) && t.audioUrl),
    profile:
      view === "profile" && owner && !blocked
        ? {
            name: profile.display_name || profile.username || "You",
            display_name: profile.display_name || "",
            username: profile.username || "",
            bio: profile.bio || "",
            role: profile.role || "user",
            art: profile.avatar_url
              ? "avatar-" +
                profile.avatar_url
                  .split("/")
                  .pop()
                  ?.replace(/[^a-zA-Z0-9_-]/g, "")
              : "",
            songs: lists[0]!.track_ids.length,
            playlists: catalog.lists.filter((l) => l.own).length,
            minutes: Math.round(
              lists[0]!.track_ids.reduce((n, id) => n + (songs.get(id)?.duration ?? 0), 0) / 60,
            ),
          }
        : null,
    importForm: view === "import" && !!owner && !blocked,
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
    notice: player.error || dl.storageError || message,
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
      if (links.length) setStack(["import"]);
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
      if (id === screen.profile?.art && profile.avatar) {
        artwork(id, profile.avatar, true, owner);
        return;
      }
      if (id.startsWith("preview-") && preview?.coverUrl) {
        artwork(id, preview.coverUrl, large, owner);
        return;
      }
      const t = songs.get(id) ?? (player.current?.id === id ? player.current : null);
      if (t?.coverUrl) artwork(id, t.coverUrl, large, owner);
    },
    act: (action, value = "") => {
      const idx = action.indexOf(":"),
        verb = idx < 0 ? action : action.slice(0, idx),
        id = idx < 0 ? "" : action.slice(idx + 1);
      const item = songs.get(id);
      const run = async () => {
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
        if (verb === "login") {
          send({ system: "login" });
          return;
        }
        if (verb === "email" || verb === "signup") {
          if (!value) {
            send({ system: "credentials", mode: verb });
            return;
          }
          const credentials = JSON.parse(value);
          const result =
            verb === "email"
              ? await supabase.auth.signInWithPassword(credentials)
              : await supabase.auth.signUp({
                  ...credentials,
                  options: { emailRedirectTo: location.origin },
                });
          if (result.error) throw result.error;
          if (!result.data.session) setMessage("Check your email to finish signing up.");
          return;
        }
        if (verb === "session") {
          const { error } = await supabase.auth.setSession(JSON.parse(value));
          if (error) throw error;
          refresh();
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
        if (["list", "song", "player", "options", "add", "queue", "settings"].includes(verb)) {
          if (verb === "list") {
            setListFilter("");
            setDeviceOnly(false);
            setLimit(100);
          }
          push(action);
          return;
        }
        if (verb === "refresh") {
          refresh();
          return;
        }
        if (verb === "mix") {
          const options = here.filter((t) => playable(t) && (!deviceOnly || downloads.has(t.id)));
          if (options.length) {
            if (!player.shuffle) player.toggleShuffle();
            player.playTrack(options[Math.floor(Math.random() * options.length)]!.id, options);
          }
          return;
        }
        if (verb === "downloadList" && availableOnline) {
          dl.download(here.filter((t) => !downloads.has(t.id)));
          setMessage("Downloading playlist�");
          return;
        }
        if (verb === "play" || verb === "first") {
          const queue = here.filter(
              (t) => playable(t) && (view !== "list" || !deviceOnly || downloads.has(t.id)),
            ),
            track = verb === "first" ? queue[0] : item;
          if (track && playable(track))
            player.playTrack(track.id, queue.some((t) => t.id === track.id) ? queue : [track]);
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
        if (!availableOnline || !owner) return;
        if (verb === "saveProfile" || verb === "photo") {
          if (verb === "photo") await savePhoto(value);
          else await saveProfile(owner, value);
          setProfile(await fetchProfile(owner, profile.role || "user"));
          setMessage("Profile saved");
          return;
        }
        if (verb === "preview") {
          setMessage("Reading link…");
          const request = ++previewRequest.current;
          const next = await previewLink(value);
          if (request !== previewRequest.current) return;
          setPreview({ ...next, url: value });
          setMessage("");
          return;
        }
        if (verb === "clearPreview") {
          previewRequest.current++;
          setMessage("");
          setPreview(null);
          return;
        }
        if (verb === "saveHit" || verb === "savePreview") {
          const url = verb === "saveHit" ? picked?.source : preview?.url;
          if (!url || operation.current) return;
          operation.current = true;
          try {
            await importLink(url);
            setPreview(null);
            setStack(["library", "list:saved"]);
            setListFilter("");
            setDeviceOnly(false);
            refresh();
          } finally {
            operation.current = false;
          }
          return;
        }
        if (verb === "deleteTrack" && list?.own && item) {
          if (list.id === "saved" && catalog.saved.includes(id)) {
            const { error } = await supabase
              .from("tracks")
              .update({ removed: true })
              .eq("user_id", owner)
              .eq("id", id);
            if (error) throw error;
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
          dl.download([item]);
          setMessage("");
          return;
        }
        if (verb === "importLink" || verb === "shared") {
          if (operation.current) return;
          operation.current = true;
          setMessage("Saving sound…");
          try {
            const msg = await importLink(verb === "shared" ? id : value);
            setMessage(msg);
            if (verb === "shared") {
              window.tikSongFinishShare?.(id);
              setShared((links) => links.filter((l) => l !== id));
            }
          } finally {
            operation.current = false;
          }
        } else if (verb === "create" || verb === "createAdd") {
          if (!value.trim()) return;
          const { error, data } = await createPlaylist(value.trim());
          if (error) throw error;
          if (verb === "createAdd" && data) {
            const result = await addToPlaylist(data.id, arg);
            if (result.error) throw result.error;
          }
          if (data) {
            setCatalog((c) => ({
              ...c,
              lists: [
                ...c.lists,
                {
                  id: data.id,
                  name: value.trim(),
                  own: true,
                  track_ids: verb === "createAdd" ? [arg] : [],
                },
              ],
            }));
            push("list:" + data.id);
          }
        } else if (verb === "into") {
          const { error } = await addToPlaylist(id, arg);
          if (error) throw error;
          back();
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
        } else if (verb === "rename" && value.trim()) {
          const { error } = await supabase
            .from("playlists")
            .update({ name: value.trim() })
            .eq("id", id)
            .eq("user_id", owner);
          if (error) throw error;
          back();
        } else if (verb === "private" || verb === "public") {
          const { error } = await setPublic(id, verb === "public");
          if (error) throw error;
          back();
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
