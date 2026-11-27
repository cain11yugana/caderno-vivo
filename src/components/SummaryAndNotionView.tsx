import React, { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  BookPlus,
  Check,
  Download,
  Headphones,
  Lightbulb,
  ListChecks,
  Maximize2,
  Minimize2,
  RefreshCw,
  Share2,
} from 'lucide-react';
import type { StudyNotebook, StudySource } from '../types/study';
import {
  isSubjectCelebrating,
  type SubjectLevelStat,
} from '../utils/levelProgression';
import type { NotebookBundle } from '../utils/seedData';
import {
  buildSummaryTxtFilename,
  formatStudySummaryTxt,
  normalizeMarkdownBlock,
} from '../utils/studyAnalytics';
import {
  buildSummaryPdfFilename,
  generateSummaryPdfBlob,
  type PdfAttachedImage,
} from '../utils/summaryPdf';
import {
  assessSummaryAdjustmentFeasibility,
  extractSummaryTopics,
} from '../utils/summaryLength';
import { StudyTimeDonutCard } from './StudyTimeDonutCard';
import { SubjectLevelCard, type LevelUpEvent } from './SubjectLevelCard';

interface SummaryAndNotionViewProps {
  notebook: StudyNotebook;
  sources: StudySource[];
  sourceImages?: Record<string, string>;
  allBundles: NotebookBundle[];
  subjectLevels: SubjectLevelStat[];
  quizCount?: number;
  recentLevelUp?: LevelUpEvent | null;
  onDismissLevelUp?: () => void;
  onSelectSubjectNotebook?: (notebookId: string) => void;
  onGoToQuizTab?: () => void;
  onGoToPodcastTab?: () => void;
  onGoToCalendarTab?: () => void;
  onGoToMaterialsTab?: () => void;
  onOpenTheaCreator?: () => void;
  onShare?: () => void;
  onRegenerateSummary: () => Promise<void>;
  onAdjustSummary?: (
    action: 'expand' | 'condense',
    customInstruction?: string,
    targetTopic?: string
  ) => Promise<{
    insufficientInfo: boolean;
    warningMessage?: string;
  }>;
}

function renderFormattedLine(text: string): React.ReactNode {
  const segments = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return segments.map((seg, i) => {
    if (seg.startsWith('**') && seg.endsWith('**')) {
      return (
        <strong key={i} className="font-semibold text-slate-900">
          {seg.slice(2, -2)}
        </strong>
      );
    }
    if (seg.startsWith('*') && seg.endsWith('*')) {
      return (
        <em key={i} className="italic text-slate-800">
          {seg.slice(1, -1)}
        </em>
      );
    }
    return seg;
  });
}

function SafeMarkdownView({ markdown }: { markdown: string }) {
  const lines = normalizeMarkdownBlock(markdown).split('\n');
  return (
    <div className="space-y-3.5 text-slate-700 leading-relaxed text-[15px]">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return null;
        if (line.startsWith('### ')) {
          return (
            <h4
              key={idx}
              className="font-display text-lg font-bold text-orange-800 pt-2.5 flex items-center gap-2"
            >
              {renderFormattedLine(line.slice(4))}
            </h4>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <h3
              key={idx}
              className="font-display text-xl font-bold text-teal-950 pt-2 pb-1.5 border-b border-teal-200/80"
            >
              {renderFormattedLine(line.slice(3))}
            </h3>
          );
        }
        if (line.startsWith('- ') || line.startsWith('* ')) {
          return (
            <div key={idx} className="flex items-start gap-2.5 pl-1">
              <span className="text-emerald-600 font-bold mt-0.5" aria-hidden="true">
                •
              </span>
              <p className="flex-1">{renderFormattedLine(line.slice(2))}</p>
            </div>
          );
        }
        if (/^\d+\.\s+/.test(line)) {
          const match = line.match(/^(\d+\.)\s+(.*)$/);
          return (
            <div
              key={idx}
              className="flex items-start gap-3 p-3 rounded-xl bg-gradient-to-r from-amber-50/80 to-orange-50/45 border border-amber-200/80"
            >
              <span className="font-mono text-xs font-bold text-orange-700 mt-0.5 tabular-nums">
                {match?.[1]}
              </span>
              <p className="flex-1">{renderFormattedLine(match?.[2] ?? line)}</p>
            </div>
          );
        }
        if (/^Memoriza[çc][ãa]o:/i.test(line)) {
          return (
            <div
              key={idx}
              className="p-3.5 rounded-xl bg-amber-50/90 border-l-4 border-amber-500 border-y border-r border-amber-200 text-amber-950 text-sm"
            >
              {renderFormattedLine(line)}
            </div>
          );
        }
        return <p key={idx}>{renderFormattedLine(line)}</p>;
      })}
    </div>
  );
}

