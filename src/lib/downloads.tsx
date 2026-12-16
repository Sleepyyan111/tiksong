import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import type { Track } from "./tracks";
import { extensionFor, getAllStored, putStored, removeOfflineTrack, saveOfflineTrack, updateStoredTags, withDeviceTags, type StoredTrack } from "./offline";
import { deviceTags } from "./device-tags";
import { downloadActivity, type DownloadBatch } from "@/mobile/download-activity";

export type DlStatus = "queued" | "downloading" | "done" | "error";
export type DlJob = { track: Track; status: DlStatus; progress: number; error?: string | undefined };

type Ctx = {
  loading: boolean;
  storageError: string | null;
  addFile: (file: File) => Promise<void>;
  jobs: Record<string, DlJob>;
  offline: Track[];
  bytes: number;
  isOffline: (id: string) => boolean;
  localUrl: (id: string) => { audio?: string | undefined; cover?: string | undefined };
  download: (tracks: Track[], playlist?: string) => void;
  cancel: (id: string) => void;
  retry: (id: string) => void;
  remove: (id: string) => Promise<void>;
  saveToDevice: (id: string) => void;
};

const C = createContext<Ctx | null>(null);

export function DownloadsProvider({ children, owner }: { children: ReactNode; owner?: string }) {
  const [stored, setStored] = useState<Record<string, StoredTrack>>({});
  const [jobs, setJobs] = useState<Record<string, DlJob>>({});
  const [batch, setBatch] = useState<DownloadBatch | null>(null);
  const urls = useRef<Record<string, { audio?: string | undefined; cover?: string | undefined }>>({});
  const ctrls = useRef<Record<string, AbortController>>({});
  const queue = useRef<Track[]>([]);
  const running = useRef(false);
  const [loading, setLoading] = useState(true);
  const [storageError, setStorageError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getAllStored(owner).then(async (all) => {
      if (owner && !localStorage.getItem("nova-offline-migrated:" + owner)) {
        const legacy = (await getAllStored()).filter(s => s.track.audio_path.startsWith(owner + "/") && !all.some(a => a.track.id === s.track.id));
        for (const song of legacy) { await putStored(song, owner); all.push(song); }
        localStorage.setItem("nova-offline-migrated:" + owner, "1");
      }
      if (!active) return;
      setStored(Object.fromEntries(all.map((s) => [s.track.id, s])));
      setLoading(false);
      for (const record of all) {
        if (!active) break;
        if (!record.track.id.startsWith("device-") || record.tagsRead) continue;
        const tags = await deviceTags(record.audio);
        if (!active) break;
        if (!tags) continue;
        const updated = await updateStoredTags(record, tags, owner).catch(() => undefined);
        if (active && updated) setStored((prev) => prev[record.track.id] ? { ...prev, [record.track.id]: updated } : prev);
      }
    }).catch(() => { if (active) setStorageError("Couldn’t open the downloads on this device. Reopen the app to try again."); })
      .finally(() => { if (active) setLoading(false); });
    const cache = urls.current;
    return () => {
      active = false;
      queue.current = [];
      Object.values(ctrls.current).forEach(controller => controller.abort());
      for (const [id, item] of Object.entries(cache)) {
        if (item.audio) URL.revokeObjectURL(item.audio);
        if (item.cover) URL.revokeObjectURL(item.cover);
        delete cache[id];
      }
    };
  }, []);

  const addFile = useCallback(async (file: File) => {
    if (!file.size) throw new Error("This audio file is empty.");
    if (!file.type.startsWith("audio/") && !/\.(mp3|m4a|aac|wav|flac|ogg|opus|aiff?)$/i.test(file.name)) {
      throw new Error("Choose an audio file such as MP3, M4A or WAV.");
    }
    const id = "device-" + crypto.randomUUID();
    const now = Date.now();
    const record: StoredTrack = {
      track: { id, title: file.name.replace(/\.[^.]+$/, "") || file.name, artist: null, creator: null,
        tiktok_id: id, source_url: "", cover_path: null, audio_path: "", duration: null,
        removed: false, position: now, created_at: new Date(now).toISOString() },
      // IndexedDB commits the Blob contents before the file-picker grant expires.
      audio: file.slice(0, file.size, file.type), savedAt: now,
    };
    const tagged = withDeviceTags(record, await deviceTags(file));
    await putStored(tagged, owner);
    setStored((prev) => ({ ...prev, [id]: tagged }));
  }, []);

  const localUrl = useCallback((id: string) => {
    const s = stored[id];
    if (!s) return {};
    if (!urls.current[id]) {
      urls.current[id] = { audio: URL.createObjectURL(s.audio) };
    }
    if (s.cover && !urls.current[id]!.cover) urls.current[id]!.cover = URL.createObjectURL(s.cover);
    return urls.current[id]!;
  }, [stored]);

  const patch = (id: string, p: Partial<DlJob>) =>
    setJobs((j) => (j[id] ? { ...j, [id]: { ...j[id]!, ...p } } : j));

  const pump = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    while (queue.current.length) {
      const t = queue.current.shift()!;
      const ctrl = new AbortController();
      ctrls.current[t.id] = ctrl;
      patch(t.id, { status: "downloading", progress: 0, error: undefined });
      try {
        // Keep rapid network chunks from triggering a full library render apiece.
        let lastUpdate = 0;
        const s = await saveOfflineTrack(t, ctrl.signal, (progress) => {
          const now = performance.now();
          if (progress < 1 && now - lastUpdate < 100) return;
          lastUpdate = now;
          patch(t.id, { progress });
        }, owner);
        setStored((m) => ({ ...m, [t.id]: s }));
        patch(t.id, { status: "done", progress: 1 });
      } catch (e) {
        if (ctrl.signal.aborted) setJobs((j) => { const { [t.id]: _, ...rest } = j; return rest; });
        else patch(t.id, { status: "error", error: e instanceof Error ? e.message : "Download failed" });
      } finally {
        delete ctrls.current[t.id];
      }
    }
    running.current = false;
  }, []);

  const begin = useCallback((ids: string[], playlist?: string) => {
    if (!owner) return;
    const continuing = running.current || queue.current.length > 0;
    setBatch(previous => {
      if (continuing && previous) return { ids: [...new Set([...previous.ids, ...ids])] };
      return playlist ? { ids, playlist } : { ids };
    });
  }, [owner]);

  const download = useCallback((tracks: Track[], playlist?: string) => {
    const todo = tracks.filter((t) => !stored[t.id] && t.audioUrl && !queue.current.some((q) => q.id === t.id) && !ctrls.current[t.id]);
    if (!todo.length) { toast("Already downloaded"); return; }
    setJobs((j) => ({ ...j, ...Object.fromEntries(todo.map((t) => [t.id, { track: t, status: "queued" as const, progress: 0 }])) }));
    begin(todo.map(t => t.id), playlist);
    queue.current.push(...todo);
    if (!owner) toast(`Downloading ${todo.length} ${todo.length === 1 ? "track" : "tracks"}`);
    void pump();
  }, [stored, pump, begin, owner]);

  const cancel = useCallback((id: string) => {
    queue.current = queue.current.filter((q) => q.id !== id);
    ctrls.current[id]?.abort();
    setJobs((j) => { const { [id]: _, ...rest } = j; return rest; });
  }, []);

  const retry = useCallback((id: string) => {
    const job = jobs[id];
    if (!job) return;
    patch(id, { status: "queued", progress: 0, error: undefined });
    begin([id]);
    queue.current.push(job.track);
    void pump();
  }, [jobs, pump, begin]);

  const remove = useCallback(async (id: string) => {
    await removeOfflineTrack(id, owner);
    const u = urls.current[id];
    if (u?.audio) URL.revokeObjectURL(u.audio);
    if (u?.cover) URL.revokeObjectURL(u.cover);
    delete urls.current[id];
    setStored((m) => { const { [id]: _, ...rest } = m; return rest; });
    setJobs((j) => { const { [id]: _, ...rest } = j; return rest; });
  }, []);

  const saveToDevice = useCallback((id: string) => {
    const s = stored[id];
    if (!s) return;
    const a = document.createElement("a");
    a.href = localUrl(id).audio!;
    const name = `${s.track.title}${s.track.artist ? ` - ${s.track.artist}` : ""}`.replace(/[\\/:*?"<>|]+/g, "").slice(0, 120);
    a.download = `${name || "track"}.${extensionFor(s.audio.type)}`;
    a.click();
  }, [stored, localUrl]);

  const offline = useMemo(() => Object.values(stored)
    .sort((a, b) => b.savedAt - a.savedAt)
    .map((s) => ({ ...s.track, audioUrl: localUrl(s.track.id).audio, coverUrl: localUrl(s.track.id).cover }) as Track), [stored, localUrl]);
  const bytes = Object.values(stored).reduce((n, s) => n + s.audio.size + (s.cover?.size ?? 0), 0);
  const activity = downloadActivity(batch, jobs);
  useEffect(() => {
    if (!batch || activity?.active) return;
    const hide = setTimeout(() => setBatch(null), 3200);
    return () => clearTimeout(hide);
  }, [batch, activity?.active]);

  return (
    <C.Provider value={{ loading, storageError, addFile, jobs, offline, bytes, isOffline: (id) => !!stored[id], localUrl, download, cancel, retry, remove, saveToDevice }}>
      {children}
      {activity && <div className="pointer-events-none fixed inset-x-0 top-[max(0.75rem,env(safe-area-inset-top))] z-[70] mx-auto w-fit max-w-[90vw] overflow-hidden rounded-xl border border-border bg-card/95 px-4 py-2.5 text-sm shadow-lg backdrop-blur-md motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-2">
        <p className="truncate"><span role="status">{activity.text}</span> <span className="type-meta">{activity.detail}</span></p>
        <div role="progressbar" aria-label="Download progress" aria-valuenow={Math.round(activity.progress * 100)} aria-valuemin={0} aria-valuemax={100}
          className="absolute inset-x-0 bottom-0 h-0.5 bg-secondary">
          <div className="h-full origin-left bg-primary motion-safe:transition-transform" style={{ transform: "scaleX(" + activity.progress + ")" }}/>
        </div>
      </div>}
    </C.Provider>
  );
}

export function useDownloads() {
  const c = useContext(C);
  if (!c) throw new Error("useDownloads outside provider");
  return c;
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}
