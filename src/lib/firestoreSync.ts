import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  BLUEPRINT_LIMITS,
  type Flashcard,
  type MindMap,
  type PodcastEpisode,
  type QuizSet,
  type ReviewSession,
  type StudyNotebook,
  type StudySource,
} from '../types/study';
import type { NotebookBundle } from '../utils/seedData';

function toIsoString(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && 'toDate' in value) {
    return (value as Timestamp).toDate().toISOString();
  }
  return new Date().toISOString();
}

export function safeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
  return cleaned || `id-${Date.now()}`;
}

function clampUtf8Bytes(value: string, maxBytes: number): string {
  if (!value) return '';
  if (value.length * 3 <= maxBytes) return value;
  const encoder = new TextEncoder();
  const encoded = encoder.encode(value);
  if (encoded.byteLength <= maxBytes) return value;
  const decoder = new TextDecoder('utf-8', { fatal: false });
  return decoder.decode(encoded.subarray(0, maxBytes)).replace(/\uFFFD+$/, '');
}

export async function ensureUserProfile(uid: string, displayName: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        displayName: (displayName.trim() || 'Estudante').slice(0, 120),
        preferredSessionMinutes: 45,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function seedCloudNotebooksIfEmpty(
  uid: string,
  bundles: NotebookBundle[]
): Promise<void> {
  for (const bundle of bundles) {
    const nbId = safeId(bundle.notebook.id);
    const nbPath = `users/${uid}/notebooks/${nbId}`;
    try {
      const nbRef = doc(db, 'users', uid, 'notebooks', nbId);
      const snap = await getDoc(nbRef);
      if (snap.exists()) continue;

      await setDoc(nbRef, {
        ownerId: uid,
        title: clampUtf8Bytes(bundle.notebook.title, BLUEPRINT_LIMITS.TITLE_MAX),
        subject: clampUtf8Bytes(bundle.notebook.subject, BLUEPRINT_LIMITS.SUBJECT_MAX),
        summaryMarkdown: clampUtf8Bytes(
          bundle.notebook.summaryMarkdown,
          Math.min(BLUEPRINT_LIMITS.SUMMARY_MAX, 760000)
        ),
        feynmanSummary: clampUtf8Bytes(
          bundle.notebook.feynmanSummary,
          Math.min(BLUEPRINT_LIMITS.FEYNMAN_MAX, 30000)
        ),
        keyTakeaways: bundle.notebook.keyTakeaways
          .slice(0, BLUEPRINT_LIMITS.TAKEAWAYS_MAX)
          .map((t) => clampUtf8Bytes(String(t), 400)),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      for (const src of bundle.sources) {
        await saveSourceToCloud(uid, nbId, src);
      }
      for (const quiz of bundle.quizzes) {
        await saveQuizToCloud(uid, nbId, quiz);
      }
      for (const card of bundle.flashcards) {
        await saveFlashcardToCloud(uid, nbId, card);
      }
      if (bundle.mindMap) {
        await saveMindMapToCloud(uid, nbId, bundle.mindMap);
      }
      for (const pod of bundle.podcasts) {
        await savePodcastToCloud(uid, nbId, pod);
      }
      for (const rev of bundle.reviews) {
        await saveReviewToCloud(uid, nbId, rev);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, nbPath);
    }
  }
}

export async function saveNotebookToCloud(uid: string, notebook: StudyNotebook): Promise<void> {
  const nbId = safeId(notebook.id);
  const path = `users/${uid}/notebooks/${nbId}`;
  const safeSummary = clampUtf8Bytes(
    notebook.summaryMarkdown,
    Math.min(BLUEPRINT_LIMITS.SUMMARY_MAX, 760000)
  );
  const safeFeynman = clampUtf8Bytes(
    notebook.feynmanSummary,
    Math.min(BLUEPRINT_LIMITS.FEYNMAN_MAX, 30000)
  );
  const safeTakeaways = notebook.keyTakeaways
    .slice(0, BLUEPRINT_LIMITS.TAKEAWAYS_MAX)
    .map((t) => clampUtf8Bytes(String(t), 400));

  try {
    const ref = doc(db, 'users', uid, 'notebooks', nbId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        title: clampUtf8Bytes(notebook.title.trim(), BLUEPRINT_LIMITS.TITLE_MAX) || 'Novo Caderno',
        subject: clampUtf8Bytes(notebook.subject.trim(), BLUEPRINT_LIMITS.SUBJECT_MAX) || 'Geral',
        summaryMarkdown: safeSummary,
        feynmanSummary: safeFeynman,
        keyTakeaways: safeTakeaways,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        summaryMarkdown: safeSummary,
        feynmanSummary: safeFeynman,
        keyTakeaways: safeTakeaways,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveSourceToCloud(
  uid: string,
  notebookId: string,
  source: StudySource
): Promise<void> {
  const nbId = safeId(notebookId);
  const srcId = safeId(source.id);
  const path = `users/${uid}/notebooks/${nbId}/sources/${srcId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'notebooks', nbId, 'sources', srcId), {
      ownerId: uid,
      notebookId: nbId,
      title: clampUtf8Bytes(source.title.trim(), BLUEPRINT_LIMITS.SOURCE_TITLE_MAX) || 'Fonte de Estudo',
      sourceType: source.sourceType,
      content:
        clampUtf8Bytes(
          source.content,
          Math.min(BLUEPRINT_LIMITS.SOURCE_CONTENT_MAX, 780000)
        ) ||
        clampUtf8Bytes(source.title.trim(), 200) ||
        'Conteúdo de estudo',
      wordCount: Math.max(0, Math.min(5000000, Math.round(source.wordCount))),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteSourceFromCloud(
  uid: string,
  notebookId: string,
  sourceId: string
): Promise<void> {
  const nbId = safeId(notebookId);
  const srcId = safeId(sourceId);
  const path = `users/${uid}/notebooks/${nbId}/sources/${srcId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'notebooks', nbId, 'sources', srcId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveQuizToCloud(
  uid: string,
  notebookId: string,
  quiz: QuizSet
): Promise<void> {
  const nbId = safeId(notebookId);
  const quizId = safeId(quiz.id);
  const path = `users/${uid}/notebooks/${nbId}/quizzes/${quizId}`;
  try {
    const ref = doc(db, 'users', uid, 'notebooks', nbId, 'quizzes', quizId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        notebookId: nbId,
        title: quiz.title.slice(0, BLUEPRINT_LIMITS.TITLE_MAX),
        difficulty: quiz.difficulty,
        questions: quiz.questions.slice(0, BLUEPRINT_LIMITS.QUIZ_QUESTIONS_MAX),
        lastScore: Math.max(-1, Math.min(20, Math.round(quiz.lastScore))),
        totalQuestions: Math.max(1, Math.min(20, Math.round(quiz.totalQuestions))),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        lastScore: Math.max(-1, Math.min(20, Math.round(quiz.lastScore))),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveFlashcardToCloud(
  uid: string,
  notebookId: string,
  card: Flashcard
): Promise<void> {
  const nbId = safeId(notebookId);
  const cardId = safeId(card.id);
  const path = `users/${uid}/notebooks/${nbId}/flashcards/${cardId}`;
  try {
    const ref = doc(db, 'users', uid, 'notebooks', nbId, 'flashcards', cardId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        notebookId: nbId,
        front: card.front.slice(0, BLUEPRINT_LIMITS.FLASHCARD_FRONT_MAX),
        back: card.back.slice(0, BLUEPRINT_LIMITS.FLASHCARD_BACK_MAX),
        easeFactor: Math.max(1.3, Math.min(4.0, card.easeFactor)),
        intervalDays: Math.max(0, Math.min(3650, Math.round(card.intervalDays))),
        repetitions: Math.max(0, Math.min(1000, Math.round(card.repetitions))),
        nextReviewIso: card.nextReviewIso.slice(0, 64),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        easeFactor: Math.max(1.3, Math.min(4.0, card.easeFactor)),
        intervalDays: Math.max(0, Math.min(3650, Math.round(card.intervalDays))),
        repetitions: Math.max(0, Math.min(1000, Math.round(card.repetitions))),
        nextReviewIso: card.nextReviewIso.slice(0, 64),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveMindMapToCloud(
  uid: string,
  notebookId: string,
  mindMap: MindMap
): Promise<void> {
  const nbId = safeId(notebookId);
  const mapId = safeId(mindMap.id);
  const path = `users/${uid}/notebooks/${nbId}/mindmaps/${mapId}`;
  try {
    const ref = doc(db, 'users', uid, 'notebooks', nbId, 'mindmaps', mapId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        notebookId: nbId,
        rootTitle: mindMap.rootTitle.slice(0, BLUEPRINT_LIMITS.TITLE_MAX),
        nodes: mindMap.nodes.slice(0, BLUEPRINT_LIMITS.MINDMAP_NODES_MAX),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        rootTitle: mindMap.rootTitle.slice(0, BLUEPRINT_LIMITS.TITLE_MAX),
        nodes: mindMap.nodes.slice(0, BLUEPRINT_LIMITS.MINDMAP_NODES_MAX),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function savePodcastToCloud(
  uid: string,
  notebookId: string,
  episode: PodcastEpisode
): Promise<void> {
  const nbId = safeId(notebookId);
  const podId = safeId(episode.id);
  const path = `users/${uid}/notebooks/${nbId}/podcasts/${podId}`;
  try {
    const payload: Record<string, unknown> = {
      ownerId: uid,
      notebookId: nbId,
      title: episode.title.slice(0, BLUEPRINT_LIMITS.REVIEW_TITLE_MAX),
      durationSeconds: Math.max(0, Math.min(3600, Math.round(episode.durationSeconds))),
      scriptLines: episode.scriptLines.slice(0, BLUEPRINT_LIMITS.PODCAST_LINES_MAX),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (episode.format) {
      payload.format = episode.format;
    }
    await setDoc(doc(db, 'users', uid, 'notebooks', nbId, 'podcasts', podId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deletePodcastFromCloud(
  uid: string,
  notebookId: string,
  podcastId: string
): Promise<void> {
  const nbId = safeId(notebookId);
  const podId = safeId(podcastId);
  const path = `users/${uid}/notebooks/${nbId}/podcasts/${podId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'notebooks', nbId, 'podcasts', podId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveReviewToCloud(
  uid: string,
  notebookId: string,
  review: ReviewSession
): Promise<void> {
  const nbId = safeId(notebookId);
  const revId = safeId(review.id);
  const path = `users/${uid}/notebooks/${nbId}/reviews/${revId}`;
  try {
    const ref = doc(db, 'users', uid, 'notebooks', nbId, 'reviews', revId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const payload: Record<string, unknown> = {
        ownerId: uid,
        notebookId: nbId,
        title: review.title.slice(0, BLUEPRINT_LIMITS.REVIEW_TITLE_MAX),
        startIso: review.startIso.slice(0, 64),
        endIso: review.endIso.slice(0, 64),
        status: review.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (review.calendarEventId) {
        payload.calendarEventId = review.calendarEventId.slice(0, 200);
      }
      await setDoc(ref, payload);
    } else {
      const patch: Record<string, unknown> = {
        status: review.status,
        updatedAt: serverTimestamp(),
      };
      if (review.calendarEventId) {
        patch.calendarEventId = review.calendarEventId.slice(0, 200);
      }
      await updateDoc(ref, patch);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function subscribeUserNotebooks(
  uid: string,
  onData: (notebooks: StudyNotebook[]) => void
): () => void {
  const path = `users/${uid}/notebooks`;
  const q = query(collection(db, 'users', uid, 'notebooks'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: StudyNotebook[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          title: String(data.title ?? ''),
          subject: String(data.subject ?? ''),
          summaryMarkdown: String(data.summaryMarkdown ?? ''),
          feynmanSummary: String(data.feynmanSummary ?? ''),
          keyTakeaways: Array.isArray(data.keyTakeaways) ? data.keyTakeaways.map(String) : [],
          notionExportedAt: data.notionExportedAt ? String(data.notionExportedAt) : undefined,
          updatedAtIso: toIsoString(data.updatedAt),
        };
      });
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeNotebookDetails(
  uid: string,
  notebookId: string,
  handlers: {
    onSources: (items: StudySource[]) => void;
    onQuizzes: (items: QuizSet[]) => void;
    onFlashcards: (items: Flashcard[]) => void;
    onMindMaps: (items: MindMap[]) => void;
    onPodcasts: (items: PodcastEpisode[]) => void;
    onReviews: (items: ReviewSession[]) => void;
  }
): () => void {
  const nbId = safeId(notebookId);
  const unsubscribers: Array<() => void> = [];

  const subPath = (sub: string) => `users/${uid}/notebooks/${nbId}/${sub}`;

  unsubscribers.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'notebooks', nbId, 'sources'), where('ownerId', '==', uid)),
      (snap) => {
        handlers.onSources(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              notebookId: nbId,
              title: String(data.title ?? ''),
              sourceType: data.sourceType,
              content: String(data.content ?? ''),
              wordCount: Number(data.wordCount ?? 0),
              createdAtIso: toIsoString(data.createdAt),
            };
          })
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, subPath('sources'))
    )
  );

  unsubscribers.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'notebooks', nbId, 'quizzes'), where('ownerId', '==', uid)),
      (snap) => {
        handlers.onQuizzes(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              notebookId: nbId,
              title: String(data.title ?? ''),
              difficulty: data.difficulty,
              questions: Array.isArray(data.questions) ? data.questions : [],
              lastScore: Number(data.lastScore ?? -1),
              totalQuestions: Number(data.totalQuestions ?? 0),
              createdAtIso: toIsoString(data.createdAt),
            };
          })
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, subPath('quizzes'))
    )
  );

  unsubscribers.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'notebooks', nbId, 'flashcards'), where('ownerId', '==', uid)),
      (snap) => {
        handlers.onFlashcards(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              notebookId: nbId,
              front: String(data.front ?? ''),
              back: String(data.back ?? ''),
              easeFactor: Number(data.easeFactor ?? 2.5),
              intervalDays: Number(data.intervalDays ?? 1),
              repetitions: Number(data.repetitions ?? 0),
              nextReviewIso: String(data.nextReviewIso ?? new Date().toISOString()),
            };
          })
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, subPath('flashcards'))
    )
  );

  unsubscribers.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'notebooks', nbId, 'mindmaps'), where('ownerId', '==', uid)),
      (snap) => {
        handlers.onMindMaps(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              notebookId: nbId,
              rootTitle: String(data.rootTitle ?? ''),
              nodes: Array.isArray(data.nodes) ? data.nodes : [],
              updatedAtIso: toIsoString(data.updatedAt),
            };
          })
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, subPath('mindmaps'))
    )
  );

  unsubscribers.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'notebooks', nbId, 'podcasts'), where('ownerId', '==', uid)),
      (snap) => {
        handlers.onPodcasts(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              notebookId: nbId,
              title: String(data.title ?? ''),
              format:
                data.format === 'deep_dive' ||
                data.format === 'brief' ||
                data.format === 'critique' ||
                data.format === 'debate'
                  ? data.format
                  : undefined,
              durationSeconds: Number(data.durationSeconds ?? 0),
              scriptLines: Array.isArray(data.scriptLines) ? data.scriptLines : [],
              createdAtIso: toIsoString(data.createdAt),
            };
          })
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, subPath('podcasts'))
    )
  );

  unsubscribers.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'notebooks', nbId, 'reviews'), where('ownerId', '==', uid)),
      (snap) => {
        handlers.onReviews(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              notebookId: nbId,
              title: String(data.title ?? ''),
              startIso: String(data.startIso ?? ''),
              endIso: String(data.endIso ?? ''),
              calendarEventId: data.calendarEventId ? String(data.calendarEventId) : undefined,
              status: data.status,
            };
          })
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, subPath('reviews'))
    )
  );

  return () => {
    for (const unsub of unsubscribers) {
      unsub();
    }
  };
}
