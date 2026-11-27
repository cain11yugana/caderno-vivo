import type { NotebookBundle } from '../utils/seedData';

export interface LevelTierTheme {
  id: 'sky' | 'indigo' | 'emerald' | 'violet' | 'amber';
  gradientStart: string;
  gradientEnd: string;
  accentHex: string;
  surfaceTintClass: string;
  badgeTextClass: string;
  borderTintClass: string;
  ringShadowHex: string;
}

export interface XpBreakdown {
  quizXp: number;
  reviewFrequencyXp: number;
  studyMaterialXp: number;
  completedReviewsCount: number;
  reviewedFlashcardsCount: number;
  quizAttemptsCount: number;
  quizAccuracyPercent: number | null;
}

export interface LevelProgress {
  level: number;
  totalXp: number;
  xpIntoLevel: number;
  xpForNextLevel: number;
  progressPercent: number;
  rankLabel: string;
  comprehensionLabel: string;
  nextMilestoneLabel: string;
  theme: LevelTierTheme;
}

export interface SubjectLevelStat {
  subject: string;
  notebookCount: number;
  primaryNotebookId: string;
  progress: LevelProgress;
  breakdown: XpBreakdown;
}

export interface SubjectLevelUpEvent {
  subject: string;
  fromLevel: number;
  toLevel: number;
  totalXp: number;
}

export function buildSubjectLevelMap(stats: SubjectLevelStat[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const stat of stats) {
    map.set(stat.subject, stat.progress.level);
  }
  return map;
}

export function detectSubjectLevelUp(
  previousLevels: Map<string, number> | null,
  currentStats: SubjectLevelStat[]
): SubjectLevelUpEvent | null {
  if (!previousLevels) return null;
  for (const stat of currentStats) {
    const prevLevel = previousLevels.get(stat.subject);
    if (prevLevel !== undefined && stat.progress.level > prevLevel) {
      return {
        subject: stat.subject,
        fromLevel: prevLevel,
        toLevel: stat.progress.level,
        totalXp: stat.progress.totalXp,
      };
    }
  }
  return null;
}

export function isSubjectCelebrating(
  event: SubjectLevelUpEvent | null | undefined,
  subject: string
): boolean {
  if (!event) return false;
  return event.subject.trim().toLowerCase() === subject.trim().toLowerCase();
}

export function getTierThemeForLevel(level: number): LevelTierTheme {
  if (level >= 8) {
    return {
      id: 'amber',
      gradientStart: '#fbbf24',
      gradientEnd: '#ea580c',
      accentHex: '#d97706',
      surfaceTintClass: 'from-amber-50 via-orange-50/70 to-white',
      badgeTextClass: 'text-amber-700',
      borderTintClass: 'border-amber-200/90',
      ringShadowHex: '#d97706',
    };
  }
  if (level >= 5) {
    return {
      id: 'violet',
      gradientStart: '#a855f7',
      gradientEnd: '#ec4899',
      accentHex: '#9333ea',
      surfaceTintClass: 'from-violet-50 via-fuchsia-50/70 to-white',
      badgeTextClass: 'text-violet-700',
      borderTintClass: 'border-violet-200/90',
      ringShadowHex: '#9333ea',
    };
  }
  if (level >= 3) {
    return {
      id: 'emerald',
      gradientStart: '#34d399',
      gradientEnd: '#059669',
      accentHex: '#059669',
      surfaceTintClass: 'from-emerald-50 via-teal-50/70 to-white',
      badgeTextClass: 'text-emerald-700',
      borderTintClass: 'border-emerald-200/90',
      ringShadowHex: '#059669',
    };
  }
  if (level >= 2) {
    return {
      id: 'indigo',
      gradientStart: '#6366f1',
      gradientEnd: '#2563eb',
      accentHex: '#4f46e5',
      surfaceTintClass: 'from-indigo-50 via-blue-50/70 to-white',
      badgeTextClass: 'text-indigo-700',
      borderTintClass: 'border-indigo-200/90',
      ringShadowHex: '#4f46e5',
    };
  }
  return {
    id: 'sky',
    gradientStart: '#38bdf8',
    gradientEnd: '#0284c7',
    accentHex: '#0284c7',
    surfaceTintClass: 'from-sky-50 via-cyan-50/60 to-white',
    badgeTextClass: 'text-sky-700',
    borderTintClass: 'border-sky-200/90',
    ringShadowHex: '#0284c7',
  };
}

