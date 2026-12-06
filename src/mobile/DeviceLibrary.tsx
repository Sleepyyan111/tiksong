import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AudioLines,
  Cloud,
  Check,
  LayoutGrid,
  List,
  Library as LibraryIcon,
  Settings2,
  X,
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
import { useRouteMotion } from "@/lib/route-motion";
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

type SongActions = {
  select: (id: string) => void;
  remove: (track: Track) => void;
};

const SongTile = memo(function SongTile({
  song,
  current,
  playing,
  select,
  remove,
}: SongActions & {
  song: Track;
  current: boolean;
  playing: boolean;
}) {
  return (
    <li>
      <button
        className="song"
        onClick={() => select(song.id)}
        aria-current={current ? "true" : undefined}
      >
        <span className="art">
          {song.coverUrl ? (
            <img src={song.coverUrl} loading="lazy" decoding="async" alt="" />
          ) : (
            <span className="letter-cover" aria-hidden="true">
              {Array.from(song.title.trim())[0]?.toUpperCase() || "♪"}
            </span>
          )}
          {current && (
            <span className="active-mark">{playing ? <Equalizer /> : <Music2 size={13} />}</span>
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
      <button aria-label={"Remove " + song.title} className="remove" onClick={() => remove(song)}>
        <Trash2 size={17} />
      </button>
    </li>
  );
});

const TrackList = memo(function TrackList({
  songs,
  current,
  select,
  remove,
  list,
  playing,
}: SongActions & {
  songs: Track[];
  list: boolean;
  playing: boolean;
  current?: string | undefined;
}) {
  return (
    <ul className={list ? "songs as-list" : "songs"}>
      {songs.map((song) => (
        <SongTile
          key={song.id}
          song={song}
          current={current === song.id}
          playing={playing && current === song.id}
          select={select}
          remove={remove}
        />
      ))}
    </ul>
  );
});

function Library({ saved, setSaved }: { saved: boolean; setSaved: (open: boolean) => void }) {
  const panel = useRouteMotion(saved ? "/playlists/all" : "/playlists");
  const { offline, bytes, loading, storageError, remove } = useDownloads();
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
  const [filter, setFilter] = useState("");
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

  const openCloud = (event: React.MouseEvent) => {
    if (!online) {
      event.preventDefault();
      setMessage("Reconnect to open your online library.");
    }
  };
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
      <div ref={panel}>
      <section className="library-heading">
        <div>
          <h1>{saved ? "Saved" : "Playlists"}</h1>
          {saved && (
            <p aria-live="polite">
              {loading
                ? "Opening library…"
                : offline.length
                  ? `${offline.length} ${offline.length === 1 ? "track" : "tracks"} · ${formatBytes(bytes)}`
                  : "No saved tracks yet"}
            </p>
          )}
        </div>
        {saved && !!offline.length && (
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
      {!saved ? (
        <button className="device-saved-playlist saved-feature" onClick={() => setSaved(true)}>
          <span className="playlist-icon">
            <LibraryIcon size={24} />
          </span>
          <span>
            <strong>Saved</strong>
            <small>
              {loading
                ? "Loading…"
                : offline.length +
                  (offline.length === 1 ? " track" : " tracks") +
                  " on this device"}
            </small>
          </span>
        </button>
      ) : offline.length ? (
        <>
          <label className="library-search">
            <Search size={17} />
            <input
              aria-label="Search Saved"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Search Saved"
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
        </>
      ) : (
        !loading &&
        !storageError && (
          <div className="empty-library">
            <p>Save songs from your library to listen offline.</p>
            <a href={cloud} onClick={openCloud}>
              Open library
            </a>
          </div>
        )
      )}
      </div>
      <nav className="device-dock" aria-label="Library navigation">
        <button
          aria-current="page"
          onClick={() => {
            setSaved(false);
            setSource("All");
            setFilter("");
            window.scrollTo(0, 0);
          }}
        >
          <LibraryIcon size={20} />
          Song
        </button>
        <a href={cloud} onClick={openCloud} aria-label="Online library">
          <Cloud size={21} />
          Online
        </a>
      </nav>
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
        <h3>Playback</h3>
        <label className="playback-setting">
          Fade out at song end
          <input
            type="checkbox"
            checked={settings.crossfade}
            onChange={(event) => update({ crossfade: event.target.checked })}
          />
        </label>
        {settings.crossfade && (
          <label className="playback-setting">
            Fade length · {settings.crossfadeSeconds}s
            <input
              aria-label="Fade seconds"
              type="range"
              min={1}
              max={12}
              step={1}
              value={settings.crossfadeSeconds}
              onChange={(event) => update({ crossfadeSeconds: Number(event.target.value) })}
            />
          </label>
        )}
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
  const [saved, setSaved] = useState(true);
  const { nowPlayingOpen, setNowPlayingOpen } = usePlayer();
  useEffect(() => {
    const close = (e: Event) => {
      const dialog = document.querySelector<HTMLDialogElement>("dialog[open]");
      if (dialog) dialog.close();
      else if (nowPlayingOpen) setNowPlayingOpen(false);
      else if (saved) setSaved(false);
      else return;
      e.preventDefault();
    };
    window.addEventListener("tiksong-back", close);
    return () => window.removeEventListener("tiksong-back", close);
  }, [nowPlayingOpen, setNowPlayingOpen, saved]);
  return (
    <>
      <Library saved={saved} setSaved={setSaved} />
      <MiniPlayer />
      <NowPlaying deviceOnly />
    </>
  );
}
