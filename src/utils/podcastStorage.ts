const DB_NAME = 'caderno_vivo_podcast_audio_v1';
const STORE_NAME = 'episodes';
const DB_VERSION = 1;

export interface StoredPodcastAudio {
  episodeId: string;
  audioBase64: string;
  audioMimeType: 'audio/mpeg';
  durationSeconds: number;
  updatedAtIso: string;
}

function openAudioDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'episodeId' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function savePodcastAudioLocally(entry: StoredPodcastAudio): Promise<void> {
  const db = await openAudioDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(entry);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function loadAllPodcastAudioLocally(): Promise<
  Record<string, { audioBase64: string; audioMimeType: 'audio/mpeg'; durationSeconds: number }>
> {
  const db = await openAudioDb();
  if (!db) return {};
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const items = (req.result as StoredPodcastAudio[]) ?? [];
        const map: Record<
          string,
          { audioBase64: string; audioMimeType: 'audio/mpeg'; durationSeconds: number }
        > = {};
        for (const item of items) {
          if (item?.episodeId && item?.audioBase64) {
            map[item.episodeId] = {
              audioBase64: item.audioBase64,
              audioMimeType: item.audioMimeType ?? 'audio/mpeg',
              durationSeconds: item.durationSeconds ?? 60,
            };
          }
        }
        db.close();
        resolve(map);
      };
      req.onerror = () => {
        db.close();
        resolve({});
      };
    } catch {
      db.close();
      resolve({});
    }
  });
}

export async function deletePodcastAudioLocally(episodeId: string): Promise<void> {
  const db = await openAudioDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(episodeId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
