import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookMarked,
  BookOpen,
  Compass,
  FileText,
  Home,
  ListChecks,
  Menu,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SummaryAndNotionView } from './components/SummaryAndNotionView';
import { QuizAndActiveRecallView } from './components/QuizAndActiveRecallView';
import { MindMapView } from './components/MindMapView';
import { PodcastStudioView } from './components/PodcastStudioView';
import { CalendarScheduleView } from './components/CalendarScheduleView';
import { MusicStudioView } from './components/MusicStudioView';
import { FloatingMusicPopup } from './components/FloatingMusicPopup';
import { TheaStudyKitCreator, type CreateTheaStudyKitPayload } from './components/TheaStudyKitCreator';
import { TheaLeftRail, type TheaWorkspaceTab } from './components/TheaLeftRail';
import { TheaHomeDashboard } from './components/TheaHomeDashboard';
import { TheaMaterialsView } from './components/TheaMaterialsView';
import { QuickFireFlashcardPopup } from './components/QuickFireFlashcardPopup';
import type { LevelUpEvent } from './components/SubjectLevelCard';
import {
  connectGoogleCalendar,
  disconnectGoogleCalendar,
  signInForCloudSync,
  signOutCloudSync,
  subscribeCalendarAuth,
  subscribeSyncAuth,
} from './lib/firebase';
import {
  deletePodcastFromCloud,
  deleteSourceFromCloud,
  ensureUserProfile,
  safeId,
  saveFlashcardToCloud,
  saveMindMapToCloud,
  saveNotebookToCloud,
  savePodcastToCloud,
  saveQuizToCloud,
  saveReviewToCloud,
  saveSourceToCloud,
  subscribeNotebookDetails,
  subscribeUserNotebooks,
} from './lib/firestoreSync';
import {
  createGoogleCalendarStudyEvent,
  fetchUpcomingCalendarEvents,
} from './lib/googleCalendar';
import type {
  CalendarEventItem,
  Flashcard,
  MindMap,
  MusicTrack,
  PodcastEpisode,
  PodcastFormat,
  QuizDifficulty,
  QuizQuestion,
  QuizSet,
  ReviewSession,
  SourceType,
  StudyNotebook,
  StudySource,
} from './types/study';
import { countWords } from './utils/fileParser';
import {
  aggregateSubjectLevels,
  buildSubjectLevelMap,
  detectSubjectLevelUp,
} from './utils/levelProgression';
import {
  collectDueQuickFireCards,
  computeDailyStreak,
  getLocalDayKey,
  hasCompletedQuickFireToday,
  loadQuickFireState,
  recordQuickFireCompletion,
  saveQuickFireState,
  shouldTriggerDailyQuickFire,
  snoozeQuickFireForToday,
  type QuickFireCardItem,
  type QuickFireDailyState,
} from './utils/quickFire';
import type { NotebookBundle } from './utils/seedData';
import type { PodcastVoicePresetId } from './utils/podcastPlayer';
import {
  deletePodcastAudioLocally,
  loadAllPodcastAudioLocally,
  savePodcastAudioLocally,
} from './utils/podcastStorage';
import { calculateNextSm2Review, type ReviewSlotSuggestion, type Sm2Rating } from './utils/spacedRepetition';
import { buildTheaSourceDocument } from './utils/theaStudyKit';

const LOCAL_STORAGE_KEY = 'caderno_vivo_bundles_v2';

