import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  FileText,
  HelpCircle,
  ImagePlus,
  Images,
  Keyboard,
  Layers,
  ListChecks,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  ScanSearch,
  Shuffle,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { Flashcard, SourceType, StudyNotebook, StudySource } from '../types/study';
import {
  buildFiveOptionsForSpot,
  buildMultiSlidePracticeQueue,
  buildShuffledTranscribedBank,
  computeRepassoSessionScore,
  evaluateWrittenRepassoAnswer,
  loadStoredRepassoSlides,
  maskAnswersInTranscription,
  normalizeDragBox,
  saveStoredRepassoSlides,
  type ImageOcclusionSpot,
  type ImageRepassoPracticeMode,
  type ImageRepassoSlide,
  type PracticeQueueEntry,
  type RepassoSpotOutcome,
} from '../utils/imageRepasso';
import {
  buildCompressedImagePreview,
  detectSourceTypeFromFilename,
  formatFriendlySourceError,
  safeReadApiJson,
} from '../utils/fileParser';
import { buildBoundedSourcesTextForRoute } from '../utils/pdfTextHelpers';
import {
  nextSorteadorDraw,
  type PdfSorteadorMode,
} from '../utils/pdfImageHelpers';
import {
  formatPageSelectionList,
  parsePageRangeSelection,
  togglePageInSelection,
} from '../utils/pdfPageSelection';
import {
  openPdfDocumentSession,
  type EmbeddedPdfImagePreview,
  type EmbeddedPdfImageRef,
  type PdfDocumentSession,
  type PdfPagePreview,
  type RenderedPdfSlidePage,
} from '../utils/pdfToImages';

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
type QuizScopeMode = 'current' | 'selected';

const PDF_PICKER_WINDOW_SIZE = 24;

interface SorteioHistoryEntry {
  key: string;
  title: string;
  thumbDataUrl: string;
  caption: string;
}

interface ActivePdfLibraryState {
  file: File;
  session: PdfDocumentSession;
  totalPdfPages: number;
  embeddedImages: EmbeddedPdfImageRef[];
  drawMode: PdfSorteadorMode;
  allowRepeat: boolean;
  remainingImageIds: string[];
  remainingPageNumbers: number[];
  lastDrawCaption: string | null;
  history: SorteioHistoryEntry[];
}

