import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CalendarCheck,
  Check,
  Clock,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import type {
  CalendarEventItem,
  ExamPlanStep,
  ExamStudyPlan,
  ReviewSession,
  StudySource,
} from '../types/study';
import {
  loadExamPlan,
  saveExamPlan,
  toggleExamPlanStep,
  validateExamPlanInput,
} from '../utils/examPlanner';
import { findOptimalReviewSlots, type ReviewSlotSuggestion } from '../utils/spacedRepetition';

interface CalendarScheduleViewProps {
  notebookId: string;
  notebookTitle: string;
  subject?: string;
  sources?: StudySource[];
  summaryMarkdown?: string;
  reviews: ReviewSession[];
  isCalendarConnected: boolean;
  calendarEvents: CalendarEventItem[];
  onConnectCalendar: () => Promise<void>;
  onDisconnectCalendar: () => Promise<void>;
  onRefreshEvents: () => Promise<void>;
  onConfirmScheduleSlot: (slot: ReviewSlotSuggestion) => Promise<void>;
  onRegisterLocalReview?: (slot: ReviewSlotSuggestion) => Promise<void>;
  onCompleteReview: (reviewId: string) => void;
}

const DURATION_CHOICES = [
  { minutes: 25, label: '25 min', desc: 'Sprint Pomodoro rápido' },
  { minutes: 45, label: '45 min', desc: 'Bloco ideal (SM-2)' },
  { minutes: 60, label: '60 min', desc: 'Imersão completa' },
];

const HOUR_CHOICES = [
  { hour: 8, label: '08:00', desc: 'Manhã fresca' },
  { hour: 9, label: '09:00', desc: 'Pico cognitivo' },
  { hour: 14, label: '14:00', desc: 'Tarde focada' },
  { hour: 18, label: '18:00', desc: 'Revisão noturna' },
];

const FOCUS_LABELS: Record<ExamPlanStep['focusType'], string> = {
  estudo: 'Estudo guiado',
  pratica: 'Prática & Exercícios',
  revisao: 'Revisão espaçada',
  simulado: 'Simulado final',
};

function formatDateTimePt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDateOnlyPt(dateIso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return dateIso;
  const [y, m, d] = dateIso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
  });
}

