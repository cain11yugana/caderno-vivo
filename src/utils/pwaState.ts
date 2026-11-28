import type {
  Flashcard,
  MindMap,
  PodcastEpisode,
  QuizSet,
  ReviewSession,
  StudyNotebook,
  StudySource,
} from '../types/study';
import type { NotebookBundle } from './seedData';

export type PwaInstallMode =
  | 'installed'
  | 'prompt-available'
  | 'ios-guide'
  | 'unavailable';

export interface CloudNotebookDetailsCache {
  sources: StudySource[];
  quizzes: QuizSet[];
  flashcards: Flashcard[];
  mindMap: MindMap | null;
  podcasts: PodcastEpisode[];
  reviews: ReviewSession[];
}

export interface OfflineCloudSnapshot {
  uid: string;
  updatedAtIso: string;
  activeNotebookId: string | null;
  notebooks: StudyNotebook[];
  bundlesByNotebookId: Record<string, CloudNotebookDetailsCache>;
}

export function computePwaInstallMode(params: {
  isStandalone: boolean;
  hasDeferredPrompt: boolean;
  userAgent: string;
}): PwaInstallMode {
  if (params.isStandalone) return 'installed';
  if (params.hasDeferredPrompt) return 'prompt-available';
  const ua = (params.userAgent || '').toLowerCase();
  const isIOSDevice = /iphone|ipad|ipod/.test(ua);
  if (isIOSDevice) return 'ios-guide';
  return 'unavailable';
}

export function isWorkboxCacheableRequest(urlString: string, method = 'GET'): boolean {
  if (method.toUpperCase() !== 'GET') return false;
  try {
    const parsed = new URL(urlString, 'https://cadernovivo.local');
    const path = parsed.pathname;
    if (path.startsWith('/api/share/')) return true;
    if (path.startsWith('/api/')) return false;
    if (
      parsed.origin === 'https://fonts.googleapis.com' ||
      parsed.origin === 'https://fonts.gstatic.com'
    ) {
      return true;
    }
    return /\.(js|css|html|ico|png|svg|woff|woff2|webp|webmanifest)$/i.test(path) || path === '/';
  } catch {
    return false;
  }
}

export function buildCachedCloudSnapshot(params: {
  uid: string;
  notebooks: StudyNotebook[];
  bundleMap: Record<string, CloudNotebookDetailsCache>;
  activeNotebookId: string | null;
  nowIso?: string;
}): OfflineCloudSnapshot {
  const compactMap: Record<string, CloudNotebookDetailsCache> = {};
  for (const nb of params.notebooks) {
    const entry = params.bundleMap[nb.id];
    if (!entry) continue;
    compactMap[nb.id] = {
      sources: entry.sources ?? [],
      quizzes: entry.quizzes ?? [],
      flashcards: entry.flashcards ?? [],
      mindMap: entry.mindMap ?? null,
      // Audio binaries live in dedicated IndexedDB store (caderno_vivo_podcast_audio_v1)
      podcasts: (entry.podcasts ?? []).map((p) => ({
        ...p,
        audioBase64: undefined,
      })),
      reviews: entry.reviews ?? [],
    };
  }

  return {
    uid: params.uid,
    updatedAtIso: params.nowIso ?? new Date().toISOString(),
    activeNotebookId: params.activeNotebookId,
    notebooks: params.notebooks,
    bundlesByNotebookId: compactMap,
  };
}

export function restoreOfflineCloudSnapshot(
  raw: unknown
): OfflineCloudSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<OfflineCloudSnapshot>;
  if (typeof candidate.uid !== 'string' || !candidate.uid.trim()) return null;
  if (!Array.isArray(candidate.notebooks)) return null;

  const validNotebooks = candidate.notebooks.filter(
    (nb): nb is StudyNotebook =>
      Boolean(nb && typeof nb === 'object' && typeof nb.id === 'string' && typeof nb.title === 'string')
  );

  const bundlesByNotebookId: Record<string, CloudNotebookDetailsCache> = {};
  if (candidate.bundlesByNotebookId && typeof candidate.bundlesByNotebookId === 'object') {
    for (const [nbId, val] of Object.entries(candidate.bundlesByNotebookId)) {
      if (!val || typeof val !== 'object') continue;
      bundlesByNotebookId[nbId] = {
        sources: Array.isArray(val.sources) ? val.sources : [],
        quizzes: Array.isArray(val.quizzes) ? val.quizzes : [],
        flashcards: Array.isArray(val.flashcards) ? val.flashcards : [],
        mindMap: val.mindMap ?? null,
        podcasts: Array.isArray(val.podcasts) ? val.podcasts : [],
        reviews: Array.isArray(val.reviews) ? val.reviews : [],
      };
    }
  }

  return {
    uid: candidate.uid,
    updatedAtIso:
      typeof candidate.updatedAtIso === 'string'
        ? candidate.updatedAtIso
        : new Date(0).toISOString(),
    activeNotebookId:
      typeof candidate.activeNotebookId === 'string' ? candidate.activeNotebookId : null,
    notebooks: validNotebooks,
    bundlesByNotebookId,
  };
}

export function snapshotToBundles(snapshot: OfflineCloudSnapshot): NotebookBundle[] {
  return snapshot.notebooks.map((nb) => {
    const details = snapshot.bundlesByNotebookId[nb.id];
    return {
      notebook: nb,
      sources: details?.sources ?? [],
      quizzes: details?.quizzes ?? [],
      flashcards: details?.flashcards ?? [],
      mindMap: details?.mindMap ?? null,
      podcasts: details?.podcasts ?? [],
      reviews: details?.reviews ?? [],
    };
  });
}
