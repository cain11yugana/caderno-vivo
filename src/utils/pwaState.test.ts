import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCachedCloudSnapshot,
  computePwaInstallMode,
  isWorkboxCacheableRequest,
  restoreOfflineCloudSnapshot,
  snapshotToBundles,
} from './pwaState';
import type { StudyNotebook } from '../types/study';

test('computePwaInstallMode detects standalone, Chromium prompt, iOS guide, and fallback cleanly', () => {
  assert.equal(
    computePwaInstallMode({
      isStandalone: true,
      hasDeferredPrompt: true,
      userAgent: 'Mozilla/5.0 (iPhone)',
    }),
    'installed'
  );
  assert.equal(
    computePwaInstallMode({
      isStandalone: false,
      hasDeferredPrompt: true,
      userAgent: 'Mozilla/5.0 Chrome/130.0',
    }),
    'prompt-available'
  );
  assert.equal(
    computePwaInstallMode({
      isStandalone: false,
      hasDeferredPrompt: false,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
    }),
    'ios-guide'
  );
  assert.equal(
    computePwaInstallMode({
      isStandalone: false,
      hasDeferredPrompt: false,
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64)',
    }),
    'unavailable'
  );
});

test('isWorkboxCacheableRequest caches static shell/fonts/shared kits and excludes AI mutations', () => {
  assert.equal(isWorkboxCacheableRequest('https://cadernovivo.app/assets/index-123.js', 'GET'), true);
  assert.equal(isWorkboxCacheableRequest('https://cadernovivo.app/api/share/abc123', 'GET'), true);
  assert.equal(isWorkboxCacheableRequest('https://fonts.googleapis.com/css2?family=Fraunces', 'GET'), true);
  assert.equal(isWorkboxCacheableRequest('https://cadernovivo.app/api/study/thea-kit', 'POST'), false);
  assert.equal(isWorkboxCacheableRequest('https://cadernovivo.app/api/study/podcast', 'GET'), false);
});

test('buildCachedCloudSnapshot and restoreOfflineCloudSnapshot preserve loaded notebooks offline without heavy audio bloat', () => {
  const nb1: StudyNotebook = {
    id: 'nb-1',
    title: 'Neuroanatomia',
    subject: 'Medicina',
    summaryMarkdown: '## Tronco Encefálico\nMesencéfalo, ponte e bulbo.',
    feynmanSummary: 'Ponte de comunicação do sistema nervoso.',
    keyTakeaways: ['Ponte', 'Bulbo'],
    updatedAtIso: '2026-11-27T10:00:00.000Z',
  };

  const snapshot = buildCachedCloudSnapshot({
    uid: 'user-123',
    notebooks: [nb1],
    activeNotebookId: 'nb-1',
    nowIso: '2026-11-27T12:00:00.000Z',
    bundleMap: {
      'nb-1': {
        sources: [
          {
            id: 'src-1',
            notebookId: 'nb-1',
            title: 'Apostila.pdf',
            sourceType: 'pdf',
            content: 'Conteúdo completo de neuroanatomia.',
            wordCount: 5,
            createdAtIso: '2026-11-27T10:00:00.000Z',
          },
        ],
        flashcards: [
          {
            id: 'fc-1',
            notebookId: 'nb-1',
            front: 'Partes do tronco?',
            back: 'Mesencéfalo, ponte e bulbo.',
            easeFactor: 2.5,
            intervalDays: 1,
            repetitions: 0,
            nextReviewIso: '2026-11-28T10:00:00.000Z',
          },
        ],
        quizzes: [],
        mindMap: null,
        podcasts: [
          {
            id: 'pod-1',
            notebookId: 'nb-1',
            title: 'Podcast Neuro',
            format: 'deep_dive',
            durationSeconds: 45,
            audioBase64: 'VERY_LARGE_BASE64_STRING',
            audioMimeType: 'audio/mpeg',
            scriptLines: [{ speaker: 'Ana', text: 'Olá!' }],
            createdAtIso: '2026-11-27T10:00:00.000Z',
          },
        ],
        reviews: [],
      },
    },
  });

  const restored = restoreOfflineCloudSnapshot(JSON.parse(JSON.stringify(snapshot)));
  assert.ok(restored);
  assert.equal(restored.uid, 'user-123');
  assert.equal(restored.notebooks.length, 1);
  assert.equal(restored.bundlesByNotebookId['nb-1'].sources.length, 1);
  assert.equal(restored.bundlesByNotebookId['nb-1'].flashcards.length, 1);
  assert.equal(restored.bundlesByNotebookId['nb-1'].podcasts[0].audioBase64, undefined);

  const bundles = snapshotToBundles(restored);
  assert.equal(bundles.length, 1);
  assert.equal(bundles[0].notebook.title, 'Neuroanatomia');
  assert.equal(bundles[0].flashcards[0].front, 'Partes do tronco?');
});
