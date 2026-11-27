import type { ExamStudyPlan, StudySource } from '../types/study';

const EXAM_PLANS_STORAGE_KEY = 'caderno_vivo_exam_plans_v1';

export interface ExamPlanValidationResult {
  valid: boolean;
  insufficientInfo: boolean;
  error?: string;
  daysUntilExam: number;
}

export function computeDaysUntilExam(examDateIso: string, todayDate = new Date()): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(examDateIso)) return -1;
  const [y, m, d] = examDateIso.split('-').map(Number);
  const examMidnight = new Date(y, m - 1, d, 0, 0, 0, 0);
  if (
    Number.isNaN(examMidnight.getTime()) ||
    examMidnight.getFullYear() !== y ||
    examMidnight.getMonth() !== m - 1 ||
    examMidnight.getDate() !== d
  ) {
    return -1;
  }

  const todayMidnight = new Date(
    todayDate.getFullYear(),
    todayDate.getMonth(),
    todayDate.getDate(),
    0,
    0,
    0,
    0
  );
  const diffMs = examMidnight.getTime() - todayMidnight.getTime();
  return Math.round(diffMs / 86_400_000);
}

export function validateExamPlanInput(params: {
  examDateIso: string;
  sources: StudySource[];
  summaryMarkdown: string;
  todayDate?: Date;
}): ExamPlanValidationResult {
  const daysUntilExam = computeDaysUntilExam(params.examDateIso, params.todayDate);
  if (daysUntilExam < 0) {
    return {
      valid: false,
      insufficientInfo: false,
      error: 'Escolha uma data da prova válida a partir de hoje.',
      daysUntilExam,
    };
  }

  const sourceWords = params.sources.reduce((sum, s) => {
    const trimmed = s.content.trim();
    return sum + (trimmed ? trimmed.split(/\s+/).length : 0);
  }, 0);
  const summaryWords = params.summaryMarkdown.trim()
    ? params.summaryMarkdown.trim().split(/\s+/).length
    : 0;

  if (sourceWords + summaryWords < 25) {
    return {
      valid: false,
      insufficientInfo: true,
      error:
        'Não há informações suficientes neste caderno para montar um plano de estudos até a prova. Adicione materiais ou gere o resumo primeiro.',
      daysUntilExam,
    };
  }

  return {
    valid: true,
    insufficientInfo: false,
    daysUntilExam,
  };
}

export function loadExamPlan(notebookId: string): ExamStudyPlan | null {
  try {
    const raw = localStorage.getItem(EXAM_PLANS_STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, ExamStudyPlan>;
    return map?.[notebookId] ?? null;
  } catch {
    return null;
  }
}

export function saveExamPlan(plan: ExamStudyPlan): void {
  try {
    const raw = localStorage.getItem(EXAM_PLANS_STORAGE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, ExamStudyPlan>) : {};
    map[plan.notebookId] = plan;
    localStorage.setItem(EXAM_PLANS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function toggleExamPlanStep(plan: ExamStudyPlan, stepId: string): ExamStudyPlan {
  const updated: ExamStudyPlan = {
    ...plan,
    steps: plan.steps.map((step) =>
      step.id === stepId ? { ...step, completed: !step.completed } : step
    ),
  };
  saveExamPlan(updated);
  return updated;
}
