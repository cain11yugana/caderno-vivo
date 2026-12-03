import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookMarked,
  BookOpen,
  FileText,
  Home,
  ListChecks,
  Menu,
  RefreshCw,
  ScanSearch,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SummaryAndNotionView } from './components/SummaryAndNotionView';
import { QuizAndActiveRecallView } from './components/QuizAndActiveRecallView';
import { NotionBlockEditorView } from './components/NotionBlockEditorView';
import { NotebookOrganizationView } from './components/NotebookOrganizationView';
import { PodcastStudioView } from './components/PodcastStudioView';
import { CalendarScheduleView } from './components/CalendarScheduleView';
import { MusicStudioView } from './components/MusicStudioView';
import { FloatingMusicPopup } from './components/FloatingMusicPopup';
import { TheaStudyKitCreator, type CreateTheaStudyKitPayload } from './components/TheaStudyKitCreator';
import { TheaLeftRail, type TheaWorkspaceTab } from './components/TheaLeftRail';
import { TheaHomeDashboard } from './components/TheaHomeDashboard';
import { TheaMaterialsView } from './components/TheaMaterialsView';
import { QuickFireFlashcardPopup } from './components/QuickFireFlashcardPopup';
import { ShareContentModal } from './components/ShareContentModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ImageRepassoView } from './components/ImageRepassoView';
import type { LevelUpEvent } from './components/SubjectLevelCard';
import {
  connectGoogleCalendar,
  consumePendingCalendarRedirect,
  consumePendingCloudRedirect,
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
import { countWords, safeReadApiJson } from './utils/fileParser';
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
import {
  deleteSourceImageLocally,
  loadAllSourceImagesLocally,
  saveSourceImageLocally,
} from './utils/sourceImageStorage';
import {
  clearCloudSnapshotFromIndexedDb,
  loadCloudSnapshotFromIndexedDb,
  loadFullBundlesFromIndexedDb,
  saveCloudSnapshotToIndexedDb,
  saveFullBundlesToIndexedDb,
} from './utils/unlimitedStore';
import { buildCachedCloudSnapshot } from './utils/pwaState';
import type { SharedKitPayload } from './utils/shareContent';
import { calculateNextSm2Review, type ReviewSlotSuggestion, type Sm2Rating } from './utils/spacedRepetition';
import { buildTheaSourceDocument } from './utils/theaStudyKit';
import { buildBoundedSourcesTextForRoute } from './utils/pdfTextHelpers';
import {
  detectMobileAuthEnvironment,
  formatMobileAuthError,
  type MobileAuthFeedback,
} from './utils/mobileAuth';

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
  const [authFeedback, setAuthFeedback] = useState<MobileAuthFeedback | null>(null);
  const [isSigningInCloud, setIsSigningInCloud] = useState(false);
  const [copiedAuthUrl, setCopiedAuthUrl] = useState(false);
  const [globalUpdateMessage, setGlobalUpdateMessage] = useState<string | null>(null);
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
  // Local image & snapshot previews (persisted in IndexedDB to keep Firestore docs clean)
  const [sourceImageCache, setSourceImageCache] = useState<Record<string, string>>({});
  const [sharingNotebookId, setSharingNotebookId] = useState<string | null>(null);
  const [incomingShare, setIncomingShare] = useState<SharedKitPayload | null>(null);
  const [shareLoadError, setShareLoadError] = useState<string | null>(null);
  const idbHydratedRef = useRef(false);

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
    let active = true;
    void loadFullBundlesFromIndexedDb().then((stored) => {
      if (!active) return;
      idbHydratedRef.current = true;
      if (stored && stored.length > 0) {
        setLocalBundles(stored);
        setActiveNotebookId((prev) => prev ?? stored[0].notebook.id);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (idbHydratedRef.current) {
      void saveFullBundlesToIndexedDb(localBundles);
    }
    try {
      const compact = localBundles.map((b) => ({
        ...b,
        podcasts: (b.podcasts ?? []).map((p) => ({ ...p, audioBase64: undefined })),
      }));
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // ignore localStorage ~5MB quota limits; IndexedDB holds unlimited bundles
    }
  }, [localBundles]);

  useEffect(() => {
    let active = true;
    void loadAllPodcastAudioLocally().then((cachedMap) => {
      if (!active || Object.keys(cachedMap).length === 0) return;
      setAudioCache((prev) => ({ ...cachedMap, ...prev }));
    });
    void loadAllSourceImagesLocally().then((imgMap) => {
      if (!active || Object.keys(imgMap).length === 0) return;
      setSourceImageCache((prev) => ({ ...imgMap, ...prev }));
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const shareId = params.get('share')?.trim();
    if (!shareId) return;

    let active = true;
    void fetch(`/api/share/${encodeURIComponent(shareId)}`)
      .then(async (res) => {
        const data = (await res.json()) as SharedKitPayload & { error?: string };
        if (!res.ok || !data.notebook) {
          throw new Error(data.error || 'Link compartilhado não encontrado.');
        }
        if (active) {
          setIncomingShare(data);
        }
      })
      .catch((err) => {
        if (active) {
          setShareLoadError(
            err instanceof Error ? err.message : 'Erro ao abrir kit compartilhado.'
          );
        }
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
          setAuthFeedback(formatMobileAuthError(err, detectMobileAuthEnvironment()));
        }
      } else {
        setCloudNotebooks([]);
      }
    });

    void consumePendingCloudRedirect().catch((err) => {
      setAuthFeedback(formatMobileAuthError(err, detectMobileAuthEnvironment()));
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

    void consumePendingCalendarRedirect().then(async (res) => {
      if (res) {
        setIsCalendarConnected(true);
        try {
          const events = await fetchUpcomingCalendarEvents(14);
          setCalendarEvents(events);
        } catch {
          // handled on explicit refresh
        }
      }
    });

    return unsub;
  }, []);

  useEffect(() => {
    if (!syncUser) return;
    let active = true;

    // Hydrate cached cloud notebooks immediately from IndexedDB so loaded notebooks work offline
    void loadCloudSnapshotFromIndexedDb(syncUser.uid).then((snapshot) => {
      if (!active || !snapshot || snapshot.notebooks.length === 0) return;
      setCloudNotebooks((prev) => (prev.length > 0 ? prev : snapshot.notebooks));
      setCloudBundleCache((prev) => ({ ...snapshot.bundlesByNotebookId, ...prev }));
      if (!activeNotebookId) {
        setActiveNotebookId(snapshot.activeNotebookId ?? snapshot.notebooks[0].id);
      }
      if (!navigator.onLine) {
        setGlobalUpdateMessage(null);
      }
    });

    if (typeof navigator === 'undefined' || navigator.onLine) {
      setGlobalUpdateMessage('Atualizando e carregando seus cadernos sincronizados...');
    }
    const unsub = subscribeUserNotebooks(syncUser.uid, (items) => {
      if (items.length > 0 || navigator.onLine) {
        setCloudNotebooks(items);
      }
      setGlobalUpdateMessage(null);
      if (items.length > 0 && !items.some((n) => n.id === activeNotebookId)) {
        setActiveNotebookId(items[0].id);
      }
    });
    return () => {
      active = false;
      setGlobalUpdateMessage(null);
      unsub();
    };
  }, [syncUser?.uid]);

  useEffect(() => {
    if (!syncUser || !activeNotebookId) return;
    const cached = cloudBundleCache[activeNotebookId];
    setCloudSources(cached?.sources ?? []);
    setCloudQuizzes(cached?.quizzes ?? []);
    setCloudFlashcards(cached?.flashcards ?? []);
    setCloudMindMaps(cached?.mindMap ? [cached.mindMap] : []);
    setCloudPodcasts(cached?.podcasts ?? []);
    setCloudReviews(cached?.reviews ?? []);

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

  const [cloudBundleCache, setCloudBundleCache] = useState<
    Record<string, Omit<NotebookBundle, 'notebook'>>
  >({});

  const activeCachedCloud = activeNotebook ? cloudBundleCache[activeNotebook.id] : undefined;

  const sources = activeNotebook
    ? isCloudMode
      ? cloudSources.length > 0
        ? cloudSources
        : activeCachedCloud?.sources ?? []
      : activeLocalBundle?.sources ?? []
    : [];
  const quizzes = activeNotebook
    ? isCloudMode
      ? cloudQuizzes.length > 0
        ? cloudQuizzes
        : activeCachedCloud?.quizzes ?? []
      : activeLocalBundle?.quizzes ?? []
    : [];
  const flashcards = activeNotebook
    ? isCloudMode
      ? cloudFlashcards.length > 0
        ? cloudFlashcards
        : activeCachedCloud?.flashcards ?? []
      : activeLocalBundle?.flashcards ?? []
    : [];
  const mindMap = activeNotebook
    ? isCloudMode
      ? cloudMindMaps[0] ?? activeCachedCloud?.mindMap ?? null
      : activeLocalBundle?.mindMap ?? null
    : null;
  const podcasts = useMemo(() => {
    if (!activeNotebook) return [];
    const rawList = isCloudMode
      ? cloudPodcasts.length > 0
        ? cloudPodcasts
        : activeCachedCloud?.podcasts ?? []
      : activeLocalBundle?.podcasts ?? [];
    return rawList.map((ep) => {
      const cached = audioCache[ep.id];
      return cached ? { ...ep, ...cached } : ep;
    });
  }, [activeNotebook, isCloudMode, cloudPodcasts, activeCachedCloud, activeLocalBundle, audioCache]);
  const reviews = activeNotebook
    ? isCloudMode
      ? cloudReviews.length > 0
        ? cloudReviews
        : activeCachedCloud?.reviews ?? []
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

  useEffect(() => {
    if (!syncUser || cloudNotebooks.length === 0) return;
    const snapshot = buildCachedCloudSnapshot({
      uid: syncUser.uid,
      notebooks: cloudNotebooks,
      bundleMap: cloudBundleCache,
      activeNotebookId,
    });
    void saveCloudSnapshotToIndexedDb(snapshot);
  }, [syncUser?.uid, cloudNotebooks, cloudBundleCache, activeNotebookId]);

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
    (isQuickFireManualOpen ||
      (activeTab !== 'image_repasso' &&
        activeTab !== 'quiz' &&
        activeTab !== 'smart' &&
        activeTab !== 'flashcards' &&
        shouldAutoShowQuickFire &&
        !isQuickFireDismissed));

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

  const handleSignInCloud = async (options?: { preferRedirect?: boolean }) => {
    if (isSigningInCloud) return;
    setAuthFeedback(null);
    setCopiedAuthUrl(false);
    setIsSigningInCloud(true);
    try {
      await signInForCloudSync(options);
    } catch (err) {
      setAuthFeedback(formatMobileAuthError(err, detectMobileAuthEnvironment()));
    } finally {
      setIsSigningInCloud(false);
    }
  };

  const handleCopyAppUrlForBrowser = async () => {
    if (typeof window === 'undefined') return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedAuthUrl(true);
      window.setTimeout(() => setCopiedAuthUrl(false), 3000);
    } catch {
      setCopiedAuthUrl(false);
    }
  };

  const handleSignOutCloud = async () => {
    const uid = syncUser?.uid;
    await signOutCloudSync();
    setCloudBundleCache({});
    void clearCloudSnapshotFromIndexedDb(uid);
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
    setGlobalUpdateMessage('Atualizando biblioteca e montando seu Kit de Estudo...');
    try {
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
          sourcesText: buildBoundedSourcesTextForRoute(sourcesText, 2_000_000),
          summaryStyle: payload.summaryStyle,
          difficulty: payload.difficulty,
          questionCount: payload.questionCount,
        }),
      });

    const data = await safeReadApiJson<{
      summaryMarkdown?: string;
      feynmanSummary?: string;
      keyTakeaways?: string[];
      flashcards?: Array<{ front: string; back: string }>;
      quizTitle?: string;
      difficulty?: QuizDifficulty;
      questions?: QuizQuestion[];
      error?: string;
    }>(res, 'Erro ao gerar resumo e perguntas estilo Thea.');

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

    const newSources: StudySource[] = payload.files.map((file, idx) => {
      const srcId = safeId(`src-${Date.now()}-${idx}`);
      if (file.previewDataUrl) {
        setSourceImageCache((prev) => ({ ...prev, [srcId]: file.previewDataUrl! }));
        void saveSourceImageLocally(srcId, file.previewDataUrl);
      }
      return {
        id: srcId,
        notebookId: nbId,
        title: file.fileName,
        sourceType: file.sourceType,
        content: file.content,
        wordCount: file.wordCount,
        createdAtIso: nowIso,
      };
    });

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
    } finally {
      setGlobalUpdateMessage(null);
    }
  };

  const handleAddSource = async (payload: {
    title: string;
    sourceType: SourceType;
    content: string;
    wordCount: number;
    previewDataUrl?: string;
  }) => {
    if (!activeNotebook) return;
    const srcId = safeId(`src-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`);
    const src: StudySource = {
      id: srcId,
      notebookId: activeNotebook.id,
      title: payload.title,
      sourceType: payload.sourceType,
      content: payload.content,
      wordCount: payload.wordCount,
      createdAtIso: new Date().toISOString(),
    };

    if (payload.previewDataUrl) {
      setSourceImageCache((prev) => ({ ...prev, [srcId]: payload.previewDataUrl! }));
      void saveSourceImageLocally(srcId, payload.previewDataUrl);
    }

    if (syncUser) {
      try {
        await saveSourceToCloud(syncUser.uid, activeNotebook.id, src);
      } catch (err) {
        await saveNotebookToCloud(syncUser.uid, activeNotebook);
        await saveSourceToCloud(syncUser.uid, activeNotebook.id, src);
        void err;
      }
    } else {
      updateLocalBundle(activeNotebook.id, (b) => ({
        ...b,
        sources: [src, ...b.sources],
      }));
    }
  };

  const handleDeleteSource = async (sourceId: string) => {
    if (!activeNotebook) return;
    setSourceImageCache((prev) => {
      if (!(sourceId in prev)) return prev;
      const next = { ...prev };
      delete next[sourceId];
      return next;
    });
    void deleteSourceImageLocally(sourceId);
    if (syncUser) {
      await deleteSourceFromCloud(syncUser.uid, activeNotebook.id, sourceId);
    } else {
      updateLocalBundle(activeNotebook.id, (b) => ({
        ...b,
        sources: b.sources.filter((s) => s.id !== sourceId),
      }));
    }
  };

  const clearShareQueryFromUrl = () => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.delete('share');
    window.history.replaceState({}, '', url.pathname + url.search + url.hash);
  };

  const handleImportSharedKit = async () => {
    if (!incomingShare) return;
    const nowIso = new Date().toISOString();
    const nbId = safeId(`nb-share-${Date.now()}`);

    const importedNotebook: StudyNotebook = {
      id: nbId,
      title: incomingShare.notebook.title,
      subject: incomingShare.notebook.subject,
      summaryMarkdown: incomingShare.notebook.summaryMarkdown,
      feynmanSummary: incomingShare.notebook.feynmanSummary,
      keyTakeaways: incomingShare.notebook.keyTakeaways,
      updatedAtIso: nowIso,
    };

    const importedSources: StudySource[] = incomingShare.sources.map((s, idx) => ({
      id: safeId(`src-sh-${Date.now()}-${idx}`),
      notebookId: nbId,
      title: s.title,
      sourceType: s.sourceType,
      content: s.content,
      wordCount: s.wordCount,
      createdAtIso: nowIso,
    }));

    const importedCards: Flashcard[] = incomingShare.flashcards.map((c, idx) => ({
      id: safeId(`fc-sh-${Date.now()}-${idx}`),
      notebookId: nbId,
      front: c.front,
      back: c.back,
      easeFactor: 2.5,
      intervalDays: 1,
      repetitions: 0,
      nextReviewIso: nowIso,
    }));

    const importedQuizzes: QuizSet[] = incomingShare.quizzes
      .filter((q) => q.questions.length > 0)
      .map((q, idx) => ({
        id: safeId(`quiz-sh-${Date.now()}-${idx}`),
        notebookId: nbId,
        title: q.title,
        difficulty: q.difficulty,
        questions: q.questions,
        lastScore: -1,
        totalQuestions: q.questions.length,
        createdAtIso: nowIso,
      }));

    if (syncUser) {
      await saveNotebookToCloud(syncUser.uid, importedNotebook);
      for (const src of importedSources) {
        await saveSourceToCloud(syncUser.uid, nbId, src);
      }
      for (const card of importedCards) {
        await saveFlashcardToCloud(syncUser.uid, nbId, card);
      }
      for (const qz of importedQuizzes) {
        await saveQuizToCloud(syncUser.uid, nbId, qz);
      }
    } else {
      setLocalBundles((prev) => [
        {
          notebook: importedNotebook,
          sources: importedSources,
          quizzes: importedQuizzes,
          flashcards: importedCards,
          mindMap: null,
          podcasts: [],
          reviews: [],
        },
        ...prev,
      ]);
    }

    setIncomingShare(null);
    clearShareQueryFromUrl();
    setActiveNotebookId(nbId);
    setActiveTab('summary');
  };

  const handleRegenerateSummary = async () => {
    if (!activeNotebook) return;
    setGlobalUpdateMessage('Atualizando resumo completo com base nos materiais...');
    try {
      const res = await fetch('/api/study/summarize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: activeNotebook.title,
          subject: activeNotebook.subject,
          sourcesText: buildBoundedSourcesTextForRoute(combinedSourcesText, 2_000_000),
        }),
      });
      const data = await safeReadApiJson<{
        summaryMarkdown?: string;
        feynmanSummary?: string;
        keyTakeaways?: string[];
        flashcards?: Array<{ front: string; back: string }>;
        error?: string;
      }>(res, 'Erro ao sintetizar resumo.');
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
    } finally {
      setGlobalUpdateMessage(null);
    }
  };

  const handleAdjustSummary = async (
    action: 'expand' | 'condense',
    customInstruction?: string,
    targetTopic?: string
  ): Promise<{ insufficientInfo: boolean; warningMessage?: string }> => {
    if (!activeNotebook) {
      return {
        insufficientInfo: true,
        warningMessage: 'Selecione um caderno primeiro.',
      };
    }

    setGlobalUpdateMessage(
      action === 'expand'
        ? targetTopic
          ? `Reescrevendo "${targetTopic}" explicando melhor com dados do material...`
          : 'Reescrevendo resumo explicando melhor com os detalhes do material...'
        : targetTopic
        ? `Resumindo "${targetTopic}" em poucas palavras...`
        : 'Resumindo tópicos com poucas palavras mantendo todos os temas...'
    );
    try {
      const res = await fetch('/api/study/adjust-summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: activeNotebook.title,
          subject: activeNotebook.subject,
          action,
          targetTopic,
          customInstruction,
          currentSummaryMarkdown: activeNotebook.summaryMarkdown.slice(0, 400_000),
          sourcesText: buildBoundedSourcesTextForRoute(combinedSourcesText, 400_000),
        }),
      });

      const data = await safeReadApiJson<{
        insufficientInfo?: boolean;
        warningMessage?: string;
        summaryMarkdown?: string;
        feynmanSummary?: string;
        keyTakeaways?: string[];
        error?: string;
      }>(res, 'Erro ao ajustar tamanho do resumo.');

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
    } finally {
      setGlobalUpdateMessage(null);
    }
  };

  const handleGenerateQuiz = async (difficulty: QuizDifficulty, questionCount: number) => {
    if (!activeNotebook) return;
    const res = await fetch('/api/study/quiz', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: activeNotebook.title,
        sourcesText: buildBoundedSourcesTextForRoute(combinedSourcesText, 120_000),
        difficulty,
        questionCount,
      }),
    });
    const data = await safeReadApiJson<{
      title?: string;
      difficulty?: QuizDifficulty;
      questions?: QuizSet['questions'];
      error?: string;
    }>(res, 'Erro ao criar questionário.');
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
        sourcesText: buildBoundedSourcesTextForRoute(combinedSourcesText, 80_000),
        wrongQuestions,
      }),
    });
    const data = await safeReadApiJson<{
      questions?: QuizQuestion[];
      unavailable?: boolean;
      error?: string;
    }>(res, 'Erro ao reescrever questões erradas.');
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
        sourcesText: buildBoundedSourcesTextForRoute(combinedSourcesText, 120_000),
        focusPrompt,
        format,
        voicePreset,
      }),
    });
    const data = await safeReadApiJson<{
      title?: string;
      format?: PodcastFormat;
      voicePreset?: PodcastVoicePresetId;
      scriptLines?: PodcastEpisode['scriptLines'];
      audioBase64?: string;
      audioMimeType?: 'audio/mpeg';
      durationSeconds?: number;
      error?: string;
    }>(res, 'Erro ao gerar podcast MP3.');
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
    { id: 'summary', label: 'Guia de Estudo', icon: BookOpen, requiresNotebook: true },
    { id: 'quiz', label: 'Teste', icon: ListChecks, requiresNotebook: true },
    { id: 'image_repasso', label: 'Repasso', icon: ScanSearch, requiresNotebook: true },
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

      {/* 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-[#fffdf9]/95 backdrop-blur-md border-b border-stone-200/90 shadow-[0_4px_18px_-12px_rgba(28,25,23,0.14)]">
        <div
          className="h-[2.5px] w-full bg-gradient-to-r from-orange-500 via-teal-600 to-blue-600"
          aria-hidden="true"
        />
        <div className="px-4 sm:px-6 h-[61px] flex items-center justify-between gap-2 md:gap-4 lg:gap-8">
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
              className="inline-flex items-center gap-2 font-display text-base lg:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
            >
              <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-orange-500 to-amber-500 text-white flex items-center justify-center shadow-[0_2px_0_#9a3412]">
                <BookMarked className="w-4 h-4" aria-hidden="true" />
              </span>
              Caderno Vivo
            </a>
          </div>

          <nav
            aria-label="Navegação principal"
            className="hidden md:flex items-center gap-3 lg:gap-5 h-full"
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
                  className={`h-full inline-flex items-center text-xs lg:text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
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

        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton />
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
              disabled={isSigningInCloud}
              onClick={() => void handleSignInCloud()}
              aria-label="Entrar com Gmail / Conta Google"
              className="gsi-material-button disabled:opacity-65"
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
                <span className="gsi-material-button-contents hidden lg:inline">
                  {isSigningInCloud ? 'Entrando...' : 'Sincronizar com Google'}
                </span>
                <span className="gsi-material-button-contents lg:hidden">
                  {isSigningInCloud ? 'Entrando...' : 'Entrar Gmail'}
                </span>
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
          syncUserEmail={syncUser?.email}
          syncUserName={syncUser?.displayName}
          isSigningIn={isSigningInCloud}
          onSignInGoogle={() => void handleSignInCloud()}
          onSignInGoogleRedirect={() => void handleSignInCloud({ preferRedirect: true })}
          onSignOutGoogle={() => void handleSignOutCloud()}
        />

        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto w-full space-y-5">
          <OfflineIndicator cachedNotebookCount={allBundles.length} />
          {authFeedback && (
            <div
              role="alert"
              className="p-3.5 text-xs text-rose-900 bg-rose-50 border border-rose-200 rounded-xl space-y-2.5"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="leading-relaxed font-medium">{authFeedback.message}</span>
                <button
                  type="button"
                  onClick={() => setAuthFeedback(null)}
                  className="font-semibold text-rose-700 hover:text-rose-950 shrink-0 underline"
                >
                  Fechar
                </button>
              </div>
              {(authFeedback.canTryRedirect || authFeedback.shouldOpenExternalBrowser) && (
                <div className="flex flex-wrap items-center gap-2">
                  {authFeedback.canTryRedirect && (
                    <button
                      type="button"
                      disabled={isSigningInCloud}
                      onClick={() => void handleSignInCloud({ preferRedirect: true })}
                      className="btn-3d-primary px-3 py-1.5 text-xs font-semibold rounded-lg"
                    >
                      Entrar sem pop-up (Gmail)
                    </button>
                  )}
                  {authFeedback.shouldOpenExternalBrowser && (
                    <button
                      type="button"
                      onClick={() => void handleCopyAppUrlForBrowser()}
                      className="btn-3d-secondary px-3 py-1.5 text-xs font-semibold rounded-lg"
                    >
                      {copiedAuthUrl ? 'Link copiado! Cole no Chrome/Safari' : 'Copiar link para Chrome / Safari'}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {shareLoadError && (
            <div
              role="alert"
              className="p-3 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between gap-3"
            >
              <span>{shareLoadError}</span>
              <button
                type="button"
                onClick={() => {
                  setShareLoadError(null);
                  clearShareQueryFromUrl();
                }}
                className="font-semibold underline shrink-0"
              >
                Fechar
              </button>
            </div>
          )}

          {incomingShare && (
            <section className="card-3d rounded-2xl p-4 bg-gradient-to-r from-emerald-50 via-teal-50 to-amber-50 border-emerald-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-emerald-900">
                  Kit de estudo compartilhado recebido · {incomingShare.notebook.subject}
                </p>
                <p className="text-sm font-bold text-slate-900">
                  {incomingShare.notebook.title}
                </p>
                <p className="text-[11px] text-slate-600">
                  {incomingShare.flashcards.length} flashcards ·{' '}
                  {incomingShare.quizzes.reduce((sum, q) => sum + q.questions.length, 0)} questões
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setIncomingShare(null);
                    clearShareQueryFromUrl();
                  }}
                  className="px-3 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900"
                >
                  Descartar
                </button>
                <button
                  type="button"
                  onClick={() => void handleImportSharedKit()}
                  className="btn-3d-emerald px-4 py-2 text-xs font-semibold rounded-xl whitespace-nowrap"
                >
                  Importar para Minha Biblioteca
                </button>
              </div>
            </section>
          )}

          {globalUpdateMessage && (
            <div
              role="status"
              aria-live="polite"
              className="p-3.5 rounded-2xl bg-sky-50 border border-sky-300 text-sky-950 text-xs font-semibold flex items-center gap-3 shadow-xs"
            >
              <RefreshCw className="w-4 h-4 text-sky-700 animate-spin shrink-0" aria-hidden="true" />
              <span>{globalUpdateMessage}</span>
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
              onQuickOpenQuiz={(nbId) => {
                setActiveNotebookId(nbId);
                setActiveTab('quiz');
              }}
              onQuickOpenRepasso={(nbId) => {
                setActiveNotebookId(nbId);
                setActiveTab('image_repasso');
              }}
              onShareKit={(nbId) => setSharingNotebookId(nbId)}
            />
          ) : (
            <>
              {activeTab === 'materials' && (
                <TheaMaterialsView
                  notebook={activeNotebook}
                  sources={sources}
                  sourceImages={sourceImageCache}
                  onStartStudying={() => setActiveTab('smart')}
                  onOpenImageRepasso={() => setActiveTab('image_repasso')}
                  onShare={() => setSharingNotebookId(activeNotebook.id)}
                  onAddSource={handleAddSource}
                  onDeleteSource={handleDeleteSource}
                />
              )}

              {activeTab === 'summary' && (
                <SummaryAndNotionView
                  notebook={activeNotebook}
                  sources={sources}
                  sourceImages={sourceImageCache}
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
                  onShare={() => setSharingNotebookId(activeNotebook.id)}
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

              {activeTab === 'notes' && (
                <NotionBlockEditorView notebook={activeNotebook} />
              )}

              {activeTab === 'notebook_org' && (
                <NotebookOrganizationView notebook={activeNotebook} reviews={reviews} />
              )}

              {activeTab === 'image_repasso' && (
                <ImageRepassoView
                  notebook={activeNotebook}
                  sources={sources}
                  flashcards={flashcards}
                  sourceImages={sourceImageCache}
                  onAddSource={handleAddSource}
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

      {sharingNotebookId && (() => {
        const targetBundle =
          allBundles.find((b) => b.notebook.id === sharingNotebookId) ??
          (activeNotebook && activeNotebook.id === sharingNotebookId
            ? {
                notebook: activeNotebook,
                sources,
                quizzes,
                flashcards,
                mindMap,
                podcasts,
                reviews,
              }
            : null);
        if (!targetBundle) return null;
        const shareImages = targetBundle.sources
          .filter((s) => Boolean(sourceImageCache[s.id]))
          .map((s) => ({ title: s.title, dataUrl: sourceImageCache[s.id] }));
        return (
          <ShareContentModal
            notebook={targetBundle.notebook}
            sources={targetBundle.sources}
            flashcards={targetBundle.flashcards}
            quizzes={targetBundle.quizzes}
            sourceImages={shareImages}
            onClose={() => setSharingNotebookId(null)}
          />
        );
      })()}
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