interface PendingPdfPickState {
  file: File;
  session: PdfDocumentSession;
  totalPdfPages: number;
  pickMode: PdfSorteadorMode;
  embeddedImages: EmbeddedPdfImageRef[];
  embeddedPreviewsById: Record<string, EmbeddedPdfImagePreview>;
  embeddedWindowStart: number;
  selectedEmbeddedIds: string[];
  previewsByPage: Record<number, PdfPagePreview>;
  windowStartPage: number;
  isLoadingWindow: boolean;
  selectedPages: number[];
  rangeInput: string;
  modalError: string | null;
}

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
  const activePdfSessionRef = useRef<PdfDocumentSession | null>(null);

  const [slides, setSlides] = useState<ImageRepassoSlide[]>(() =>
    loadStoredRepassoSlides(notebook.id)
  );
  const [activeSlideId, setActiveSlideId] = useState<string | null>(null);
  const [selectedQuizSlideIds, setSelectedQuizSlideIds] = useState<string[]>(() =>
    loadStoredRepassoSlides(notebook.id).map((s) => s.id)
  );
  const [quizScope, setQuizScope] = useState<QuizScopeMode>('current');
  const [workspaceMode, setWorkspaceMode] = useState<RepassoWorkspaceMode>(() => {
    const initial = loadStoredRepassoSlides(notebook.id)[0];
    return initial && initial.spots.length > 0 ? 'practice' : 'edit';
  });
  const [practiceMode, setPracticeMode] = useState<ImageRepassoPracticeMode>('mc5');
  const [selectedSpotId, setSelectedSpotId] = useState<string | null>(null);
  const [peekMasksInEditor, setPeekMasksInEditor] = useState(false);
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

  // PDF Page / Embedded Image Picker & Sorteador state
  const [pendingPdfPick, setPendingPdfPick] = useState<PendingPdfPickState | null>(null);
  const [activePdfLibrary, setActivePdfLibrary] = useState<ActivePdfLibraryState | null>(null);
  const [pdfScanProgress, setPdfScanProgress] = useState<{ current: number; total: number; found: number } | null>(null);
  const [slideSorteioRemainingIds, setSlideSorteioRemainingIds] = useState<string[]>([]);
  const [slideSorteioAllowRepeat, setSlideSorteioAllowRepeat] = useState(false);
  const [slideSorteioCaption, setSlideSorteioCaption] = useState<string | null>(null);
  const [isDrawingRandom, setIsDrawingRandom] = useState(false);

  // Async AI detection & upload status
  const [isUploading, setIsUploading] = useState(false);
  const [uploadStatusMsg, setUploadStatusMsg] = useState<string | null>(null);
  const [isDetectingAi, setIsDetectingAi] = useState(false);
  const [showFullTranscript, setShowFullTranscript] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const autoErasedSlideIdsRef = useRef<Set<string>>(new Set());
  const pageTextHintsByTitleRef = useRef<Record<string, string>>({});
  const knownSourceIdsRef = useRef<Set<string>>(
    new Set(
      loadStoredRepassoSlides(notebook.id)
        .map((s) => s.sourceId)
        .filter((id): id is string => Boolean(id))
    )
  );

  // Reload stored slides when switching notebooks
  useEffect(() => {
    const loaded = loadStoredRepassoSlides(notebook.id);
    knownSourceIdsRef.current = new Set(
      loaded.map((s) => s.sourceId).filter((id): id is string => Boolean(id))
    );
    setSlides(loaded);
    setActiveSlideId(loaded[0]?.id ?? null);
    setSelectedQuizSlideIds(loaded.map((s) => s.id));
    setQuizScope('current');
    setSelectedSpotId(loaded[0]?.spots[0]?.id ?? null);
    setWorkspaceMode(loaded[0] && loaded[0].spots.length > 0 ? 'practice' : 'edit');
    setPracticeMode('mc5');
    setOutcomes({});
    setPracticeIdx(0);
    setPracticeQueueIds(null);
    setWrittenInput('');
    setRevealAllInPractice(false);
    setShowFullTranscript(false);
    setPendingPdfPick(null);
    setActivePdfLibrary(null);
    setSlideSorteioRemainingIds(loaded.map((s) => s.id));
    setSlideSorteioCaption(null);
    if (activePdfSessionRef.current) {
      activePdfSessionRef.current.close();
      activePdfSessionRef.current = null;
    }
  }, [notebook.id]);

  // Ensure open PDF session is cleaned up only on unmount
  useEffect(() => {
    return () => {
      if (activePdfSessionRef.current) {
        activePdfSessionRef.current.close();
        activePdfSessionRef.current = null;
      }
    };
  }, []);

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
    const missingSources = imageSources.filter(
      (src) => !knownSourceIdsRef.current.has(src.id) && !dismissedSet.has(src.id)
    );
    if (missingSources.length === 0) return;

    const nowIso = new Date().toISOString();
    const newSlides: ImageRepassoSlide[] = missingSources.map((src) => {
      knownSourceIdsRef.current.add(src.id);
      const hintFromTitle = pageTextHintsByTitleRef.current[src.title] || '';
      return {
        id: `repasso-${src.id}`,
        notebookId: notebook.id,
        sourceId: src.id,
        title: src.title,
        spots: [],
        pageTextHint: hintFromTitle || undefined,
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
      };
    });

    const newIds = newSlides.map((s) => s.id);
    setSlides((prev) => {
      const existingIds = new Set(prev.map((s) => s.id));
      const uniqueNew = newSlides.filter((s) => !existingIds.has(s.id));
      return uniqueNew.length > 0 ? [...prev, ...uniqueNew] : prev;
    });
    setSelectedQuizSlideIds((prev) => Array.from(new Set([...prev, ...newIds])));

    if (pendingSelectNewRef.current && newIds[0]) {
      pendingSelectNewRef.current = false;
      setActiveSlideId(newIds[0]);
      setWorkspaceMode('edit');
      setSelectedSpotId(null);
      setShowFullTranscript(false);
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
    window.setTimeout(() => setNoticeMsg(null), 3800);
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

  const addRenderedPageToWorkspace = async (
    rendered: RenderedPdfSlidePage,
    fileName: string
  ): Promise<void> => {
    const existingSlide = slides.find((s) => s.title === rendered.title);
    if (existingSlide) {
      setActiveSlideId(existingSlide.id);
      setSelectedSpotId(existingSlide.spots[0]?.id ?? null);
      setWorkspaceMode(existingSlide.spots.length > 0 ? 'practice' : 'edit');
      setOutcomes({});
      setPracticeIdx(0);
      setPracticeQueueIds(null);
      return;
    }

    if (rendered.pageTextHint) {
      pageTextHintsByTitleRef.current[rendered.title] = rendered.pageTextHint;
    }
    const sourceTextBody = rendered.pageTextHint
      ? `Página ${rendered.pageNumber} do PDF (${fileName}):\n${rendered.pageTextHint}`
      : `Imagem da página ${rendered.pageNumber} de repasso (${notebook.subject}): ${rendered.title}`;

    pendingSelectNewRef.current = true;
    await onAddSource({
      title: rendered.title,
      sourceType: 'image',
      content: sourceTextBody,
      wordCount: Math.max(6, sourceTextBody.split(/\s+/).length),
      previewDataUrl: rendered.dataUrl,
    });
  };

  const importChosenPdfPages = async (
    file: File,
    pageNumbers: number[],
    existingSession?: PdfDocumentSession
  ) => {
    if (pageNumbers.length === 0) return;
    setErrorMsg(null);
    setIsUploading(true);
    const shouldCloseTemporary = !existingSession;
    const session = existingSession ?? (await openPdfDocumentSession(file));
    try {
      const pages: RenderedPdfSlidePage[] = await session.renderSelectedPages(pageNumbers, {
        maxDim: 1600,
        onProgress: (done, total, pageNum) => {
          setUploadStatusMsg(
            `Preparando página ${pageNum} (${done} de ${total} selecionadas)...`
          );
        },
      });

      if (pages.length === 0) {
        setErrorMsg('Nenhuma página válida foi importada.');
        return;
      }

      for (const page of [...pages].reverse()) {
        await addRenderedPageToWorkspace(page, file.name);
      }

      if (pages.length > 1) {
        setQuizScope('selected');
      }

      showNotice(
        `${
          pages.length === 1
            ? '1 página selecionada importada'
            : `${pages.length} páginas selecionadas importadas`
        }! Apagando textos e gerando transcrição...`
      );
    } catch (err) {
      setErrorMsg(formatFriendlySourceError(err, 'Erro ao importar páginas do PDF.'));
    } finally {
      if (shouldCloseTemporary) {
        session.close();
      }
      setIsUploading(false);
      setUploadStatusMsg(null);
    }
  };

  const importChosenEmbeddedImages = async (
    file: File,
    refs: EmbeddedPdfImageRef[],
    session: PdfDocumentSession
  ) => {
    if (refs.length === 0) return;
    setErrorMsg(null);
    setIsUploading(true);
    try {
      const renderedList: RenderedPdfSlidePage[] = [];
      for (let i = 0; i < refs.length; i += 1) {
        const ref = refs[i];
        setUploadStatusMsg(
          `Extraindo imagem ${i + 1} de ${refs.length} (Pág. ${ref.pageNumber})...`
        );
        const rendered = await session.renderEmbeddedImage(ref, {
          maxDim: 1800,
          jpegQuality: 0.9,
        });
        if (rendered) {
          renderedList.push(rendered);
        }
      }

      if (renderedList.length === 0) {
        setErrorMsg('Não foi possível extrair as imagens selecionadas deste PDF.');
        return;
      }

      for (const item of [...renderedList].reverse()) {
        await addRenderedPageToWorkspace(item, file.name);
      }

      if (renderedList.length > 1) {
        setQuizScope('selected');
      }

      showNotice(
        `${
          renderedList.length === 1
            ? '1 imagem extraída do PDF'
            : `${renderedList.length} imagens extraídas do PDF`
        }! Apagando textos e gerando transcrição...`
      );
    } catch (err) {
      setErrorMsg(formatFriendlySourceError(err, 'Erro ao extrair imagens embutidas do PDF.'));
    } finally {
      setIsUploading(false);
      setUploadStatusMsg(null);
    }
  };

  const handleUploadSlides = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (fileList.length === 0) return;

    setErrorMsg(null);
    setIsUploading(true);
    setUploadStatusMsg(null);
    setPdfScanProgress(null);
    try {
      let uploadedImagesCount = 0;
      let openedPickerForPdf = false;

      for (const file of fileList) {
        const detectedType = detectSourceTypeFromFilename(file.name, file.type);

        if (detectedType === 'pdf') {
          setUploadStatusMsg(`Lendo PDF "${file.name}" e localizando imagens...`);
          if (activePdfSessionRef.current) {
            activePdfSessionRef.current.close();
            activePdfSessionRef.current = null;
          }
          const session = await openPdfDocumentSession(file);
          activePdfSessionRef.current = session;
          const totalPdfPages = session.totalPdfPages;

          const embeddedImages = await session.scanEmbeddedImages({
            minDim: 80,
            onProgress: (current, total, found) => {
              setPdfScanProgress({ current, total, found });
              setUploadStatusMsg(
                `Escaneando página ${current} de ${total} (${found} ${
                  found === 1 ? 'imagem encontrada' : 'imagens encontradas'
                })...`
              );
            },
          });
          setPdfScanProgress(null);

          const defaultDrawMode: PdfSorteadorMode =
            embeddedImages.length > 0 ? 'img' : 'page';
          const pagePool = Array.from({ length: totalPdfPages }, (_, idx) => idx + 1);

          setActivePdfLibrary({
            file,
            session,
            totalPdfPages,
            embeddedImages,
            drawMode: defaultDrawMode,
            allowRepeat: false,
            remainingImageIds: embeddedImages.map((img) => img.id),
            remainingPageNumbers: pagePool,
            lastDrawCaption:
              embeddedImages.length > 0
                ? `${embeddedImages.length} ${
                    embeddedImages.length === 1 ? 'imagem encontrada' : 'imagens encontradas'
                  } em ${totalPdfPages} ${totalPdfPages === 1 ? 'página' : 'páginas'}.`
                : `Nenhuma imagem embutida encontrada em ${totalPdfPages} ${
                    totalPdfPages === 1 ? 'página' : 'páginas'
                  }. Usando páginas inteiras.`,
            history: [],
          });

          if (totalPdfPages <= 1 && embeddedImages.length <= 1) {
            if (embeddedImages.length === 1) {
              await importChosenEmbeddedImages(file, [embeddedImages[0]], session);
            } else {
              await importChosenPdfPages(file, [1], session);
            }
            uploadedImagesCount += 1;
          } else {
            let embeddedPreviewsById: Record<string, EmbeddedPdfImagePreview> = {};
            let previewsByPage: Record<number, PdfPagePreview> = {};

            if (defaultDrawMode === 'img') {
              const firstEmbedded = embeddedImages.slice(0, PDF_PICKER_WINDOW_SIZE);
              const renderedPreviews = await session.renderEmbeddedImagePreviews(firstEmbedded, 340);
              for (const p of renderedPreviews) {
                embeddedPreviewsById[p.ref.id] = p;
              }
            } else {
              const firstPages = await session.renderPreviewWindow(1, PDF_PICKER_WINDOW_SIZE, 340);
              for (const p of firstPages) {
                previewsByPage[p.pageNumber] = p;
              }
            }

            const defaultPages = Array.from(
              { length: Math.min(totalPdfPages, 6) },
              (_, idx) => idx + 1
            );
            const defaultEmbedded = embeddedImages
              .slice(0, Math.min(embeddedImages.length, 6))
              .map((img) => img.id);

            setPendingPdfPick({
              file,
              session,
              totalPdfPages,
              pickMode: defaultDrawMode,
              embeddedImages,
              embeddedPreviewsById,
              embeddedWindowStart: 0,
              selectedEmbeddedIds: defaultEmbedded,
              previewsByPage,
              windowStartPage: 1,
              isLoadingWindow: false,
              selectedPages: defaultPages,
              rangeInput: formatPageSelectionList(defaultPages),
              modalError: null,
            });
            openedPickerForPdf = true;
          }
          continue;
        }

        if (detectedType !== 'image') continue;
        setUploadStatusMsg(`Preparando imagem "${file.name}"...`);
        const compressed = await buildCompressedImagePreview(file, 1600, 0.88);
        const dataUrl = compressed || (await readFileAsDataUrl(file));
        const cleanTitle = file.name.replace(/\.[^.]+$/, '') || `Lâmina ${slides.length + 1}`;
        pendingSelectNewRef.current = true;
        uploadedImagesCount += 1;

        await onAddSource({
          title: cleanTitle,
          sourceType: 'image',
          content: `Imagem de repasso (${notebook.subject}): ${cleanTitle}`,
          wordCount: 6,
          previewDataUrl: dataUrl,
        });
      }

      if (uploadedImagesCount === 0 && !openedPickerForPdf) {
        setErrorMsg('Selecione um PDF ou imagem válida (PDF, PNG, JPG, WEBP ou HEIC).');
      } else if (uploadedImagesCount > 0 && !openedPickerForPdf) {
        showNotice(
          `${
            uploadedImagesCount === 1
              ? '1 imagem adicionada'
              : `${uploadedImagesCount} imagens adicionadas`
          } ao repasso! Apagando textos e gerando transcrição...`
        );
      }
    } catch (err) {
      setErrorMsg(formatFriendlySourceError(err, 'Erro ao carregar PDF ou imagem.'));
    } finally {
      setPdfScanProgress(null);
      setIsUploading(false);
      setUploadStatusMsg(null);
    }
  };

  const loadPdfPreviewWindow = async (targetStartPage: number) => {
    if (!pendingPdfPick) return;
    const clampedStart =
      Math.floor(
        (Math.max(1, Math.min(pendingPdfPick.totalPdfPages, targetStartPage)) - 1) /
          PDF_PICKER_WINDOW_SIZE
      ) *
        PDF_PICKER_WINDOW_SIZE +
      1;
    const endPage = Math.min(
      pendingPdfPick.totalPdfPages,
      clampedStart + PDF_PICKER_WINDOW_SIZE - 1
    );

    let allCached = true;
    for (let p = clampedStart; p <= endPage; p += 1) {
      if (!pendingPdfPick.previewsByPage[p]) {
        allCached = false;
        break;
      }
    }

    if (allCached) {
      setPendingPdfPick((prev) =>
        prev ? { ...prev, windowStartPage: clampedStart, modalError: null } : null
      );
      return;
    }

    const activeSession = pendingPdfPick.session;
    setPendingPdfPick((prev) =>
      prev
        ? { ...prev, windowStartPage: clampedStart, isLoadingWindow: true, modalError: null }
        : null
    );
    try {
      const previews = await activeSession.renderPreviewWindow(
        clampedStart,
        PDF_PICKER_WINDOW_SIZE,
        340
      );
      setPendingPdfPick((prev) => {
        if (!prev || prev.session !== activeSession) return prev;
        const nextMap = { ...prev.previewsByPage };
        for (const p of previews) {
          nextMap[p.pageNumber] = p;
        }
        return {
          ...prev,
          previewsByPage: nextMap,
          isLoadingWindow: false,
          modalError: null,
        };
      });
    } catch (err) {
      setPendingPdfPick((prev) =>
        prev
          ? {
              ...prev,
              isLoadingWindow: false,
              modalError: formatFriendlySourceError(err, 'Erro ao carregar prévia dessas páginas.'),
            }
          : null
      );
    }
  };

  const loadEmbeddedPreviewWindow = async (targetStartIdx: number) => {
    if (!pendingPdfPick) return;
    const total = pendingPdfPick.embeddedImages.length;
    if (total === 0) return;

    const clampedStart =
      Math.floor(Math.max(0, Math.min(total - 1, targetStartIdx)) / PDF_PICKER_WINDOW_SIZE) *
      PDF_PICKER_WINDOW_SIZE;
    const windowRefs = pendingPdfPick.embeddedImages.slice(
      clampedStart,
      clampedStart + PDF_PICKER_WINDOW_SIZE
    );
    const missingRefs = windowRefs.filter((r) => !pendingPdfPick.embeddedPreviewsById[r.id]);

    if (missingRefs.length === 0) {
      setPendingPdfPick((prev) =>
        prev ? { ...prev, embeddedWindowStart: clampedStart, modalError: null } : null
      );
      return;
    }

    const activeSession = pendingPdfPick.session;
    setPendingPdfPick((prev) =>
      prev
        ? { ...prev, embeddedWindowStart: clampedStart, isLoadingWindow: true, modalError: null }
        : null
    );
    try {
      const rendered = await activeSession.renderEmbeddedImagePreviews(missingRefs, 340);
      setPendingPdfPick((prev) => {
        if (!prev || prev.session !== activeSession) return prev;
        const nextMap = { ...prev.embeddedPreviewsById };
        for (const p of rendered) {
          nextMap[p.ref.id] = p;
        }
        return {
          ...prev,
          embeddedPreviewsById: nextMap,
          isLoadingWindow: false,
          modalError: null,
        };
      });
    } catch (err) {
      setPendingPdfPick((prev) =>
        prev
          ? {
              ...prev,
              isLoadingWindow: false,
              modalError: formatFriendlySourceError(err, 'Erro ao carregar prévia dessas imagens.'),
            }
          : null
      );
    }
  };

  const handleSwitchPdfModalMode = (nextMode: PdfSorteadorMode) => {
    if (!pendingPdfPick) return;
    setPendingPdfPick((prev) =>
      prev ? { ...prev, pickMode: nextMode, modalError: null } : null
    );
    if (nextMode === 'img') {
      void loadEmbeddedPreviewWindow(pendingPdfPick.embeddedWindowStart);
    } else {
      void loadPdfPreviewWindow(pendingPdfPick.windowStartPage);
    }
  };

  const closePdfPickerModal = () => {
    setPendingPdfPick(null);
  };

  const handleOpenActivePdfModal = () => {
    if (!activePdfLibrary) return;
    const defaultMode: PdfSorteadorMode =
      activePdfLibrary.embeddedImages.length > 0 ? activePdfLibrary.drawMode : 'page';
    const defaultPages = Array.from(
      { length: Math.min(activePdfLibrary.totalPdfPages, 6) },
      (_, idx) => idx + 1
    );
    const defaultEmbedded = activePdfLibrary.embeddedImages
      .slice(0, Math.min(activePdfLibrary.embeddedImages.length, 6))
      .map((img) => img.id);

    setPendingPdfPick({
      file: activePdfLibrary.file,
      session: activePdfLibrary.session,
      totalPdfPages: activePdfLibrary.totalPdfPages,
      pickMode: defaultMode,
      embeddedImages: activePdfLibrary.embeddedImages,
      embeddedPreviewsById: {},
      embeddedWindowStart: 0,
      selectedEmbeddedIds: defaultEmbedded,
      previewsByPage: {},
      windowStartPage: 1,
      isLoadingWindow: true,
      selectedPages: defaultPages,
      rangeInput: formatPageSelectionList(defaultPages),
      modalError: null,
    });

    if (defaultMode === 'img' && activePdfLibrary.embeddedImages.length > 0) {
      void activePdfLibrary.session
        .renderEmbeddedImagePreviews(
          activePdfLibrary.embeddedImages.slice(0, PDF_PICKER_WINDOW_SIZE),
          340
        )
        .then((rendered) => {
          setPendingPdfPick((prev) => {
            if (!prev || prev.session !== activePdfLibrary.session) return prev;
            const map: Record<string, EmbeddedPdfImagePreview> = {};
            for (const p of rendered) map[p.ref.id] = p;
            return { ...prev, embeddedPreviewsById: map, isLoadingWindow: false };
          });
        })
        .catch(() => {
          setPendingPdfPick((prev) => (prev ? { ...prev, isLoadingWindow: false } : null));
        });
    } else {
      void activePdfLibrary.session
        .renderPreviewWindow(1, PDF_PICKER_WINDOW_SIZE, 340)
        .then((previews) => {
          setPendingPdfPick((prev) => {
            if (!prev || prev.session !== activePdfLibrary.session) return prev;
            const map: Record<number, PdfPagePreview> = {};
            for (const p of previews) map[p.pageNumber] = p;
            return { ...prev, previewsByPage: map, isLoadingWindow: false };
          });
        })
        .catch(() => {
          setPendingPdfPick((prev) => (prev ? { ...prev, isLoadingWindow: false } : null));
        });
    }
  };

  const handleConfirmPdfPagePicker = async () => {
    if (!pendingPdfPick) return;
    const {
      file,
      pickMode,
      selectedPages,
      selectedEmbeddedIds,
      embeddedImages,
      session,
    } = pendingPdfPick;

    if (pickMode === 'img') {
      const chosenRefs = embeddedImages.filter((ref) => selectedEmbeddedIds.includes(ref.id));
      if (chosenRefs.length === 0) return;
      setPendingPdfPick(null);
      await importChosenEmbeddedImages(file, chosenRefs, session);
      return;
    }

    if (selectedPages.length === 0) return;
    setPendingPdfPick(null);
    await importChosenPdfPages(file, selectedPages, session);
  };

  const handleSortearRandomImage = async (overrideMode?: PdfSorteadorMode) => {
    if (isDrawingRandom || isUploading) return;
    setErrorMsg(null);

    if (activePdfLibrary) {
      const effectiveMode: PdfSorteadorMode =
        (overrideMode ?? activePdfLibrary.drawMode) === 'img' &&
        activePdfLibrary.embeddedImages.length > 0
          ? 'img'
          : 'page';

      setIsDrawingRandom(true);
      try {
        if (effectiveMode === 'img' && activePdfLibrary.embeddedImages.length > 0) {
          const draw = nextSorteadorDraw({
            items: activePdfLibrary.embeddedImages,
            remainingIds: activePdfLibrary.remainingImageIds,
            allowRepeat: activePdfLibrary.allowRepeat,
            getId: (item) => item.id,
          });
          if (!draw.picked) return;
          const picked = draw.picked;
          setUploadStatusMsg(
            `Sorteando imagem da página ${picked.pageNumber} (${picked.width}×${picked.height} px)...`
          );
          const rendered = await activePdfLibrary.session.renderEmbeddedImage(picked, {
            maxDim: 1800,
            jpegQuality: 0.9,
          });
          if (!rendered) {
            throw new Error('Não foi possível extrair essa imagem sorteada do PDF.');
          }

          const caption = `Imagem da página ${picked.pageNumber} (${picked.width}×${picked.height} px). ${
            activePdfLibrary.allowRepeat
              ? 'Repetição permitida.'
              : `Restam ${draw.remainingCount} sem repetir.`
          }`;

          setActivePdfLibrary((prev) =>
            prev
              ? {
                  ...prev,
                  drawMode: 'img',
                  remainingImageIds: draw.nextRemainingIds,
                  lastDrawCaption: caption,
                  history: [
                    {
                      key: picked.id,
                      title: rendered.title,
                      thumbDataUrl: rendered.dataUrl,
                      caption,
                    },
                    ...prev.history.filter((h) => h.title !== rendered.title),
                  ].slice(0, 24),
                }
              : null
          );
          setPendingPdfPick(null);
          await addRenderedPageToWorkspace(rendered, activePdfLibrary.file.name);
          showNotice(caption);
        } else {
          const allPages = Array.from(
            { length: activePdfLibrary.totalPdfPages },
            (_, idx) => idx + 1
          );
          const draw = nextSorteadorDraw({
            items: allPages,
            remainingIds: activePdfLibrary.remainingPageNumbers.map(String),
            allowRepeat: activePdfLibrary.allowRepeat,
            getId: (p) => String(p),
          });
          if (draw.picked == null) return;
          const pageNum = draw.picked;
          setUploadStatusMsg(`Sorteando página ${pageNum} inteira...`);
          const renderedPages = await activePdfLibrary.session.renderSelectedPages([pageNum], {
            maxDim: 1600,
          });
          const rendered = renderedPages[0];
          if (!rendered) {
            throw new Error(`Falha ao renderizar página ${pageNum}.`);
          }

          const caption = `Página ${pageNum} inteira. ${
            activePdfLibrary.allowRepeat
              ? 'Repetição permitida.'
              : `Restam ${draw.remainingCount} sem repetir.`
          }`;

          setActivePdfLibrary((prev) =>
            prev
              ? {
                  ...prev,
                  drawMode: 'page',
                  remainingPageNumbers: draw.nextRemainingIds.map(Number),
                  lastDrawCaption: caption,
                  history: [
                    {
                      key: `page:${pageNum}`,
                      title: rendered.title,
                      thumbDataUrl: rendered.dataUrl,
                      caption,
                    },
                    ...prev.history.filter((h) => h.title !== rendered.title),
                  ].slice(0, 24),
                }
              : null
          );
          setPendingPdfPick(null);
          await addRenderedPageToWorkspace(rendered, activePdfLibrary.file.name);
          showNotice(caption);
        }
      } catch (err) {
        setErrorMsg(formatFriendlySourceError(err, 'Falha ao sortear imagem do PDF.'));
      } finally {
        setIsDrawingRandom(false);
        setUploadStatusMsg(null);
      }
      return;
    }

    // Fallback when studying previously saved notebook slides/photos (without an open PDF file)
    if (slides.length > 0) {
      const draw = nextSorteadorDraw({
        items: slides,
        remainingIds: slideSorteioRemainingIds,
        allowRepeat: slideSorteioAllowRepeat,
        getId: (sl) => sl.id,
      });
      if (!draw.picked) return;
      const chosen = draw.picked;
      setSlideSorteioRemainingIds(draw.nextRemainingIds);
      const caption = `Lâmina sorteada: ${chosen.title}. ${
        slideSorteioAllowRepeat
          ? 'Repetição permitida.'
          : `Restam ${draw.remainingCount} sem repetir.`
      }`;
      setSlideSorteioCaption(caption);
      setActiveSlideId(chosen.id);
      setSelectedSpotId(chosen.spots[0]?.id ?? null);
      setWorkspaceMode(chosen.spots.length > 0 ? 'practice' : 'edit');
      setQuizScope('current');
      setOutcomes({});
      setPracticeIdx(0);
      setPracticeQueueIds(null);
      setWrittenInput('');
      setRevealAllInPractice(false);
      showNotice(caption);
    }
  };

  const handleResetSorteio = () => {
    if (activePdfLibrary) {
      setActivePdfLibrary((prev) =>
        prev
          ? {
              ...prev,
              remainingImageIds: prev.embeddedImages.map((img) => img.id),
              remainingPageNumbers: Array.from(
                { length: prev.totalPdfPages },
                (_, idx) => idx + 1
              ),
              lastDrawCaption: 'Sorteio resetado: todas as imagens voltaram para o sorteio.',
              history: [],
            }
          : null
      );
    }
    setSlideSorteioRemainingIds(slides.map((s) => s.id));
    setSlideSorteioCaption('Sorteio resetado: todas as lâminas voltaram para o sorteio.');
    showNotice('Sorteio resetado: todas as imagens voltaram para o sorteio.');
  };

  const handleDownloadActivePng = () => {
    if (!activeImageUrl || !activeSlide) {
      setErrorMsg('Escolha ou sorteie uma imagem primeiro para baixar em PNG.');
      return;
    }
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width || 1200;
      canvas.height = img.naturalHeight || img.height || 900;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0);
      canvas.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const safeName =
          activeSlide.title
            .toLowerCase()
            .replace(/[^a-z0-9-_]+/gi, '-')
            .replace(/^-+|-+$/g, '') || 'imagem-repasso';
        a.download = `${safeName}.png`;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }, 'image/png');
    };
    img.src = activeImageUrl;
  };

  const handleApplyPdfRangeInput = () => {
    if (!pendingPdfPick) return;
    const parsed = parsePageRangeSelection(
      pendingPdfPick.rangeInput,
      pendingPdfPick.totalPdfPages
    );
    if (parsed.length === 0) return;
    setPendingPdfPick((prev) =>
      prev
        ? {
            ...prev,
            selectedPages: parsed,
            rangeInput: formatPageSelectionList(parsed),
          }
        : null
    );
    void loadPdfPreviewWindow(parsed[0]);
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
    setSelectedQuizSlideIds((prev) => prev.filter((id) => id !== slideId));
    setSelectedSpotId(null);
    setOutcomes({});
  };

  const toggleQuizSlideSelection = (slideId: string) => {
    setSelectedQuizSlideIds((prev) => {
      if (prev.includes(slideId)) {
        return prev.filter((id) => id !== slideId);
      }
      return [...prev, slideId];
    });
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

  const detectAndBlankSpots = async (
    targetSlide: ImageRepassoSlide,
    imageUrl: string,
    autoStartMc5 = true
  ) => {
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
          title: targetSlide.title,
          subject: notebook.subject,
          imageDataUrl: imageUrl,
          pageTextHint:
            targetSlide.pageTextHint || pageTextHintsByTitleRef.current[targetSlide.title] || '',
          sourcesText: buildBoundedSourcesTextForRoute(
            `${notebook.summaryMarkdown}\n\n${combinedSources}`,
            36000
          ),
        }),
      });
      const data = await safeReadApiJson<{
        insufficientInfo?: boolean;
        warningMessage?: string;
        transcribedText?: string;
        spots?: ImageOcclusionSpot[];
        error?: string;
      }>(res, 'Erro ao analisar imagem/PDF.');
      if (!res.ok) {
        throw new Error(data.error || 'Erro ao analisar imagem/PDF.');
      }
      if (data.insufficientInfo || !data.spots || data.spots.length === 0) {
        if (data.transcribedText) {
          setSlides((prev) =>
            prev.map((sl) =>
              sl.id === targetSlide.id
                ? {
                    ...sl,
                    transcribedText: data.transcribedText,
                    transcribedAtIso: new Date().toISOString(),
                  }
                : sl
            )
          );
        }
        setWorkspaceMode('edit');
        setErrorMsg(
          data.warningMessage ||
            'Não foi possível detectar rótulos automaticamente nesta imagem. Arraste sobre a imagem para apagar áreas em branco manualmente.'
        );
        return;
      }

      const detectedSpots = data.spots;
      const nowIso = new Date().toISOString();
      setSlides((prev) =>
        prev.map((sl) =>
          sl.id === targetSlide.id
            ? {
                ...sl,
                spots: [...sl.spots, ...detectedSpots],
                transcribedText: data.transcribedText || sl.transcribedText,
                transcribedAtIso: nowIso,
                updatedAtIso: nowIso,
              }
            : sl
        )
      );
      setSelectedSpotId(detectedSpots[0].id);

      if (autoStartMc5) {
        setPracticeMode('mc5');
        setWorkspaceMode('practice');
        setPracticeQueueIds(null);
        setPracticeIdx(0);
        setOutcomes({});
        setWrittenInput('');
        setRevealAllInPractice(false);
        setShowFullTranscript(false);
        setShuffleNonce((n) => n + 1);
        showNotice(
          `${detectedSpots.length} textos apagados em branco! Confira a transcrição ao lado e responda ao quiz.`
        );
      } else {
        showNotice(
          `${detectedSpots.length} áreas em branco criadas e transcritas ao lado!`
        );
      }
    } catch (err) {
      setErrorMsg(
        formatFriendlySourceError(err, 'Erro ao apagar textos e gerar transcrição automaticamente.')
      );
    } finally {
      setIsDetectingAi(false);
    }
  };

  const handleDetectWithAi = async () => {
    if (!activeSlide || !activeImageUrl) return;
    autoErasedSlideIdsRef.current.add(activeSlide.id);
    await detectAndBlankSpots(activeSlide, activeImageUrl, true);
  };

  // Automatically erase labels & start 5-option practice when viewing an image with no blank masks yet
  useEffect(() => {
    if (!activeSlide || !activeImageUrl) return;
    if (isUploading || activeSlide.spots.length > 0 || isDetectingAi) return;
    if (autoErasedSlideIdsRef.current.has(activeSlide.id)) return;
    autoErasedSlideIdsRef.current.add(activeSlide.id);
    void detectAndBlankSpots(activeSlide, activeImageUrl, true);
  }, [activeSlide?.id, activeSlide?.spots.length, activeImageUrl, isDetectingAi, isUploading]);

  // Unified Practice Queue (supports current slide OR selected multi-page quiz)
  const practiceQueue: PracticeQueueEntry[] = useMemo(() => {
    if (!activeSlide) return [];
    const targetIds =
      quizScope === 'selected' && selectedQuizSlideIds.length > 0
        ? selectedQuizSlideIds
        : [activeSlide.id];
    const entries = buildMultiSlidePracticeQueue(slides, targetIds, practiceQueueIds);
    if (entries.length === 0 && activeSlide.spots.length > 0) {
      return buildMultiSlidePracticeQueue(slides, [activeSlide.id], practiceQueueIds);
    }
    return entries;
  }, [slides, activeSlide, quizScope, selectedQuizSlideIds, practiceQueueIds]);

  const activeSpotsList = useMemo(
    () => practiceQueue.map((e) => e.spot),
    [practiceQueue]
  );

  const safePracticeIdx =
    practiceQueue.length > 0 ? Math.min(practiceIdx, practiceQueue.length - 1) : 0;
  const currentQueueEntry: PracticeQueueEntry | null =
    practiceQueue[safePracticeIdx] ?? null;
  const currentPracticeSpot: ImageOcclusionSpot | null =
    currentQueueEntry?.spot ?? null;

  // Keep visible canvas synced to current multi-page question slide during practice
  useEffect(() => {
    if (
      workspaceMode === 'practice' &&
      currentQueueEntry &&
      currentQueueEntry.slideId !== activeSlideId
    ) {
      setActiveSlideId(currentQueueEntry.slideId);
    }
  }, [workspaceMode, currentQueueEntry, activeSlideId]);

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

  const shuffledTranscribedBank = useMemo(() => {
    if (!activeSlide) return [];
    return buildShuffledTranscribedBank(
      activeSlide.spots,
      `${activeSlide.id}-${shuffleNonce}`
    );
  }, [activeSlide, shuffleNonce]);

  const maskedTranscript = useMemo(() => {
    if (!activeSlide?.transcribedText) return '';
    return maskAnswersInTranscription(
      activeSlide.transcribedText,
      activeSlide.spots,
      outcomes,
      showFullTranscript || revealAllInPractice
    );
  }, [activeSlide, outcomes, showFullTranscript, revealAllInPractice]);

  const nextSlide = useMemo(() => {
    if (!activeSlide || slides.length <= 1) return null;
    const idx = slides.findIndex((s) => s.id === activeSlide.id);
    if (idx < 0 || idx >= slides.length - 1) return null;
    return slides[idx + 1];
  }, [activeSlide, slides]);

  const sessionScore = useMemo(
    () => computeRepassoSessionScore(activeSpotsList, outcomes),
    [activeSpotsList, outcomes]
  );

  const isSessionFinished =
    activeSpotsList.length > 0 &&
    sessionScore.answered >= activeSpotsList.length;

  const selectedQuizSlidesCount = useMemo(
    () => slides.filter((s) => selectedQuizSlideIds.includes(s.id)).length,
    [slides, selectedQuizSlideIds]
  );

  const startPractice = (
    mode: ImageRepassoPracticeMode,
    onlyIds?: string[],
    nextScope?: QuizScopeMode
  ) => {
    if (nextScope) setQuizScope(nextScope);
    setPracticeMode(mode);
    setWorkspaceMode('practice');
    setPracticeQueueIds(onlyIds && onlyIds.length > 0 ? onlyIds : null);
    setPracticeIdx(0);
    setOutcomes({});
    setWrittenInput('');
    setRevealAllInPractice(false);
    setShuffleNonce((n) => n + 1);
  };

  const handleStartSelectedSlidesQuiz = async () => {
    const selectedSlides = slides.filter((sl) => selectedQuizSlideIds.includes(sl.id));
    if (selectedSlides.length === 0) return;

    const unErased = selectedSlides.filter((sl) => {
      const imgUrl = (sl.sourceId && sourceImages[sl.sourceId]) || sourceImages[sl.id];
      return sl.spots.length === 0 && Boolean(imgUrl);
    });

    for (let i = 0; i < unErased.length; i += 1) {
      const sl = unErased[i];
      const imgUrl = (sl.sourceId && sourceImages[sl.sourceId]) || sourceImages[sl.id];
      if (!imgUrl) continue;
      autoErasedSlideIdsRef.current.add(sl.id);
      setUploadStatusMsg(
        `Apagando textos da página selecionada ${i + 1} de ${unErased.length} (${sl.title})...`
      );
      await detectAndBlankSpots(sl, imgUrl, false);
    }
    setUploadStatusMsg(null);
    startPractice(practiceMode, undefined, 'selected');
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
    if (safePracticeIdx < practiceQueue.length - 1) {
      setPracticeIdx(safePracticeIdx + 1);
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
    <div className="space-y-5">
      {/* Header & Page / Mode Controls */}
      <section className="card-3d rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-bold text-teal-800 flex items-center gap-1.5">
              <ScanSearch className="w-4 h-4 shrink-0" aria-hidden="true" />
              Repasso por Imagem e Sorteador de PDF · {notebook.subject}
            </p>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
              {activeSlide ? activeSlide.title : 'Estude Imagens em Ordem Aleatória e Sem Respostas'}
            </h1>
            <p className="text-xs text-slate-600 max-w-2xl leading-relaxed">
              Coloque aqui um PDF já estudado com imagens (laminário, atlas ou slides) ou fotos soltas: sorteamos as imagens em ordem aleatória e apagamos as respostas em branco para você treinar de verdade — sem o seu cérebro decorar apenas pela ordem das páginas.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,application/pdf,.png,.jpg,.jpeg,.webp,.heic,.heif,image/*"
              multiple
              onChange={handleUploadSlides}
              aria-label="Enviar PDF ou imagens para escolher páginas e fazer quiz"
              className="hidden"
            />
            <button
              type="button"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="btn-3d-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl whitespace-nowrap"
            >
              <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
              {isUploading ? 'Processando...' : 'Enviar PDF ou Foto'}
            </button>

            {activePdfLibrary && (
              <button
                type="button"
                disabled={isUploading || isDrawingRandom}
                onClick={handleOpenActivePdfModal}
                className="btn-3d-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap"
              >
                <Images className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                Escolher no PDF
              </button>
            )}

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
                {isDetectingAi ? 'Apagando e transcrevendo...' : 'Apagar Textos e Transcrever (IA)'}
              </button>
            )}
          </div>
        </div>

        {/* Sorteador de Imagens de PDF & Lâminas (sem decorar a ordem das páginas) */}
        {(activePdfLibrary || slides.length > 0) && (
          <div className="pt-3 border-t border-stone-200 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isDrawingRandom || isUploading || isDetectingAi}
                  onClick={() => void handleSortearRandomImage()}
                  className="btn-3d-emerald inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap disabled:opacity-50"
                >
                  <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
                  {isDrawingRandom ? 'Sorteando...' : 'Sortear Imagem'}
                </button>

                {activePdfLibrary && (
                  <select
                    aria-label="O que sortear do PDF"
                    value={activePdfLibrary.drawMode}
                    onChange={(e) => {
                      const nextMode = e.target.value as PdfSorteadorMode;
                      setActivePdfLibrary((prev) =>
                        prev ? { ...prev, drawMode: nextMode } : null
                      );
                    }}
                    className="well-3d px-2.5 py-1.5 text-xs font-semibold text-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option
                      value="img"
                      disabled={activePdfLibrary.embeddedImages.length === 0}
                    >
                      Imagens embutidas ({activePdfLibrary.embeddedImages.length})
                    </option>
                    <option value="page">
                      Páginas inteiras ({activePdfLibrary.totalPdfPages})
                    </option>
                  </select>
                )}

                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer px-1">
                  <input
                    type="checkbox"
                    checked={
                      activePdfLibrary ? activePdfLibrary.allowRepeat : slideSorteioAllowRepeat
                    }
                    onChange={(e) => {
                      const checked = e.target.checked;
                      if (activePdfLibrary) {
                        setActivePdfLibrary((prev) =>
                          prev ? { ...prev, allowRepeat: checked } : null
                        );
                      } else {
                        setSlideSorteioAllowRepeat(checked);
                      }
                    }}
                    className="rounded border-stone-300 text-teal-700 focus:ring-teal-600"
                  />
                  Permitir repetir
                </label>

                <button
                  type="button"
                  onClick={handleResetSorteio}
                  className="btn-3d-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Resetar sorteio
                </button>

                {activeImageUrl && (
                  <button
                    type="button"
                    onClick={handleDownloadActivePng}
                    className="btn-3d-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    Baixar PNG
                  </button>
                )}
              </div>

              {(activePdfLibrary?.lastDrawCaption || slideSorteioCaption) && (
                <p className="text-xs text-slate-600 font-medium tabular-nums">
                  {activePdfLibrary ? activePdfLibrary.lastDrawCaption : slideSorteioCaption}
                </p>
              )}
            </div>

            {activePdfLibrary && activePdfLibrary.history.length > 0 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap">
                  Sorteadas ({activePdfLibrary.history.length}):
                </span>
                {activePdfLibrary.history.map((entry) => (
                  <button
                    key={entry.key}
                    type="button"
                    onClick={() => {
                      const found = slides.find((s) => s.title === entry.title);
                      if (found) {
                        setActiveSlideId(found.id);
                        setSelectedSpotId(found.spots[0]?.id ?? null);
                        setWorkspaceMode(found.spots.length > 0 ? 'practice' : 'edit');
                      }
                    }}
                    title={entry.title}
                    className="shrink-0 w-12 h-12 rounded-lg border border-stone-300 overflow-hidden bg-white hover:border-teal-600 transition-colors"
                  >
                    <img
                      src={entry.thumbDataUrl}
                      alt={entry.title}
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {(uploadStatusMsg || pdfScanProgress) && (
          <div
            role="status"
            aria-live="polite"
            className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs font-semibold space-y-2"
          >
            <div className="flex items-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-orange-600 shrink-0" aria-hidden="true" />
              <span>{uploadStatusMsg || 'Analisando páginas do PDF...'}</span>
            </div>
            {pdfScanProgress && pdfScanProgress.total > 0 && (
              <div className="w-full h-1.5 rounded-full bg-amber-200 overflow-hidden">
                <div
                  className="h-full bg-teal-700 transition-all duration-150"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round((pdfScanProgress.current / pdfScanProgress.total) * 100)
                    )}%`,
                  }}
                />
              </div>
            )}
          </div>
        )}

        {/* Slide Switcher + Custom Quiz Page Selection */}
        {slides.length > 0 && (
          <div className="pt-3 border-t border-stone-200 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-700">
                Páginas e Lâminas ({slides.length}) — clique para ver ou marque quais entram no quiz:
              </p>

              {slides.length > 1 && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedQuizSlideIds(slides.map((s) => s.id))}
                    className="text-[11px] font-semibold text-teal-800 hover:text-teal-950 underline"
                  >
                    Marcar todas
                  </button>
                  <span className="text-stone-300" aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedQuizSlideIds(activeSlide ? [activeSlide.id] : [])
                    }
                    className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 underline"
                  >
                    Só página atual
                  </button>
                  <button
                    type="button"
                    disabled={selectedQuizSlidesCount === 0 || isDetectingAi}
                    onClick={() => void handleStartSelectedSlidesQuiz()}
                    className="btn-3d-emerald inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold rounded-lg disabled:opacity-45 whitespace-nowrap"
                  >
                    <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                    Cobrar selecionadas ({selectedQuizSlidesCount})
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {slides.map((sl, idx) => {
                const active = sl.id === activeSlide?.id;
                const includedInQuiz = selectedQuizSlideIds.includes(sl.id);
                return (
                  <div
                    key={sl.id}
                    className={`inline-flex items-center rounded-xl border transition-colors ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-[#faf8f4] text-slate-800 border-stone-200 hover:border-teal-500'
                    }`}
                  >
                    {slides.length > 1 && (
                      <button
                        type="button"
                        onClick={() => toggleQuizSlideSelection(sl.id)}
                        aria-label={
                          includedInQuiz
                            ? `Desmarcar ${sl.title} do quiz`
                            : `Incluir ${sl.title} no quiz`
                        }
                        title={includedInQuiz ? 'Incluída no quiz das selecionadas' : 'Fora do quiz das selecionadas'}
                        className={`pl-2.5 pr-1 py-1.5 rounded-l-xl transition-colors ${
                          includedInQuiz
                            ? active
                              ? 'text-emerald-300'
                              : 'text-teal-700'
                            : active
                            ? 'text-slate-500'
                            : 'text-slate-400'
                        }`}
                      >
                        {includedInQuiz ? (
                          <CheckSquare className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <Square className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setActiveSlideId(sl.id);
                        setSelectedSpotId(sl.spots[0]?.id ?? null);
                        setWorkspaceMode(sl.spots.length > 0 ? 'practice' : 'edit');
                        setPracticeMode('mc5');
                        setQuizScope('current');
                        setOutcomes({});
                        setPracticeIdx(0);
                        setPracticeQueueIds(null);
                        setWrittenInput('');
                        setRevealAllInPractice(false);
                      }}
                      className={`py-1.5 text-xs font-semibold flex items-center gap-1.5 min-w-0 ${
                        slides.length > 1 ? 'px-1.5' : 'pl-3 pr-2'
                      }`}
                    >
                      <span className="font-mono text-[11px] opacity-80">#{idx + 1}</span>
                      <span className="truncate max-w-[160px]">{sl.title}</span>
                      <span className="text-[10px] opacity-75 tabular-nums">
                        · {sl.spots.length}p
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
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-stone-200">
            <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-stone-100 border border-stone-200">
              <button
                type="button"
                onClick={() => setWorkspaceMode('edit')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                  workspaceMode === 'edit'
                    ? 'bg-white text-slate-900 shadow-2xs'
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
                    ? 'bg-orange-600 text-white shadow-2xs'
                    : 'text-slate-700 hover:text-slate-950'
                }`}
              >
                <Keyboard className="w-3.5 h-3.5" aria-hidden="true" />
                Reescrever
              </button>
              <button
                type="button"
                disabled={activeSlide.spots.length === 0}
                onClick={() => startPractice('mc5')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors disabled:opacity-45 ${
                  workspaceMode === 'practice' && practiceMode === 'mc5'
                    ? 'bg-teal-700 text-white shadow-2xs'
                    : 'text-slate-700 hover:text-slate-950'
                }`}
              >
                <ListChecks className="w-3.5 h-3.5" aria-hidden="true" />
                Quiz 5 Opções (A–E)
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
                    <Eye className="w-3.5 h-3.5 text-orange-600" aria-hidden="true" />
                  ) : (
                    <EyeOff className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                  )}
                  {peekMasksInEditor ? 'Espiando sob o branco' : 'Em branco (respostas apagadas)'}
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

      {/* Empty state if no image/PDF slides yet */}
      {!activeSlide || !activeImageUrl ? (
        <section className="card-3d rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-2.5 max-w-2xl mx-auto">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-50 border border-amber-200 text-orange-700 flex items-center justify-center">
              <ImagePlus className="w-7 h-7" aria-hidden="true" />
            </div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
              Treine imagens de PDF sem decorar a ordem das páginas
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Coloque aqui um PDF que você já estudou contendo fotos, lâminas, esquemas ou mapas anatômicos. O Caderno Vivo extrai as imagens diretamente no seu navegador, sorteia uma por vez em ordem aleatória e apaga as respostas em branco para testar sua memória real — evitando que seu cérebro reconheça a resposta só pela posição da página.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-3xl mx-auto text-left">
            <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 space-y-1">
              <p className="text-xs font-bold text-slate-900">01. Envie seu PDF estudado</p>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                Funciona com apostilas grandes ou slides sem limite de páginas: detectamos todas as imagens embutidas automaticamente.
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 space-y-1">
              <p className="text-xs font-bold text-slate-900">02. Sorteie ou escolha páginas</p>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                Use o botão Sortear para estudar fora de ordem (sem repetir até zerar) ou marque exatamente as imagens que quer revisar.
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 space-y-1">
              <p className="text-xs font-bold text-slate-900">03. Responda sem cola visual</p>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                Os nomes escritos são apagados em branco na imagem e cobrados ao lado em quiz de 5 opções ou digitando sua resposta.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="btn-3d-primary inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-xl"
            >
              <ImagePlus className="w-4 h-4" aria-hidden="true" />
              Escolher PDF ou Imagens Agora
            </button>
            {activePdfLibrary && (
              <button
                type="button"
                disabled={isDrawingRandom}
                onClick={() => void handleSortearRandomImage()}
                className="btn-3d-emerald inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-xl"
              >
                <Shuffle className="w-4 h-4" aria-hidden="true" />
                Sortear Imagem do PDF Carregado
              </button>
            )}
          </div>
        </section>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Interactive Image Canvas with White Blank Occlusion Boxes */}
          <section className="xl:col-span-7 card-3d rounded-2xl p-3 sm:p-4 space-y-3">
            {isDetectingAi && (
              <div
                role="status"
                aria-live="polite"
                className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs font-semibold flex items-center gap-2"
              >
                <RefreshCw className="w-4 h-4 animate-spin text-orange-600 shrink-0" aria-hidden="true" />
                <span>Apagando tudo que está escrito na imagem/PDF e transcrevendo ao lado...</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                {workspaceMode === 'edit'
                  ? 'Clique ou arraste sobre a imagem para deixar a resposta em branco.'
                  : `Espaço em branco ativo destacado em laranja · ${sessionScore.answered}/${activeSpotsList.length} respondidos`}
              </span>
              <span className="font-mono font-semibold text-slate-800 tabular-nums">
                {activeSlide.spots.length} {activeSlide.spots.length === 1 ? 'área em branco' : 'áreas em branco'}
              </span>
            </div>

            <div className="flex justify-center rounded-xl border border-stone-200 bg-stone-100/75 p-1.5 sm:p-2">
              <div
                ref={stageRef}
                onPointerDown={handleStagePointerDown}
                onPointerMove={handleStagePointerMove}
                onPointerUp={handleStagePointerUp}
                data-testid="repasso-image-stage"
                className={`relative inline-block max-w-full overflow-hidden rounded-lg border border-stone-300 bg-white select-none ${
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
                        ? 'bg-white/45 border-2 border-dashed border-orange-600 text-orange-950 shadow-xs'
                        : 'bg-white/45 border-2 border-dashed border-teal-700 text-slate-900 hover:bg-white/55'
                      : isSelectedEdit
                      ? 'bg-white border-2 border-orange-500 ring-2 ring-orange-300 text-orange-700 shadow-sm'
                      : 'bg-white border-2 border-teal-600/80 text-teal-800 shadow-xs';
                  } else if (isRevealed) {
                    if (outcome?.isCorrect) {
                      boxClass = 'bg-emerald-700 border-2 border-emerald-200 text-white shadow-sm';
                    } else if (outcome && !outcome.isCorrect) {
                      boxClass = 'bg-rose-700 border-2 border-rose-200 text-white shadow-sm';
                    } else {
                      boxClass = 'bg-slate-900 border-2 border-amber-300 text-white shadow-sm';
                    }
                  } else if (isCurrentPractice) {
                    boxClass =
                      'bg-white border-2 border-orange-500 ring-4 ring-orange-400/35 text-orange-700 shadow-sm';
                  } else {
                    boxClass = 'bg-white border border-stone-300 text-slate-400 shadow-xs';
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
                          const qIdx = practiceQueue.findIndex((e) => e.spot.id === spot.id);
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

          {/* Right Panel: Editor Inspector OR Practice Interactive Console + Side Transcription */}
          <aside className="xl:col-span-5 space-y-4">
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
                      Iniciar Quiz →
                    </button>
                  )}
                </div>

                {activeSlide.spots.length === 0 ? (
                  <p className="text-xs text-slate-600 leading-relaxed p-3 rounded-xl bg-amber-50/70 border border-amber-200">
                    Nenhuma área em branco criada ainda. Arraste o mouse (ou dedo) sobre as respostas na foto, ou clique em <strong>Apagar Textos &amp; Transcrever (IA)</strong> acima.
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
                {/* Scope & Progress Header */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-teal-800 tabular-nums">
                      {practiceMode === 'write' ? 'Modo Reescrever' : 'Quiz 5 Opções (A–E)'} ·{' '}
                      {currentQueueEntry && currentQueueEntry.selectedSlideTotal > 1
                        ? `Pág. ${currentQueueEntry.selectedSlideOrder}/${currentQueueEntry.selectedSlideTotal} · `
                        : ''}
                      Questão {Math.min(safePracticeIdx + 1, practiceQueue.length)} de {practiceQueue.length}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={safePracticeIdx === 0}
                        onClick={() => {
                          setPracticeIdx((i) => Math.max(0, i - 1));
                          setWrittenInput('');
                        }}
                        aria-label="Ponto anterior"
                        className="p-1.5 rounded-lg border border-stone-200 bg-white hover:border-stone-300 disabled:opacity-40"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={safePracticeIdx >= practiceQueue.length - 1}
                        onClick={handleNextPracticeSpot}
                        aria-label="Próximo ponto"
                        className="p-1.5 rounded-lg border border-stone-200 bg-white hover:border-stone-300 disabled:opacity-40"
                      >
                        <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Clickable Stepper Pills-free Matrix */}
                  {practiceQueue.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {practiceQueue.map((entry, idx) => {
                        const out = outcomes[entry.spot.id];
                        const isCurr = idx === safePracticeIdx;
                        let stepStyle =
                          'w-7 h-7 rounded-lg text-[11px] font-mono font-bold border transition-all flex items-center justify-center tabular-nums ';
                        if (isCurr) stepStyle += 'ring-2 ring-teal-600 ring-offset-1 ';
                        if (out?.isCorrect) {
                          stepStyle += 'bg-emerald-50 border-emerald-500 text-emerald-800';
                        } else if (out && !out.isCorrect) {
                          stepStyle += 'bg-rose-50 border-rose-400 text-rose-800';
                        } else if (isCurr) {
                          stepStyle += 'bg-slate-900 border-slate-900 text-white';
                        } else {
                          stepStyle += 'bg-white border-stone-200 text-slate-600 hover:border-teal-500';
                        }

                        return (
                          <button
                            key={entry.spot.id}
                            type="button"
                            onClick={() => {
                              setPracticeIdx(idx);
                              setWrittenInput('');
                            }}
                            aria-label={`Ir para ponto ${idx + 1}`}
                            className={stepStyle}
                          >
                            {idx + 1}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {currentPracticeSpot && currentQueueEntry && (
                  <div className="space-y-3">
                    <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 space-y-1">
                      <p className="font-display text-sm font-bold text-slate-900">
                        Qual é a resposta do espaço em branco #{currentQueueEntry.spotNumberInSlide}?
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
                            'bg-[#faf8f4] border-stone-200 text-slate-800 hover:border-teal-600 hover:bg-white';
                          let letterStyle =
                            'w-6 h-6 rounded-md text-[11px] font-mono font-bold flex items-center justify-center shrink-0 border bg-white border-stone-300 text-slate-700';

                          if (activeOutcome) {
                            if (isCorrectOption) {
                              btnStyle = 'bg-emerald-50 border-emerald-500 text-emerald-950 font-semibold';
                              letterStyle =
                                'w-6 h-6 rounded-md text-[11px] font-mono font-bold flex items-center justify-center shrink-0 border bg-emerald-600 border-emerald-700 text-white';
                            } else if (isChosen && !activeOutcome.isCorrect) {
                              btnStyle = 'bg-rose-50 border-rose-400 text-rose-900';
                              letterStyle =
                                'w-6 h-6 rounded-md text-[11px] font-mono font-bold flex items-center justify-center shrink-0 border bg-rose-600 border-rose-700 text-white';
                            } else {
                              btnStyle = 'bg-white border-stone-200 text-slate-500 opacity-70';
                            }
                          }

                          return (
                            <button
                              key={`${currentPracticeSpot.id}-opt-${oIdx}`}
                              type="button"
                              disabled={Boolean(activeOutcome)}
                              onClick={() => handleSelectMcOption(opt, oIdx)}
                              className={`w-full text-left px-3 py-2.5 text-xs rounded-xl border transition-all flex items-center gap-2.5 ${btnStyle}`}
                            >
                              <span className={letterStyle}>{letter}</span>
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
                        className={`p-3 rounded-xl border text-xs space-y-2 animate-pop-in ${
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
                        {safePracticeIdx < practiceQueue.length - 1 && (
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

                {/* End-of-slide / End-of-selection Score Card */}
                {isSessionFinished && (
                  <div className="pt-3 border-t border-stone-200 space-y-3 animate-pop-in">
                    <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-300 space-y-1">
                      <p className="text-xs font-bold text-emerald-900">
                        {quizScope === 'selected' && selectedQuizSlidesCount > 1
                          ? `Repasso concluído nas ${selectedQuizSlidesCount} páginas selecionadas!`
                          : 'Repasso concluído nesta página!'}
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
                      {nextSlide && quizScope === 'current' && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveSlideId(nextSlide.id);
                            setSelectedSpotId(nextSlide.spots[0]?.id ?? null);
                            setWorkspaceMode(nextSlide.spots.length > 0 ? 'practice' : 'edit');
                            setPracticeMode('mc5');
                            setOutcomes({});
                            setPracticeIdx(0);
                            setPracticeQueueIds(null);
                            setWrittenInput('');
                            setRevealAllInPractice(false);
                            setShowFullTranscript(false);
                          }}
                          className="btn-3d-primary w-full py-2 px-3 text-xs font-semibold rounded-xl whitespace-nowrap"
                        >
                          Próxima página / lâmina →
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* Side-by-side Transcription Card */}
            {(activeSlide.transcribedText || shuffledTranscribedBank.length > 0) && (
              <section
                aria-label="Transcrição ao lado da imagem ou PDF"
                className="card-3d rounded-2xl p-4 sm:p-5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
                    <h2 className="font-display text-sm font-bold text-slate-900">
                      Transcrição ao Lado
                    </h2>
                  </div>
                  {workspaceMode === 'practice' && (
                    <button
                      type="button"
                      onClick={() => setShowFullTranscript((v) => !v)}
                      className="text-[11px] font-semibold text-teal-800 hover:text-orange-700 underline"
                    >
                      {showFullTranscript ? 'Ocultar não respondidos' : 'Ver texto completo'}
                    </button>
                  )}
                </div>

                {(shuffledTranscribedBank.length >= 2 ||
                  workspaceMode === 'edit' ||
                  showFullTranscript ||
                  revealAllInPractice) && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-bold text-slate-600">
                      Textos apagados na imagem (ordem embaralhada para consulta):
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {shuffledTranscribedBank.map((item) => {
                        const out = outcomes[item.spotId];
                        const isAnsweredCorrect = Boolean(out?.isCorrect);
                        return (
                          <span
                            key={`bank-${item.spotId}`}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg border font-medium ${
                              isAnsweredCorrect
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                                : out
                                ? 'bg-rose-50 border-rose-200 text-rose-900'
                                : 'bg-stone-50 border-stone-200 text-slate-800'
                            }`}
                          >
                            {isAnsweredCorrect && (
                              <Check className="w-3 h-3 text-emerald-700 shrink-0" aria-hidden="true" />
                            )}
                            <span>{item.answer}</span>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}

                {activeSlide.transcribedText && (
                  <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 space-y-1.5">
                    <p className="text-[11px] font-bold text-slate-600">
                      Conteúdo transcrito desta página / lâmina:
                    </p>
                    <p className="text-xs text-slate-800 leading-relaxed whitespace-pre-line max-h-52 overflow-y-auto pr-1">
                      {workspaceMode === 'edit'
                        ? activeSlide.transcribedText
                        : maskedTranscript || activeSlide.transcribedText}
                    </p>
                  </div>
                )}

                {currentPracticeSpot?.contextExcerpt && workspaceMode === 'practice' && (
                  <p className="text-[11px] text-slate-600 leading-relaxed border-t border-stone-200 pt-2">
                    <strong className="text-slate-800">Trecho do ponto ativo:</strong>{' '}
                    {maskAnswersInTranscription(
                      currentPracticeSpot.contextExcerpt,
                      activeSlide.spots,
                      outcomes,
                      showFullTranscript || revealAllInPractice
                    )}
                  </p>
                )}
              </section>
            )}
          </aside>
        </div>
      )}

      {/* Custom PDF Embedded Image & Page Picker + Sorteador Modal */}
      {pendingPdfPick && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pdf-picker-title"
          data-testid="pdf-page-picker-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
        >
          <div className="card-3d rounded-2xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden bg-white animate-pop-in">
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-stone-200 flex items-start justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs font-bold text-teal-800">
                  Explorar PDF · {pendingPdfPick.totalPdfPages} páginas detectadas ·{' '}
                  {pendingPdfPick.embeddedImages.length}{' '}
                  {pendingPdfPick.embeddedImages.length === 1
                    ? 'imagem embutida'
                    : 'imagens embutidas'}
                </p>
                <h2
                  id="pdf-picker-title"
                  className="font-display text-lg sm:text-xl font-bold text-slate-900"
                >
                  Escolha ou sorteie de “{pendingPdfPick.file.name}”
                </h2>
                <p className="text-xs text-slate-600">
                  Extraia as imagens embutidas ou páginas inteiras — sorteie uma aleatória ou selecione várias para apagar textos e cobrar no quiz.
                </p>
              </div>
              <button
                type="button"
                onClick={closePdfPickerModal}
                aria-label="Cancelar seleção de páginas"
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-stone-100"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {/* Mode Switcher + Bulk Actions */}
            <div className="px-5 py-3 bg-stone-50 border-b border-stone-200 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1 p-1 bg-stone-200/70 rounded-xl">
                  <button
                    type="button"
                    onClick={() => handleSwitchPdfModalMode('img')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                      pendingPdfPick.pickMode === 'img'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Imagens embutidas ({pendingPdfPick.embeddedImages.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchPdfModalMode('page')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                      pendingPdfPick.pickMode === 'page'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Páginas inteiras ({pendingPdfPick.totalPdfPages})
                  </button>
                </div>

                {pendingPdfPick.pickMode === 'page' ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const all = Array.from(
                          { length: pendingPdfPick.totalPdfPages },
                          (_, idx) => idx + 1
                        );
                        setPendingPdfPick((prev) =>
                          prev
                            ? {
                                ...prev,
                                selectedPages: all,
                                rangeInput: formatPageSelectionList(all),
                              }
                            : null
                        );
                      }}
                      className="btn-3d-secondary px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap"
                    >
                      Selecionar todas ({pendingPdfPick.totalPdfPages})
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingPdfPick((prev) =>
                          prev ? { ...prev, selectedPages: [], rangeInput: '' } : null
                        )
                      }
                      className="btn-3d-secondary px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap"
                    >
                      Limpar
                    </button>
                    <label
                      htmlFor="pdf-page-range-input"
                      className="text-xs font-semibold text-slate-700 whitespace-nowrap"
                    >
                      Intervalo:
                    </label>
                    <input
                      id="pdf-page-range-input"
                      type="text"
                      value={pendingPdfPick.rangeInput}
                      onChange={(e) =>
                        setPendingPdfPick((prev) =>
                          prev ? { ...prev, rangeInput: e.target.value } : null
                        )
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleApplyPdfRangeInput();
                        }
                      }}
                      placeholder={`Ex: 1-3, ${Math.min(45, pendingPdfPick.totalPdfPages)}`}
                      className="well-3d w-32 px-2.5 py-1.5 text-xs text-slate-900 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                    <button
                      type="button"
                      onClick={handleApplyPdfRangeInput}
                      className="btn-3d-secondary px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap"
                    >
                      Aplicar
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={pendingPdfPick.embeddedImages.length === 0}
                      onClick={() =>
                        setPendingPdfPick((prev) =>
                          prev
                            ? {
                                ...prev,
                                selectedEmbeddedIds: prev.embeddedImages.map((img) => img.id),
                              }
                            : null
                        )
                      }
                      className="btn-3d-secondary px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap disabled:opacity-45"
                    >
                      Selecionar todas ({pendingPdfPick.embeddedImages.length})
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingPdfPick((prev) =>
                          prev ? { ...prev, selectedEmbeddedIds: [] } : null
                        )
                      }
                      className="btn-3d-secondary px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap"
                    >
                      Limpar
                    </button>
                  </div>
                )}
              </div>

              {pendingPdfPick.pickMode === 'img' && pendingPdfPick.embeddedImages.length === 0 && (
                <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  Nenhuma imagem raster embutida foi encontrada neste PDF (ele parece conter texto ou desenho vetorial). Clique em <strong>Páginas inteiras</strong> ao lado para estudar ou sortear páginas completas.
                </p>
              )}

              {pendingPdfPick.modalError && (
                <p
                  role="alert"
                  className="text-xs text-rose-900 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2"
                >
                  {pendingPdfPick.modalError}
                </p>
              )}
            </div>

            {/* Thumbnail Grid */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {pendingPdfPick.pickMode === 'img' ? (
                <>
                  {pendingPdfPick.embeddedImages.length > PDF_PICKER_WINDOW_SIZE && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-stone-200">
                      <p className="text-xs font-semibold text-slate-700 tabular-nums">
                        Exibindo imagens {pendingPdfPick.embeddedWindowStart + 1}–
                        {Math.min(
                          pendingPdfPick.embeddedImages.length,
                          pendingPdfPick.embeddedWindowStart + PDF_PICKER_WINDOW_SIZE
                        )}{' '}
                        de {pendingPdfPick.embeddedImages.length}
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={
                            pendingPdfPick.isLoadingWindow ||
                            pendingPdfPick.embeddedWindowStart <= 0
                          }
                          onClick={() =>
                            void loadEmbeddedPreviewWindow(
                              Math.max(0, pendingPdfPick.embeddedWindowStart - PDF_PICKER_WINDOW_SIZE)
                            )
                          }
                          className="btn-3d-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg disabled:opacity-45 whitespace-nowrap"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                          Anteriores
                        </button>
                        <button
                          type="button"
                          disabled={
                            pendingPdfPick.isLoadingWindow ||
                            pendingPdfPick.embeddedWindowStart + PDF_PICKER_WINDOW_SIZE >=
                              pendingPdfPick.embeddedImages.length
                          }
                          onClick={() =>
                            void loadEmbeddedPreviewWindow(
                              pendingPdfPick.embeddedWindowStart + PDF_PICKER_WINDOW_SIZE
                            )
                          }
                          className="btn-3d-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg disabled:opacity-45 whitespace-nowrap"
                        >
                          Próximas
                          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}

                  {pendingPdfPick.isLoadingWindow ? (
                    <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs font-semibold text-slate-600">
                      <RefreshCw className="w-5 h-5 animate-spin text-teal-700" aria-hidden="true" />
                      <span>Extraindo prévias das imagens do PDF...</span>
                    </div>
                  ) : pendingPdfPick.embeddedImages.length === 0 ? (
                    <div className="py-10 text-center space-y-3">
                      <p className="text-xs text-slate-600">
                        Este PDF não possui imagens bitmap isoladas acima de 80 px.
                      </p>
                      <button
                        type="button"
                        onClick={() => handleSwitchPdfModalMode('page')}
                        className="btn-3d-primary px-4 py-2 text-xs font-semibold rounded-xl"
                      >
                        Abrir Páginas Inteiras ({pendingPdfPick.totalPdfPages})
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
                      {pendingPdfPick.embeddedImages
                        .slice(
                          pendingPdfPick.embeddedWindowStart,
                          pendingPdfPick.embeddedWindowStart + PDF_PICKER_WINDOW_SIZE
                        )
                        .map((ref) => {
                          const preview = pendingPdfPick.embeddedPreviewsById[ref.id];
                          const isSelected = pendingPdfPick.selectedEmbeddedIds.includes(ref.id);
                          return (
                            <button
                              key={ref.id}
                              type="button"
                              data-testid={`pdf-embedded-card-${ref.id}`}
                              aria-pressed={isSelected}
                              onClick={() =>
                                setPendingPdfPick((prev) => {
                                  if (!prev) return null;
                                  const exists = prev.selectedEmbeddedIds.includes(ref.id);
                                  return {
                                    ...prev,
                                    selectedEmbeddedIds: exists
                                      ? prev.selectedEmbeddedIds.filter((id) => id !== ref.id)
                                      : [...prev.selectedEmbeddedIds, ref.id],
                                  };
                                })
                              }
                              className={`text-left rounded-xl border-2 overflow-hidden transition-all flex flex-col ${
                                isSelected
                                  ? 'border-teal-600 ring-2 ring-teal-600/20 bg-teal-50/35'
                                  : 'border-stone-200 bg-white opacity-75 hover:opacity-100 hover:border-stone-300'
                              }`}
                            >
                              <div className="relative bg-stone-100 aspect-[4/3] w-full overflow-hidden border-b border-stone-200">
                                {preview ? (
                                  <img
                                    src={preview.thumbDataUrl}
                                    alt={`Imagem da página ${ref.pageNumber}`}
                                    className="w-full h-full object-contain bg-white"
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center text-[11px] text-slate-400">
                                    Imagem pág. {ref.pageNumber}
                                  </div>
                                )}
                                <span
                                  className={`absolute top-2 right-2 w-6 h-6 rounded-md flex items-center justify-center border shadow-xs ${
                                    isSelected
                                      ? 'bg-teal-700 border-teal-800 text-white'
                                      : 'bg-white/95 border-stone-300 text-slate-400'
                                  }`}
                                >
                                  {isSelected ? (
                                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                  ) : (
                                    <span className="text-[10px] font-mono">{ref.pageNumber}</span>
                                  )}
                                </span>
                              </div>
                              <div className="p-2.5 space-y-0.5">
                                <p className="text-xs font-bold text-slate-900 tabular-nums">
                                  Página {ref.pageNumber}
                                </p>
                                <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                                  {ref.width}×{ref.height} px
                                </p>
                              </div>
                            </button>
                          );
                        })}
                    </div>
                  )}
                </>
              ) : (
                <>
                  {pendingPdfPick.totalPdfPages > PDF_PICKER_WINDOW_SIZE && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-stone-200">
                      <p className="text-xs font-semibold text-slate-700 tabular-nums">
                        Exibindo páginas {pendingPdfPick.windowStartPage}–
                        {Math.min(
                          pendingPdfPick.totalPdfPages,
                          pendingPdfPick.windowStartPage + PDF_PICKER_WINDOW_SIZE - 1
                        )}{' '}
                        de {pendingPdfPick.totalPdfPages} (sem limite de páginas)
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={
                            pendingPdfPick.isLoadingWindow ||
                            pendingPdfPick.windowStartPage <= 1
                          }
                          onClick={() =>
                            void loadPdfPreviewWindow(
                              Math.max(1, pendingPdfPick.windowStartPage - PDF_PICKER_WINDOW_SIZE)
                            )
                          }
                          className="btn-3d-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg disabled:opacity-45 whitespace-nowrap"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                          Anteriores
                        </button>
                        <button
                          type="button"
                          disabled={
                            pendingPdfPick.isLoadingWindow ||
                            pendingPdfPick.windowStartPage + PDF_PICKER_WINDOW_SIZE >
                              pendingPdfPick.totalPdfPages
                          }
                          onClick={() =>
                            void loadPdfPreviewWindow(
                              pendingPdfPick.windowStartPage + PDF_PICKER_WINDOW_SIZE
                            )
                          }
                          className="btn-3d-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg disabled:opacity-45 whitespace-nowrap"
                        >
                          Próximas
                          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}

                  {pendingPdfPick.isLoadingWindow ? (
                    <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs font-semibold text-slate-600">
                      <RefreshCw className="w-5 h-5 animate-spin text-teal-700" aria-hidden="true" />
                      <span>Carregando prévias das páginas...</span>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
                      {Array.from(
                        {
                          length: Math.max(
                            0,
                            Math.min(
                              pendingPdfPick.totalPdfPages,
                              pendingPdfPick.windowStartPage + PDF_PICKER_WINDOW_SIZE - 1
                            ) -
                              pendingPdfPick.windowStartPage +
                              1
                          ),
                        },
                        (_, i) => pendingPdfPick.windowStartPage + i
                      )
                        .map((pageNum) => pendingPdfPick.previewsByPage[pageNum])
                        .filter((p): p is PdfPagePreview => Boolean(p))
                        .map((preview) => {
                          const isSelected = pendingPdfPick.selectedPages.includes(
                            preview.pageNumber
                          );
                          return (
                            <button
                              key={preview.pageNumber}
                              type="button"
                              data-testid={`pdf-page-card-${preview.pageNumber}`}
                              aria-pressed={isSelected}
                              onClick={() =>
                                setPendingPdfPick((prev) => {
                                  if (!prev) return null;
                                  const next = togglePageInSelection(
                                    prev.selectedPages,
                                    preview.pageNumber,
                                    prev.totalPdfPages
                                  );
                                  return {
                                    ...prev,
                                    selectedPages: next,
                                    rangeInput: formatPageSelectionList(next),
                                  };
                                })
                              }
                              className={`text-left rounded-xl border-2 overflow-hidden transition-all flex flex-col ${
                                isSelected
                                  ? 'border-teal-600 ring-2 ring-teal-600/20 bg-teal-50/35'
                                  : 'border-stone-200 bg-white opacity-75 hover:opacity-100 hover:border-stone-300'
                              }`}
                            >
                              <div className="relative bg-stone-100 aspect-[3/4] w-full overflow-hidden border-b border-stone-200">
                                <img
                                  src={preview.thumbDataUrl}
                                  alt={`Prévia da página ${preview.pageNumber}`}
                                  className="w-full h-full object-contain bg-white"
                                />
                                <span
                                  className={`absolute top-2 right-2 w-6 h-6 rounded-md flex items-center justify-center border shadow-xs ${
                                    isSelected
                                      ? 'bg-teal-700 border-teal-800 text-white'
                                      : 'bg-white/95 border-stone-300 text-slate-400'
                                  }`}
                                >
                                  {isSelected ? (
                                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                  ) : (
                                    <span className="text-[10px] font-mono">{preview.pageNumber}</span>
                                  )}
                                </span>
                              </div>
                              <div className="p-2.5 space-y-1">
                                <p className="text-xs font-bold text-slate-900 tabular-nums">
                                  Página {preview.pageNumber}
                                </p>
                                {preview.snippet && (
                                  <p className="text-[11px] text-slate-500 line-clamp-2 leading-snug">
                                    {preview.snippet}
                                  </p>
                                )}
                              </div>
                            </button>
                          );
                        })}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3.5 border-t border-stone-200 bg-stone-50 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs font-semibold text-slate-700 tabular-nums">
                {pendingPdfPick.pickMode === 'img'
                  ? pendingPdfPick.selectedEmbeddedIds.length === 0
                    ? 'Nenhuma imagem selecionada'
                    : `${pendingPdfPick.selectedEmbeddedIds.length} ${
                        pendingPdfPick.selectedEmbeddedIds.length === 1
                          ? 'imagem selecionada'
                          : 'imagens selecionadas'
                      }`
                  : pendingPdfPick.selectedPages.length === 0
                  ? 'Nenhuma página selecionada'
                  : `${pendingPdfPick.selectedPages.length} ${
                      pendingPdfPick.selectedPages.length === 1
                        ? 'página selecionada'
                        : 'páginas selecionadas'
                    }: ${formatPageSelectionList(pendingPdfPick.selectedPages)}`}
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={closePdfPickerModal}
                  className="btn-3d-secondary px-4 py-2 text-xs font-semibold rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={
                    isDrawingRandom ||
                    (pendingPdfPick.pickMode === 'img' &&
                      pendingPdfPick.embeddedImages.length === 0)
                  }
                  onClick={() => void handleSortearRandomImage(pendingPdfPick.pickMode)}
                  className="btn-3d-emerald inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl disabled:opacity-45 whitespace-nowrap"
                >
                  <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
                  Sortear 1 Agora
                </button>
                <button
                  type="button"
                  disabled={
                    pendingPdfPick.pickMode === 'img'
                      ? pendingPdfPick.selectedEmbeddedIds.length === 0
                      : pendingPdfPick.selectedPages.length === 0
                  }
                  onClick={() => void handleConfirmPdfPagePicker()}
                  className="btn-3d-primary px-5 py-2 text-xs font-semibold rounded-xl disabled:opacity-45 whitespace-nowrap"
                >
                  Importar &amp; Apagar Textos (
                  {pendingPdfPick.pickMode === 'img'
                    ? pendingPdfPick.selectedEmbeddedIds.length
                    : pendingPdfPick.selectedPages.length}
                  )
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
