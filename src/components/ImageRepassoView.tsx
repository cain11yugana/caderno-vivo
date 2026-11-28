import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  HelpCircle,
  ImagePlus,
  Keyboard,
  ListChecks,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  ScanSearch,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { Flashcard, SourceType, StudyNotebook, StudySource } from '../types/study';
import {
  buildFiveOptionsForSpot,
  computeRepassoSessionScore,
  evaluateWrittenRepassoAnswer,
  loadStoredRepassoSlides,
  normalizeDragBox,
  saveStoredRepassoSlides,
  type ImageOcclusionSpot,
  type ImageRepassoPracticeMode,
  type ImageRepassoSlide,
  type RepassoSpotOutcome,
} from '../utils/imageRepasso';

interface ImageRepassoViewProps {
  notebook: StudyNotebook;
  sources: StudySource[];
  flashcards: Flashcard[];
  sourceImages: Record<string, string>;
  onAddSource: (payload: {
    title: string;
    sourceType: SourceType;
    content: string;
    wordCount: number;
    previewDataUrl?: string;
  }) => Promise<void>;
  onGainXp?: (amount: number) => void;
}

type RepassoWorkspaceMode = 'edit' | 'practice';

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Falha ao ler arquivo de imagem.'));
      }
    };
    reader.onerror = () => reject(new Error('Não foi possível ler a imagem.'));
    reader.readAsDataURL(file);
  });
}

