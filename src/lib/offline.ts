import type { Track } from "./tracks";
import type { deviceTags } from "./device-tags";

const DB_NAME = "tiksong-offline";
const STORE_NAME = "tracks";
const DB_VERSION = 1;

export type StoredTrack = {
  track: Omit<Track, "audioUrl" | "coverUrl">;
  audio: Blob;
  cover?: Blob | undefined;
  savedAt: number;
  tagsRead?: boolean;
};

// Some WebKit storage backends accept ArrayBuffers but reject Blob values.
// Both formats use the same keys so existing downloads survive an upgrade.
type BinaryTrack = Omit<StoredTrack, "audio" | "cover"> & {
  audio: ArrayBuffer; audioType: string; cover?: ArrayBuffer | undefined; coverType?: string | undefined;
};
type DiskTrack = StoredTrack | BinaryTrack;
function restoreBlobs(record: DiskTrack): StoredTrack {
  if (!("audioType" in record)) return record;
  const { audio, audioType, cover, coverType, ...metadata } = record;
  return { ...metadata, audio: new Blob([audio], {type: audioType}),
    cover: cover ? new Blob([cover], {type: coverType || "image/jpeg"}) : undefined };
}

function openDatabase(owner?: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("Offline storage is unavailable in this browser."));
      return;
    }
    const request = indexedDB.open(owner ? DB_NAME + ":" + owner : DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME, { keyPath: "track.id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open offline storage."));
  });
}

async function withStore<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>, owner?: string): Promise<T> {
  const db = await openDatabase(owner);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, mode);
    const request = action(tx.objectStore(STORE_NAME));
    tx.oncomplete = () => { db.close(); resolve(request.result); };
    tx.onabort = () => { db.close(); reject(tx.error ?? request.error ?? new Error("Offline storage transaction failed.")); };
  });
}

export async function getAllStored(owner?: string): Promise<StoredTrack[]> {
  return (await withStore<DiskTrack[]>("readonly", store => store.getAll(), owner)).map(restoreBlobs);
}

export async function getOfflineTrack(id: string): Promise<StoredTrack | undefined> {
  const record = await withStore<DiskTrack | undefined>("readonly", store => store.get(id));
  return record && restoreBlobs(record);
}

/** Fetch with byte progress and cancel support. */
async function fetchBlob(url: string, signal: AbortSignal, onProgress?: (p: number) => void): Promise<Blob> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Download failed (${res.status}).`);
  const total = Number(res.headers.get("content-length")) || 0;
  if (!res.body || !total || !onProgress) return res.blob();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onProgress(Math.min(1, got / total));
  }
  return new Blob(chunks as BlobPart[], { type: res.headers.get("content-type") ?? "audio/mpeg" });
}

export async function saveOfflineTrack(track: Track, signal: AbortSignal, onProgress?: (p: number) => void, owner?: string): Promise<StoredTrack> {
  if (!track.audioUrl) throw new Error("This track isn't available to download right now.");
  const audio = await fetchBlob(track.audioUrl, signal, onProgress);
  if (!audio.size) throw new Error("The downloaded audio file was empty.");
  let cover: Blob | undefined;
  if (track.coverUrl) cover = await fetchBlob(track.coverUrl, signal).catch(() => undefined);
  const { audioUrl: _a, coverUrl: _c, ...metadata } = track;
  const stored: StoredTrack = { track: metadata, audio, cover, savedAt: Date.now() };
  signal.throwIfAborted();
  await putStored(stored, owner);
  return stored;
}

export async function putStored(record: StoredTrack, owner?: string) {
  try {
    await withStore<IDBValidKey>("readwrite", store => store.put(record), owner);
  } catch (error) {
    if (!(error instanceof Error) || !/blob|clone/i.test(error.name+" "+error.message)) throw error;
    const bytes: BinaryTrack = { ...record, audio: await record.audio.arrayBuffer(), audioType: record.audio.type,
      cover: await record.cover?.arrayBuffer(), coverType: record.cover?.type };
    await withStore<IDBValidKey>("readwrite", store => store.put(bytes), owner);
  }
}

export function withDeviceTags(record: StoredTrack, tags: Awaited<ReturnType<typeof deviceTags>>): StoredTrack {
  if (!tags) return record;
  return { ...record, tagsRead: true, cover: record.cover ?? tags.cover,
    track: { ...record.track, title: tags.title || record.track.title, artist: tags.artist || record.track.artist,
      duration: tags.duration || record.track.duration } };
}

/** Recheck the record inside the write transaction so a concurrent deletion wins. */
export async function updateStoredTags(original: StoredTrack, tags: NonNullable<Awaited<ReturnType<typeof deviceTags>>>, owner?: string) {
  const coverBytes = await tags.cover?.arrayBuffer();
  let updated: StoredTrack | undefined;
  await withStore("readwrite", (store) => {
    const request = store.openCursor(original.track.id);
    request.onsuccess = () => {
      const cursor = request.result;
      const record = cursor?.value as DiskTrack | undefined;
      if (!cursor || !record || record.tagsRead || record.savedAt !== original.savedAt) return;
      updated = withDeviceTags(restoreBlobs(record), tags);
      cursor.update("audioType" in record ? {...record, track:updated.track, tagsRead:true,
        cover:record.cover ?? coverBytes, coverType:record.coverType ?? tags.cover?.type} : updated);
    };
    return request;
  }, owner);
  return updated;
}

export async function removeOfflineTrack(id: string, owner?: string): Promise<void> {
  await withStore<undefined>("readwrite", (store) => store.delete(id), owner);
}

/** File extension matching the real audio type — never a fake rename. */
export function extensionFor(type: string): string {
  if (type.includes("mpeg") || type.includes("mp3")) return "mp3";
  if (type.includes("mp4") || type.includes("m4a") || type.includes("aac")) return "m4a";
  if (type.includes("ogg")) return "ogg";
  if (type.includes("webm")) return "webm";
  if (type.includes("wav")) return "wav";
  if (type.includes("flac")) return "flac";
  if (type.includes("aiff")) return "aiff";
  if (type.includes("opus")) return "opus";
  return "mp3";
}