function loadInitialBundles(): NotebookBundle[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as NotebookBundle[];
      if (Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

function CadernoVivoWorkspace() {
  const [activeTab, setActiveTab] = useState<TheaWorkspaceTab>('home');
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  // Local / Offline-first bundle store (starts clean with zero pre-created questions)
  const [localBundles, setLocalBundles] = useState<NotebookBundle[]>(loadInitialBundles);
  const [activeNotebookId, setActiveNotebookId] = useState<string | null>(
    () => localBundles[0]?.notebook.id ?? null
  );
  const [isCreatingTheaKit, setIsCreatingTheaKit] = useState(false);

  // Cloud Real-Time Sync State (Firebase Auth + Firestore)
  const [syncUser, setSyncUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [cloudNotebooks, setCloudNotebooks] = useState<StudyNotebook[]>([]);
  const [cloudSources, setCloudSources] = useState<StudySource[]>([]);
  const [cloudQuizzes, setCloudQuizzes] = useState<QuizSet[]>([]);
  const [cloudFlashcards, setCloudFlashcards] = useState<Flashcard[]>([]);
  const [cloudMindMaps, setCloudMindMaps] = useState<MindMap[]>([]);
  const [cloudPodcasts, setCloudPodcasts] = useState<PodcastEpisode[]>([]);
  const [cloudReviews, setCloudReviews] = useState<ReviewSession[]>([]);

  // In-memory audio cache for synthesized MP3 episodes (avoids Firestore 1MB doc limit)
  const [audioCache, setAudioCache] = useState<
    Record<string, { audioBase64: string; audioMimeType: 'audio/mpeg'; durationSeconds: number }>
  >({});

  // Google Calendar OAuth State
  const [isCalendarConnected, setIsCalendarConnected] = useState(false);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEventItem[]>([]);

  // Persistent Online Music Player State (stays mounted across all tabs)
  const musicAudioRef = useRef<HTMLAudioElement | null>(null);
  const [musicQueue, setMusicQueue] = useState<MusicTrack[]>([]);
  const [currentTrackIndex, setCurrentTrackIndex] = useState<number>(-1);
  const [isMusicPlaying, setIsMusicPlaying] = useState(false);
  const [musicCurrentTime, setMusicCurrentTime] = useState(0);
  const [musicDuration, setMusicDuration] = useState(0);
  const [musicVolume, setMusicVolume] = useState(0.7);
  const [isMusicPopupOpen, setIsMusicPopupOpen] = useState(false);

  // Daily Quick-Fire Flashcard State
  const [quickFireState, setQuickFireState] = useState<QuickFireDailyState>(() =>
    loadQuickFireState('local')
  );
  const [isQuickFireManualOpen, setIsQuickFireManualOpen] = useState(false);
  const [isQuickFireDismissed, setIsQuickFireDismissed] = useState(false);

  const currentTrack =
    currentTrackIndex >= 0 && currentTrackIndex < musicQueue.length
      ? musicQueue[currentTrackIndex]
      : null;

  useEffect(() => {
    const audio = musicAudioRef.current;
    if (!audio) return;
    audio.volume = musicVolume;
  }, [musicVolume]);

  useEffect(() => {
    const audio = musicAudioRef.current;
    if (!audio || !currentTrack) return;
    if (isMusicPlaying) {
      void audio.play().catch(() => setIsMusicPlaying(false));
    } else {
      audio.pause();
    }
  }, [currentTrack?.id, isMusicPlaying]);

  useEffect(() => {
    try {
      const compact = localBundles.map((b) => ({
        ...b,
        podcasts: b.podcasts.map((p) => ({ ...p, audioBase64: undefined })),
      }));
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // ignore quota limits
    }
  }, [localBundles]);

  useEffect(() => {
    let active = true;
    void loadAllPodcastAudioLocally().then((cachedMap) => {
      if (!active || Object.keys(cachedMap).length === 0) return;
      setAudioCache((prev) => ({ ...cachedMap, ...prev }));
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const unsub = subscribeSyncAuth(async (user) => {
      setSyncUser(user);
      if (user) {
        try {
          await ensureUserProfile(user.uid, user.displayName || user.email || 'Estudante');
        } catch (err) {
          setAuthError(
            err instanceof Error ? err.message : 'Erro ao inicializar perfil sincronizado.'
          );
        }
      } else {
        setCloudNotebooks([]);
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    const unsub = subscribeCalendarAuth(
      async () => {
        setIsCalendarConnected(true);
        try {
          const events = await fetchUpcomingCalendarEvents(14);
          setCalendarEvents(events);
        } catch {
          // handled on explicit refresh
        }
      },
      () => {
        setIsCalendarConnected(false);
        setCalendarEvents([]);
      }
    );
    return unsub;
  }, []);

  useEffect(() => {
    if (!syncUser) return;
    const unsub = subscribeUserNotebooks(syncUser.uid, (items) => {
      setCloudNotebooks(items);
      if (items.length > 0 && !items.some((n) => n.id === activeNotebookId)) {
        setActiveNotebookId(items[0].id);
      }
    });
    return unsub;
  }, [syncUser?.uid]);

  useEffect(() => {
    if (!syncUser || !activeNotebookId) return;
    const unsub = subscribeNotebookDetails(syncUser.uid, activeNotebookId, {
      onSources: setCloudSources,
      onQuizzes: setCloudQuizzes,
      onFlashcards: setCloudFlashcards,
      onMindMaps: setCloudMindMaps,
      onPodcasts: setCloudPodcasts,
      onReviews: setCloudReviews,
    });
    return unsub;
  }, [syncUser?.uid, activeNotebookId]);

  const isCloudMode = Boolean(syncUser);

  const notebooks: StudyNotebook[] = useMemo(
    () => (isCloudMode ? cloudNotebooks : localBundles.map((b) => b.notebook)),
    [isCloudMode, cloudNotebooks, localBundles]
  );

  const activeLocalBundle: NotebookBundle | null = useMemo(
    () => localBundles.find((b) => b.notebook.id === activeNotebookId) ?? localBundles[0] ?? null,
    [localBundles, activeNotebookId]
  );

  const activeNotebook: StudyNotebook | null = useMemo(() => {
    if (isCloudMode) {
      return cloudNotebooks.find((n) => n.id === activeNotebookId) ?? cloudNotebooks[0] ?? null;
    }
    return activeLocalBundle?.notebook ?? null;
  }, [isCloudMode, cloudNotebooks, activeNotebookId, activeLocalBundle]);

  const sources = activeNotebook
    ? isCloudMode
      ? cloudSources
      : activeLocalBundle?.sources ?? []
    : [];
  const quizzes = activeNotebook
    ? isCloudMode
      ? cloudQuizzes
      : activeLocalBundle?.quizzes ?? []
    : [];
  const flashcards = activeNotebook
    ? isCloudMode
      ? cloudFlashcards
      : activeLocalBundle?.flashcards ?? []
    : [];
  const mindMap = activeNotebook
    ? isCloudMode
      ? cloudMindMaps[0] ?? null
      : activeLocalBundle?.mindMap ?? null
    : null;
  const podcasts = useMemo(() => {
    if (!activeNotebook) return [];
    const rawList = isCloudMode ? cloudPodcasts : activeLocalBundle?.podcasts ?? [];
    return rawList.map((ep) => {
      const cached = audioCache[ep.id];
      return cached ? { ...ep, ...cached } : ep;
    });
  }, [activeNotebook, isCloudMode, cloudPodcasts, activeLocalBundle, audioCache]);
  const reviews = activeNotebook
    ? isCloudMode
      ? cloudReviews
      : activeLocalBundle?.reviews ?? []
    : [];

  const updateLocalBundle = (
    notebookId: string,
    updater: (bundle: NotebookBundle) => NotebookBundle
  ) => {
    setLocalBundles((prev) =>
      prev.map((b) => (b.notebook.id === notebookId ? updater(b) : b))
    );
  };

  const combinedSourcesText = useMemo(
    () => sources.map((s) => `--- ${s.title} (${s.sourceType}) ---\n${s.content}`).join('\n\n'),
    [sources]
  );

  const [cloudBundleCache, setCloudBundleCache] = useState<
    Record<string, Omit<NotebookBundle, 'notebook'>>
  >({});

  useEffect(() => {
    if (!isCloudMode || !activeNotebookId) return;
    setCloudBundleCache((prev) => ({
      ...prev,
      [activeNotebookId]: {
        sources: cloudSources,
        quizzes: cloudQuizzes,
        flashcards: cloudFlashcards,
        mindMap: cloudMindMaps[0] ?? null,
        podcasts: cloudPodcasts,
        reviews: cloudReviews,
      },
    }));
  }, [
    isCloudMode,
    activeNotebookId,
    cloudSources,
    cloudQuizzes,
    cloudFlashcards,
    cloudMindMaps,
    cloudPodcasts,
    cloudReviews,
  ]);

  const allBundles: NotebookBundle[] = useMemo(() => {
    if (!isCloudMode) {
      return localBundles;
    }
    return notebooks.map((nb) => {
      const cached = cloudBundleCache[nb.id];
      if (activeNotebook && nb.id === activeNotebook.id) {
        return {
          notebook: nb,
          sources,
          quizzes,
          flashcards,
          mindMap,
          podcasts,
          reviews,
        };
      }
      return {
        notebook: nb,
        sources: cached?.sources ?? [],
        quizzes: cached?.quizzes ?? [],
        flashcards: cached?.flashcards ?? [],
        mindMap: cached?.mindMap ?? null,
        podcasts: cached?.podcasts ?? [],
        reviews: cached?.reviews ?? [],
      };
    });
  }, [
    isCloudMode,
    localBundles,
    notebooks,
    cloudBundleCache,
    activeNotebook,
    sources,
    quizzes,
    flashcards,
    mindMap,
    podcasts,
    reviews,
  ]);

  const subjectLevels = useMemo(() => aggregateSubjectLevels(allBundles), [allBundles]);

  const quickFireUserKey = syncUser?.uid ?? 'local';

  useEffect(() => {
    setQuickFireState(loadQuickFireState(quickFireUserKey));
    setIsQuickFireDismissed(false);
  }, [quickFireUserKey]);

  const dueQuickFireItems = useMemo(
    () => collectDueQuickFireCards(allBundles),
    [allBundles]
  );

  const totalFlashcardsCount = useMemo(
    () => allBundles.reduce((sum, b) => sum + b.flashcards.length, 0),
    [allBundles]
  );

  const completedQuickFireToday = hasCompletedQuickFireToday(quickFireState);
  const quickFireStreak = computeDailyStreak(quickFireState.completedDays);
  const shouldAutoShowQuickFire = shouldTriggerDailyQuickFire(
    quickFireState,
    dueQuickFireItems.length
  );
  const showQuickFirePopup =
    !isCreatingTheaKit &&
    (isQuickFireManualOpen || (shouldAutoShowQuickFire && !isQuickFireDismissed));

  // Optional daily browser Notification when permitted by the user
  useEffect(() => {
    if (!quickFireState.browserAlertsEnabled || !shouldAutoShowQuickFire) return;
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;

    const todayKey = getLocalDayKey();
    const sentKey = `caderno_vivo_qf_notified_${quickFireUserKey}`;
    try {
      if (localStorage.getItem(sentKey) === todayKey) return;
      localStorage.setItem(sentKey, todayKey);
      const topCard = dueQuickFireItems[0];
      const notif = new Notification('Caderno Vivo · Quick-Fire Diário', {
        body: topCard
          ? `1 cartão rápido de ${topCard.subject} (${dueQuickFireItems.length} pendente${
              dueQuickFireItems.length === 1 ? '' : 's'
            }) espera por você hoje.`
          : 'Responda 1 flashcard rápido hoje para manter sua repetição espaçada.',
      });
      notif.onclick = () => {
        window.focus();
        setIsQuickFireDismissed(false);
        setIsQuickFireManualOpen(true);
      };
    } catch {
      // ignore Notification API restrictions
    }
  }, [
    quickFireState.browserAlertsEnabled,
    shouldAutoShowQuickFire,
    quickFireUserKey,
    dueQuickFireItems,
  ]);

  const activeSubjectStat = useMemo(() => {
    if (!activeNotebook) return subjectLevels[0];
    return (
      subjectLevels.find(
        (s) => s.subject.toLowerCase() === activeNotebook.subject.trim().toLowerCase()
      ) ?? subjectLevels[0]
    );
  }, [subjectLevels, activeNotebook]);

  // Detect real Level Up transitions across subjects when user earns XP
  const prevLevelsRef = useRef<Map<string, number> | null>(null);
  const [recentLevelUp, setRecentLevelUp] = useState<LevelUpEvent | null>(null);

  useEffect(() => {
    const nextMap = buildSubjectLevelMap(subjectLevels);
    const levelUp = detectSubjectLevelUp(prevLevelsRef.current, subjectLevels);
    if (levelUp) {
      setRecentLevelUp(levelUp);
    }
    prevLevelsRef.current = nextMap;
  }, [subjectLevels]);

  const handleSignInCloud = async () => {
    setAuthError(null);
    try {
      await signInForCloudSync();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Falha ao entrar com Google.');
    }
  };

  const handleSignOutCloud = async () => {
    await signOutCloudSync();
  };

  const handleCreateNotebook = async (title: string, subject: string) => {
    const id = safeId(`nb-${Date.now()}`);
    const newNotebook: StudyNotebook = {
      id,
      title,
      subject,
      summaryMarkdown: '',
      feynmanSummary: '',
      keyTakeaways: [],
      updatedAtIso: new Date().toISOString(),
    };

    if (syncUser) {
      await saveNotebookToCloud(syncUser.uid, newNotebook);
    } else {
      setLocalBundles((prev) => [
        {
          notebook: newNotebook,
          sources: [],
          quizzes: [],
          flashcards: [],
          mindMap: null,
          podcasts: [],
          reviews: [],
        },
        ...prev,
      ]);
    }
    setActiveNotebookId(id);
    setIsCreatingTheaKit(false);
  };

  const handleCreateTheaStudyKit = async (payload: CreateTheaStudyKitPayload) => {
    const sourcesText = buildTheaSourceDocument({
      subject: payload.subject,
      title: payload.title,
      extraInfo: payload.extraInfo,
      files: payload.files,
    });

    const res = await fetch('/api/study/thea-kit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subject: payload.subject,
        title: payload.title,
        extraInfo: payload.extraInfo,
        sourcesText,
        summaryStyle: payload.summaryStyle,
        difficulty: payload.difficulty,
        questionCount: payload.questionCount,
      }),
    });

    const data = (await res.json()) as {
      summaryMarkdown?: string;
      feynmanSummary?: string;
      keyTakeaways?: string[];
      flashcards?: Array<{ front: string; back: string }>;
      quizTitle?: string;
      difficulty?: QuizDifficulty;
      questions?: QuizQuestion[];
      error?: string;
    };

    if (!res.ok || !data.summaryMarkdown || !data.questions || data.questions.length === 0) {
      throw new Error(data.error || 'Erro ao gerar resumo e perguntas estilo Thea.');
    }

    const nowIso = new Date().toISOString();
    const nbId = safeId(`nb-${Date.now()}`);

    const newNotebook: StudyNotebook = {
      id: nbId,
      title: payload.title,
      subject: payload.subject,
      summaryMarkdown: data.summaryMarkdown,
      feynmanSummary: data.feynmanSummary ?? '',
      keyTakeaways: data.keyTakeaways ?? [],
      updatedAtIso: nowIso,
    };

    const newSources: StudySource[] = payload.files.map((file, idx) => ({
      id: safeId(`src-${Date.now()}-${idx}`),
      notebookId: nbId,
      title: file.fileName,
      sourceType: file.sourceType,
      content: file.content,
      wordCount: file.wordCount,
      createdAtIso: nowIso,
    }));

    if (payload.extraInfo.trim()) {
      newSources.push({
        id: safeId(`src-info-${Date.now()}`),
        notebookId: nbId,
        title: `Informações & Foco — ${payload.subject}`,
        sourceType: 'text',
        content: payload.extraInfo.trim(),
        wordCount: countWords(payload.extraInfo),
        createdAtIso: nowIso,
      });
    }

    const newCards: Flashcard[] = (data.flashcards ?? []).map((fc, idx) => ({
      id: safeId(`fc-${Date.now()}-${idx}`),
      notebookId: nbId,
      front: fc.front,
      back: fc.back,
      easeFactor: 2.5,
      intervalDays: 1,
      repetitions: 0,
      nextReviewIso: nowIso,
    }));

    const newQuiz: QuizSet = {
      id: safeId(`quiz-${Date.now()}`),
      notebookId: nbId,
      title: data.quizTitle || `Prática Thea: ${payload.subject}`,
      difficulty: data.difficulty || payload.difficulty,
      questions: data.questions,
      lastScore: -1,
      totalQuestions: data.questions.length,
      createdAtIso: nowIso,
    };

    if (syncUser) {
      await saveNotebookToCloud(syncUser.uid, newNotebook);
      for (const src of newSources) {
        await saveSourceToCloud(syncUser.uid, nbId, src);
      }
      for (const card of newCards) {
        await saveFlashcardToCloud(syncUser.uid, nbId, card);
      }
      await saveQuizToCloud(syncUser.uid, nbId, newQuiz);
    } else {
      setLocalBundles((prev) => [
        {
          notebook: newNotebook,
          sources: newSources,
          quizzes: [newQuiz],
          flashcards: newCards,
          mindMap: null,
          podcasts: [],
          reviews: [],
        },
        ...prev,
      ]);
    }

    setActiveNotebookId(nbId);
    setIsCreatingTheaKit(false);
    setActiveTab('summary');
    window.scrollTo({ top: 0 });
  };

  const handleAddSource = async (payload: {
    title: string;
    sourceType: SourceType;
    content: string;
    wordCount: number;
  }) => {
    if (!activeNotebook) return;
    const src: StudySource = {
      id: safeId(`src-${Date.now()}`),
      notebookId: activeNotebook.id,
      title: payload.title,
      sourceType: payload.sourceType,
      content: payload.content,
      wordCount: payload.wordCount,
      createdAtIso: new Date().toISOString(),
    };

    if (syncUser) {
      await saveSourceToCloud(syncUser.uid, activeNotebook.id, src);
    } else {
      updateLocalBundle(activeNotebook.id, (b) => ({
        ...b,
        sources: [src, ...b.sources],
      }));
    }
  };

  const handleDeleteSource = async (sourceId: string) => {
    if (!activeNotebook) return;
    if (syncUser) {
      await deleteSourceFromCloud(syncUser.uid, activeNotebook.id, sourceId);
    } else {
      updateLocalBundle(activeNotebook.id, (b) => ({
        ...b,
        sources: b.sources.filter((s) => s.id !== sourceId),
      }));
    }
  };

  const handleRegenerateSummary = async () => {
    if (!activeNotebook) return;
    const res = await fetch('/api/study/summarize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: activeNotebook.title,
        subject: activeNotebook.subject,
        sourcesText: combinedSourcesText,
      }),
    });
    const data = (await res.json()) as {
      summaryMarkdown?: string;
      feynmanSummary?: string;
      keyTakeaways?: string[];
      flashcards?: Array<{ front: string; back: string }>;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || 'Erro ao sintetizar resumo.');
    }

    const updatedNotebook: StudyNotebook = {
      ...activeNotebook,
      summaryMarkdown: data.summaryMarkdown ?? '',
      feynmanSummary: data.feynmanSummary ?? '',
      keyTakeaways: data.keyTakeaways ?? [],
      updatedAtIso: new Date().toISOString(),
    };

    const newCards: Flashcard[] = (data.flashcards ?? []).map((fc, i) => ({
      id: safeId(`fc-${Date.now()}-${i}`),
      notebookId: activeNotebook.id,
      front: fc.front,
      back: fc.back,
      easeFactor: 2.5,
      intervalDays: 1,
      repetitions: 0,
      nextReviewIso: new Date().toISOString(),
    }));

    if (syncUser) {
      await saveNotebookToCloud(syncUser.uid, updatedNotebook);
      for (const card of newCards) {
        await saveFlashcardToCloud(syncUser.uid, activeNotebook.id, card);
      }
    } else {
      updateLocalBundle(activeNotebook.id, (b) => ({
        ...b,
        notebook: updatedNotebook,
        flashcards: [...newCards, ...b.flashcards],
      }));
    }
  };

  const handleAdjustSummary = async (
    action: 'expand' | 'condense'
  ): Promise<{ insufficientInfo: boolean; warningMessage?: string }> => {
    if (!activeNotebook) {
      return {
        insufficientInfo: true,
        warningMessage: 'Selecione um caderno primeiro.',
      };
    }

    const res = await fetch('/api/study/adjust-summary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: activeNotebook.title,
        subject: activeNotebook.subject,
        action,
        currentSummaryMarkdown: activeNotebook.summaryMarkdown,
        sourcesText: combinedSourcesText,
      }),
    });

    const data = (await res.json()) as {
      insufficientInfo?: boolean;
      warningMessage?: string;
      summaryMarkdown?: string;
      feynmanSummary?: string;
      keyTakeaways?: string[];
      error?: string;
    };

    if (!res.ok) {
      throw new Error(data.error || 'Erro ao ajustar tamanho do resumo.');
    }

    if (data.insufficientInfo) {
      return {
        insufficientInfo: true,
        warningMessage:
          data.warningMessage ||
          'Não há informações suficientes nos materiais conectados para ampliar este resumo sem inventar conteúdo.',
      };
    }

    const updatedNotebook: StudyNotebook = {
      ...activeNotebook,
      summaryMarkdown: data.summaryMarkdown ?? activeNotebook.summaryMarkdown,
      feynmanSummary: data.feynmanSummary || activeNotebook.feynmanSummary,
      keyTakeaways:
        data.keyTakeaways && data.keyTakeaways.length > 0
          ? data.keyTakeaways
          : activeNotebook.keyTakeaways,
      updatedAtIso: new Date().toISOString(),
    };

    if (syncUser) {
      await saveNotebookToCloud(syncUser.uid, updatedNotebook);
    } else {
      updateLocalBundle(activeNotebook.id, (b) => ({
        ...b,
        notebook: updatedNotebook,
      }));
    }

    return { insufficientInfo: false };
  };

  const handleGenerateQuiz = async (difficulty: QuizDifficulty, questionCount: number) => {
    if (!activeNotebook) return;
    const res = await fetch('/api/study/quiz', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: activeNotebook.title,
        sourcesText: combinedSourcesText,
        difficulty,
        questionCount,
      }),
    });
    const data = (await res.json()) as {
      title?: string;
      difficulty?: QuizDifficulty;
      questions?: QuizSet['questions'];
      error?: string;
    };
    if (!res.ok || !data.questions) {
      throw new Error(data.error || 'Erro ao criar questionário.');
    }

    const quiz: QuizSet = {
      id: safeId(`quiz-${Date.now()}`),
      notebookId: activeNotebook.id,
      title: data.title || `Questionário: ${activeNotebook.title}`,
      difficulty: data.difficulty || difficulty,
      questions: data.questions,
      lastScore: -1,
      totalQuestions: data.questions.length,
      createdAtIso: new Date().toISOString(),
    };

    if (syncUser) {
      await saveQuizToCloud(syncUser.uid, activeNotebook.id, quiz);
    } else {
      updateLocalBundle(activeNotebook.id, (b) => ({
        ...b,
        quizzes: [quiz, ...b.quizzes],
      }));
    }
  };

  const handleRecordQuizScore = async (quizId: string, score: number) => {
    if (!activeNotebook) return;
    const target = quizzes.find((q) => q.id === quizId);
    if (!target) return;
    const updated = { ...target, lastScore: score };
    if (syncUser) {
      await saveQuizToCloud(syncUser.uid, activeNotebook.id, updated);
    } else {
      updateLocalBundle(activeNotebook.id, (b) => ({
        ...b,
        quizzes: b.quizzes.map((q) => (q.id === quizId ? updated : q)),
      }));
    }
  };

  const handleRewriteWrongQuestions = async (
    sourceQuiz: QuizSet,
    wrongQuestions: QuizQuestion[]
  ): Promise<QuizSet | null> => {
    if (!activeNotebook || wrongQuestions.length === 0) return null;

    const res = await fetch('/api/study/rewrite-questions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: activeNotebook.title,
        sourcesText: combinedSourcesText,
        wrongQuestions,
      }),
    });
    const data = (await res.json()) as {
      questions?: QuizQuestion[];
      unavailable?: boolean;
      error?: string;
    };
    if (res.ok && data.unavailable) {
      return null;
    }
    if (!res.ok || !data.questions || data.questions.length === 0) {
      throw new Error(data.error || 'Erro ao reescrever questões erradas.');
    }

    const baseTitle = `Reforço Anti-Decoreba: ${sourceQuiz.title}`.slice(0, 155);
    const rewrittenQuiz: QuizSet = {
      id: safeId(`quiz-reforco-${Date.now()}`),
      notebookId: activeNotebook.id,
      title: baseTitle,
      difficulty: sourceQuiz.difficulty,
      questions: data.questions,
      lastScore: -1,
      totalQuestions: data.questions.length,
      createdAtIso: new Date().toISOString(),
    };

    if (syncUser) {
      await saveQuizToCloud(syncUser.uid, activeNotebook.id, rewrittenQuiz);
    } else {
      updateLocalBundle(activeNotebook.id, (b) => ({
        ...b,
        quizzes: [rewrittenQuiz, ...b.quizzes],
      }));
    }
    return rewrittenQuiz;
  };

  const handleUpdateFlashcardForNotebook = async (notebookId: string, updatedCard: Flashcard) => {
    if (syncUser) {
      await saveFlashcardToCloud(syncUser.uid, notebookId, updatedCard);
      setCloudBundleCache((prev) => {
        const existing = prev[notebookId];
        if (!existing) return prev;
        return {
          ...prev,
          [notebookId]: {
            ...existing,
            flashcards: existing.flashcards.map((c) =>
              c.id === updatedCard.id ? updatedCard : c
            ),
          },
        };
      });
    } else {
      updateLocalBundle(notebookId, (b) => ({
        ...b,
        flashcards: b.flashcards.map((c) => (c.id === updatedCard.id ? updatedCard : c)),
      }));
    }
  };

  const handleUpdateFlashcard = async (updatedCard: Flashcard) => {
    if (!activeNotebook) return;
    await handleUpdateFlashcardForNotebook(activeNotebook.id, updatedCard);
  };

  const handleAnswerQuickFireCard = async (item: QuickFireCardItem, rating: Sm2Rating) => {
    const nextSm2 = calculateNextSm2Review(item.card, rating);
    const updatedCard: Flashcard = {
      ...item.card,
      easeFactor: nextSm2.easeFactor,
      intervalDays: nextSm2.intervalDays,
      repetitions: nextSm2.repetitions,
      nextReviewIso: nextSm2.nextReviewIso,
    };
    await handleUpdateFlashcardForNotebook(item.notebookId, updatedCard);

    setQuickFireState((prev) => {
      const next = recordQuickFireCompletion(prev, {
        cardFront: item.card.front,
        intervalDays: nextSm2.intervalDays,
        subject: item.subject,
      });
      saveQuickFireState(next, quickFireUserKey);
      return next;
    });
    setIsQuickFireManualOpen(true);
    setIsQuickFireDismissed(false);
  };

  const handleSnoozeQuickFireToday = () => {
    setQuickFireState((prev) => {
      const next = snoozeQuickFireForToday(prev);
      saveQuickFireState(next, quickFireUserKey);
      return next;
    });
    setIsQuickFireManualOpen(false);
    setIsQuickFireDismissed(true);
  };

  const handleToggleQuickFireBrowserAlerts = async () => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (!quickFireState.browserAlertsEnabled && Notification.permission === 'default') {
        try {
          await Notification.requestPermission();
        } catch {
          // ignore permission errors in restricted contexts
        }
      }
    }
    setQuickFireState((prev) => {
      const next: QuickFireDailyState = {
        ...prev,
        browserAlertsEnabled: !prev.browserAlertsEnabled,
      };
      saveQuickFireState(next, quickFireUserKey);
      return next;
    });
  };

  const handleCreateFlashcard = async (front: string, back: string) => {
    if (!activeNotebook) return;
    const card: Flashcard = {
      id: safeId(`fc-${Date.now()}`),
      notebookId: activeNotebook.id,
      front,
      back,
      easeFactor: 2.5,
      intervalDays: 1,
      repetitions: 0,
      nextReviewIso: new Date().toISOString(),
    };
    if (syncUser) {
      await saveFlashcardToCloud(syncUser.uid, activeNotebook.id, card);
    } else {
      updateLocalBundle(activeNotebook.id, (b) => ({
        ...b,
        flashcards: [card, ...b.flashcards],
      }));
    }
  };

  const handleGenerateMindMap = async () => {
    if (!activeNotebook) return;
    const res = await fetch('/api/study/mindmap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: activeNotebook.title,
        sourcesText: combinedSourcesText,
      }),
    });
    const data = (await res.json()) as {
      rootTitle?: string;
      nodes?: MindMap['nodes'];
      error?: string;
    };
    if (!res.ok || !data.nodes) {
      throw new Error(data.error || 'Erro ao gerar mapa mental.');
    }

    const map: MindMap = {
      id: mindMap?.id ?? safeId(`mm-${activeNotebook.id}`),
      notebookId: activeNotebook.id,
      rootTitle: data.rootTitle || activeNotebook.title,
      nodes: data.nodes,
      updatedAtIso: new Date().toISOString(),
    };

    if (syncUser) {
      await saveMindMapToCloud(syncUser.uid, activeNotebook.id, map);
    } else {
      updateLocalBundle(activeNotebook.id, (b) => ({
        ...b,
        mindMap: map,
      }));
    }
  };

  const handleSaveMindMap = async (updatedMap: MindMap) => {
    if (!activeNotebook) return;
    if (syncUser) {
      await saveMindMapToCloud(syncUser.uid, activeNotebook.id, updatedMap);
    } else {
      updateLocalBundle(activeNotebook.id, (b) => ({
        ...b,
        mindMap: updatedMap,
      }));
    }
  };

  const handleGeneratePodcast = async (
    focusPrompt: string,
    format: PodcastFormat = 'deep_dive',
    voicePreset: PodcastVoicePresetId = 'studio'
  ) => {
    if (!activeNotebook) return;
    const res = await fetch('/api/study/podcast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: activeNotebook.title,
        sourcesText: combinedSourcesText,
        focusPrompt,
        format,
        voicePreset,
      }),
    });
    const data = (await res.json()) as {
      title?: string;
      format?: PodcastFormat;
      voicePreset?: PodcastVoicePresetId;
      scriptLines?: PodcastEpisode['scriptLines'];
      audioBase64?: string;
      audioMimeType?: 'audio/mpeg';
      durationSeconds?: number;
      error?: string;
    };
    if (!res.ok || !data.scriptLines || !data.audioBase64) {
      throw new Error(data.error || 'Erro ao gerar podcast MP3.');
    }

    const epId = safeId(`pod-${Date.now()}`);
    const resolvedDuration = data.durationSeconds ?? 60;
    const episode: PodcastEpisode = {
      id: epId,
      notebookId: activeNotebook.id,
      title: data.title || `Podcast: ${activeNotebook.title}`,
      format: data.format ?? format,
      voicePreset: data.voicePreset ?? voicePreset,
      durationSeconds: resolvedDuration,
      scriptLines: data.scriptLines,
      audioBase64: data.audioBase64,
      audioMimeType: 'audio/mpeg',
      createdAtIso: new Date().toISOString(),
    };

    setAudioCache((prev) => ({
      ...prev,
      [epId]: {
        audioBase64: data.audioBase64!,
        audioMimeType: 'audio/mpeg',
        durationSeconds: resolvedDuration,
      },
    }));

    void savePodcastAudioLocally({
      episodeId: epId,
      audioBase64: data.audioBase64,
      audioMimeType: 'audio/mpeg',
      durationSeconds: resolvedDuration,
      updatedAtIso: new Date().toISOString(),
    });

    if (syncUser) {
      await savePodcastToCloud(syncUser.uid, activeNotebook.id, episode);
    } else {
      updateLocalBundle(activeNotebook.id, (b) => ({
        ...b,
        podcasts: [episode, ...b.podcasts],
      }));
    }
  };

  const handleSynthesizeAudioForEpisode = async (
    episodeId: string,
    voicePreset: PodcastVoicePresetId = 'studio'
  ) => {
    const target = podcasts.find((p) => p.id === episodeId);
    if (!target) return;

    const res = await fetch('/api/study/podcast-audio', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scriptLines: target.scriptLines,
        voicePreset,
      }),
    });
    const data = (await res.json()) as {
      audioBase64?: string;
      durationSeconds?: number;
      error?: string;
    };
    if (!res.ok || !data.audioBase64) {
      throw new Error(data.error || 'Erro ao sintetizar MP3.');
    }

    const resolvedDuration = data.durationSeconds ?? target.durationSeconds;
    setAudioCache((prev) => ({
      ...prev,
      [episodeId]: {
        audioBase64: data.audioBase64!,
        audioMimeType: 'audio/mpeg',
        durationSeconds: resolvedDuration,
      },
    }));

    void savePodcastAudioLocally({
      episodeId,
      audioBase64: data.audioBase64,
      audioMimeType: 'audio/mpeg',
      durationSeconds: resolvedDuration,
      updatedAtIso: new Date().toISOString(),
    });
  };

  const handleDeletePodcast = async (episodeId: string) => {
    if (!activeNotebook) return;
    setAudioCache((prev) => {
      const next = { ...prev };
      delete next[episodeId];
      return next;
    });
    void deletePodcastAudioLocally(episodeId);

    if (syncUser) {
      await deletePodcastFromCloud(syncUser.uid, activeNotebook.id, episodeId);
    } else {
      updateLocalBundle(activeNotebook.id, (b) => ({
        ...b,
        podcasts: b.podcasts.filter((p) => p.id !== episodeId),
      }));
    }
  };

  const handleConnectCalendar = async () => {
    await connectGoogleCalendar();
    setIsCalendarConnected(true);
    const events = await fetchUpcomingCalendarEvents(14);
    setCalendarEvents(events);
  };

  const handleDisconnectCalendar = async () => {
    await disconnectGoogleCalendar();
    setIsCalendarConnected(false);
    setCalendarEvents([]);
  };

  const handleRefreshCalendar = async () => {
    const events = await fetchUpcomingCalendarEvents(14);
    setCalendarEvents(events);
  };

  const handleConfirmScheduleSlot = async (slot: ReviewSlotSuggestion) => {
    if (!activeNotebook) return;
    const created = await createGoogleCalendarStudyEvent({
      summary: slot.title,
      description: `${slot.reason} — Agendado pelo Caderno Vivo (Estudo Espaçado).`,
      startIso: slot.startIso,
      endIso: slot.endIso,
    });

    const review: ReviewSession = {
      id: safeId(`rev-${Date.now()}`),
      notebookId: activeNotebook.id,
      title: slot.title,
      startIso: slot.startIso,
      endIso: slot.endIso,
      calendarEventId: created.id,
      status: 'synced',
    };

    if (syncUser) {
      await saveReviewToCloud(syncUser.uid, activeNotebook.id, review);
    } else {
      updateLocalBundle(activeNotebook.id, (b) => ({
        ...b,
        reviews: [review, ...b.reviews],
      }));
    }

    const updatedEvents = await fetchUpcomingCalendarEvents(14);
    setCalendarEvents(updatedEvents);
  };

  const handleRegisterLocalReview = async (slot: ReviewSlotSuggestion) => {
    if (!activeNotebook) return;
    const review: ReviewSession = {
      id: safeId(`rev-${Date.now()}`),
      notebookId: activeNotebook.id,
      title: slot.title,
      startIso: slot.startIso,
      endIso: slot.endIso,
      status: 'completed',
    };

    if (syncUser) {
      await saveReviewToCloud(syncUser.uid, activeNotebook.id, review);
    } else {
      updateLocalBundle(activeNotebook.id, (b) => ({
        ...b,
        reviews: [review, ...b.reviews],
      }));
    }
  };

  const handleCompleteReview = async (reviewId: string) => {
    if (!activeNotebook) return;
    const target = reviews.find((r) => r.id === reviewId);
    if (!target) return;
    const updated: ReviewSession = { ...target, status: 'completed' };
    if (syncUser) {
      await saveReviewToCloud(syncUser.uid, activeNotebook.id, updated);
    } else {
      updateLocalBundle(activeNotebook.id, (b) => ({
        ...b,
        reviews: b.reviews.map((r) => (r.id === reviewId ? updated : r)),
      }));
    }
  };

  const handlePlayMusicTrack = (track: MusicTrack, queue: MusicTrack[]) => {
    const nextQueue = queue.length > 0 ? queue : [track];
    const idx = nextQueue.findIndex((t) => t.id === track.id);
    setMusicQueue(nextQueue);
    setCurrentTrackIndex(idx >= 0 ? idx : 0);
    setMusicCurrentTime(0);
    setMusicDuration(track.durationSeconds || 30);
    setIsMusicPlaying(true);
  };

  const handleToggleMusicPlayPause = () => {
    if (!currentTrack) return;
    setIsMusicPlaying((prev) => !prev);
  };

  const handleNextMusicTrack = () => {
    if (currentTrackIndex + 1 < musicQueue.length) {
      const nextIdx = currentTrackIndex + 1;
      setCurrentTrackIndex(nextIdx);
      setMusicCurrentTime(0);
      setIsMusicPlaying(true);
    }
  };

  const handlePrevMusicTrack = () => {
    if (currentTrackIndex > 0) {
      const prevIdx = currentTrackIndex - 1;
      setCurrentTrackIndex(prevIdx);
      setMusicCurrentTime(0);
      setIsMusicPlaying(true);
    }
  };

  const handleSeekMusic = (time: number) => {
    setMusicCurrentTime(time);
    if (musicAudioRef.current) {
      musicAudioRef.current.currentTime = time;
    }
  };

  const handleCloseMusicPopup = (stopAudio: boolean) => {
    setIsMusicPopupOpen(false);
    if (stopAudio) {
      setIsMusicPlaying(false);
      if (musicAudioRef.current) {
        musicAudioRef.current.pause();
      }
    }
  };

  const topNavItems: Array<{
    id: TheaWorkspaceTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    requiresNotebook?: boolean;
  }> = [
    { id: 'home', label: 'Início', icon: Home },
    { id: 'materials', label: 'Materiais', icon: FileText, requiresNotebook: true },
    { id: 'smart', label: 'Estudo Guiado', icon: Compass, requiresNotebook: true },
    { id: 'summary', label: 'Guia de Estudo', icon: BookOpen, requiresNotebook: true },
    { id: 'quiz', label: 'Teste', icon: ListChecks, requiresNotebook: true },
  ];

  const handleSelectWorkspaceTab = (tab: TheaWorkspaceTab) => {
    setActiveTab(tab);
    setIsCreatingTheaKit(false);
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="min-h-screen text-slate-900 flex flex-col">
      {/* Persistent background audio element across all workspace tabs */}
      <audio
        ref={musicAudioRef}
        src={currentTrack?.streamUrl}
        onPlay={() => setIsMusicPlaying(true)}
        onPause={() => setIsMusicPlaying(false)}
        onTimeUpdate={(e) => setMusicCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setMusicDuration(e.currentTarget.duration)}
        onEnded={() => {
          if (currentTrackIndex + 1 < musicQueue.length) {
            handleNextMusicTrack();
          } else {
            setIsMusicPlaying(false);
          }
        }}
      />

      {/* Strictly conforms to 3-Zone Top Bar Contract with colorful bookmark accent strip */}
      <header className="sticky top-0 z-30 bg-[#fffdf9]/95 backdrop-blur-md border-b border-stone-200/90 shadow-[0_6px_22px_-12px_rgba(28,25,23,0.12)]">
        <div
          className="h-[3px] w-full bg-gradient-to-r from-orange-500 via-amber-400 via-emerald-500 to-blue-600"
          aria-hidden="true"
        />
        <div className="px-4 sm:px-6 h-[61px] flex items-center justify-between gap-4 md:gap-8">
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              aria-label="Abrir menu lateral"
              className="lg:hidden p-1.5 text-slate-700 hover:text-slate-900 rounded-lg"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
            <a
              href="#inicio"
              onClick={(e) => {
                e.preventDefault();
                handleSelectWorkspaceTab('home');
              }}
              className="inline-flex items-center gap-2 font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
            >
              <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-orange-500 to-amber-500 text-white flex items-center justify-center shadow-[0_2px_0_#9a3412]">
                <BookMarked className="w-4 h-4" aria-hidden="true" />
              </span>
              Caderno Vivo
            </a>
          </div>

          <nav
            aria-label="Navegação principal"
            className="hidden md:flex items-center gap-5 h-full"
          >
            {topNavItems.map((item) => {
              const active = !isCreatingTheaKit && activeTab === item.id;
              const disabled = Boolean(item.requiresNotebook && !activeNotebook);
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => handleSelectWorkspaceTab(item.id)}
                  className={`h-full inline-flex items-center text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-orange-600 text-orange-700'
                      : disabled
                      ? 'border-transparent text-slate-400 cursor-not-allowed'
                      : 'border-transparent text-slate-700 hover:text-slate-950'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

        <div className="flex items-center shrink-0">
          {syncUser ? (
            <button
              type="button"
              onClick={handleSignOutCloud}
              className="btn-3d-secondary px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
            >
              {syncUser.displayName?.split(' ')[0] || 'Sincronizado'} · Sair
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSignInCloud}
              className="gsi-material-button"
            >
              <div className="gsi-material-button-state" />
              <div className="gsi-material-button-content-wrapper">
                <div className="gsi-material-button-icon">
                  <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" style={{ display: 'block' }}>
                    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                  </svg>
                </div>
                <span className="gsi-material-button-contents hidden sm:inline">Sincronizar com Google</span>
                <span className="gsi-material-button-contents sm:hidden">Entrar</span>
              </div>
            </button>
          )}
        </div>
        </div>
      </header>

      <div className="flex flex-1 min-w-0">
        <TheaLeftRail
          activeTab={activeTab}
          activeNotebook={activeNotebook}
          isCreatingKit={isCreatingTheaKit}
          isOpenMobile={isMobileSidebarOpen}
          onCloseMobile={() => setIsMobileSidebarOpen(false)}
          onSelectTab={handleSelectWorkspaceTab}
          onOpenCreator={() => setIsCreatingTheaKit(true)}
          quickFireDueCount={dueQuickFireItems.length}
          quickFireDoneToday={completedQuickFireToday}
          onOpenQuickFire={() => {
            setIsCreatingTheaKit(false);
            setIsQuickFireDismissed(false);
            setIsQuickFireManualOpen(true);
          }}
        />

        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto w-full space-y-5">
          {authError && (
            <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl">
              {authError}
            </div>
          )}

          {isCreatingTheaKit ? (
            <TheaStudyKitCreator
              hasExistingNotebooks={Boolean(activeNotebook)}
              onCancel={() => setIsCreatingTheaKit(false)}
              onCreateKit={handleCreateTheaStudyKit}
            />
          ) : activeTab === 'music' ? (
            <MusicStudioView
              currentTrack={currentTrack}
              isPlaying={isMusicPlaying}
              isPopupOpen={isMusicPopupOpen}
              volume={musicVolume}
              onPlayTrack={handlePlayMusicTrack}
              onTogglePlayPause={handleToggleMusicPlayPause}
              onVolumeChange={setMusicVolume}
              onOpenPopup={() => setIsMusicPopupOpen(true)}
            />
          ) : activeTab === 'home' || !activeNotebook ? (
            <TheaHomeDashboard
              bundles={allBundles}
              subjectLevels={subjectLevels}
              onOpenCreator={() => setIsCreatingTheaKit(true)}
              onSelectKit={(nbId) => {
                setActiveNotebookId(nbId);
                setActiveTab('materials');
              }}
            />
          ) : (
            <>
              {activeTab === 'materials' && (
                <TheaMaterialsView
                  notebook={activeNotebook}
                  sources={sources}
                  onStartStudying={() => setActiveTab('smart')}
                  onAddSource={handleAddSource}
                  onDeleteSource={handleDeleteSource}
                />
              )}

              {activeTab === 'summary' && (
                <SummaryAndNotionView
                  notebook={activeNotebook}
                  sources={sources}
                  allBundles={allBundles}
                  subjectLevels={subjectLevels}
                  quizCount={quizzes.reduce((sum, q) => sum + q.questions.length, 0)}
                  recentLevelUp={recentLevelUp}
                  onDismissLevelUp={() => setRecentLevelUp(null)}
                  onSelectSubjectNotebook={(nbId) => setActiveNotebookId(nbId)}
                  onGoToQuizTab={() => setActiveTab('smart')}
                  onGoToPodcastTab={() => setActiveTab('podcast')}
                  onGoToCalendarTab={() => setActiveTab('calendar')}
                  onGoToMaterialsTab={() => setActiveTab('materials')}
                  onOpenTheaCreator={() => setIsCreatingTheaKit(true)}
                  onRegenerateSummary={handleRegenerateSummary}
                  onAdjustSummary={handleAdjustSummary}
                />
              )}

              {(activeTab === 'smart' || activeTab === 'quiz' || activeTab === 'flashcards') && (
                <QuizAndActiveRecallView
                  notebookId={activeNotebook.id}
                  mode={activeTab}
                  hasSources={sources.length > 0}
                  sources={sources}
                  quizzes={quizzes}
                  flashcards={flashcards}
                  activeSubjectStat={activeSubjectStat}
                  recentLevelUp={recentLevelUp}
                  onDismissLevelUp={() => setRecentLevelUp(null)}
                  onGenerateQuiz={handleGenerateQuiz}
                  onRecordQuizScore={handleRecordQuizScore}
                  onRewriteWrongQuestions={handleRewriteWrongQuestions}
                  onUpdateFlashcard={handleUpdateFlashcard}
                  onCreateFlashcard={handleCreateFlashcard}
                  quickFireDueCount={dueQuickFireItems.length}
                  quickFireDoneToday={completedQuickFireToday}
                  quickFireStreak={quickFireStreak}
                  onOpenQuickFire={() => {
                    setIsQuickFireDismissed(false);
                    setIsQuickFireManualOpen(true);
                  }}
                />
              )}

              {activeTab === 'mindmap' && (
                <MindMapView
                  notebookId={activeNotebook.id}
                  notebookTitle={activeNotebook.title}
                  hasSources={sources.length > 0}
                  mindMap={mindMap}
                  onGenerateMindMap={handleGenerateMindMap}
                  onSaveMindMap={handleSaveMindMap}
                />
              )}

              {activeTab === 'podcast' && (
                <PodcastStudioView
                  hasSources={sources.length > 0}
                  sources={sources}
                  episodes={podcasts}
                  onGeneratePodcast={handleGeneratePodcast}
                  onSynthesizeAudioForEpisode={handleSynthesizeAudioForEpisode}
                  onDeleteEpisode={handleDeletePodcast}
                  onSaveMicrophoneSource={handleAddSource}
                />
              )}

              {activeTab === 'calendar' && (
                <CalendarScheduleView
                  notebookId={activeNotebook.id}
                  notebookTitle={activeNotebook.title}
                  subject={activeNotebook.subject}
                  sources={sources}
                  summaryMarkdown={activeNotebook.summaryMarkdown}
                  reviews={reviews}
                  isCalendarConnected={isCalendarConnected}
                  calendarEvents={calendarEvents}
                  onConnectCalendar={handleConnectCalendar}
                  onDisconnectCalendar={handleDisconnectCalendar}
                  onRefreshEvents={handleRefreshCalendar}
                  onConfirmScheduleSlot={handleConfirmScheduleSlot}
                  onRegisterLocalReview={handleRegisterLocalReview}
                  onCompleteReview={handleCompleteReview}
                />
              )}
            </>
          )}
        </main>
      </div>

      {showQuickFirePopup && (
        <QuickFireFlashcardPopup
          dueItems={dueQuickFireItems}
          totalFlashcardsCount={totalFlashcardsCount}
          completedToday={completedQuickFireToday}
          streakDays={quickFireStreak}
          lastRatedSummary={quickFireState.lastRatedSummary}
          browserAlertsEnabled={quickFireState.browserAlertsEnabled}
          onToggleBrowserAlerts={handleToggleQuickFireBrowserAlerts}
          onAnswerCard={handleAnswerQuickFireCard}
          onSnoozeToday={handleSnoozeQuickFireToday}
          onDismiss={() => {
            setIsQuickFireManualOpen(false);
            setIsQuickFireDismissed(true);
          }}
          onGoToFlashcards={(nbId) => {
            setActiveNotebookId(nbId);
            handleSelectWorkspaceTab('flashcards');
          }}
        />
      )}

      {isMusicPopupOpen && currentTrack && (
        <FloatingMusicPopup
          track={currentTrack}
          isPlaying={isMusicPlaying}
          currentTime={musicCurrentTime}
          duration={musicDuration}
          volume={musicVolume}
          hasNext={currentTrackIndex + 1 < musicQueue.length}
          hasPrev={currentTrackIndex > 0}
          onTogglePlayPause={handleToggleMusicPlayPause}
          onNext={handleNextMusicTrack}
          onPrev={handlePrevMusicTrack}
          onSeek={handleSeekMusic}
          onVolumeChange={setMusicVolume}
          onOpenMusicTab={() => handleSelectWorkspaceTab('music')}
          onClosePopup={handleCloseMusicPopup}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <CadernoVivoWorkspace />
    </ErrorBoundary>
  );
}
