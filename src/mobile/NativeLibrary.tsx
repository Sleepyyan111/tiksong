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
import { importLink } from "./native-import";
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
  const operation = useRef(false);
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
      if (!songs.has(t.id)) saved.add(t.id);
      songs.set(t.id, { ...songs.get(t.id), ...t });
    }
    const lists: Collection[] = [
      { id: "saved", name: "Saved", own: true, track_ids: [...saved] },
      ...catalog.lists,
    ];
    return { downloads, songs, lists };
  }, [dl.offline, catalog, owner]);
  const list = lists.find((l) => l.id === arg),
    song = songs.get(arg);
  const playable = (t: Track) => downloads.has(t.id) || Boolean(availableOnline && t.audioUrl);
  const artist = (t: Track) => t.artist || t.creator || "TikSong";
  const listRow = (p: Collection): Row => ({
    kind: "playlist",
    title: p.name,
    sub:
      p.track_ids.length +
      " tracks · " +
      (p.id === "saved" ? "Default" : p.own ? "Your playlist" : "Public playlist"),
    action: "list:" + p.id,
    art: p.track_ids.find((id) => songs.get(id)?.coverUrl || songs.get(id)?.cover_path) ?? "",
  });
  const songRow = (t: Track): Row => ({
    kind: "track",
    title: t.title,
    sub: artist(t) + (downloads.has(t.id) ? "  ·  Downloaded" : ""),
    action: "play:" + t.id,
    art: t.id,
    disabled: !playable(t),
    more: "song:" + t.id,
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
  } else if (view === "library") {
    subtitle = busy
      ? "Syncing library…"
      : !network || (owner && !connected)
        ? "Offline library"
        : "Playlists";
    rows.push(...lists.filter((p) => p.own || p.bookmarked).map(listRow));
    if (owner && availableOnline)
      rows.push({ ...row("New playlist", "create"), prompt: "Playlist name" });
    if (!owner)
      rows.push(
        row("Continue with Google", "login", "Sync your saved music"),
        row("Sign in with email", "email"),
        row("Create account", "signup"),
      );
    if (owner && !availableOnline && network && !busy) rows.push(row("Retry sync", "refresh"));
  } else if (view === "search") {
    title = "Search";
    subtitle = availableOnline ? "Songs and public playlists" : "On this device";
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
    if (!rows.length) rows.push(row("No matches", "", "Try another title or artist."));
  } else if (view === "list" && list) {
    title = list.name;
    subtitle =
      (list.own ? "Your playlist" : "Public playlist") + " · " + list.track_ids.length + " tracks";
    heroes = [...new Set(here.filter((t) => t.coverUrl || t.cover_path).map((t) => t.id))].slice(
      0,
      4,
    );
    rows.push({
      ...row("Play all", "first"),
      kind: usesIPhonePlayer() ? "playlistControls" : "action",
      disabled: !here.some(playable),
    });
    if (availableOnline && here.some((t) => !downloads.has(t.id) && t.audioUrl))
      rows.push(row("Download playlist", "downloadList"));
    if (!list.own && availableOnline)
      rows.push(
        row(list.bookmarked ? "Remove bookmark" : "Bookmark playlist", "bookmark:" + list.id),
      );
    if (list.own && list.id !== "saved" && availableOnline)
      rows.push(row("Playlist options", "options:" + list.id));
    rows.push(...here.slice(0, limit).map(songRow));
    if (here.length > limit) rows.push(row("Show more songs", "more"));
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
  } else if (view === "player") {
    title = player.current?.title ?? "Now playing";
    subtitle = player.current ? artist(player.current) : "";
    heroes = player.current ? [player.current.id] : [];
    rows.push(
      { ...row("Position", "seek"), kind: "slider", value: 0, sub: formatTime(player.duration) },
      { ...row(player.playing ? "Pause" : "Play", "toggle"), kind: "transport" },
      { ...row("Volume", "volume"), kind: "slider", value: player.volume },
      row("Shuffle", "shuffle", player.shuffle ? "On" : "Off"),
      row("Repeat", "repeat", player.repeat),
    );
  } else if (view === "import") {
    title = "Import";
    subtitle = "Save a sound to your library";
    if (!owner) rows.push(row("Continue with Google", "login"), row("Sign in with email", "email"));
    else
      rows.push({
        ...row("Import a link", "importLink", "TikTok or SoundCloud"),
        prompt: "Paste a link",
        disabled: !availableOnline || operation.current,
      });
    for (const url of shared)
      rows.push({
        ...row("Save shared sound", "shared:" + url, url),
        disabled: !owner || !availableOnline || operation.current,
      });
  } else if (view === "profile") {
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
  const screen = {
    owner,
    depth: stack.length,
    page,
    tab: stack[0],
    title,
    subtitle,
    heroes,
    rows,
    search: view === "search",
    back: stack.length > 1,
    offline: !network || (!!owner && !connected && !busy),
    coverAccent: settings.accent === "cover",
    mini: player.current
      ? { title: player.current.title, id: player.current.id, playing: player.playing }
      : null,
    notice: player.error || dl.storageError || message,
  };
  const elapsed = Math.floor(player.time);
  useEffect(() => {
    if (page === "player")
      send({
        progress: player.duration ? elapsed / player.duration : 0,
        elapsed: formatTime(elapsed),
      });
  }, [elapsed, player.duration, page]);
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
      const t = songs.get(id) ?? (player.current?.id === id ? player.current : null);
      if (t?.coverUrl) artwork(id, t.coverUrl, large);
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
        if (["list", "song", "player", "options", "add"].includes(verb)) {
          push(action);
          return;
        }
        if (verb === "refresh") {
          refresh();
          return;
        }
        if (verb === "mix") {
          const options = here.filter(playable);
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
          const queue = here.filter(playable),
            track = verb === "first" ? queue[0] : item;
          if (track && playable(track))
            player.playTrack(track.id, queue.some((t) => t.id === track.id) ? queue : [track]);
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
