import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Link2,
  Mail,
  MessageCircle,
  RefreshCw,
  Share2,
  X,
} from 'lucide-react';
import type { Flashcard, QuizSet, StudyNotebook, StudySource } from '../types/study';
import {
  buildEmailShareUrl,
  buildShareableText,
  buildShareUrl,
  buildWhatsAppShareUrl,
} from '../utils/shareContent';
import {
  buildSummaryPdfFilename,
  generateSummaryPdfBlob,
  type PdfAttachedImage,
} from '../utils/summaryPdf';

interface ShareContentModalProps {
  notebook: StudyNotebook;
  sources: StudySource[];
  flashcards: Flashcard[];
  quizzes: QuizSet[];
  sourceImages?: PdfAttachedImage[];
  onClose: () => void;
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back to hidden textarea copy below (common inside restricted iframes)
    }
  }
  if (typeof document === 'undefined') return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  } finally {
    textarea.remove();
  }
  return copied;
}

export function ShareContentModal({
  notebook,
  sources,
  flashcards,
  quizzes,
  sourceImages = [],
  onClose,
}: ShareContentModalProps) {
  const [includeSummary, setIncludeSummary] = useState(Boolean(notebook.summaryMarkdown.trim()));
  const [includeFeynmanAndTakeaways, setIncludeFeynmanAndTakeaways] = useState(
    Boolean(notebook.feynmanSummary.trim() || notebook.keyTakeaways.length > 0)
  );
  const [includeFlashcards, setIncludeFlashcards] = useState(flashcards.length > 0);
  const [includeQuiz, setIncludeQuiz] = useState(quizzes.length > 0);

  const [shareUrl, setShareUrl] = useState<string>('');
  const [isCreatingLink, setIsCreatingLink] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const totalQuizQuestions = useMemo(
    () => quizzes.reduce((sum, q) => sum + q.questions.length, 0),
    [quizzes]
  );

  const shareText = useMemo(
    () =>
      buildShareableText(notebook, flashcards, quizzes, {
        includeSummary,
        includeFeynmanAndTakeaways,
        includeFlashcards,
        includeQuiz,
        shareUrl: shareUrl || undefined,
      }),
    [
      notebook,
      flashcards,
      quizzes,
      includeSummary,
      includeFeynmanAndTakeaways,
      includeFlashcards,
      includeQuiz,
      shareUrl,
    ]
  );

  const ensureShareLink = async (): Promise<string> => {
    if (shareUrl) return shareUrl;
    setIsCreatingLink(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          notebook: {
            title: notebook.title,
            subject: notebook.subject,
            summaryMarkdown: includeSummary ? notebook.summaryMarkdown : '',
            feynmanSummary: includeFeynmanAndTakeaways ? notebook.feynmanSummary : '',
            keyTakeaways: includeFeynmanAndTakeaways ? notebook.keyTakeaways : [],
          },
          sources: sources.map((s) => ({
            title: s.title,
            sourceType: s.sourceType,
            content: s.content,
            wordCount: s.wordCount,
          })),
          flashcards: includeFlashcards
            ? flashcards.map((c) => ({ front: c.front, back: c.back }))
            : [],
          quizzes: includeQuiz
            ? quizzes.map((q) => ({
                title: q.title,
                difficulty: q.difficulty,
                questions: q.questions,
              }))
            : [],
        }),
      });
      const data = (await res.json()) as { shareId?: string; error?: string };
      if (!res.ok || !data.shareId) {
        throw new Error(data.error || 'Não foi possível gerar o link compartilhável.');
      }
      const nextUrl = buildShareUrl(window.location.origin, data.shareId);
      setShareUrl(nextUrl);
      return nextUrl;
    } finally {
      setIsCreatingLink(false);
    }
  };

  const handleGenerateAndCopyLink = async () => {
    setErrorMsg(null);
    try {
      const url = await ensureShareLink();
      const copied = await copyTextWithFallback(url);
      setStatusNotice(
        copied
          ? 'Link compartilhável gerado e copiado!'
          : 'Link gerado abaixo! Selecione e pressione Ctrl+C para copiar.'
      );
      window.setTimeout(() => setStatusNotice(null), 4000);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao gerar link compartilhável.');
    }
  };

  const handleCopyText = async () => {
    setErrorMsg(null);
    const copied = await copyTextWithFallback(shareText);
    if (copied) {
      setStatusNotice('Conteúdo copiado para a área de transferência!');
      window.setTimeout(() => setStatusNotice(null), 2600);
    } else {
      setErrorMsg('Não foi possível copiar automaticamente neste navegador.');
    }
  };

  const handleDownloadPdf = () => {
    setErrorMsg(null);
    try {
      const blob = generateSummaryPdfBlob(notebook, sources, sourceImages);
      const filename = buildSummaryPdfFilename(notebook.title);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setStatusNotice('PDF baixado com sucesso!');
      window.setTimeout(() => setStatusNotice(null), 2600);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao gerar PDF.');
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return;
    setErrorMsg(null);
    try {
      const url = await ensureShareLink();
      await navigator.share({
        title: `${notebook.title} — ${notebook.subject}`,
        text: `Material de estudo de ${notebook.subject} no Caderno Vivo`,
        url,
      });
    } catch {
      // User canceled native share dialog
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Compartilhar kit e resumo de estudo"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
    >
      <div className="card-3d w-full max-w-xl max-h-[90dvh] overflow-y-auto rounded-2xl bg-[#fffdf8] border border-amber-200 shadow-2xl">
        <div className="px-5 py-4 border-b border-amber-200/70 bg-gradient-to-r from-amber-50/85 via-[#fffdf8] to-teal-50/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-orange-500 to-rose-600 text-white flex items-center justify-center shadow-[0_2px_0_#9a3412] shrink-0">
              <Share2 className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-slate-900 truncate">
                Compartilhar Conteúdo
              </h2>
              <p className="text-[11px] text-slate-600 truncate">
                {notebook.title} · {notebook.subject}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de compartilhamento"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {errorMsg && (
            <p role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">
              {errorMsg}
            </p>
          )}

          {statusNotice && (
            <p role="status" className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-xs font-semibold text-emerald-900 flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
              <span>{statusNotice}</span>
            </p>
          )}

          <div className="space-y-2">
            <p className="text-xs font-bold text-slate-800">
              Escolha o que incluir ao compartilhar:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="well-3d rounded-xl px-3 py-2.5 flex items-center gap-2.5 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSummary}
                  onChange={(e) => {
                    setIncludeSummary(e.target.checked);
                    setShareUrl('');
                  }}
                  className="rounded border-stone-400 text-teal-700 focus:ring-teal-600"
                />
                <span>Resumo completo</span>
              </label>

              <label className="well-3d rounded-xl px-3 py-2.5 flex items-center gap-2.5 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeFeynmanAndTakeaways}
                  onChange={(e) => {
                    setIncludeFeynmanAndTakeaways(e.target.checked);
                    setShareUrl('');
                  }}
                  className="rounded border-stone-400 text-teal-700 focus:ring-teal-600"
                />
                <span>Feynman & Pontos-Chave</span>
              </label>

              <label className="well-3d rounded-xl px-3 py-2.5 flex items-center gap-2.5 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeFlashcards}
                  disabled={flashcards.length === 0}
                  onChange={(e) => {
                    setIncludeFlashcards(e.target.checked);
                    setShareUrl('');
                  }}
                  className="rounded border-stone-400 text-teal-700 focus:ring-teal-600"
                />
                <span>Flashcards ({flashcards.length})</span>
              </label>

              <label className="well-3d rounded-xl px-3 py-2.5 flex items-center gap-2.5 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeQuiz}
                  disabled={totalQuizQuestions === 0}
                  onChange={(e) => {
                    setIncludeQuiz(e.target.checked);
                    setShareUrl('');
                  }}
                  className="rounded border-stone-400 text-teal-700 focus:ring-teal-600"
                />
                <span>
                  Teste ({totalQuizQuestions} {totalQuizQuestions === 1 ? 'questão' : 'questões'})
                </span>
              </label>
            </div>
          </div>

          {/* Link Compartilhável */}
          <div className="space-y-2">
            <p className="text-xs font-bold text-slate-800">
              Link direto para colegas importarem o kit:
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                readOnly
                value={shareUrl || 'Clique em "Gerar e Copiar Link" para criar um endereço'}
                aria-label="Link de compartilhamento do kit"
                className="well-3d flex-1 px-3 py-2 text-xs text-slate-700 rounded-xl font-mono"
              />
              <button
                type="button"
                disabled={isCreatingLink}
                onClick={handleGenerateAndCopyLink}
                className="btn-3d-primary inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 disabled:opacity-55"
              >
                {isCreatingLink ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {isCreatingLink ? 'Gerando...' : 'Gerar e Copiar Link'}
              </button>
            </div>
          </div>

          {/* Canais rápidos */}
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-200">
            <button
              type="button"
              onClick={handleCopyText}
              className="btn-3d-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
            >
              <Copy className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
              Copiar Texto
            </button>

            <a
              href={buildWhatsAppShareUrl(shareText)}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-3d-emerald inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
            >
              <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
              WhatsApp
            </a>

            <a
              href={buildEmailShareUrl(`${notebook.title} — ${notebook.subject}`, shareText)}
              className="btn-3d-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
            >
              <Mail className="w-3.5 h-3.5 text-orange-600" aria-hidden="true" />
              E-mail
            </a>

            <button
              type="button"
              onClick={handleDownloadPdf}
              className="btn-3d-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-rose-600" aria-hidden="true" />
              Baixar PDF
            </button>

            {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
              <button
                type="button"
                onClick={handleNativeShare}
                className="btn-3d-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
              >
                <Share2 className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
                Sistema
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