export function SummaryAndNotionView({
  notebook,
  sources,
  sourceImages = {},
  allBundles,
  subjectLevels,
  quizCount = 0,
  recentLevelUp,
  onDismissLevelUp,
  onSelectSubjectNotebook,
  onGoToQuizTab,
  onGoToPodcastTab,
  onGoToCalendarTab,
  onGoToMaterialsTab,
  onOpenTheaCreator,
  onShare,
  onRegenerateSummary,
  onAdjustSummary,
}: SummaryAndNotionViewProps) {
  const [viewMode, setViewMode] = useState<'guide' | 'highlights'>('guide');
  const [isGenerating, setIsGenerating] = useState(false);
  const [adjustingAction, setAdjustingAction] = useState<'expand' | 'condense' | null>(null);
  const [targetTopic, setTargetTopic] = useState<string>('');
  const [customInstruction, setCustomInstruction] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [insufficientWarning, setInsufficientWarning] = useState<string | null>(null);
  const [checkedTakeaways, setCheckedTakeaways] = useState<Record<string, boolean>>({});
  const [downloadedNotice, setDownloadedNotice] = useState<'txt' | 'pdf' | null>(null);
  const prefersReducedMotion = useReducedMotion();

  const summaryTopics = extractSummaryTopics(notebook.summaryMarkdown || '');
  const attachedImages: PdfAttachedImage[] = sources
    .filter((src) => Boolean(sourceImages[src.id]))
    .map((src) => ({ title: src.title, dataUrl: sourceImages[src.id] }));

  const celebratingStat = recentLevelUp
    ? subjectLevels.find((s) => isSubjectCelebrating(recentLevelUp, s.subject))
    : undefined;
  const isNotebookSubjectCelebrating = isSubjectCelebrating(recentLevelUp, notebook.subject);

  const handleRegenerate = async () => {
    setErrorMsg(null);
    setInsufficientWarning(null);
    setIsGenerating(true);
    try {
      await onRegenerateSummary();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao atualizar resumo.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleAdjustLength = async (action: 'expand' | 'condense') => {
    if (!onAdjustSummary) return;
    setErrorMsg(null);
    setInsufficientWarning(null);
    const trimmedInstruction = customInstruction.trim();

    const resolvedTopic = targetTopic && summaryTopics.includes(targetTopic) ? targetTopic : undefined;

    const feasibility = assessSummaryAdjustmentFeasibility({
      currentMarkdown: notebook.summaryMarkdown,
      sources,
      action,
      customInstruction: trimmedInstruction,
      targetTopic: resolvedTopic,
    });

    if (!feasibility.canProceed) {
      setInsufficientWarning(
        feasibility.reason ??
          'Não há informações suficientes nos materiais conectados para ajustar este resumo.'
      );
      return;
    }

    setAdjustingAction(action);
    try {
      const result = await onAdjustSummary(
        action,
        trimmedInstruction || undefined,
        resolvedTopic
      );
      if (result.insufficientInfo) {
        setInsufficientWarning(
          result.warningMessage ??
            'Não há informações suficientes nos materiais para aumentar o resumo sem inventar conteúdo.'
        );
      } else if (trimmedInstruction) {
        setCustomInstruction('');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao ajustar tamanho do resumo.');
    } finally {
      setAdjustingAction(null);
    }
  };

  const handleDownloadTxt = () => {
    const content = formatStudySummaryTxt(notebook, sources);
    const filename = buildSummaryTxtFilename(notebook.title);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    setDownloadedNotice('txt');
    window.setTimeout(() => setDownloadedNotice(null), 2600);
  };

  const handleDownloadPdf = () => {
    try {
      const blob = generateSummaryPdfBlob(notebook, sources, attachedImages);
      const filename = buildSummaryPdfFilename(notebook.title);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setDownloadedNotice('pdf');
      window.setTimeout(() => setDownloadedNotice(null), 2600);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível gerar o PDF.');
    }
  };

  const toggleTakeaway = (idx: number) => {
    const key = `${notebook.id}-${idx}`;
    setCheckedTakeaways((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="space-y-6">
      {/* Warm Sunlit Study Guide Sub-Navigation + Top-Right Actions */}
      <div className="card-3d rounded-2xl p-5 bg-gradient-to-r from-amber-50/75 via-[#fffdf8] to-teal-50/70 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="segmented-3d flex flex-wrap max-w-full items-center p-1 rounded-xl gap-1">
            <button
              type="button"
              onClick={() => setViewMode('guide')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
                viewMode === 'guide'
                  ? 'bg-white text-teal-900 shadow-xs'
                  : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              Guia de Estudo
            </button>
            <button
              type="button"
              onClick={() => setViewMode('highlights')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
                viewMode === 'highlights'
                  ? 'bg-white text-orange-800 shadow-xs'
                  : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              Resumos & Pontos
            </button>
            {onGoToPodcastTab && (
              <button
                type="button"
                onClick={onGoToPodcastTab}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg text-slate-700 hover:text-orange-700 hover:bg-white/70 transition-all whitespace-nowrap"
              >
                <Headphones className="w-3.5 h-3.5" aria-hidden="true" />
                Podcast de revisão
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadTxt}
              aria-label="Baixar resumo estruturado e takeaways em arquivo .txt"
              className="btn-3d-emerald inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              {downloadedNotice === 'txt' ? 'Baixado (.txt)' : 'Baixar .txt'}
            </button>

            {onShare && (
              <button
                type="button"
                onClick={onShare}
                aria-label="Compartilhar resumo, flashcards e teste deste kit"
                className="btn-3d-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
              >
                <Share2 className="w-3.5 h-3.5 text-orange-600" aria-hidden="true" />
                Compartilhar
              </button>
            )}

            <button
              type="button"
              onClick={handleDownloadPdf}
              aria-label="Baixar resumo estruturado e takeaways em arquivo .pdf"
              className="btn-3d-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-rose-600" aria-hidden="true" />
              {downloadedNotice === 'pdf' ? 'Baixado (.pdf)' : 'Baixar .pdf'}
            </button>

            {onOpenTheaCreator && (
              <button
                type="button"
                onClick={onOpenTheaCreator}
                className="btn-3d-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
              >
                <BookPlus className="w-3.5 h-3.5 text-orange-600" aria-hidden="true" />
                + Novo Kit
              </button>
            )}

            {onGoToQuizTab && (
              <button
                type="button"
                onClick={onGoToQuizTab}
                className="btn-3d-coral inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
              >
                <ListChecks className="w-3.5 h-3.5" aria-hidden="true" />
                {quizCount > 0 ? `Responder Perguntas (${quizCount})` : 'Criar Perguntas'}
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              disabled={isGenerating || sources.length === 0}
              onClick={handleRegenerate}
              className="btn-3d-primary inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isGenerating ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              {isGenerating ? 'Atualizando...' : 'Atualizar Resumo'}
            </button>
          </div>
        </div>

        <div className="pt-1 border-t border-amber-200/70">
          <p className="text-xs font-semibold text-teal-800 flex flex-wrap items-center gap-1.5">
            <span>
              {notebook.subject} · {sources.length}{' '}
              {sources.length === 1 ? 'material conectado' : 'materiais conectados'}
            </span>
            <AnimatePresence>
              {isNotebookSubjectCelebrating && recentLevelUp && (
                <motion.span
                  key={`header-lvl-${recentLevelUp.toLevel}`}
                  initial={
                    prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.95 }
                  }
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ type: 'spring', stiffness: 320, damping: 22 }}
                  style={{
                    color: celebratingStat?.progress.theme.accentHex ?? '#d97706',
                    textShadow: `0 0 12px ${
                      celebratingStat?.progress.theme.ringShadowHex ?? '#d97706'
                    }40`,
                  }}
                >
                  · Novo nível de domínio: Nível {recentLevelUp.toLevel}
                </motion.span>
              )}
            </AnimatePresence>
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 mt-0.5">
            {notebook.title}
          </h1>
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="p-3 text-sm text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
          {errorMsg}
        </div>
      )}

      {insufficientWarning && (
        <div
          role="alert"
          className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-bold text-sm">Não há informações suficientes para ampliar</p>
              <p className="mt-0.5 leading-relaxed text-amber-900">{insufficientWarning}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onGoToMaterialsTab && (
              <button
                type="button"
                onClick={onGoToMaterialsTab}
                className="btn-3d-secondary px-3 py-1.5 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
              >
                Adicionar materiais
              </button>
            )}
            <button
              type="button"
              onClick={() => setInsufficientWarning(null)}
              className="px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:text-amber-950 whitespace-nowrap"
            >
              Fechar
            </button>
          </div>
        </div>
      )}

      {(isGenerating || adjustingAction !== null) && (
        <div
          role="status"
          aria-live="polite"
          className="p-3.5 rounded-2xl bg-sky-50 border border-sky-300 text-sky-950 text-xs font-semibold flex items-center gap-3 shadow-xs"
        >
          <RefreshCw className="w-4 h-4 text-sky-700 animate-spin shrink-0" aria-hidden="true" />
          <span>
            {isGenerating
              ? 'Atualizando e reorganizando todo o resumo a partir dos materiais conectados...'
              : adjustingAction === 'expand'
              ? 'Atualizando resumo: ampliando gradualmente detalhes, experimentos e tópicos do material...'
              : 'Atualizando resumo: condensando gradualmente mantendo todos os temas principais...'}
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 space-y-6">
          {viewMode === 'guide' ? (
            <article className="card-3d rounded-2xl p-6 sm:p-8 space-y-5">
              {notebook.summaryMarkdown && onAdjustSummary && (
                <div className="space-y-3 pb-4 border-b border-stone-200">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs font-semibold text-slate-700">
                      Reescreva os tópicos para explicar melhor ou resumir em poucas palavras (sem limite máximo)
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isGenerating || adjustingAction !== null}
                        onClick={() => handleAdjustLength('condense')}
                        className="btn-3d-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 disabled:opacity-50"
                      >
                        <Minimize2 className="w-3.5 h-3.5 text-slate-700" aria-hidden="true" />
                        {adjustingAction === 'condense'
                          ? 'Resumindo...'
                          : 'Resumir tópicos (poucas palavras)'}
                      </button>
                      <button
                        type="button"
                        disabled={isGenerating || adjustingAction !== null}
                        onClick={() => handleAdjustLength('expand')}
                        className="btn-3d-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 disabled:opacity-50"
                      >
                        <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                        {adjustingAction === 'expand'
                          ? 'Explicando melhor...'
                          : 'Reescrever explicando melhor'}
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    {summaryTopics.length > 0 && (
                      <select
                        value={targetTopic}
                        onChange={(e) => setTargetTopic(e.target.value)}
                        aria-label="Selecionar tópico específico para reescrever"
                        className="well-3d sm:max-w-[230px] px-3 py-2 text-xs font-semibold text-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-600"
                      >
                        <option value="">Todos os tópicos ({summaryTopics.length})</option>
                        {summaryTopics.map((topic) => (
                          <option key={topic} value={topic}>
                            {topic}
                          </option>
                        ))}
                      </select>
                    )}
                    <input
                      type="text"
                      value={customInstruction}
                      onChange={(e) => setCustomInstruction(e.target.value)}
                      placeholder="Opcional: peça exatamente o que ajustar (ex: dar exemplos clínicos nesse tópico, ou resumir em 2 linhas)..."
                      aria-label="Instrução opcional para aumentar ou diminuir o resumo"
                      className="well-3d flex-1 px-3 py-2 text-xs text-slate-900 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                </div>
              )}

              {attachedImages.length > 0 && (
                <div className="p-4 rounded-2xl bg-amber-50/60 border border-amber-200/80 space-y-2.5">
                  <p className="text-xs font-bold text-slate-800">
                    Imagens, quadros e esquemas conectados ({attachedImages.length})
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {attachedImages.map((img, i) => (
                      <figure
                        key={`${img.title}-${i}`}
                        className="rounded-xl overflow-hidden bg-white border border-stone-200"
                      >
                        <img
                          src={img.dataUrl}
                          alt={img.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-40 object-contain bg-stone-50"
                        />
                        <figcaption className="px-3 py-1.5 text-[11px] font-semibold text-slate-700 truncate border-t border-stone-200">
                          {img.title}
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                </div>
              )}

              {notebook.summaryMarkdown ? (
                <SafeMarkdownView markdown={notebook.summaryMarkdown} />
              ) : (
                <div className="py-12 text-center">
                  <BookOpen className="w-6 h-6 text-teal-600 mx-auto mb-2" aria-hidden="true" />
                  <p className="text-sm font-semibold text-slate-700">
                    Este caderno ainda não possui um resumo estruturado.
                  </p>
                  <p className="text-xs text-slate-600 mt-1">
                    Adicione PDFs, slides, fotos ou anotações em Materiais e clique em “Atualizar Resumo”.
                  </p>
                </div>
              )}
            </article>
          ) : (
            <div className="space-y-6">
              <section className="card-3d rounded-2xl p-6 bg-gradient-to-br from-amber-100/70 via-amber-50/50 to-white border-amber-300/80">
                <h2 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
                  <Lightbulb className="w-5 h-5 text-amber-600 shrink-0" aria-hidden="true" />
                  Explicação Intuitiva (Método Feynman)
                </h2>
                <p className="mt-3 text-[15px] text-slate-700 leading-relaxed">
                  {notebook.feynmanSummary ||
                    'Atualize o resumo para ver uma analogia clara no estilo Feynman.'}
                </p>
              </section>

              <section className="card-3d rounded-2xl p-6 bg-gradient-to-br from-emerald-100/60 via-teal-50/40 to-white border-emerald-300/80">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    Pontos-Chave de Retenção
                  </h2>
                  {notebook.keyTakeaways.length > 0 && (
                    <span className="text-xs font-mono font-semibold text-emerald-700 tabular-nums">
                      {notebook.keyTakeaways.filter((_, i) => checkedTakeaways[`${notebook.id}-${i}`]).length}/
                      {notebook.keyTakeaways.length}
                    </span>
                  )}
                </div>
                {notebook.keyTakeaways.length > 0 ? (
                  <ul className="mt-4 space-y-2.5">
                    {notebook.keyTakeaways.map((point, idx) => {
                      const isDone = Boolean(checkedTakeaways[`${notebook.id}-${idx}`]);
                      return (
                        <li key={idx}>
                          <button
                            type="button"
                            onClick={() => toggleTakeaway(idx)}
                            className={`w-full text-left p-3 rounded-xl border transition-all flex items-start gap-3 text-sm ${
                              isDone
                                ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
                                : 'bg-white/95 border-stone-200 text-slate-700 hover:border-emerald-400'
                            }`}
                          >
                            <span
                              className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 mt-0.5 text-[11px] font-mono font-bold tabular-nums ${
                                isDone
                                  ? 'bg-emerald-600 border-emerald-600 text-white'
                                  : 'bg-emerald-50 border-emerald-300 text-emerald-700'
                              }`}
                            >
                              {isDone ? <Check className="w-3 h-3" aria-hidden="true" /> : idx + 1}
                            </span>
                            <span className={isDone ? 'line-through opacity-80' : ''}>{point}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="mt-2 text-xs text-slate-600">
                    Os pontos essenciais aparecerão após o processamento das fontes.
                  </p>
                )}
              </section>
            </div>
          )}

          {viewMode === 'guide' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <section className="card-3d rounded-2xl p-5 bg-gradient-to-br from-amber-100/70 via-amber-50/45 to-white border-amber-300/80">
                <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                  <Lightbulb className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                  Explicação Intuitiva (Método Feynman)
                </h2>
                <p className="mt-2.5 text-sm text-slate-700 leading-relaxed">
                  {notebook.feynmanSummary ||
                    'Atualize o resumo para obter uma analogia clara no estilo Feynman.'}
                </p>
              </section>

              <section className="card-3d rounded-2xl p-5 bg-gradient-to-br from-emerald-100/55 via-teal-50/35 to-white border-emerald-300/80">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-base font-bold text-slate-900">
                    Pontos-Chave de Retenção
                  </h2>
                  {notebook.keyTakeaways.length > 0 && (
                    <span className="text-[11px] font-mono font-semibold text-emerald-700 tabular-nums">
                      {notebook.keyTakeaways.filter((_, i) => checkedTakeaways[`${notebook.id}-${i}`]).length}/
                      {notebook.keyTakeaways.length}
                    </span>
                  )}
                </div>
                {notebook.keyTakeaways.length > 0 ? (
                  <ul className="mt-3 space-y-2">
                    {notebook.keyTakeaways.map((point, idx) => {
                      const isDone = Boolean(checkedTakeaways[`${notebook.id}-${idx}`]);
                      return (
                        <li key={idx}>
                          <button
                            type="button"
                            onClick={() => toggleTakeaway(idx)}
                            className={`w-full text-left p-2.5 rounded-xl border transition-all flex items-start gap-2.5 text-xs ${
                              isDone
                                ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
                                : 'bg-white/95 border-stone-200 text-slate-700 hover:border-emerald-400'
                            }`}
                          >
                            <span
                              className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 text-[11px] font-mono font-bold tabular-nums ${
                                isDone
                                  ? 'bg-emerald-600 border-emerald-600 text-white'
                                  : 'bg-emerald-50 border-emerald-300 text-emerald-700'
                              }`}
                            >
                              {isDone ? <Check className="w-3 h-3" aria-hidden="true" /> : idx + 1}
                            </span>
                            <span className={isDone ? 'line-through opacity-80' : ''}>{point}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="mt-2 text-xs text-slate-600">
                    Os pontos essenciais aparecerão após o processamento das fontes.
                  </p>
                )}
              </section>
            </div>
          )}
        </div>

        {/* Right Analytics & Level Up Column */}
        <div className="space-y-6">
          <StudyTimeDonutCard
            bundles={allBundles}
            onGoToCalendarTab={onGoToCalendarTab}
          />

          <div className="relative">
            <AnimatePresence>
              {recentLevelUp && (
                <motion.div
                  key={`summary-glow-${recentLevelUp.subject}-${recentLevelUp.toLevel}`}
                  aria-hidden="true"
                  initial={{ opacity: 0, scale: 0.97 }}
                  animate={
                    prefersReducedMotion
                      ? { opacity: 0.45, scale: 1 }
                      : {
                          opacity: [0.34, 0.62, 0.34],
                          scale: [0.985, 1.02, 0.985],
                        }
                  }
                  exit={{ opacity: 0, scale: 0.98 }}
                  transition={
                    prefersReducedMotion
                      ? { duration: 0.25 }
                      : { duration: 2.8, repeat: Infinity, ease: 'easeInOut' }
                  }
                  className="pointer-events-none absolute -inset-2 rounded-3xl blur-xl"
                  style={{
                    background: `radial-gradient(circle at 50% 25%, ${
                      celebratingStat?.progress.theme.gradientStart ?? '#fbbf24'
                    }55 0%, ${
                      celebratingStat?.progress.theme.gradientEnd ?? '#ea580c'
                    }26 60%, transparent 82%)`,
                  }}
                />
              )}
            </AnimatePresence>

            <motion.div
              key={
                recentLevelUp
                  ? `lvl-card-${recentLevelUp.subject}-${recentLevelUp.toLevel}`
                  : 'lvl-card-steady'
              }
              initial={
                recentLevelUp && !prefersReducedMotion
                  ? { opacity: 0.85, y: 8, scale: 0.985 }
                  : false
              }
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ type: 'spring', stiffness: 280, damping: 24 }}
              className="relative"
            >
              <SubjectLevelCard
                activeSubject={notebook.subject}
                subjectLevels={subjectLevels}
                recentLevelUp={recentLevelUp}
                onDismissLevelUp={onDismissLevelUp}
                onSelectSubjectNotebook={onSelectSubjectNotebook}
              />
            </motion.div>
          </div>
        </div>
      </div>
    </div>
  );
}
