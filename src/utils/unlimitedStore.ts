import {
  restoreOfflineCloudSnapshot,
  type OfflineCloudSnapshot,
} from './pwaState';
import type { NotebookBundle } from './seedData';

const DB_NAME = 'caderno_vivo_unlimited_store_v1';
const DB_VERSION = 2;
const STORE_NAME = 'bundles';
const CLOUD_STORE_NAME = 'offline_cloud_snapshots';
const BUNDLES_KEY = 'local_bundles_full';
const LAST_CLOUD_KEY = 'last_cloud_snapshot';

function openUnlimitedDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponível'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
      if (!db.objectStoreNames.contains(CLOUD_STORE_NAME)) {
        db.createObjectStore(CLOUD_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Falha ao abrir banco local'));
  });
}

export async function saveFullBundlesToIndexedDb(bundles: NotebookBundle[]): Promise<void> {
  try {
    const compact = bundles.map((b) => ({
      ...b,
      podcasts: (b.podcasts ?? []).map((p) => ({ ...p, audioBase64: undefined })),
    }));
    const db = await openUnlimitedDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(compact, BUNDLES_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore IDB errors gracefully
  }
}

export async function loadFullBundlesFromIndexedDb(): Promise<NotebookBundle[] | null> {
  try {
    const db = await openUnlimitedDb();
    const loaded = await new Promise<NotebookBundle[] | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(BUNDLES_KEY);
      req.onsuccess = () => {
        const val = req.result;
        resolve(Array.isArray(val) ? (val as NotebookBundle[]) : null);
      };
      req.onerror = () => reject(req.error);
    });
    db.close();
    return loaded;
  } catch {
    return null;
  }
}

export async function saveCloudSnapshotToIndexedDb(
  snapshot: OfflineCloudSnapshot
): Promise<void> {
  try {
    const db = await openUnlimitedDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CLOUD_STORE_NAME, 'readwrite');
      const store = tx.objectStore(CLOUD_STORE_NAME);
      store.put(snapshot, `uid:${snapshot.uid}`);
      store.put(snapshot, LAST_CLOUD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore IDB errors gracefully
  }
}

export async function loadCloudSnapshotFromIndexedDb(
  uid?: string
): Promise<OfflineCloudSnapshot | null> {
  try {
    const db = await openUnlimitedDb();
    const raw = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(CLOUD_STORE_NAME, 'readonly');
      const req = tx
        .objectStore(CLOUD_STORE_NAME)
        .get(uid ? `uid:${uid}` : LAST_CLOUD_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return restoreOfflineCloudSnapshot(raw);
  } catch {
    return null;
  }
}

export async function clearCloudSnapshotFromIndexedDb(uid?: string): Promise<void> {
  try {
    const db = await openUnlimitedDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CLOUD_STORE_NAME, 'readwrite');
      const store = tx.objectStore(CLOUD_STORE_NAME);
      if (uid) store.delete(`uid:${uid}`);
      store.delete(LAST_CLOUD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore IDB errors gracefully
  }
}
