import type { CalendarEventItem, Flashcard, QuizSet } from '../types/study';

export type Sm2Rating = 0 | 1 | 2 | 3; // 0 = Errei, 1 = Difícil, 2 = Bom, 3 = Fácil

export interface Sm2Result {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  nextReviewIso: string;
}

/**
 * SuperMemo SM-2 inspired spaced-repetition interval calculator (Thea-style active recall).
 */
export function calculateNextSm2Review(
  card: Pick<Flashcard, 'easeFactor' | 'intervalDays' | 'repetitions'>,
  rating: Sm2Rating,
  nowDate: Date = new Date()
): Sm2Result {
  const qualityMap: Record<Sm2Rating, number> = {
    0: 1, // Complete reset
    1: 3, // Hard
    2: 4, // Good
    3: 5, // Easy
  };
  const q = qualityMap[rating];

  let repetitions = card.repetitions;
  let intervalDays = card.intervalDays;
  let easeFactor = card.easeFactor;

  if (q < 3) {
    repetitions = 0;
    intervalDays = 1;
  } else {
    if (repetitions === 0) {
      intervalDays = 1;
    } else if (repetitions === 1) {
      intervalDays = 6;
    } else {
      intervalDays = Math.round(intervalDays * easeFactor);
    }
    repetitions += 1;
  }

  easeFactor = easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
  if (easeFactor < 1.3) easeFactor = 1.3;
  if (easeFactor > 4.0) easeFactor = 4.0;
  easeFactor = Math.round(easeFactor * 100) / 100;

  const nextDate = new Date(nowDate.getTime());
  nextDate.setUTCDate(nextDate.getUTCDate() + Math.max(1, intervalDays));

  return {
    easeFactor,
    intervalDays: Math.min(3650, Math.max(1, intervalDays)),
    repetitions: Math.min(1000, repetitions),
    nextReviewIso: nextDate.toISOString(),
  };
}

export interface ReviewSlotSuggestion {
  title: string;
  startIso: string;
  endIso: string;
  reason: string;
}

/**
 * Finds conflict-free review slots over the next days aligned with spaced repetition milestones.
 */
export function findOptimalReviewSlots(params: {
  notebookTitle: string;
  existingEvents: CalendarEventItem[];
  baseDate?: Date;
  durationMinutes?: number;
  preferredStartHour?: number;
  preferredEndHour?: number;
  dayOffsets?: number[];
}): ReviewSlotSuggestion[] {
  const {
    notebookTitle,
    existingEvents,
    baseDate = new Date(),
    durationMinutes = 45,
    preferredStartHour = 9,
    preferredEndHour = 20,
    dayOffsets = [1, 3, 7],
  } = params;

  const reasonLabels = [
    'Revisão D+1 (consolidação inicial)',
    'Revisão D+3 (reforço ativo)',
    'Revisão D+7 (retenção de longo prazo)',
  ];

  const busyIntervals = existingEvents
    .map((ev) => ({
      start: new Date(ev.startIso).getTime(),
      end: new Date(ev.endIso).getTime(),
    }))
    .filter((b) => Number.isFinite(b.start) && Number.isFinite(b.end));

  const suggestions: ReviewSlotSuggestion[] = [];

  dayOffsets.forEach((offsetDays, idx) => {
    const targetDay = new Date(baseDate.getTime());
    targetDay.setDate(targetDay.getDate() + offsetDays);

    let chosenStart: Date | null = null;

    for (let hour = preferredStartHour; hour < preferredEndHour; hour += 1) {
      for (const minute of [0, 30]) {
        const candidateStart = new Date(targetDay.getTime());
        candidateStart.setHours(hour, minute, 0, 0);
        const candidateEnd = new Date(candidateStart.getTime() + durationMinutes * 60_000);

        if (candidateEnd.getHours() > preferredEndHour) continue;

        const cStartMs = candidateStart.getTime();
        const cEndMs = candidateEnd.getTime();
        const hasConflict = busyIntervals.some(
          (b) => cStartMs < b.end && cEndMs > b.start
        );

        if (!hasConflict) {
          chosenStart = candidateStart;
          busyIntervals.push({ start: cStartMs, end: cEndMs });
          break;
        }
      }
      if (chosenStart) break;
    }

    if (!chosenStart) {
      chosenStart = new Date(targetDay.getTime());
      chosenStart.setHours(preferredStartHour, 0, 0, 0);
    }

    const chosenEnd = new Date(chosenStart.getTime() + durationMinutes * 60_000);

    suggestions.push({
      title: `Revisão: ${notebookTitle}`,
      startIso: chosenStart.toISOString(),
      endIso: chosenEnd.toISOString(),
      reason: reasonLabels[idx] ?? `Revisão D+${offsetDays}`,
    });
  });

  return suggestions;
}

export interface MasteryStats {
  dueCardsCount: number;
  masteredCardsCount: number;
  totalCardsCount: number;
  averageQuizPercent: number | null;
  masteryPercent: number;
}

export function calculateNotebookMastery(
  flashcards: Flashcard[],
  quizzes: QuizSet[],
  nowDate: Date = new Date()
): MasteryStats {
  const nowMs = nowDate.getTime();
  const totalCardsCount = flashcards.length;
  const dueCardsCount = flashcards.filter((c) => new Date(c.nextReviewIso).getTime() <= nowMs).length;
  const masteredCardsCount = flashcards.filter((c) => c.repetitions >= 2 && c.intervalDays >= 6).length;

  const attemptedQuizzes = quizzes.filter((q) => q.lastScore >= 0 && q.totalQuestions > 0);
  const averageQuizPercent =
    attemptedQuizzes.length > 0
      ? Math.round(
          (attemptedQuizzes.reduce((acc, q) => acc + q.lastScore / q.totalQuestions, 0) /
            attemptedQuizzes.length) *
            100
        )
      : null;

  const cardRatio = totalCardsCount > 0 ? masteredCardsCount / totalCardsCount : 0;
  const quizRatio = averageQuizPercent !== null ? averageQuizPercent / 100 : cardRatio;
  const masteryPercent =
    totalCardsCount === 0 && averageQuizPercent === null
      ? 0
      : Math.round(((cardRatio * 0.5 + quizRatio * 0.5) * 100));

  return {
    dueCardsCount,
    masteredCardsCount,
    totalCardsCount,
    averageQuizPercent,
    masteryPercent,
  };
}
