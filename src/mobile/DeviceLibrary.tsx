import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  AudioLines,
  Cloud,
  Check,
  LayoutGrid,
  List,
  Library as LibraryIcon,
  Plus,
  Settings2,
  X,
  FilePlus2,
  Music2,
  Play,
  Search,
  Trash2,
  WifiOff,
} from "lucide-react";
import { Equalizer, MiniPlayer, NowPlaying } from "@/components/player-ui";
import { formatBytes, useDownloads } from "@/lib/downloads";
import { usePlayer } from "@/lib/player";
import { ACCENTS, useSettings } from "@/lib/settings";
import { formatTime } from "@/lib/tiktok-url";
import type { Track } from "@/lib/tracks";
import { altStoreLink, assetURL, installedVersion } from "./releases";
import { useReleaseUpdate } from "./use-release-update";

const cloud = "https://tiksong.lovable.app/";

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}

const TrackList = memo(function TrackList({
  songs,
  current,
  select,
  remove,
  list,
  playing,
}: {
  songs: Track[];
  list: boolean;
  playing: boolean;
  current?: string | undefined;
  select: (id: string) => void;
  remove: (track: Track) => void;
}) {
  return (
    <ul className={list ? "songs as-list" : "songs"}>
      {songs.map((song) => (
        <li key={song.id}>
          <button
            className="song"
            onClick={() => select(song.id)}
            aria-current={current === song.id ? "true" : undefined}
          >
            <span className="art">
              {song.coverUrl ? (
                <img src={song.coverUrl} loading="lazy" alt="" />
              ) : (
                <span className="letter-cover" aria-hidden="true">
                  {Array.from(song.title.trim())[0]?.toUpperCase() || "♪"}
                </span>
              )}
              {current === song.id && (
                <span className="active-mark">
                  {playing ? <Equalizer /> : <Music2 size={13} />}
                </span>
              )}
            </span>
            <span className="song-info">
              <strong>{song.title}</strong>
              <small>
                {song.artist ||
                  song.creator ||
                  (song.id.startsWith("device-") ? "Audio file" : "TikSong")}
                {song.duration ? " · " + formatTime(song.duration) : ""}
              </small>
            </span>
          </button>
          <button
            aria-label={"Remove " + song.title}
            className="remove"
            onClick={() => remove(song)}
          >
            <Trash2 size={17} />
          </button>
        </li>
      ))}
    </ul>
  );
});