export function xpThresholdForLevel(level: number): number {
  if (level <= 1) return 0;
  // Smooth progressive curve: L2=120, L3=280, L4=480, L5=720...
  return Math.round(40 * (level - 1) * (level + 1));
}

export function computeLevelFromXp(totalXp: number): LevelProgress {
  const safeXp = Math.max(0, Math.round(totalXp));
  let level = 1;
  while (level < 50 && safeXp >= xpThresholdForLevel(level + 1)) {
    level += 1;
  }

  const currentFloor = xpThresholdForLevel(level);
  const nextFloor = xpThresholdForLevel(level + 1);
  const span = Math.max(1, nextFloor - currentFloor);
  const xpIntoLevel = safeXp - currentFloor;
  const progressPercent = Math.min(100, Math.max(0, Math.round((xpIntoLevel / span) * 100)));

  let rankLabel = 'Explorador';
  let comprehensionLabel = 'Contato inicial';
  let nextMilestoneLabel = `Alcance ${nextFloor} XP para desbloquear Nível ${level + 1}`;
  if (level >= 8) {
    rankLabel = 'Mestre';
    comprehensionLabel = 'Domínio avançado';
    nextMilestoneLabel = `Ritmo de elite · +${span - xpIntoLevel} XP até Nível ${level + 1}`;
  } else if (level >= 5) {
    rankLabel = 'Especialista';
    comprehensionLabel = 'Compreensão sólida';
    nextMilestoneLabel = `Faltam ${span - xpIntoLevel} XP para Especialista Nível ${level + 1}`;
  } else if (level >= 3) {
    rankLabel = 'Praticante';
    comprehensionLabel = 'Em consolidação';
    nextMilestoneLabel = `Faltam ${span - xpIntoLevel} XP para atingir Praticante Nível ${level + 1}`;
  } else if (level >= 2) {
    rankLabel = 'Aprendiz';
    comprehensionLabel = 'Base em formação';
    nextMilestoneLabel = `Faltam ${span - xpIntoLevel} XP para subir ao Nível 3 (Verde Esmeralda)`;
  }

  return {
    level,
    totalXp: safeXp,
    xpIntoLevel,
    xpForNextLevel: span,
    progressPercent,
    rankLabel,
    comprehensionLabel,
    nextMilestoneLabel,
    theme: getTierThemeForLevel(level),
  };
}

export function computeBundleXpBreakdown(bundle: NotebookBundle): XpBreakdown & { totalXp: number } {
  const sourcesXp = bundle.sources.length * 30;
  const summaryXp = bundle.notebook.summaryMarkdown.trim() ? 40 : 0;
  const feynmanXp = bundle.notebook.feynmanSummary.trim() ? 20 : 0;
  const mindMapXp = bundle.mindMap ? Math.min(60, bundle.mindMap.nodes.length * 5) : 0;
  const podcastXp = bundle.podcasts.length * 35;
  const studyMaterialXp = sourcesXp + summaryXp + feynmanXp + mindMapXp + podcastXp;

  let quizEarned = 0;
  let quizPossible = 0;
  let quizAttemptsCount = 0;

  const quizXp = bundle.quizzes.reduce((sum, q) => {
    if (q.lastScore >= 0) {
      quizAttemptsCount += 1;
      quizEarned += q.lastScore;
      quizPossible += Math.max(1, q.totalQuestions);
      const ratio = q.lastScore / Math.max(1, q.totalQuestions);
      // Accuracy bonus rewards high quiz performance
      const bonus = ratio >= 0.8 ? 25 : ratio >= 0.5 ? 10 : 0;
      return sum + q.lastScore * 25 + bonus;
    }
    return sum;
  }, 0);

  const reviewedFlashcardsCount = bundle.flashcards.filter((fc) => fc.repetitions > 0).length;
  const flashcardXp = bundle.flashcards.reduce(
    (sum, fc) => sum + Math.min(10, fc.repetitions) * 15,
    0
  );
  const completedReviewsCount = bundle.reviews.filter((r) => r.status === 'completed').length;
  const scheduledReviewsCount = bundle.reviews.filter((r) => r.status === 'synced').length;
  const reviewFrequencyXp = flashcardXp + completedReviewsCount * 50 + scheduledReviewsCount * 15;

  const quizAccuracyPercent =
    quizPossible > 0 ? Math.round((quizEarned / quizPossible) * 100) : null;

  return {
    quizXp,
    reviewFrequencyXp,
    studyMaterialXp,
    completedReviewsCount,
    reviewedFlashcardsCount,
    quizAttemptsCount,
    quizAccuracyPercent,
    totalXp: studyMaterialXp + quizXp + reviewFrequencyXp,
  };
}

