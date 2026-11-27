import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEmailShareUrl,
  buildShareableText,
  buildShareUrl,
  buildWhatsAppShareUrl,
} from './shareContent';
import type { Flashcard, QuizSet, StudyNotebook } from '../types/study';

const sampleNotebook: StudyNotebook = {
  id: 'nb-1',
  title: 'Fisiologia Renal',
  subject: 'Fisiologia',
  summaryMarkdown: '## 1. Filtração Glomerular\n\nO néfron filtra o plasma sanguíneo.',
  feynmanSummary: 'O glomérulo funciona como uma peneira de alta precisão.',
  keyTakeaways: ['Néfron é a unidade funcional do rim.'],
  updatedAtIso: '2026-11-27T10:00:00.000Z',
};

const sampleCards: Flashcard[] = [
  {
    id: 'fc-1',
    notebookId: 'nb-1',
    front: 'Qual é a unidade funcional do rim?',
    back: 'O néfron.',
    easeFactor: 2.5,
    intervalDays: 1,
    repetitions: 0,
    nextReviewIso: '2026-11-27T10:00:00.000Z',
  },
];

const sampleQuizzes: QuizSet[] = [
  {
    id: 'q-1',
    notebookId: 'nb-1',
    title: 'Teste Renal',
    difficulty: 'intermediario',
    lastScore: -1,
    totalQuestions: 1,
    createdAtIso: '2026-11-27T10:00:00.000Z',
    questions: [
      {
        id: 'qq-1',
        question: 'Onde ocorre a filtração inicial?',
        options: ['Glomérulo', 'Ureter', 'Bexiga', 'Uretra'],
        correctIndex: 0,
        explanation: 'Ocorre no corpúsculo renal.',
        conceptTag: 'Néfron',
        hint: 'Fica dentro da cápsula de Bowman.',
      },
    ],
  },
];

test('buildShareableText inclui resumo, Feynman, flashcards e quiz conforme opções', () => {
  const shareUrl = buildShareUrl('https://cadernovivo.app/', 'abc123');
  assert.equal(shareUrl, 'https://cadernovivo.app/?share=abc123');

  const fullText = buildShareableText(sampleNotebook, sampleCards, sampleQuizzes, {
    includeSummary: true,
    includeFeynmanAndTakeaways: true,
    includeFlashcards: true,
    includeQuiz: true,
    shareUrl,
  });

  assert.match(fullText, /Fisiologia Renal/);
  assert.match(fullText, /Filtração Glomerular/);
  assert.match(fullText, /Método|FEYNMAN/i);
  assert.match(fullText, /Qual é a unidade funcional do rim\?/);
  assert.match(fullText, /Onde ocorre a filtração inicial\?/);
  assert.match(fullText, /\?share=abc123/);

  const summaryOnlyText = buildShareableText(sampleNotebook, sampleCards, sampleQuizzes, {
    includeSummary: true,
    includeFeynmanAndTakeaways: false,
    includeFlashcards: false,
    includeQuiz: false,
  });

  assert.doesNotMatch(summaryOnlyText, /FLASHCARDS/);
  assert.doesNotMatch(summaryOnlyText, /TESTE:/);
});

test('buildWhatsAppShareUrl e buildEmailShareUrl geram URLs válidas sem estourar limite', () => {
  const longText = 'A'.repeat(5000);
  const wa = buildWhatsAppShareUrl(longText);
  const mail = buildEmailShareUrl('Fisiologia Renal', longText);

  assert.ok(wa.startsWith('https://wa.me/?text='));
  assert.ok(mail.startsWith('mailto:?subject=Fisiologia%20Renal&body='));
  assert.ok(wa.length < 4200);
});