function Library() {
  const { offline, bytes, loading, storageError, addFile, remove } = useDownloads();
  const player = usePlayer();
  const online = useOnline();
  const release = useReleaseUpdate();
  const updateLink =
    release.platform === "ios"
      ? altStoreLink
      : release.version && assetURL(release.version, "android");
  const { settings, update } = useSettings();
  const appearance = useRef<HTMLDialogElement>(null);
  const [source, setSource] = useState<"All" | "TikSong" | "Files">("All");
  const [list, setList] = useState(() => {
    try {
      return localStorage.getItem("tm-library-layout") === "list";
    } catch {
      return false;
    }
  });
  const switchLayout = () => {
    setList(!list);
    try {
      localStorage.setItem("tm-library-layout", list ? "grid" : "list");
    } catch {}
  };
  const picker = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [removing, setRemoving] = useState<Track | null>(null);
  const confirmation = useRef<HTMLDialogElement>(null);
  const query = filter.trim().toLowerCase();
  const songs = useMemo(
    () =>
      offline.filter((s) => {
        const file = s.id.startsWith("device-");
        return (
          (source === "All" || (source === "Files" ? file : !file)) &&
          (!query || [s.title, s.artist, s.creator].some((v) => v?.toLowerCase().includes(query)))
        );
      }),
    [offline, source, query],
  );
  const select = useCallback((id: string) => player.playTrack(id), [player.playTrack]);
  useEffect(() => {
    if (removing) confirmation.current?.showModal();
  }, [removing]);

  const importFiles = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    let saved = 0;
    let failure = "";
    for (const file of files) {
      try {
        await addFile(file);
        saved++;
      } catch (error) {
        failure =
          error instanceof DOMException && error.name === "QuotaExceededError"
            ? "Device storage is full."
            : error instanceof Error
              ? error.message
              : "Couldn’t save the file.";
      }
    }
    setBusy(false);
    setMessage(
      [saved ? `Saved ${saved} ${saved === 1 ? "track" : "tracks"} on this device.` : "", failure]
        .filter(Boolean)
        .join(" "),
    );
  };
  const openCloud = (event: React.MouseEvent) => {
    if (!online) {
      event.preventDefault();
      setMessage("Reconnect to open your online library.");
    }
  };
  const addDisabled = busy || loading || !!storageError;
  const pick = () => picker.current?.click();
  return (
    <main className="device-library" data-has-tracks={!!offline.length}>
      <header className="mast">
        <span className="wordmark">
          <AudioLines aria-hidden="true" size={23} strokeWidth={2.6} />
          TikSong
        </span>
        <button
          className="icon-button"
          aria-label="Settings"
          onClick={() => appearance.current?.showModal()}
        >
          <Settings2 size={19} />
        </button>
      </header>
      <section className="library-heading">
        <div>
          <h1>Downloads</h1>
          <p aria-live="polite">
            {loading
              ? "Opening library…"
              : offline.length
                ? `${offline.length} ${offline.length === 1 ? "track" : "tracks"} · ${formatBytes(bytes)}`
                : "No saved tracks yet"}
          </p>
        </div>
        {!!offline.length && (
          <button className="play-all" onClick={() => player.playTrack(offline[0]!.id)}>
            <Play size={14} fill="currentColor" />
            Play all
          </button>
        )}
      </section>
      {online && release.version && updateLink && (
        <aside className="release-notice" aria-label="App update">
          <strong>TikSong {release.version} is available</strong>
          <a href={updateLink}>{release.platform === "ios" ? "Open AltStore" : "Update"}</a>
        </aside>
      )}
      {!online && (
        <p className="connection">
          <WifiOff size={14} />
          Offline
        </p>
      )}
      <input
        ref={picker}
        type="file"
        accept="audio/*,.wav,.mp3,.m4a,.flac,.ogg,.aac,.aif,.aiff,.opus"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files ?? []);
          e.currentTarget.value = "";
          void importFiles(files);
        }}
      />
      {offline.length ? (
        <>
          <label className="library-search">
            <Search size={17} />
            <input
              aria-label="Search downloads"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Search downloads"
              type="search"
            />
          </label>
          <div className="library-toolbar">
            <div className="filters" role="group" aria-label="Filter tracks">
              {(["All", "TikSong", "Files"] as const).map((name) => (
                <button key={name} aria-pressed={source === name} onClick={() => setSource(name)}>
                  {name}
                </button>
              ))}
            </div>
            <button
              className="icon-button"
              onClick={switchLayout}
              aria-label={list ? "Show artwork grid" : "Show track list"}
            >
              {list ? <LayoutGrid size={18} /> : <List size={19} />}
            </button>
          </div>
          {songs.length ? (
            <TrackList
              songs={songs}
              list={list}
              current={player.current?.id}
              playing={player.playing}
              select={select}
              remove={setRemoving}
            />
          ) : (
            <p className="feedback">No matching tracks.</p>
          )}
          <nav className="device-dock" aria-label="Library navigation">
            <button
              aria-current="page"
              onClick={() => {
                setSource("All");
                setFilter("");
                window.scrollTo(0, 0);
              }}
            >
              <LibraryIcon size={20} />
              Library
            </button>
            <button
              className="dock-add"
              disabled={addDisabled}
              onClick={pick}
              aria-label="Add audio files"
            >
              <span>
                <Plus size={22} />
              </span>
              {busy ? "Saving…" : "Add files"}
            </button>
            <a href={cloud} onClick={openCloud} aria-label="Online library">
              <Cloud size={21} />
              Online
            </a>
          </nav>
        </>
      ) : (
        !loading &&
        !storageError && (
          <div className="library-start">
            <button className="start-card" disabled={addDisabled} onClick={pick}>
              <span className="card-icons">
                <FilePlus2 />
                <Plus size={16} />
              </span>
              <strong>{busy ? "Saving…" : "Add audio files"}</strong>
              <small>From this device</small>
            </button>
            <a className="start-card" href={cloud} onClick={openCloud}>
              <span className="card-icons">
                <Cloud />
                <ArrowUpRight size={17} />
              </span>
              <strong>Online library</strong>
              <small>TikTok &amp; SoundCloud</small>
            </a>
          </div>
        )
      )}
      {message && (
        <p role="status" className="feedback">
          {message}
        </p>
      )}
      {storageError && (
        <p role="alert" className="feedback">
          {storageError}
        </p>
      )}
      <dialog className="library-dialog" ref={appearance} aria-labelledby="appearance-title">
        <div className="dialog-heading">
          <h2 id="appearance-title">Settings</h2>
          <button
            className="icon-button"
            aria-label="Close settings"
            onClick={() => appearance.current?.close()}
          >
            <X size={18} />
          </button>
        </div>
        <h3>Accent color</h3>
        <button
          className="cover-choice"
          aria-pressed={settings.accent === "cover"}
          onClick={() => update({ accent: "cover" })}
        >
          <span className="color-sample" />
          Match song cover {settings.accent === "cover" && <Check size={16} />}
        </button>
        <div className="swatches">
          {ACCENTS.map((item) => (
            <button
              key={item.id}
              aria-label={item.label}
              aria-pressed={settings.accent === item.id}
              onClick={() => update({ accent: item.id })}
            >
              <span style={{ background: item.value }}>
                {settings.accent === item.id && <Check size={17} />}
              </span>
            </button>
          ))}
        </div>
        <h3>App updates</h3>
        <div className="release-settings">
          <span>TikSong {installedVersion}</span>
          <button
            disabled={!online || release.status === "checking"}
            onClick={() => void release.check(true)}
          >
            {release.status === "checking" ? "Checking…" : "Check for updates"}
          </button>
        </div>
        <p className="release-status" role="status">
          {!online
            ? "Updates will be checked when you’re online."
            : release.status === "error"
              ? "GitHub is unavailable. Try again later."
              : release.version
                ? "Version " + release.version + " is available."
                : release.status === "current"
                  ? "You’re up to date."
                  : "Automatically checks GitHub Releases."}
        </p>
        {online && (release.platform === "ios" || (release.version && updateLink)) && (
          <a className="release-action" href={updateLink || altStoreLink}>
            {release.platform === "ios" ? "Add TikSong to AltStore Classic" : "Install update"}
          </a>
        )}
      </dialog>
      <dialog
        ref={confirmation}
        className="library-dialog confirm-remove"
        onClose={() => setRemoving(null)}
      >
        <h2>Remove download?</h2>
        <p>{removing?.title} will be removed from this device.</p>
        <form method="dialog">
          <button autoFocus>Keep track</button>
          <button
            onClick={() => {
              if (removing)
                void remove(removing.id).then(
                  () => setMessage("Download removed."),
                  () => setMessage("Couldn’t remove the download. Try again."),
                );
            }}
          >
            Remove
          </button>
        </form>
      </dialog>
    </main>
  );
}

export function DeviceLibrary() {
  const { nowPlayingOpen, setNowPlayingOpen } = usePlayer();
  useEffect(() => {
    const close = (e: Event) => {
      const dialog = document.querySelector<HTMLDialogElement>("dialog[open]");
      if (dialog) dialog.close();
      else if (nowPlayingOpen) setNowPlayingOpen(false);
      else return;
      e.preventDefault();
    };
    window.addEventListener("tiksong-back", close);
    return () => window.removeEventListener("tiksong-back", close);
  }, [nowPlayingOpen, setNowPlayingOpen]);
  return (
    <>
      <Library />
      <MiniPlayer />
      <NowPlaying deviceOnly />
    </>
  );
}
