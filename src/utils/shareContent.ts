import type { Flashcard, QuizSet, StudyNotebook, StudySource } from '../types/study';
import { normalizeMarkdownBlock } from './studyAnalytics';

export interface ShareContentOptions {
  includeSummary: boolean;
  includeFeynmanAndTakeaways: boolean;
  includeFlashcards: boolean;
  includeQuiz: boolean;
  shareUrl?: string;
}

export interface SharedKitPayload {
  shareId: string;
  notebook: {
    title: string;
    subject: string;
    summaryMarkdown: string;
    feynmanSummary: string;
    keyTakeaways: string[];
  };
  sources: Array<{
    title: string;
    sourceType: StudySource['sourceType'];
    content: string;
    wordCount: number;
  }>;
  flashcards: Array<{
    front: string;
    back: string;
  }>;
  quizzes: Array<{
    title: string;
    difficulty: QuizSet['difficulty'];
    questions: QuizSet['questions'];
  }>;
  createdAtIso: string;
}

export function buildShareableText(
  notebook: StudyNotebook,
  flashcards: Flashcard[],
  quizzes: QuizSet[],
  options: ShareContentOptions
): string {
  const parts: string[] = [];
  parts.push(`*${notebook.title}*`);
  parts.push(`Matéria: ${notebook.subject}`);

  if (options.shareUrl) {
    parts.push(`Abrir kit completo no Caderno Vivo: ${options.shareUrl}`);
  }

  if (options.includeSummary && notebook.summaryMarkdown.trim()) {
    parts.push('');
    parts.push('--- RESUMO ESTRUTURADO ---');
    parts.push(normalizeMarkdownBlock(notebook.summaryMarkdown));
  }

  if (options.includeFeynmanAndTakeaways) {
    if (notebook.feynmanSummary.trim()) {
      parts.push('');
      parts.push('--- EXPLICAÇÃO INTUITIVA (FEYNMAN) ---');
      parts.push(notebook.feynmanSummary.trim());
    }
    if (notebook.keyTakeaways.length > 0) {
      parts.push('');
      parts.push('--- PONTOS-CHAVE ---');
      notebook.keyTakeaways.forEach((pt, idx) => {
        parts.push(`${idx + 1}. ${pt}`);
      });
    }
  }

  if (options.includeFlashcards && flashcards.length > 0) {
    parts.push('');
    parts.push(`--- FLASHCARDS (${flashcards.length}) ---`);
    flashcards.slice(0, 15).forEach((card, idx) => {
      parts.push(`${idx + 1}. P: ${card.front}\n   R: ${card.back}`);
    });
  }

  if (options.includeQuiz && quizzes.length > 0) {
    const latestQuiz = quizzes[0];
    if (latestQuiz && latestQuiz.questions.length > 0) {
      parts.push('');
      parts.push(`--- TESTE: ${latestQuiz.title} ---`);
      latestQuiz.questions.slice(0, 10).forEach((q, idx) => {
        const opts = q.options
          .map((opt, optIdx) => `   ${String.fromCharCode(65 + optIdx)}) ${opt}`)
          .join('\n');
        parts.push(`${idx + 1}. ${q.question}\n${opts}`);
      });
    }
  }

  return parts.join('\n').trim();
}

export function buildShareUrl(origin: string, shareId: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}/?share=${encodeURIComponent(shareId)}`;
}

export function buildWhatsAppShareUrl(text: string): string {
  const truncated =
    text.length > 3600
      ? `${text.slice(0, 3550)}\n\n...(abra o link acima para ver o conteúdo completo)`
      : text;
  return `https://wa.me/?text=${encodeURIComponent(truncated)}`;
}

export function buildEmailShareUrl(subject: string, text: string): string {
  const truncated =
    text.length > 3600
      ? `${text.slice(0, 3550)}\n\n...(abra o link acima para ver o conteúdo completo)`
      : text;
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(truncated)}`;
}