export function ImageRepassoView({
  notebook,
  sources,
  flashcards,
  sourceImages,
  onAddSource,
  onGainXp,
}: ImageRepassoViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const [slides, setSlides] = useState<ImageRepassoSlide[]>(() =>
    loadStoredRepassoSlides(notebook.id)
  );
  const [activeSlideId, setActiveSlideId] = useState<string | null>(null);
  const [workspaceMode, setWorkspaceMode] = useState<RepassoWorkspaceMode>('edit');
  const [practiceMode, setPracticeMode] = useState<ImageRepassoPracticeMode>('mc5');
  const [selectedSpotId, setSelectedSpotId] = useState<string | null>(null);
  const [peekMasksInEditor, setPeekMasksInEditor] = useState(true);
  const [revealAllInPractice, setRevealAllInPractice] = useState(false);

  // Dragging to create a new occlusion box on the image
  const [dragRect, setDragRect] = useState<{
    startX: number;
    startY: number;
    currX: number;
    currY: number;
  } | null>(null);

  // Practice session state
  const [practiceQueueIds, setPracticeQueueIds] = useState<string[] | null>(null);
  const [practiceIdx, setPracticeIdx] = useState(0);
  const [outcomes, setOutcomes] = useState<Record<string, RepassoSpotOutcome>>({});
  const [writtenInput, setWrittenInput] = useState('');
  const [shuffleNonce, setShuffleNonce] = useState(0);

  // Async AI detection & upload status
  const [isUploading, setIsUploading] = useState(false);
  const [isDetectingAi, setIsDetectingAi] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // Reload stored slides when switching notebooks
  useEffect(() => {
    const loaded = loadStoredRepassoSlides(notebook.id);
    setSlides(loaded);
    setActiveSlideId(loaded[0]?.id ?? null);
    setSelectedSpotId(loaded[0]?.spots[0]?.id ?? null);
    setOutcomes({});
    setPracticeIdx(0);
    setPracticeQueueIds(null);
    setWrittenInput('');
  }, [notebook.id]);

  const [dismissedSourceIds, setDismissedSourceIds] = useState<string[]>([]);
  const pendingSelectNewRef = useRef(false);

  // Sync any image sources present in notebook's Materiais into slides automatically
  const imageSources = useMemo(
    () =>
      sources.filter(
        (s) => s.sourceType === 'image' || Boolean(sourceImages[s.id])
      ),
    [sources, sourceImages]
  );

  useEffect(() => {
    if (imageSources.length === 0) return;
    const dismissedSet = new Set(dismissedSourceIds);
    let newlyCreatedId: string | null = null;

    setSlides((prev) => {
      let changed = false;
      const next = [...prev];
      const existingSourceIds = new Set(prev.map((sl) => sl.sourceId).filter(Boolean));
      const nowIso = new Date().toISOString();

      for (const src of imageSources) {
        if (!existingSourceIds.has(src.id) && !dismissedSet.has(src.id)) {
          changed = true;
          const slId = `repasso-${src.id}`;
          if (!newlyCreatedId) newlyCreatedId = slId;
          next.push({
            id: slId,
            notebookId: notebook.id,
            sourceId: src.id,
            title: src.title,
            spots: [],
            createdAtIso: nowIso,
            updatedAtIso: nowIso,
          });
        }
      }
      return changed ? next : prev;
    });

    if (pendingSelectNewRef.current && newlyCreatedId) {
      pendingSelectNewRef.current = false;
      setActiveSlideId(newlyCreatedId);
      setWorkspaceMode('edit');
      setSelectedSpotId(null);
    }
  }, [imageSources, notebook.id, dismissedSourceIds]);

  // Persist slides to localStorage whenever modified
  useEffect(() => {
    saveStoredRepassoSlides(notebook.id, slides);
  }, [notebook.id, slides]);

  // Keep valid activeSlideId
  const activeSlide: ImageRepassoSlide | null = useMemo(
    () => slides.find((s) => s.id === activeSlideId) ?? slides[0] ?? null,
    [slides, activeSlideId]
  );

  useEffect(() => {
    if (!activeSlide && slides[0]) {
      setActiveSlideId(slides[0].id);
    }
  }, [activeSlide, slides]);

  const activeImageUrl = useMemo(() => {
    if (!activeSlide) return null;
    if (activeSlide.sourceId && sourceImages[activeSlide.sourceId]) {
      return sourceImages[activeSlide.sourceId];
    }
    if (sourceImages[activeSlide.id]) {
      return sourceImages[activeSlide.id];
    }
    return null;
  }, [activeSlide, sourceImages]);

  const showNotice = (msg: string) => {
    setNoticeMsg(msg);
    window.setTimeout(() => setNoticeMsg(null), 3200);
  };

  const updateActiveSlide = (
    updater: (slide: ImageRepassoSlide) => ImageRepassoSlide
  ) => {
    if (!activeSlide) return;
    setSlides((prev) =>
      prev.map((s) =>
        s.id === activeSlide.id
          ? { ...updater(s), updatedAtIso: new Date().toISOString() }
          : s
      )
    );
  };

  const handleUploadSlides = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (fileList.length === 0) return;

    setErrorMsg(null);
    setIsUploading(true);
    try {
      let uploadedCount = 0;
      for (const file of fileList) {
        if (!file.type.startsWith('image/')) continue;
        const dataUrl = await readFileAsDataUrl(file);
        const cleanTitle = file.name.replace(/\.[^.]+$/, '') || `Lâmina ${slides.length + 1}`;
        pendingSelectNewRef.current = true;
        uploadedCount += 1;

        // Register in notebook's Materiais + IndexedDB image store; useEffect creates the canonical slide
        await onAddSource({
          title: cleanTitle,
          sourceType: 'image',
          content: `Imagem de repasso (${notebook.subject}): ${cleanTitle}`,
          wordCount: 6,
          previewDataUrl: dataUrl,
        });
      }

      if (uploadedCount > 0) {
        showNotice(
          `${uploadedCount === 1 ? 'Lâmina adicionada' : `${uploadedCount} lâminas adicionadas`} ao repasso e aos Materiais do caderno.`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao carregar imagem.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleDeleteSlide = (slideId: string) => {
    const target = slides.find((s) => s.id === slideId);
    if (target?.sourceId) {
      setDismissedSourceIds((prev) => [...prev, target.sourceId!]);
    }
    setSlides((prev) => {
      const next = prev.filter((s) => s.id !== slideId);
      if (activeSlideId === slideId) {
        setActiveSlideId(next[0]?.id ?? null);
      }
      return next;
    });
    setSelectedSpotId(null);
    setOutcomes({});
  };

  const getPointerPct = (clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 50, y: 50 };
    const x = ((clientX - rect.left) / rect.width) * 100;
    const y = ((clientY - rect.top) / rect.height) * 100;
    return {
      x: Math.max(0, Math.min(100, x)),
      y: Math.max(0, Math.min(100, y)),
    };
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (workspaceMode !== 'edit' || !activeSlide || !activeImageUrl) return;
    if ((e.target as HTMLElement).closest('[data-spot-box="true"]')) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const { x, y } = getPointerPct(e.clientX, e.clientY);
    setDragRect({ startX: x, startY: y, currX: x, currY: y });
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRect) return;
    const { x, y } = getPointerPct(e.clientX, e.clientY);
    setDragRect((prev) => (prev ? { ...prev, currX: x, currY: y } : null));
  };

  const handleStagePointerUp = () => {
    if (!dragRect || !activeSlide) return;
    const box = normalizeDragBox(
      dragRect.startX,
      dragRect.startY,
      dragRect.currX,
      dragRect.currY
    );
    setDragRect(null);

    const nextNum = activeSlide.spots.length + 1;
    const newSpot: ImageOcclusionSpot = {
      id: `spot-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      ...box,
      answer: `Estrutura ${nextNum}`,
      hint: '',
      distractors: [],
    };
    updateActiveSlide((sl) => ({ ...sl, spots: [...sl.spots, newSpot] }));
    setSelectedSpotId(newSpot.id);
  };

  const handleAddCenterSpot = () => {
    if (!activeSlide) return;
    const offset = (activeSlide.spots.length % 5) * 6;
    const newSpot: ImageOcclusionSpot = {
      id: `spot-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      xPct: 35 + offset,
      yPct: 35 + offset,
      wPct: 22,
      hPct: 8,
      answer: `Estrutura ${activeSlide.spots.length + 1}`,
      hint: '',
      distractors: [],
    };
    updateActiveSlide((sl) => ({ ...sl, spots: [...sl.spots, newSpot] }));
    setSelectedSpotId(newSpot.id);
  };

  const handleUpdateSpot = (
    spotId: string,
    patch: Partial<ImageOcclusionSpot>
  ) => {
    updateActiveSlide((sl) => ({
      ...sl,
      spots: sl.spots.map((sp) => (sp.id === spotId ? { ...sp, ...patch } : sp)),
    }));
  };

  const handleDeleteSpot = (spotId: string) => {
    updateActiveSlide((sl) => ({
      ...sl,
      spots: sl.spots.filter((sp) => sp.id !== spotId),
    }));
    if (selectedSpotId === spotId) {
      setSelectedSpotId(null);
    }
  };

  const handleDetectWithAi = async () => {
    if (!activeSlide || !activeImageUrl) return;
    setErrorMsg(null);
    setIsDetectingAi(true);
    try {
      const combinedSources = sources
        .map((s) => `--- ${s.title} ---\n${s.content}`)
        .join('\n\n');

      const res = await fetch('/api/study/image-repasso', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: activeSlide.title,
          subject: notebook.subject,
          imageDataUrl: activeImageUrl,
          sourcesText: `${notebook.summaryMarkdown}\n\n${combinedSources}`,
        }),
      });
      const data = (await res.json()) as {
        insufficientInfo?: boolean;
        warningMessage?: string;
        spots?: ImageOcclusionSpot[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Erro ao analisar imagem.');
      }
      if (data.insufficientInfo || !data.spots || data.spots.length === 0) {
        setErrorMsg(
          data.warningMessage ||
            'Não foi possível detectar rótulos automaticamente nesta imagem. Arraste sobre a imagem para criar suas tarjas manualmente.'
        );
        return;
      }

      updateActiveSlide((sl) => ({
        ...sl,
        spots: [...sl.spots, ...data.spots!],
      }));
      setSelectedSpotId(data.spots[0].id);
      showNotice(
        `${data.spots.length} pontos ocultos criados com opções geradas a partir do seu material!`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Erro ao detectar rótulos automaticamente.'
      );
    } finally {
      setIsDetectingAi(false);
    }
  };

  // Practice flow helpers
  const activeSpotsList = useMemo(() => {
    if (!activeSlide) return [];
    if (!practiceQueueIds) return activeSlide.spots;
    const map = new Map(activeSlide.spots.map((s) => [s.id, s]));
    return practiceQueueIds
      .map((id) => map.get(id))
      .filter((s): s is ImageOcclusionSpot => Boolean(s));
  }, [activeSlide, practiceQueueIds]);

  const currentPracticeSpot: ImageOcclusionSpot | null =
    activeSpotsList[practiceIdx] ?? null;

  const currentSpotOptions = useMemo(() => {
    if (!currentPracticeSpot) return { options: [], correctIndex: 0 };
    return buildFiveOptionsForSpot({
      spot: currentPracticeSpot,
      slides,
      notebook,
      sources,
      flashcards,
      shuffleKey: `${shuffleNonce}`,
    });
  }, [currentPracticeSpot, slides, notebook, sources, flashcards, shuffleNonce]);

  const sessionScore = useMemo(
    () => computeRepassoSessionScore(activeSpotsList, outcomes),
    [activeSpotsList, outcomes]
  );

  const isSessionFinished =
    activeSpotsList.length > 0 &&
    sessionScore.answered >= activeSpotsList.length;

  const startPractice = (mode: ImageRepassoPracticeMode, onlyIds?: string[]) => {
    setPracticeMode(mode);
    setWorkspaceMode('practice');
    setPracticeQueueIds(onlyIds && onlyIds.length > 0 ? onlyIds : null);
    setPracticeIdx(0);
    setOutcomes({});
    setWrittenInput('');
    setRevealAllInPractice(false);
    setShuffleNonce((n) => n + 1);
  };

  const handleSubmitWritten = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPracticeSpot || outcomes[currentPracticeSpot.id]) return;
    const verdict = evaluateWrittenRepassoAnswer(
      writtenInput,
      currentPracticeSpot.answer
    );
    setOutcomes((prev) => ({
      ...prev,
      [currentPracticeSpot.id]: {
        spotId: currentPracticeSpot.id,
        isCorrect: verdict.isCorrect,
        userAnswer: writtenInput.trim() || '(em branco)',
      },
    }));
    if (verdict.isCorrect) onGainXp?.(12);
  };

  const handleRevealWritten = () => {
    if (!currentPracticeSpot || outcomes[currentPracticeSpot.id]) return;
    setOutcomes((prev) => ({
      ...prev,
      [currentPracticeSpot.id]: {
        spotId: currentPracticeSpot.id,
        isCorrect: false,
        userAnswer: '(revelado)',
      },
    }));
  };

  const handleOverrideCorrect = (spotId: string) => {
    setOutcomes((prev) => {
      const existing = prev[spotId];
      if (!existing || existing.isCorrect) return prev;
      return {
        ...prev,
        [spotId]: { ...existing, isCorrect: true },
      };
    });
    onGainXp?.(10);
  };

  const handleSelectMcOption = (optText: string, idx: number) => {
    if (!currentPracticeSpot || outcomes[currentPracticeSpot.id]) return;
    const isCorrect = idx === currentSpotOptions.correctIndex;
    setOutcomes((prev) => ({
      ...prev,
      [currentPracticeSpot.id]: {
        spotId: currentPracticeSpot.id,
        isCorrect,
        userAnswer: optText,
      },
    }));
    if (isCorrect) onGainXp?.(12);
  };

  const handleNextPracticeSpot = () => {
    setWrittenInput('');
    if (practiceIdx < activeSpotsList.length - 1) {
      setPracticeIdx((i) => i + 1);
    }
  };

  const selectedSpot =
    activeSlide?.spots.find((s) => s.id === selectedSpotId) ?? null;

  const activeOutcome = currentPracticeSpot
    ? outcomes[currentPracticeSpot.id]
    : undefined;

  const previewDragBox = dragRect
    ? normalizeDragBox(
        dragRect.startX,
        dragRect.startY,
        dragRect.currX,
        dragRect.currY
      )
    : null;

  return (
    <div className="space-y-6">
      {/* Header & Mode Bar */}
      <section className="card-3d rounded-2xl p-4 sm:p-5 bg-gradient-to-r from-teal-50/85 via-[#fffdf8] to-amber-50/75 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-bold text-teal-800 flex items-center gap-1.5">
              <ScanSearch className="w-4 h-4 shrink-0" aria-hidden="true" />
              Repasso por Imagem · Laminário &amp; Atlas de {notebook.subject}
            </p>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
              {activeSlide ? activeSlide.title : 'Prática Visual com Tarjas'}
            </h1>
            <p className="text-xs text-slate-600">
              Oculte respostas de lâminas ou animais enviados e treine reescrevendo ou escolhendo entre 5 opções do seu próprio conjunto de materiais.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              multiple
              onChange={handleUploadSlides}
              aria-label="Enviar imagens de laminário ou atlas para repasso"
              className="hidden"
            />
            <button
              type="button"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="btn-3d-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap"
            >
              <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
              {isUploading ? 'Carregando...' : 'Enviar Lâmina / Foto'}
            </button>

            {activeSlide && activeImageUrl && (
              <button
                type="button"
                disabled={isDetectingAi}
                onClick={() => void handleDetectWithAi()}
                className="btn-3d-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap disabled:opacity-50"
              >
                {isDetectingAi ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-orange-600" aria-hidden="true" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-orange-600" aria-hidden="true" />
                )}
                {isDetectingAi ? 'Detectando...' : 'Detectar Rótulos (IA)'}
              </button>
            )}
          </div>
        </div>

        {/* Slide switcher across notebook's material set */}
        {slides.length > 0 && (
          <div className="pt-3 border-t border-amber-200/70 space-y-2">
            <p className="text-xs font-bold text-slate-700">
              Imagens deste caderno ({slides.length}) — selecione uma lâmina para repassar:
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {slides.map((sl, idx) => {
                const active = sl.id === activeSlide?.id;
                return (
                  <div
                    key={sl.id}
                    className={`inline-flex items-center rounded-xl border transition-colors ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-800 border-stone-300 hover:border-orange-400'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSlideId(sl.id);
                        setSelectedSpotId(sl.spots[0]?.id ?? null);
                        setOutcomes({});
                        setPracticeIdx(0);
                        setPracticeQueueIds(null);
                        setWrittenInput('');
                      }}
                      className="px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5 min-w-0"
                    >
                      <span className="font-mono text-[11px] opacity-80">#{idx + 1}</span>
                      <span className="truncate max-w-[170px]">{sl.title}</span>
                      <span className="text-[10px] opacity-75 tabular-nums">
                        · {sl.spots.length} {sl.spots.length === 1 ? 'ponto' : 'pontos'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSlide(sl.id)}
                      aria-label={`Remover lâmina ${sl.title}`}
                      className={`pr-2.5 pl-1 py-1.5 rounded-r-xl ${
                        active ? 'text-slate-300 hover:text-white' : 'text-slate-400 hover:text-rose-600'
                      }`}
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Mode selector: Edit Occlusions vs Practice Write vs Practice 5 Options */}
        {activeSlide && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-amber-200/70">
            <div className="inline-flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-stone-100 border border-stone-200">
              <button
                type="button"
                onClick={() => setWorkspaceMode('edit')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                  workspaceMode === 'edit'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Pencil className="w-3.5 h-3.5 text-orange-600" aria-hidden="true" />
                Editar Tarjas ({activeSlide.spots.length})
              </button>
              <button
                type="button"
                disabled={activeSlide.spots.length === 0}
                onClick={() => startPractice('write')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors disabled:opacity-45 ${
                  workspaceMode === 'practice' && practiceMode === 'write'
                    ? 'bg-orange-600 text-white shadow-xs'
                    : 'text-slate-700 hover:text-slate-950'
                }`}
              >
                <Keyboard className="w-3.5 h-3.5" aria-hidden="true" />
                Praticar: Reescrever
              </button>
              <button
                type="button"
                disabled={activeSlide.spots.length === 0}
                onClick={() => startPractice('mc5')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors disabled:opacity-45 ${
                  workspaceMode === 'practice' && practiceMode === 'mc5'
                    ? 'bg-teal-700 text-white shadow-xs'
                    : 'text-slate-700 hover:text-slate-950'
                }`}
              >
                <ListChecks className="w-3.5 h-3.5" aria-hidden="true" />
                Praticar: 5 Opções (A–E)
              </button>
            </div>

            {workspaceMode === 'edit' ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPeekMasksInEditor((v) => !v)}
                  className="btn-3d-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl"
                >
                  {peekMasksInEditor ? (
                    <Eye className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                  ) : (
                    <EyeOff className="w-3.5 h-3.5 text-slate-700" aria-hidden="true" />
                  )}
                  {peekMasksInEditor ? 'Espiando texto sob a tarja' : 'Tarjas 100% opacas'}
                </button>
                <button
                  type="button"
                  onClick={handleAddCenterSpot}
                  className="btn-3d-emerald inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Nova Tarja
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRevealAllInPractice((v) => !v)}
                  className="btn-3d-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl"
                >
                  {revealAllInPractice ? (
                    <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {revealAllInPractice ? 'Ocultar respostas' : 'Mostrar todas'}
                </button>
                <button
                  type="button"
                  onClick={() => startPractice(practiceMode)}
                  className="btn-3d-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Reiniciar
                </button>
              </div>
            )}
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        {noticeMsg && (
          <div
            role="status"
            aria-live="polite"
            className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs font-semibold"
          >
            {noticeMsg}
          </div>
        )}
      </section>

      {/* Empty state if no image slides yet */}
      {!activeSlide || !activeImageUrl ? (
        <section className="card-3d rounded-2xl p-8 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-100 text-orange-700 flex items-center justify-center">
            <ImagePlus className="w-7 h-7" aria-hidden="true" />
          </div>
          <div className="max-w-lg mx-auto space-y-1.5">
            <h2 className="font-display text-lg font-bold text-slate-900">
              Nenhuma lâmina ou imagem carregada neste caderno ainda
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Envie fotos de laminários de histologia, desenhos anatômicos de animais ou atlas com legendas. Você poderá cobrir as respostas manualmente (ou com IA) e praticar escrevendo ou escolhendo entre 5 opções do seu material.
            </p>
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="btn-3d-primary inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-xl"
          >
            <ImagePlus className="w-4 h-4" aria-hidden="true" />
            Enviar Lâmina ou Foto Agora
          </button>
        </section>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Interactive Image Canvas with Occlusion Boxes */}
          <section className="xl:col-span-8 card-3d rounded-2xl p-3 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                {workspaceMode === 'edit'
                  ? 'Clique ou arraste diretamente sobre a imagem para apagar/cobrir uma resposta.'
                  : `Ponto ativo destacado em laranja · ${sessionScore.answered}/${activeSpotsList.length} respondidos`}
              </span>
              <span className="font-mono font-semibold text-slate-800 tabular-nums">
                {activeSlide.spots.length} {activeSlide.spots.length === 1 ? 'tarja' : 'tarjas'}
              </span>
            </div>

            <div className="flex justify-center rounded-xl border border-stone-200 bg-stone-100/80 p-1.5 sm:p-2">
              <div
                ref={stageRef}
                onPointerDown={handleStagePointerDown}
                onPointerMove={handleStagePointerMove}
                onPointerUp={handleStagePointerUp}
                data-testid="repasso-image-stage"
                className={`relative inline-block max-w-full overflow-hidden rounded-lg border-2 border-stone-300 bg-white select-none ${
                  workspaceMode === 'edit' ? 'cursor-crosshair touch-none' : ''
                }`}
              >
                <img
                  src={activeImageUrl}
                  alt={activeSlide.title}
                  draggable={false}
                  className="block max-w-full max-h-[640px] w-auto h-auto"
                />

                {/* Rendered Occlusion Masks */}
                {activeSlide.spots.map((spot, idx) => {
                  const isSelectedEdit = workspaceMode === 'edit' && selectedSpotId === spot.id;
                  const isCurrentPractice =
                    workspaceMode === 'practice' && currentPracticeSpot?.id === spot.id;
                  const outcome = outcomes[spot.id];
                  const isRevealed =
                    workspaceMode === 'practice' && (revealAllInPractice || Boolean(outcome));

                  let boxClass = '';
                  if (workspaceMode === 'edit') {
                    boxClass = peekMasksInEditor
                      ? isSelectedEdit
                        ? 'bg-orange-600/35 border-2 border-orange-600 text-slate-950 shadow-sm'
                        : 'bg-slate-900/45 border-2 border-white/90 text-white hover:bg-slate-900/55'
                      : isSelectedEdit
                      ? 'bg-orange-700 border-2 border-amber-300 text-white shadow-md'
                      : 'bg-slate-900 border-2 border-stone-200 text-white';
                  } else if (isRevealed) {
                    if (outcome?.isCorrect) {
                      boxClass = 'bg-emerald-700 border-2 border-emerald-200 text-white';
                    } else if (outcome && !outcome.isCorrect) {
                      boxClass = 'bg-rose-700 border-2 border-rose-200 text-white';
                    } else {
                      boxClass = 'bg-slate-900 border-2 border-amber-300 text-white';
                    }
                  } else if (isCurrentPractice) {
                    boxClass =
                      'bg-orange-600 border-2 border-amber-200 text-white shadow-[0_0_0_3px_rgba(234,88,12,0.45)]';
                  } else {
                    boxClass = 'bg-slate-900 border-2 border-stone-300 text-slate-100';
                  }

                  return (
                    <button
                      key={spot.id}
                      type="button"
                      data-spot-box="true"
                      onClick={() => {
                        if (workspaceMode === 'edit') {
                          setSelectedSpotId(spot.id);
                        } else {
                          const qIdx = activeSpotsList.findIndex((s) => s.id === spot.id);
                          if (qIdx >= 0) {
                            setPracticeIdx(qIdx);
                            setWrittenInput('');
                          }
                        }
                      }}
                      aria-label={
                        workspaceMode === 'edit'
                          ? `Tarja ${idx + 1}: ${spot.answer}`
                          : `Ponto oculto ${idx + 1}`
                      }
                      style={{
                        left: `${spot.xPct}%`,
                        top: `${spot.yPct}%`,
                        width: `${spot.wPct}%`,
                        height: `${spot.hPct}%`,
                      }}
                      className={`absolute rounded-lg flex items-center justify-center px-1.5 text-center overflow-hidden ${boxClass}`}
                    >
                      <span className="text-[11px] sm:text-xs font-bold leading-tight truncate">
                        {workspaceMode === 'edit'
                          ? `#${idx + 1}`
                          : isRevealed
                          ? `${outcome ? (outcome.isCorrect ? '✓ ' : '✗ ') : ''}${spot.answer}`
                          : isCurrentPractice
                          ? `? #${idx + 1}`
                          : `#${idx + 1}`}
                      </span>
                    </button>
                  );
                })}

                {/* Active drag rectangle preview */}
                {previewDragBox && (
                  <div
                    aria-hidden="true"
                    style={{
                      left: `${previewDragBox.xPct}%`,
                      top: `${previewDragBox.yPct}%`,
                      width: `${previewDragBox.wPct}%`,
                      height: `${previewDragBox.hPct}%`,
                    }}
                    className="absolute rounded-lg border-2 border-dashed border-orange-500 bg-orange-500/25 pointer-events-none"
                  />
                )}
              </div>
            </div>
          </section>

          {/* Right Panel: Editor Inspector OR Practice Interactive Console */}
          <aside className="xl:col-span-4 space-y-4">
            {workspaceMode === 'edit' ? (
              <section className="card-3d rounded-2xl p-4 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-base font-bold text-slate-900">
                    Tarjas &amp; Respostas ({activeSlide.spots.length})
                  </h2>
                  {activeSlide.spots.length > 0 && (
                    <button
                      type="button"
                      onClick={() => startPractice(practiceMode)}
                      className="btn-3d-emerald px-3 py-1.5 text-xs font-semibold rounded-lg"
                    >
                      Iniciar Repasso →
                    </button>
                  )}
                </div>

                {activeSlide.spots.length === 0 ? (
                  <p className="text-xs text-slate-600 leading-relaxed p-3 rounded-xl bg-amber-50/70 border border-amber-200">
                    Nenhuma tarja criada ainda. Arraste o mouse (ou dedo) sobre as palavras/estruturas na imagem, ou clique em <strong>Detectar Rótulos (IA)</strong> acima.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {activeSlide.spots.map((sp, idx) => (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() => setSelectedSpotId(sp.id)}
                        className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors ${
                          selectedSpotId === sp.id
                            ? 'bg-orange-600 text-white border-orange-700'
                            : 'bg-white text-slate-700 border-stone-300 hover:border-orange-400'
                        }`}
                      >
                        #{idx + 1} · {sp.answer.slice(0, 18)}
                        {sp.answer.length > 18 ? '…' : ''}
                      </button>
                    ))}
                  </div>
                )}

                {selectedSpot && (
                  <div className="pt-3 border-t border-stone-200 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-orange-700">
                        Editando Tarja #{activeSlide.spots.findIndex((s) => s.id === selectedSpot.id) + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteSpot(selectedSpot.id)}
                        aria-label="Excluir tarja selecionada"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-800"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Remover
                      </button>
                    </div>

                    <div>
                      <label
                        htmlFor="repasso-spot-answer"
                        className="block text-[11px] font-bold text-slate-700 mb-1"
                      >
                        Resposta correta (oculta pela tarja)
                      </label>
                      <input
                        id="repasso-spot-answer"
                        type="text"
                        value={selectedSpot.answer}
                        onChange={(e) =>
                          handleUpdateSpot(selectedSpot.id, { answer: e.target.value })
                        }
                        placeholder="Ex: Epitélio Pseudoestratificado Ciliado"
                        className="well-3d w-full px-3 py-2 text-xs text-slate-900 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="repasso-spot-hint"
                        className="block text-[11px] font-bold text-slate-700 mb-1"
                      >
                        Dica rápida (opcional)
                      </label>
                      <input
                        id="repasso-spot-hint"
                        type="text"
                        value={selectedSpot.hint ?? ''}
                        onChange={(e) =>
                          handleUpdateSpot(selectedSpot.id, { hint: e.target.value })
                        }
                        placeholder="Ex: Presente na traqueia com células caliciformes"
                        className="well-3d w-full px-3 py-2 text-xs text-slate-900 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="repasso-spot-distractors"
                        className="block text-[11px] font-bold text-slate-700 mb-1"
                      >
                        4 opções erradas (opcional — uma por linha; se vazio, usamos o material do caderno)
                      </label>
                      <textarea
                        id="repasso-spot-distractors"
                        rows={3}
                        value={(selectedSpot.distractors || []).join('\n')}
                        onChange={(e) =>
                          handleUpdateSpot(selectedSpot.id, {
                            distractors: e.target.value
                              .split('\n')
                              .map((line) => line.trim())
                              .filter(Boolean)
                              .slice(0, 4),
                          })
                        }
                        placeholder={'Epitélio Simples Pavimentoso\nCartilagem Elástica\nTecido Muscular Liso\nLâmina Própria'}
                        className="well-3d w-full px-3 py-2 text-xs text-slate-900 rounded-xl resize-y focus:outline-none focus:ring-2 focus:ring-orange-500"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label
                          htmlFor="repasso-spot-x"
                          className="block text-[10px] font-bold text-slate-600 mb-1"
                        >
                          Posição X ({Math.round(selectedSpot.xPct)}%)
                        </label>
                        <input
                          id="repasso-spot-x"
                          type="range"
                          min={0}
                          max={Math.max(0, 100 - Math.round(selectedSpot.wPct))}
                          value={Math.round(selectedSpot.xPct)}
                          onChange={(e) =>
                            handleUpdateSpot(selectedSpot.id, { xPct: Number(e.target.value) })
                          }
                          className="w-full accent-orange-600"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="repasso-spot-y"
                          className="block text-[10px] font-bold text-slate-600 mb-1"
                        >
                          Posição Y ({Math.round(selectedSpot.yPct)}%)
                        </label>
                        <input
                          id="repasso-spot-y"
                          type="range"
                          min={0}
                          max={Math.max(0, 100 - Math.round(selectedSpot.hPct))}
                          value={Math.round(selectedSpot.yPct)}
                          onChange={(e) =>
                            handleUpdateSpot(selectedSpot.id, { yPct: Number(e.target.value) })
                          }
                          className="w-full accent-orange-600"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="repasso-spot-w"
                          className="block text-[10px] font-bold text-slate-600 mb-1"
                        >
                          Largura ({Math.round(selectedSpot.wPct)}%)
                        </label>
                        <input
                          id="repasso-spot-w"
                          type="range"
                          min={5}
                          max={60}
                          value={Math.round(selectedSpot.wPct)}
                          onChange={(e) =>
                            handleUpdateSpot(selectedSpot.id, { wPct: Number(e.target.value) })
                          }
                          className="w-full accent-orange-600"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="repasso-spot-h"
                          className="block text-[10px] font-bold text-slate-600 mb-1"
                        >
                          Altura ({Math.round(selectedSpot.hPct)}%)
                        </label>
                        <input
                          id="repasso-spot-h"
                          type="range"
                          min={4}
                          max={40}
                          value={Math.round(selectedSpot.hPct)}
                          onChange={(e) =>
                            handleUpdateSpot(selectedSpot.id, { hPct: Number(e.target.value) })
                          }
                          className="w-full accent-orange-600"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </section>
            ) : (
              <section className="card-3d rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-teal-800">
                    {practiceMode === 'write' ? 'Modo Reescrever' : 'Modo 5 Opções (A–E)'} · Ponto{' '}
                    {Math.min(practiceIdx + 1, activeSpotsList.length)} de {activeSpotsList.length}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={practiceIdx === 0}
                      onClick={() => {
                        setPracticeIdx((i) => Math.max(0, i - 1));
                        setWrittenInput('');
                      }}
                      aria-label="Ponto anterior"
                      className="p-1.5 rounded-lg border border-stone-300 bg-white disabled:opacity-40"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={practiceIdx >= activeSpotsList.length - 1}
                      onClick={handleNextPracticeSpot}
                      aria-label="Próximo ponto"
                      className="p-1.5 rounded-lg border border-stone-300 bg-white disabled:opacity-40"
                    >
                      <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {currentPracticeSpot && (
                  <div className="space-y-3">
                    <div className="p-3 rounded-xl bg-amber-50/75 border border-amber-200 space-y-1">
                      <p className="font-display text-sm font-bold text-slate-900">
                        O que está oculto no ponto #{activeSlide.spots.findIndex((s) => s.id === currentPracticeSpot.id) + 1}?
                      </p>
                      {currentPracticeSpot.hint && (
                        <p className="text-[11px] text-slate-600 flex items-center gap-1">
                          <HelpCircle className="w-3.5 h-3.5 text-orange-600 shrink-0" aria-hidden="true" />
                          Dica: {currentPracticeSpot.hint}
                        </p>
                      )}
                    </div>

                    {practiceMode === 'write' ? (
                      <form onSubmit={handleSubmitWritten} className="space-y-2.5">
                        <input
                          type="text"
                          value={writtenInput}
                          disabled={Boolean(activeOutcome)}
                          onChange={(e) => setWrittenInput(e.target.value)}
                          placeholder="Escreva o nome da estrutura..."
                          aria-label="Digite sua resposta para o ponto oculto"
                          className="well-3d w-full px-3.5 py-2.5 text-sm text-slate-900 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:opacity-75"
                        />
                        {!activeOutcome && (
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="submit"
                              disabled={!writtenInput.trim()}
                              className="btn-3d-primary flex-1 py-2 px-4 text-xs font-semibold rounded-xl disabled:opacity-45"
                            >
                              Verificar Resposta
                            </button>
                            <button
                              type="button"
                              onClick={handleRevealWritten}
                              className="btn-3d-secondary py-2 px-3 text-xs font-semibold rounded-xl"
                            >
                              Revelar
                            </button>
                          </div>
                        )}
                      </form>
                    ) : (
                      <div className="space-y-2">
                        {currentSpotOptions.options.map((opt, oIdx) => {
                          const letter = String.fromCharCode(65 + oIdx);
                          const isChosen = activeOutcome?.userAnswer === opt;
                          const isCorrectOption = oIdx === currentSpotOptions.correctIndex;

                          let btnStyle =
                            'bg-white border-stone-300 text-slate-800 hover:border-orange-500 hover:bg-amber-50/40';
                          if (activeOutcome) {
                            if (isCorrectOption) {
                              btnStyle = 'bg-emerald-50 border-emerald-500 text-emerald-950 font-semibold';
                            } else if (isChosen && !activeOutcome.isCorrect) {
                              btnStyle = 'bg-rose-50 border-rose-400 text-rose-900';
                            } else {
                              btnStyle = 'bg-white border-stone-200 text-slate-500 opacity-75';
                            }
                          }

                          return (
                            <button
                              key={`${currentPracticeSpot.id}-opt-${oIdx}`}
                              type="button"
                              disabled={Boolean(activeOutcome)}
                              onClick={() => handleSelectMcOption(opt, oIdx)}
                              className={`w-full text-left px-3.5 py-2.5 text-xs rounded-xl border-2 transition-colors flex items-center gap-2.5 ${btnStyle}`}
                            >
                              <span className="font-mono font-bold text-slate-700 shrink-0">
                                {letter})
                              </span>
                              <span className="flex-1 leading-snug">{opt}</span>
                              {activeOutcome && isCorrectOption && (
                                <Check className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                              )}
                              {activeOutcome && isChosen && !activeOutcome.isCorrect && (
                                <X className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Outcome feedback */}
                    {activeOutcome && (
                      <div
                        className={`p-3 rounded-xl border text-xs space-y-2 ${
                          activeOutcome.isCorrect
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                            : 'bg-rose-50 border-rose-300 text-rose-950'
                        }`}
                      >
                        <p className="font-bold">
                          {activeOutcome.isCorrect
                            ? 'Correto!'
                            : `Resposta esperada: ${currentPracticeSpot.answer}`}
                        </p>
                        {!activeOutcome.isCorrect && practiceMode === 'write' && (
                          <button
                            type="button"
                            onClick={() => handleOverrideCorrect(currentPracticeSpot.id)}
                            className="text-[11px] font-semibold underline text-emerald-800"
                          >
                            Escrevi sinônimo certo (considerar acerto)
                          </button>
                        )}
                        {practiceIdx < activeSpotsList.length - 1 && (
                          <button
                            type="button"
                            onClick={handleNextPracticeSpot}
                            className="btn-3d-primary w-full py-2 text-xs font-semibold rounded-xl"
                          >
                            Próximo ponto →
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* End-of-slide Score Card */}
                {isSessionFinished && (
                  <div className="pt-3 border-t border-stone-200 space-y-3">
                    <div className="p-3.5 rounded-xl bg-gradient-to-r from-emerald-50 to-amber-50 border border-emerald-300 space-y-1">
                      <p className="text-xs font-bold text-emerald-900">
                        Repasso concluído nesta lâmina!
                      </p>
                      <p className="font-display text-lg font-bold text-slate-900 tabular-nums">
                        {sessionScore.correct} / {sessionScore.total} acertos ({sessionScore.accuracyPct}%)
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {sessionScore.missedSpotIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            startPractice(practiceMode, sessionScore.missedSpotIds)
                          }
                          className="btn-3d-coral flex-1 py-2 px-3 text-xs font-semibold rounded-xl whitespace-nowrap"
                        >
                          Refazer erros ({sessionScore.missedSpotIds.length})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          startPractice(practiceMode === 'write' ? 'mc5' : 'write')
                        }
                        className="btn-3d-secondary flex-1 py-2 px-3 text-xs font-semibold rounded-xl whitespace-nowrap"
                      >
                        {practiceMode === 'write' ? 'Testar 5 Opções' : 'Testar Reescrever'}
                      </button>
                    </div>
                  </div>
                )}
              </section>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