export function computeBundleXp(bundle: NotebookBundle): number {
  return computeBundleXpBreakdown(bundle).totalXp;
}

export function aggregateSubjectLevels(bundles: NotebookBundle[]): SubjectLevelStat[] {
  const bySubject = new Map<
    string,
    {
      xp: number;
      count: number;
      primaryNotebookId: string;
      quizXp: number;
      reviewFrequencyXp: number;
      studyMaterialXp: number;
      completedReviewsCount: number;
      reviewedFlashcardsCount: number;
      quizAttemptsCount: number;
      accuracySum: number;
    }
  >();

  for (const bundle of bundles) {
    const subject = bundle.notebook.subject.trim() || 'Estudos Gerais';
    const current = bySubject.get(subject) ?? {
      xp: 0,
      count: 0,
      primaryNotebookId: bundle.notebook.id,
      quizXp: 0,
      reviewFrequencyXp: 0,
      studyMaterialXp: 0,
      completedReviewsCount: 0,
      reviewedFlashcardsCount: 0,
      quizAttemptsCount: 0,
      accuracySum: 0,
    };

    const part = computeBundleXpBreakdown(bundle);
    bySubject.set(subject, {
      xp: current.xp + part.totalXp,
      count: current.count + 1,
      primaryNotebookId: current.primaryNotebookId,
      quizXp: current.quizXp + part.quizXp,
      reviewFrequencyXp: current.reviewFrequencyXp + part.reviewFrequencyXp,
      studyMaterialXp: current.studyMaterialXp + part.studyMaterialXp,
      completedReviewsCount: current.completedReviewsCount + part.completedReviewsCount,
      reviewedFlashcardsCount: current.reviewedFlashcardsCount + part.reviewedFlashcardsCount,
      quizAttemptsCount: current.quizAttemptsCount + part.quizAttemptsCount,
      accuracySum:
        current.accuracySum + (part.quizAccuracyPercent !== null ? part.quizAccuracyPercent : 0),
    });
  }

  return Array.from(bySubject.entries())
    .map(([subject, data]) => ({
      subject,
      notebookCount: data.count,
      primaryNotebookId: data.primaryNotebookId,
      progress: computeLevelFromXp(data.xp),
      breakdown: {
        quizXp: data.quizXp,
        reviewFrequencyXp: data.reviewFrequencyXp,
        studyMaterialXp: data.studyMaterialXp,
        completedReviewsCount: data.completedReviewsCount,
        reviewedFlashcardsCount: data.reviewedFlashcardsCount,
        quizAttemptsCount: data.quizAttemptsCount,
        quizAccuracyPercent:
          data.quizAttemptsCount > 0 ? Math.round(data.accuracySum / data.quizAttemptsCount) : null,
      },
    }))
    .sort((a, b) => b.progress.totalXp - a.progress.totalXp);
}

/**
 * Fallback helper kept compatible with prior consumers.
 */
export function buildQuestionHint(question: {
  hint?: string;
  conceptTag?: string;
  explanation?: string;
  options: string[];
  correctIndex: number;
}): string {
  if (question.hint && question.hint.trim()) {
    return question.hint.trim();
  }
  const tag = question.conceptTag ? `Foque no conceito de "${question.conceptTag}". ` : '';
  const correctOption = question.options[question.correctIndex] ?? '';
  const firstClause = (question.explanation ?? '').split(/[.;]/)[0]?.trim();
  if (
    firstClause &&
    firstClause.length > 15 &&
    !firstClause.toLowerCase().includes(correctOption.toLowerCase().slice(0, 12))
  ) {
    return `${tag}Pense nisto: ${firstClause}.`;
  }
  return `${tag}Elimine as alternativas que contradizem os mecanismos centrais vistos no resumo.`;
}
