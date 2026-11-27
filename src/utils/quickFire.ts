import type { Flashcard } from '../types/study';
import type { NotebookBundle } from './seedData';

export interface QuickFireCardItem {
  notebookId: string;
  notebookTitle: string;
  subject: string;
  card: Flashcard;
  overdueHours: number;
}

export interface QuickFireDailyState {
  completedDays: string[]; // YYYY-MM-DD local dates
  snoozedDay: string | null; // YYYY-MM-DD if user clicked "Lembrar depois" today
  lastRatedSummary?: {
    dayKey: string;
    cardFront: string;
    intervalDays: number;
    subject: string;
  };
  browserAlertsEnabled: boolean;
}

const STORAGE_PREFIX = 'caderno_vivo_quickfire_v1';

export function getLocalDayKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getPreviousDayKey(dayKey: string): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  if (!y || !m || !d) return dayKey;
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() - 1);
  return getLocalDayKey(dt);
}

/**
 * Collects all flashcards whose nextReviewIso <= now across every notebook bundle,
 * ordered by most overdue first so forgotten/urgent concepts get priority in Quick-Fire.
 */
export function collectDueQuickFireCards(
  bundles: NotebookBundle[],
  nowDate: Date = new Date()
): QuickFireCardItem[] {
  const nowMs = nowDate.getTime();
  const due: QuickFireCardItem[] = [];

  for (const bundle of bundles) {
    for (const card of bundle.flashcards) {
      const dueMs = new Date(card.nextReviewIso).getTime();
      if (!Number.isFinite(dueMs) || dueMs <= nowMs) {
        const overdueHours = Number.isFinite(dueMs)
          ? Math.max(0, Math.round((nowMs - dueMs) / 3_600_000))
          : 0;
        due.push({
          notebookId: bundle.notebook.id,
          notebookTitle: bundle.notebook.title,
          subject: bundle.notebook.subject.trim() || 'Estudos Gerais',
          card,
          overdueHours,
        });
      }
    }
  }

  due.sort((a, b) => {
    const aDue = new Date(a.card.nextReviewIso).getTime();
    const bDue = new Date(b.card.nextReviewIso).getTime();
    if (aDue !== bDue) return aDue - bDue;
    return a.card.repetitions - b.card.repetitions;
  });

  return due;
}

export function hasCompletedQuickFireToday(
  state: QuickFireDailyState,
  nowDate: Date = new Date()
): boolean {
  const todayKey = getLocalDayKey(nowDate);
  return state.completedDays.includes(todayKey);
}

export function shouldTriggerDailyQuickFire(
  state: QuickFireDailyState,
  dueCount: number,
  nowDate: Date = new Date()
): boolean {
  if (dueCount <= 0) return false;
  const todayKey = getLocalDayKey(nowDate);
  if (state.completedDays.includes(todayKey)) return false;
  if (state.snoozedDay === todayKey) return false;
  return true;
}

/**
 * Computes the active daily Quick-Fire streak ending today (or yesterday if today isn't done yet).
 */
export function computeDailyStreak(
  completedDays: string[],
  nowDate: Date = new Date()
): number {
  if (completedDays.length === 0) return 0;
  const set = new Set(completedDays);
  const todayKey = getLocalDayKey(nowDate);
  const yesterdayKey = getPreviousDayKey(todayKey);

  let cursor = set.has(todayKey) ? todayKey : set.has(yesterdayKey) ? yesterdayKey : null;
  if (!cursor) return 0;

  let streak = 0;
  while (cursor && set.has(cursor) && streak < 3650) {
    streak += 1;
    cursor = getPreviousDayKey(cursor);
  }
  return streak;
}

export function recordQuickFireCompletion(
  state: QuickFireDailyState,
  summary: { cardFront: string; intervalDays: number; subject: string },
  nowDate: Date = new Date()
): QuickFireDailyState {
  const todayKey = getLocalDayKey(nowDate);
  const uniqueDays = Array.from(new Set([...state.completedDays, todayKey])).sort().slice(-365);
  return {
    ...state,
    completedDays: uniqueDays,
    snoozedDay: state.snoozedDay === todayKey ? null : state.snoozedDay,
    lastRatedSummary: {
      dayKey: todayKey,
      cardFront: summary.cardFront,
      intervalDays: summary.intervalDays,
      subject: summary.subject,
    },
  };
}

export function snoozeQuickFireForToday(
  state: QuickFireDailyState,
  nowDate: Date = new Date()
): QuickFireDailyState {
  return {
    ...state,
    snoozedDay: getLocalDayKey(nowDate),
  };
}

export function getDefaultQuickFireState(): QuickFireDailyState {
  return {
    completedDays: [],
    snoozedDay: null,
    browserAlertsEnabled: false,
  };
}

export function loadQuickFireState(userKey: string = 'local'): QuickFireDailyState {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}:${userKey}`);
    if (!raw) return getDefaultQuickFireState();
    const parsed = JSON.parse(raw) as Partial<QuickFireDailyState>;
    return {
      completedDays: Array.isArray(parsed.completedDays)
        ? parsed.completedDays.filter((d): d is string => typeof d === 'string')
        : [],
      snoozedDay: typeof parsed.snoozedDay === 'string' ? parsed.snoozedDay : null,
      lastRatedSummary:
        parsed.lastRatedSummary && typeof parsed.lastRatedSummary.dayKey === 'string'
          ? parsed.lastRatedSummary
          : undefined,
      browserAlertsEnabled: Boolean(parsed.browserAlertsEnabled),
    };
  } catch {
    return getDefaultQuickFireState();
  }
}

export function saveQuickFireState(
  state: QuickFireDailyState,
  userKey: string = 'local'
): void {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}:${userKey}`, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}