function defaultUpcomingDateIso(): string {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function CalendarScheduleView({
  notebookId,
  notebookTitle,
  subject = 'Estudos Gerais',
  sources = [],
  summaryMarkdown = '',
  reviews,
  isCalendarConnected,
  calendarEvents,
  onConnectCalendar,
  onDisconnectCalendar,
  onRefreshEvents,
  onConfirmScheduleSlot,
  onRegisterLocalReview,
  onCompleteReview,
}: CalendarScheduleViewProps) {
  const [sessionMinutes, setSessionMinutes] = useState(45);
  const [preferredStartHour, setPreferredStartHour] = useState(9);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingSlot, setPendingSlot] = useState<ReviewSlotSuggestion | null>(null);

  // Exam-date planner (Astra AI style)
  const [examPlan, setExamPlan] = useState<ExamStudyPlan | null>(() => loadExamPlan(notebookId));
  const [examDateIso, setExamDateIso] = useState<string>(
    () => loadExamPlan(notebookId)?.examDateIso ?? defaultUpcomingDateIso()
  );
  const [examDailyMinutes, setExamDailyMinutes] = useState<number>(45);
  const [isPlanningExam, setIsPlanningExam] = useState(false);
  const [planWarning, setPlanWarning] = useState<string | null>(null);

  useEffect(() => {
    const saved = loadExamPlan(notebookId);
    setExamPlan(saved);
    if (saved?.examDateIso) {
      setExamDateIso(saved.examDateIso);
    }
    setPlanWarning(null);
  }, [notebookId]);

  const suggestedSlots = useMemo(
    () =>
      findOptimalReviewSlots({
        notebookTitle,
        existingEvents: calendarEvents,
        durationMinutes: sessionMinutes,
        preferredStartHour,
        preferredEndHour: 21,
      }),
    [notebookTitle, calendarEvents, sessionMinutes, preferredStartHour]
  );

  const handleConnect = async () => {
    setErrorMsg(null);
    setIsLoading(true);
    try {
      await onConnectCalendar();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível conectar ao Google Calendar.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRefresh = async () => {
    setErrorMsg(null);
    setIsLoading(true);
    try {
      await onRefreshEvents();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao atualizar agenda.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirmCreateEvent = async () => {
    if (!pendingSlot) return;
    setErrorMsg(null);
    setIsLoading(true);
    try {
      await onConfirmScheduleSlot(pendingSlot);
      setPendingSlot(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao criar evento no Google Calendar.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleQuickRegister = async (slot: ReviewSlotSuggestion) => {
    if (!onRegisterLocalReview) return;
    setErrorMsg(null);
    setIsLoading(true);
    try {
      await onRegisterLocalReview(slot);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao registrar sessão de revisão.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleGenerateExamPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setPlanWarning(null);

    const validation = validateExamPlanInput({
      examDateIso,
      sources,
      summaryMarkdown,
    });

    if (!validation.valid) {
      setPlanWarning(validation.error ?? 'Dados insuficientes para gerar o plano da prova.');
      return;
    }

    setIsPlanningExam(true);
    try {
      const combinedSourcesText = sources
        .map((s) => `--- ${s.title} ---\n${s.content}`)
        .join('\n\n');

      const res = await fetch('/api/study/exam-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: notebookTitle,
          subject,
          examDateIso,
          daysUntilExam: validation.daysUntilExam,
          dailyMinutes: examDailyMinutes,
          sourcesText: combinedSourcesText,
          summaryMarkdown,
        }),
      });

      const data = (await res.json()) as {
        insufficientInfo?: boolean;
        warningMessage?: string;
        planTitle?: string;
        steps?: ExamPlanStep[];
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || 'Não foi possível criar o plano de estudos.');
      }

      if (data.insufficientInfo || !data.steps || data.steps.length === 0) {
        setPlanWarning(
          data.warningMessage ||
            'Não há tópicos suficientes nos materiais deste caderno para montar o cronograma até a prova.'
        );
        return;
      }

      const nextPlan: ExamStudyPlan = {
        notebookId,
        examDateIso,
        dailyMinutes: examDailyMinutes,
        planTitle: data.planTitle || `Plano até a prova: ${notebookTitle}`,
        steps: data.steps,
        createdAtIso: new Date().toISOString(),
      };
      saveExamPlan(nextPlan);
      setExamPlan(nextPlan);
    } catch (err) {
      setPlanWarning(err instanceof Error ? err.message : 'Erro ao montar cronograma até a prova.');
    } finally {
      setIsPlanningExam(false);
    }
  };

  const buildSlotFromStep = (step: ExamPlanStep): ReviewSlotSuggestion => {
    const [y, m, d] = step.dateIso.split('-').map(Number);
    const start = new Date(y, (m || 1) - 1, d || 1, preferredStartHour, 0, 0, 0);
    const end = new Date(start.getTime() + step.durationMinutes * 60_000);
    return {
      title: `${step.topic} (${FOCUS_LABELS[step.focusType]})`,
      reason: `Dia ${step.dayNumber} · ${step.objective}`,
      startIso: start.toISOString(),
      endIso: end.toISOString(),
    };
  };

  const handleTogglePlanStep = (stepId: string) => {
    if (!examPlan) return;
    const updated = toggleExamPlanStep(examPlan, stepId);
    setExamPlan(updated);
  };

  const handleRegisterStepSession = async (step: ExamPlanStep) => {
    if (!onRegisterLocalReview) return;
    await handleQuickRegister(buildSlotFromStep(step));
    if (!step.completed && examPlan) {
      setExamPlan(toggleExamPlanStep(examPlan, step.id));
    }
  };

  return (
    <div className="space-y-6">
      <div className="card-3d rounded-2xl p-5 bg-gradient-to-r from-white via-emerald-50/55 to-sky-50/60 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-emerald-700">
            Plano até a prova + Ciclos D+1, D+3 e D+7 · Cada revisão soma +50 XP
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 mt-1">
            Agenda & Plano de Prova
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!isCalendarConnected ? (
            <button
              type="button"
              disabled={isLoading}
              onClick={handleConnect}
              className="gsi-material-button"
            >
              <div className="gsi-material-button-state" />
              <div className="gsi-material-button-content-wrapper">
                <div className="gsi-material-button-icon">
                  <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" style={{ display: 'block' }}>
                    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                  </svg>
                </div>
                <span className="gsi-material-button-contents">
                  {isLoading ? 'Conectando...' : 'Conectar Google Calendar'}
                </span>
              </div>
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={isLoading}
                onClick={handleRefresh}
                className="btn-3d-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                Atualizar horários
              </button>
              <button
                type="button"
                onClick={onDisconnectCalendar}
                className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                Desconectar Calendar
              </button>
            </>
          )}
        </div>
      </div>

      {errorMsg && (
        <p role="alert" className="p-3 text-sm text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
          {errorMsg}
        </p>
      )}

      {/* Exam-Date Sequential Study Plan (Astra AI) */}
      <section className="card-3d rounded-2xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
              <CalendarCheck className="w-5 h-5 text-orange-600 shrink-0" aria-hidden="true" />
              Plano de Preparação até a Prova
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Organiza os temas reais do seu material em sequência diária de estudo, prática e simulado até o dia da avaliação.
            </p>
          </div>
        </div>

        <form onSubmit={handleGenerateExamPlan} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div className="space-y-1">
            <label htmlFor="exam-date-input" className="block text-xs font-bold text-slate-700">
              Data da prova
            </label>
            <input
              id="exam-date-input"
              type="date"
              value={examDateIso}
              onChange={(e) => setExamDateIso(e.target.value)}
              className="well-3d w-full px-3.5 py-2 text-sm text-slate-900 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="exam-daily-minutes" className="block text-xs font-bold text-slate-700">
              Tempo diário por etapa
            </label>
            <select
              id="exam-daily-minutes"
              value={examDailyMinutes}
              onChange={(e) => setExamDailyMinutes(Number(e.target.value))}
              className="well-3d w-full px-3.5 py-2 text-sm text-slate-900 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500"
            >
              <option value={30}>30 minutos / dia</option>
              <option value={45}>45 minutos / dia</option>
              <option value={60}>60 minutos / dia</option>
              <option value={90}>90 minutos / dia</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={isPlanningExam}
            className="btn-3d-coral inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {isPlanningExam ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {isPlanningExam ? 'Organizando sequência...' : 'Gerar Plano'}
          </button>
        </form>

        {planWarning && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{planWarning}</span>
          </div>
        )}

        {examPlan && examPlan.steps.length > 0 && (
          <div className="space-y-3 pt-2 border-t border-stone-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-bold text-slate-900">{examPlan.planTitle}</p>
              <p className="text-xs font-mono text-slate-600 tabular-nums">
                Prova em {formatDateOnlyPt(examPlan.examDateIso)} ·{' '}
                {examPlan.steps.filter((s) => s.completed).length}/{examPlan.steps.length} etapas concluídas
              </p>
            </div>

            <div className="space-y-2.5">
              {examPlan.steps.map((step) => (
                <div
                  key={step.id}
                  className={`well-3d rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    step.completed ? 'opacity-80 bg-emerald-50/50' : ''
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => handleTogglePlanStep(step.id)}
                      aria-label={`Marcar etapa ${step.topic} como ${step.completed ? 'pendente' : 'concluída'}`}
                      className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 mt-0.5 ${
                        step.completed
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-white border-stone-300 text-transparent hover:border-emerald-500'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>

                    <div className="min-w-0">
                      <p className="text-[11px] font-mono text-slate-600 tabular-nums">
                        Dia {step.dayNumber} · {formatDateOnlyPt(step.dateIso)} · {FOCUS_LABELS[step.focusType]} · {step.durationMinutes} min
                      </p>
                      <p className={`text-sm font-bold text-slate-900 ${step.completed ? 'line-through' : ''}`}>
                        {step.topic}
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5 leading-snug">{step.objective}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {onRegisterLocalReview && (
                      <button
                        type="button"
                        disabled={isLoading}
                        onClick={() => handleRegisterStepSession(step)}
                        className="btn-3d-secondary inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
                      >
                        <Clock className="w-3.5 h-3.5 text-indigo-600" aria-hidden="true" />
                        Registrar (+50 XP)
                      </button>
                    )}
                    {isCalendarConnected && (
                      <button
                        type="button"
                        disabled={isLoading}
                        onClick={() => setPendingSlot(buildSlotFromStep(step))}
                        className="btn-3d-emerald inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
                      >
                        <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                        Agendar
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Didactic Interactive Choice Pickers (Abas de Escolhas) */}
      <div className="card-3d p-5 rounded-2xl grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="space-y-2">
          <p className="text-xs font-bold text-slate-700">
            1. Escolha a duração de cada revisão:
          </p>
          <div className="grid grid-cols-3 gap-2">
            {DURATION_CHOICES.map((d) => {
              const active = sessionMinutes === d.minutes;
              return (
                <button
                  key={d.minutes}
                  type="button"
                  onClick={() => setSessionMinutes(d.minutes)}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    active
                      ? 'bg-gradient-to-b from-emerald-50 to-teal-100/80 border-emerald-500 text-emerald-950 shadow-[0_2px_0_rgba(16,185,129,0.3)]'
                      : 'bg-white border-slate-200 text-slate-700 hover:border-emerald-300'
                  }`}
                >
                  <p className="font-mono text-xs font-bold tabular-nums">{d.label}</p>
                  <p className="text-[11px] opacity-80 mt-0.5 leading-snug">{d.desc}</p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-bold text-slate-700">
            2. Escolha seu turno preferencial de estudo:
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {HOUR_CHOICES.map((h) => {
              const active = preferredStartHour === h.hour;
              return (
                <button
                  key={h.hour}
                  type="button"
                  onClick={() => setPreferredStartHour(h.hour)}
                  className={`p-2.5 rounded-xl border text-left transition-all ${
                    active
                      ? 'bg-gradient-to-b from-sky-50 to-indigo-100/80 border-sky-500 text-sky-950 shadow-[0_2px_0_rgba(14,165,233,0.3)]'
                      : 'bg-white border-slate-200 text-slate-700 hover:border-sky-300'
                  }`}
                >
                  <p className="font-mono text-xs font-bold tabular-nums">{h.label}</p>
                  <p className="text-[10px] opacity-80 mt-0.5 leading-snug">{h.desc}</p>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="card-3d rounded-2xl p-5 space-y-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Janelas Recomendadas (SM-2)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {isCalendarConnected
                ? 'Horários calculados automaticamente evitando seus compromissos reais.'
                : 'Registre revisões aqui para acompanhar no gráfico de tempo ou conecte o Google Calendar.'}
            </p>
          </div>

          <div className="space-y-3">
            {suggestedSlots.map((slot, idx) => (
              <div
                key={idx}
                className="well-3d p-4 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <p className="text-sm font-bold text-slate-900">{slot.reason}</p>
                  <p className="text-xs text-sky-700 mt-0.5 font-mono font-medium tabular-nums">
                    {formatDateTimePt(slot.startIso)} · {sessionMinutes} min
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {onRegisterLocalReview && (
                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={() => handleQuickRegister(slot)}
                      className="btn-3d-secondary inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
                    >
                      <Clock className="w-3.5 h-3.5 text-indigo-600" aria-hidden="true" />
                      Registrar Sessão
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!isCalendarConnected || isLoading}
                    onClick={() => setPendingSlot(slot)}
                    className="btn-3d-emerald inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 disabled:opacity-45"
                  >
                    <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                    Agendar no Calendar
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="card-3d rounded-2xl p-5 space-y-4">
          <h2 className="font-display text-lg font-bold text-slate-900">
            Revisões Planejadas & Agenda Real
          </h2>

          {reviews.length > 0 && (
            <div className="space-y-2.5">
              {reviews.map((rev) => (
                <div
                  key={rev.id}
                  className="p-3.5 rounded-xl border border-slate-200 bg-white/90 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 truncate">{rev.title}</p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                      {formatDateTimePt(rev.startIso)} ·{' '}
                      {rev.status === 'synced'
                        ? 'Sincronizado no Calendar'
                        : rev.status === 'completed'
                        ? 'Concluída (+50 XP)'
                        : 'Planejada'}
                    </p>
                  </div>

                  {rev.status !== 'completed' ? (
                    <button
                      type="button"
                      onClick={() => onCompleteReview(rev.id)}
                      className="btn-3d-emerald inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
                    >
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      Concluir (+50 XP)
                    </button>
                  ) : (
                    <span className="text-xs font-bold text-emerald-700 shrink-0">Concluída</span>
                  )}
                </div>
              ))}
            </div>
          )}

          {isCalendarConnected && (
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <h3 className="text-xs font-semibold text-slate-600">
                Próximos compromissos no Google Calendar ({calendarEvents.length})
              </h3>
              {calendarEvents.length === 0 ? (
                <p className="text-xs text-slate-500">Nenhum evento nos próximos 14 dias.</p>
              ) : (
                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  {calendarEvents.slice(0, 10).map((ev) => (
                    <div
                      key={ev.id}
                      className="px-3 py-2 text-xs rounded-lg bg-slate-50 flex items-center justify-between gap-2"
                    >
                      <span className="font-medium text-slate-800 truncate">{ev.summary}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono text-slate-500 tabular-nums">
                          {formatDateTimePt(ev.startIso)}
                        </span>
                        {ev.htmlLink && (
                          <a
                            href={ev.htmlLink}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`Abrir ${ev.summary} no Google Calendar`}
                            className="text-blue-600 hover:text-blue-800"
                          >
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {pendingSlot && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-calendar-title"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="card-3d rounded-2xl max-w-md w-full p-6 space-y-4">
            <h3 id="confirm-calendar-title" className="font-display text-lg font-bold text-slate-900">
              Confirmar agendamento no Google Calendar
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Um novo evento será criado na sua agenda principal do Google Calendar:
            </p>
            <div className="well-3d p-3.5 rounded-xl space-y-1 text-xs">
              <p className="font-semibold text-slate-900">{pendingSlot.title}</p>
              <p className="text-slate-600">{pendingSlot.reason}</p>
              <p className="font-mono text-slate-700 tabular-nums flex items-center gap-1.5 pt-1">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                {formatDateTimePt(pendingSlot.startIso)} — {formatDateTimePt(pendingSlot.endIso)}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingSlot(null)}
                className="btn-3d-secondary px-4 py-2 text-xs font-semibold rounded-xl"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isLoading}
                onClick={handleConfirmCreateEvent}
                className="btn-3d-emerald px-4 py-2 text-xs font-semibold rounded-xl disabled:opacity-50"
              >
                {isLoading ? 'Agendando...' : 'Confirmar e Criar Evento'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
