import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectDueQuickFireCards,
  computeDailyStreak,
  getDefaultQuickFireState,
  getLocalDayKey,
  hasCompletedQuickFireToday,
  recordQuickFireCompletion,
  shouldTriggerDailyQuickFire,
  snoozeQuickFireForToday,
} from './quickFire';
import type { NotebookBundle } from './seedData';

function makeBundles(now: Date): NotebookBundle[] {
  const past2h = new Date(now.getTime() - 2 * 3_600_000).toISOString();
  const past10h = new Date(now.getTime() - 10 * 3_600_000).toISOString();
  const future24h = new Date(now.getTime() + 24 * 3_600_000).toISOString();

  return [
    {
      notebook: {
        id: 'nb-1',
        title: 'Sistema Ocular',
        subject: 'Anatomia Clínica',
        summaryMarkdown: '',
        feynmanSummary: '',
        keyTakeaways: [],
        updatedAtIso: now.toISOString(),
      },
      sources: [],
      quizzes: [],
      flashcards: [
        {
          id: 'fc-future',
          notebookId: 'nb-1',
          front: 'Card futuro',
          back: 'Ainda não venceu',
          easeFactor: 2.5,
          intervalDays: 3,
          repetitions: 1,
          nextReviewIso: future24h,
        },
        {
          id: 'fc-recent-due',
          notebookId: 'nb-1',
          front: 'Card vencido há 2h',
          back: 'Resposta 2h',
          easeFactor: 2.5,
          intervalDays: 1,
          repetitions: 0,
          nextReviewIso: past2h,
        },
      ],
      mindMap: null,
      podcasts: [],
      reviews: [],
    },
    {
      notebook: {
        id: 'nb-2',
        title: 'Ciclo de Krebs',
        subject: 'Bioquímica',
        summaryMarkdown: '',
        feynmanSummary: '',
        keyTakeaways: [],
        updatedAtIso: now.toISOString(),
      },
      sources: [],
      quizzes: [],
      flashcards: [
        {
          id: 'fc-oldest-due',
          notebookId: 'nb-2',
          front: 'Card vencido há 10h',
          back: 'Resposta 10h',
          easeFactor: 2.5,
          intervalDays: 1,
          repetitions: 0,
          nextReviewIso: past10h,
        },
      ],
      mindMap: null,
      podcasts: [],
      reviews: [],
    },
  ];
}

test('collectDueQuickFireCards returns due cards sorted by most overdue first and skips future cards', () => {
  const now = new Date(2026, 10, 26, 12, 0, 0);
  const due = collectDueQuickFireCards(makeBundles(now), now);

  assert.equal(due.length, 2);
  assert.equal(due[0].card.id, 'fc-oldest-due');
  assert.equal(due[0].subject, 'Bioquímica');
  assert.equal(due[0].overdueHours, 10);
  assert.equal(due[1].card.id, 'fc-recent-due');
  assert.equal(due[1].overdueHours, 2);
});

test('shouldTriggerDailyQuickFire respects due cards, daily completion, and snooze', () => {
  const now = new Date(2026, 10, 26, 12, 0, 0);
  const tomorrow = new Date(2026, 10, 27, 9, 0, 0);
  const initial = getDefaultQuickFireState();

  assert.equal(shouldTriggerDailyQuickFire(initial, 0, now), false);
  assert.equal(shouldTriggerDailyQuickFire(initial, 2, now), true);

  const snoozed = snoozeQuickFireForToday(initial, now);
  assert.equal(shouldTriggerDailyQuickFire(snoozed, 2, now), false);
  assert.equal(shouldTriggerDailyQuickFire(snoozed, 2, tomorrow), true);

  const completed = recordQuickFireCompletion(
    initial,
    { cardFront: 'Card vencido', intervalDays: 1, subject: 'Bioquímica' },
    now
  );
  assert.equal(hasCompletedQuickFireToday(completed, now), true);
  assert.equal(shouldTriggerDailyQuickFire(completed, 2, now), false);
  assert.equal(shouldTriggerDailyQuickFire(completed, 2, tomorrow), true);
});

test('computeDailyStreak counts consecutive daily completions ending today or yesterday', () => {
  const today = new Date(2026, 10, 26, 12, 0, 0);
  const d0 = getLocalDayKey(new Date(2026, 10, 26, 12, 0, 0));
  const d1 = getLocalDayKey(new Date(2026, 10, 25, 12, 0, 0));
  const d2 = getLocalDayKey(new Date(2026, 10, 24, 12, 0, 0));
  const dGap = getLocalDayKey(new Date(2026, 10, 22, 12, 0, 0));

  assert.equal(computeDailyStreak([], today), 0);
  assert.equal(computeDailyStreak([dGap], today), 0);
  assert.equal(computeDailyStreak([d2, d1], today), 2);
  assert.equal(computeDailyStreak([dGap, d2, d1, d0], today), 3);
});
