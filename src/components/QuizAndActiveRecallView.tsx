import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flame,
  HelpCircle,
  Layers,
  Lightbulb,
  ListChecks,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  Star,
  Trophy,
  XCircle,
  Zap,
} from 'lucide-react';
import type {
  Flashcard,
  QuizDifficulty,
  QuizQuestion,
  QuizSet,
  StudySource,
} from '../types/study';
import { buildContextualHint } from '../utils/contextualHints';
import type { SubjectLevelStat } from '../utils/levelProgression';
import {
  calculateNextSm2Review,
  calculateNotebookMastery,
  type Sm2Rating,
} from '../utils/spacedRepetition';
import {
  CircularProgressRing,
  type LevelUpEvent,
} from './SubjectLevelCard';

interface QuizAndActiveRecallViewProps {
  notebookId: string;
  mode?: 'smart' | 'quiz' | 'flashcards';
  hasSources: boolean;
  sources: StudySource[];
  quizzes: QuizSet[];
  flashcards: Flashcard[];
  activeSubjectStat?: SubjectLevelStat;
  recentLevelUp?: LevelUpEvent | null;
  onDismissLevelUp?: () => void;
  onGenerateQuiz: (difficulty: QuizDifficulty, questionCount: number) => Promise<void>;
  onRecordQuizScore: (quizId: string, score: number) => void;
  onRewriteWrongQuestions: (
    sourceQuiz: QuizSet,
    wrongQuestions: QuizQuestion[]
  ) => Promise<QuizSet | null>;
  onUpdateFlashcard: (card: Flashcard) => void;
  onCreateFlashcard: (front: string, back: string) => void;
  quickFireDueCount?: number;
  quickFireDoneToday?: boolean;
  quickFireStreak?: number;
  onOpenQuickFire?: () => void;
}

const DIFFICULTY_CHOICES: Array<{
  id: QuizDifficulty;
  label: string;
  subtitle: string;
  activeClass: string;
}> = [
  {
    id: 'basico',
    label: 'Básico',
    subtitle: 'Fixação direta dos conceitos-chave',
    activeClass:
      'bg-gradient-to-b from-emerald-50 to-emerald-100/80 border-emerald-500 text-emerald-950 shadow-[inset_0_1px_0_#ffffff,0_3px_0_rgba(16,185,129,0.35)]',
  },
  {
    id: 'intermediario',
    label: 'Intermediário',
    subtitle: 'Relação entre ideias e casos práticos',
    activeClass:
      'bg-gradient-to-b from-sky-50 to-blue-100/80 border-blue-500 text-blue-950 shadow-[inset_0_1px_0_#ffffff,0_3px_0_rgba(37,99,235,0.35)]',
  },
  {
    id: 'avancado',
    label: 'Avançado',
    subtitle: 'Análise crítica e cenários de prova',
    activeClass:
      'bg-gradient-to-b from-amber-50 to-orange-100/80 border-orange-500 text-orange-950 shadow-[inset_0_1px_0_#ffffff,0_3px_0_rgba(234,88,12,0.35)]',
  },
];

const COUNT_CHOICES: Array<{ count: number; label: string; tag: string }> = [
  { count: 3, label: '3 questões', tag: 'Rápido' },
  { count: 5, label: '5 questões', tag: 'Equilibrado' },
  { count: 8, label: '8 questões', tag: 'Simulado' },
];

export function QuizAndActiveRecallView({
  mode = 'quiz',
  hasSources,
  sources,
  quizzes,
  flashcards,
  activeSubjectStat,
  recentLevelUp,
  onDismissLevelUp,
  onGenerateQuiz,
  onRecordQuizScore,
  onRewriteWrongQuestions,
  onUpdateFlashcard,
  onCreateFlashcard,
  quickFireDueCount = 0,
  quickFireDoneToday = false,
  quickFireStreak = 0,
  onOpenQuickFire,
}: QuizAndActiveRecallViewProps) {
  const [subTab, setSubTab] = useState<'quiz' | 'flashcards'>(
    mode === 'flashcards' ? 'flashcards' : 'quiz'
  );
  const [smartIndex, setSmartIndex] = useState(0);
  const [difficulty, setDifficulty] = useState<QuizDifficulty>('intermediario');
  const [questionCount, setQuestionCount] = useState<number>(5);
  const [isGenerating, setIsGenerating] = useState(false);
  const [quizError, setQuizError] = useState<string | null>(null);

  const [selectedQuizId, setSelectedQuizId] = useState<string>(quizzes[0]?.id ?? '');
  const activeQuiz = quizzes.find((q) => q.id === selectedQuizId) ?? quizzes[0] ?? null;

  useEffect(() => {
    setSubTab(mode === 'flashcards' ? 'flashcards' : 'quiz');
    setSmartIndex(0);
  }, [mode]);

  // Immediate interactive answer + contextual hint tracking
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [wrongAttemptsByQ, setWrongAttemptsByQ] = useState<Record<string, number[]>>({});
  const [firstTryMissedIds, setFirstTryMissedIds] = useState<Record<string, boolean>>({});
  const [hintTriggerByQ, setHintTriggerByQ] = useState<Record<string, 'skip' | 'wrong'>>({});
  const [skippedIds, setSkippedIds] = useState<Record<string, boolean>>({});
  const [submittedQuizId, setSubmittedQuizId] = useState<string | null>(null);
  const [isRewriting, setIsRewriting] = useState(false);
  const [rewrittenQuiz, setRewrittenQuiz] = useState<QuizSet | null>(null);
  const [rewriteError, setRewriteError] = useState<string | null>(null);

  // Flashcards state
  const [cardIndex, setCardIndex] = useState(0);
  const [showBack, setShowBack] = useState(false);
  const [showNewCard, setShowNewCard] = useState(false);
  const [newFront, setNewFront] = useState('');
  const [newBack, setNewBack] = useState('');

  useEffect(() => {
    if (quizzes.length > 0 && !quizzes.some((q) => q.id === selectedQuizId)) {
      setSelectedQuizId(quizzes[0].id);
    }
  }, [quizzes, selectedQuizId]);

  const mastery = calculateNotebookMastery(flashcards, quizzes);
  const dueCards = flashcards.filter(
    (c) => new Date(c.nextReviewIso).getTime() <= Date.now()
  );
  const activeDeck = dueCards.length > 0 ? dueCards : flashcards;
  const currentCard = activeDeck[cardIndex % Math.max(1, activeDeck.length)] ?? null;

  const clearAttemptState = () => {
    setAnswers({});
    setWrongAttemptsByQ({});
    setFirstTryMissedIds({});
    setHintTriggerByQ({});
    setSkippedIds({});
    setSubmittedQuizId(null);
    setRewrittenQuiz(null);
    setRewriteError(null);
  };

  const handleGenerate = async () => {
    setQuizError(null);
    setIsGenerating(true);
    try {
      await onGenerateQuiz(difficulty, questionCount);
      clearAttemptState();
    } catch (err) {
      setQuizError(err instanceof Error ? err.message : 'Erro ao gerar questionário.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSelectOption = (question: QuizQuestion, optionIdx: number) => {
    if (activeQuiz && submittedQuizId === activeQuiz.id) return;

    // Clear skip state if the user comes back to answer
    setSkippedIds((prev) => {
      if (!prev[question.id]) return prev;
      const next = { ...prev };
      delete next[question.id];
      return next;
    });

    const isOptionCorrect = optionIdx === question.correctIndex;

    if (!isOptionCorrect) {
      // Immediate error check -> supply paragraph-grounded contextual hint encouraging immediate correction!
      setWrongAttemptsByQ((prev) => {
        const list = prev[question.id] ?? [];
        if (list.includes(optionIdx)) return prev;
        return { ...prev, [question.id]: [...list, optionIdx] };
      });
      setFirstTryMissedIds((prev) => ({ ...prev, [question.id]: true }));
      setHintTriggerByQ((prev) => ({ ...prev, [question.id]: 'wrong' }));
      setAnswers((prev) => ({ ...prev, [question.id]: optionIdx }));
      return;
    }

    // Correct choice (either first-try or immediate correction!)
    setAnswers((prev) => ({ ...prev, [question.id]: optionIdx }));
  };

  const handleSkipAttempt = (questionId: string) => {
    if (activeQuiz && submittedQuizId === activeQuiz.id) return;
    if (answers[questionId] !== undefined && !wrongAttemptsByQ[questionId]?.includes(answers[questionId])) {
      return;
    }

    if (!hintTriggerByQ[questionId]) {
      setHintTriggerByQ((prev) => ({ ...prev, [questionId]: 'skip' }));
      return;
    }

    setFirstTryMissedIds((prev) => ({ ...prev, [questionId]: true }));
    setSkippedIds((prev) => ({ ...prev, [questionId]: true }));
  };

  const handleSubmitQuiz = async () => {
    if (!activeQuiz) return;
    let firstTryScore = 0;
    const missedForRewrite: QuizQuestion[] = [];

    for (const q of activeQuiz.questions) {
      const answeredCorrectlyNow = answers[q.id] === q.correctIndex;
      const hadFirstTryErrorOrSkip = Boolean(firstTryMissedIds[q.id]) || Boolean(skippedIds[q.id]);

      if (answeredCorrectlyNow && !hadFirstTryErrorOrSkip) {
        firstTryScore += 1;
      } else if (answeredCorrectlyNow && hadFirstTryErrorOrSkip) {
        // Reward immediate self-correction as partial credit when rounding total score,
        // while keeping missed question in anti-decoreba reinforcement queue
        missedForRewrite.push(q);
      } else {
        missedForRewrite.push(q);
      }
    }

    // Score counts corrected questions too if at least partially corrected, prioritizing genuine accuracy
    const finalCorrectCount = activeQuiz.questions.filter(
      (q) => answers[q.id] === q.correctIndex
    ).length;
    const blendedScore =
      missedForRewrite.length === 0
        ? finalCorrectCount
        : Math.max(firstTryScore, Math.round((firstTryScore + finalCorrectCount) / 2));

    setSubmittedQuizId(activeQuiz.id);
    onRecordQuizScore(activeQuiz.id, blendedScore);

    if (missedForRewrite.length > 0 && hasSources) {
      setIsRewriting(true);
      setRewriteError(null);
      setRewrittenQuiz(null);
      try {
        const created = await onRewriteWrongQuestions(activeQuiz, missedForRewrite);
        if (created) {
          setRewrittenQuiz(created);
        }
      } catch (err) {
        setRewriteError(
          err instanceof Error
            ? err.message
            : 'Não foi possível reescrever as questões erradas agora.'
        );
      } finally {
        setIsRewriting(false);
      }
    }
  };

  const handleResetQuiz = () => {
    clearAttemptState();
  };

  const handleOpenRewrittenQuiz = () => {
    if (!rewrittenQuiz) return;
    setSelectedQuizId(rewrittenQuiz.id);
    clearAttemptState();
  };

  const handleRateCard = (rating: Sm2Rating) => {
    if (!currentCard) return;
    const next = calculateNextSm2Review(currentCard, rating);
    onUpdateFlashcard({
      ...currentCard,
      easeFactor: next.easeFactor,
      intervalDays: next.intervalDays,
      repetitions: next.repetitions,
      nextReviewIso: next.nextReviewIso,
    });
    setShowBack(false);
    setCardIndex((prev) => prev + 1);
  };

  const handleAddCard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFront.trim() || !newBack.trim()) return;
    onCreateFlashcard(newFront.trim(), newBack.trim());
    setNewFront('');
    setNewBack('');
    setShowNewCard(false);
  };

  const isQuizSubmitted = Boolean(activeQuiz && submittedQuizId === activeQuiz.id);
  const completedCount = activeQuiz
    ? activeQuiz.questions.filter(
        (q) => answers[q.id] === q.correctIndex || Boolean(skippedIds[q.id])
      ).length
    : 0;
  const skippedCount = activeQuiz
    ? activeQuiz.questions.filter(
        (q) => Boolean(skippedIds[q.id]) && answers[q.id] !== q.correctIndex
      ).length
    : 0;

  // Thea Screenshot 3: Focused single-question Estudo Inteligente view
  if (mode === 'smart' && activeQuiz && activeQuiz.questions.length > 0 && !isQuizSubmitted) {
    const safeIdx = Math.min(smartIndex, activeQuiz.questions.length - 1);
    const q = activeQuiz.questions[safeIdx];
    const chosen = answers[q.id];
    const wrongTried = wrongAttemptsByQ[q.id] ?? [];
    const isSolvedRight = chosen === q.correctIndex;
    const correctedAfterHint = isSolvedRight && Boolean(firstTryMissedIds[q.id]);
    const isSkipped = Boolean(skippedIds[q.id]) && !isSolvedRight;
    const hintTrigger = hintTriggerByQ[q.id];
    const showContextualHint = Boolean(hintTrigger) && !isSolvedRight;
    const contextualHint = showContextualHint
      ? buildContextualHint(q, sources, hintTrigger)
      : null;

    const smartPercent = Math.round((completedCount / activeQuiz.questions.length) * 100);
    const levelNumber = activeSubjectStat?.progress.level ?? 1;
    const starFilledCount = smartPercent >= 80 ? 3 : smartPercent >= 45 ? 2 : smartPercent > 0 ? 1 : 0;

    return (
      <div className="space-y-6 max-w-4xl mx-auto">
        {/* Top Centered Progress Bar + 3 Golden Stars */}
        <div className="card-3d rounded-2xl p-4 sm:p-5 bg-gradient-to-r from-teal-50/60 via-[#fffdf8] to-amber-50/60 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex-1 min-w-[220px] flex items-center gap-3">
              <div className="flex-1 h-7 rounded-full bg-stone-200/90 overflow-hidden relative shadow-[inset_0_1px_3px_rgba(28,25,23,0.12)]">
                <div
                  className="h-full bg-gradient-to-r from-teal-600 via-emerald-500 to-amber-400 rounded-full transition-all duration-500"
                  style={{ width: `${Math.max(12, smartPercent)}%` }}
                />
                <span className="absolute inset-0 flex items-center justify-center text-xs font-bold text-slate-900 tabular-nums">
                  <span className="px-2.5 py-0.5 rounded-full bg-white/85 shadow-2xs">
                    Nível {levelNumber}: {smartPercent}%
                  </span>
                </span>
              </div>

              <div
                className="inline-flex items-center gap-1 shrink-0"
                aria-label={`${starFilledCount} de 3 estrelas de progresso`}
              >
                {[0, 1, 2].map((sIdx) => (
                  <Star
                    key={sIdx}
                    className={`w-5 h-5 ${
                      sIdx < starFilledCount
                        ? 'text-amber-400 fill-amber-400'
                        : 'text-stone-300 fill-stone-200'
                    }`}
                    aria-hidden="true"
                  />
                ))}
              </div>
            </div>

            {quizzes.length > 1 && (
              <select
                aria-label="Selecionar questionário"
                value={activeQuiz.id}
                onChange={(e) => {
                  setSelectedQuizId(e.target.value);
                  setSmartIndex(0);
                  clearAttemptState();
                }}
                className="well-3d px-3 py-1.5 text-xs font-semibold text-slate-800 rounded-xl"
              >
                {quizzes.map((qz) => (
                  <option key={qz.id} value={qz.id}>
                    {qz.title}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Clean 2x2 Numbered Question Card matching Screenshot 3 */}
        <article className="card-3d rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="flex items-start justify-between gap-3">
            <h1 className="font-display text-lg sm:text-xl font-bold text-slate-900 leading-snug">
              {q.question}
            </h1>
            <span className="text-xs font-mono font-semibold text-slate-500 tabular-nums shrink-0">
              {safeIdx + 1}/{activeQuiz.questions.length}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {q.options.map((opt, optIdx) => {
              const isCurrentlySelected = chosen === optIdx;
              const wasTriedWrong = wrongTried.includes(optIdx);
              const isRightNow = isSolvedRight && optIdx === q.correctIndex;

              let tileClass =
                'w-full text-left p-4 rounded-xl border transition-all flex items-center justify-between gap-3 ';
              let badgeClass =
                'w-7 h-7 rounded-full text-xs font-mono font-bold flex items-center justify-center shrink-0 tabular-nums ';

              if (isRightNow) {
                tileClass +=
                  'bg-gradient-to-r from-emerald-50 to-teal-50 border-emerald-500 text-emerald-950 font-semibold shadow-[0_2px_0_rgba(16,185,129,0.35)]';
                badgeClass += 'bg-emerald-600 text-white';
              } else if (wasTriedWrong) {
                tileClass +=
                  'bg-rose-50/90 border-rose-300 text-rose-900 shadow-[0_2px_0_rgba(244,63,94,0.2)]';
                badgeClass += 'bg-rose-600 text-white';
              } else if (isCurrentlySelected) {
                tileClass +=
                  'bg-sky-50 border-blue-500 text-blue-950 font-medium shadow-[0_2px_0_rgba(37,99,235,0.28)]';
                badgeClass += 'bg-blue-600 text-white';
              } else {
                const badgeTints = [
                  'bg-blue-600 text-white',
                  'bg-orange-500 text-white',
                  'bg-emerald-600 text-white',
                  'bg-amber-500 text-white',
                ];
                const cardHoverTints = [
                  'hover:border-blue-400 hover:bg-blue-50/40',
                  'hover:border-orange-400 hover:bg-orange-50/40',
                  'hover:border-emerald-400 hover:bg-emerald-50/40',
                  'hover:border-amber-400 hover:bg-amber-50/40',
                ];
                tileClass +=
                  `bg-[#faf6ee] border-stone-300/90 text-slate-800 ${cardHoverTints[optIdx % cardHoverTints.length]} hover:shadow-xs`;
                badgeClass += badgeTints[optIdx % badgeTints.length];
              }

              return (
                <button
                  key={optIdx}
                  type="button"
                  onClick={() => handleSelectOption(q, optIdx)}
                  className={tileClass}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className={badgeClass}>{optIdx + 1}</span>
                    <span className="text-sm leading-snug">{opt}</span>
                  </div>
                  {isRightNow && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                  )}
                  {wasTriedWrong && !isRightNow && (
                    <XCircle className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>

          {contextualHint && (
            <div
              role="region"
              aria-label="Dica contextual do material original"
              className="animate-pop-in p-4 rounded-xl border space-y-2.5 bg-gradient-to-br from-amber-50 via-yellow-50/80 to-white border-amber-300 text-amber-950"
            >
              <div className="flex items-start gap-2.5">
                {hintTrigger === 'wrong' ? (
                  <AlertTriangle className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <Lightbulb className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <div className="space-y-1 flex-1">
                  <p className="text-xs font-bold">{contextualHint.triggerLabel}</p>
                  <p className="text-xs leading-relaxed">{contextualHint.clue}</p>
                </div>
              </div>

              {contextualHint.excerpt && (
                <div className="bg-white/95 border border-amber-200 rounded-xl p-3 space-y-1">
                  <p className="text-[11px] font-bold text-teal-800 flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    Parágrafo relevante de “{contextualHint.excerpt.sourceTitle}”
                  </p>
                  <blockquote className="text-xs text-slate-700 leading-relaxed italic">
                    “{contextualHint.excerpt.paragraph}”
                  </blockquote>
                </div>
              )}
            </div>
          )}

          {isSolvedRight && (
            <div className="animate-pop-in p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 space-y-1">
              <p className="font-bold flex items-center gap-1.5 text-emerald-800">
                <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                {correctedAfterHint
                  ? 'Corrigido na hora após consultar a dica contextual!'
                  : 'Resposta correta!'}
              </p>
              <p className="text-slate-700 leading-relaxed">{q.explanation}</p>
            </div>
          )}

          {/* Bottom Controls matching Screenshot 3 + Pagination & Submit */}
          <div className="pt-2 border-t border-slate-200/75 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {!isSolvedRight && !isSkipped && (
                <button
                  type="button"
                  onClick={() => handleSkipAttempt(q.id)}
                  className="btn-3d-dark inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full whitespace-nowrap"
                >
                  <Lightbulb className="w-3.5 h-3.5" aria-hidden="true" />
                  {hintTrigger ? 'Confirmar pulo' : 'Mostrar dica / Pular'}
                </button>
              )}
              {isSkipped && (
                <span className="text-xs font-medium text-amber-800">
                  Questão pulada (será reescrita no reforço anti-decoreba).
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safeIdx === 0}
                onClick={() => setSmartIndex((i) => Math.max(0, i - 1))}
                className="btn-3d-secondary inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold rounded-xl disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Anterior
              </button>

              {safeIdx < activeQuiz.questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() =>
                    setSmartIndex((i) => Math.min(activeQuiz.questions.length - 1, i + 1))
                  }
                  className="btn-3d-primary inline-flex items-center gap-1 px-4 py-2 text-xs font-semibold rounded-xl"
                >
                  Próxima
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={completedCount < activeQuiz.questions.length}
                  onClick={handleSubmitQuiz}
                  className="btn-3d-emerald px-4 py-2 text-xs font-semibold rounded-xl disabled:opacity-45"
                >
                  Finalizar & Somar XP
                </button>
              )}
            </div>
          </div>
        </article>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Vibrant Header + Mini Circular Subject Level Status */}
      <div className="card-3d rounded-2xl p-5 bg-gradient-to-r from-orange-50/65 via-[#fffdf8] to-teal-50/65 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold text-orange-700 tabular-nums">
            Domínio do caderno: {mastery.masteryPercent}% · {mastery.dueCardsCount} cartões para hoje
            {mastery.averageQuizPercent !== null ? ` · Média em testes: ${mastery.averageQuizPercent}%` : ''}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Questionário & Cartões SM-2
          </h1>
          <p className="text-xs text-slate-600 max-w-2xl">
            Ao errar ou tentar pular, você recebe uma dica direta dos parágrafos originais para corrigir na hora e evoluir seu nível.
          </p>
        </div>

        {activeSubjectStat && (
          <div className="well-3d rounded-2xl px-4 py-3 flex items-center gap-3.5 shrink-0">
            <CircularProgressRing
              progressPercent={activeSubjectStat.progress.progressPercent}
              level={activeSubjectStat.progress.level}
              theme={activeSubjectStat.progress.theme}
              size={58}
              strokeWidth={5.5}
            />
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 truncate">
                {activeSubjectStat.subject}
              </p>
              <p
                className="font-mono text-xs font-bold tabular-nums"
                style={{ color: activeSubjectStat.progress.theme.accentHex }}
              >
                {activeSubjectStat.progress.totalXp} XP · Nível {activeSubjectStat.progress.level}
              </p>
              <p className="text-[11px] text-slate-600 tabular-nums">
                {activeSubjectStat.progress.progressPercent}% até Nível{' '}
                {activeSubjectStat.progress.level + 1}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Live Level Up Notification inside Quiz tab */}
      {recentLevelUp && (
        <div
          role="status"
          className="animate-pop-in card-3d rounded-2xl p-4 bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 text-white flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3">
            <Trophy className="w-5 h-5 shrink-0" aria-hidden="true" />
            <div>
              <p className="text-sm font-bold">
                Level Up! {recentLevelUp.subject} alcançou o Nível {recentLevelUp.toLevel}
              </p>
              <p className="text-xs text-white/95 tabular-nums">
                XP acumulado subiu para {recentLevelUp.totalXp} XP com sua prática ativa.
              </p>
            </div>
          </div>
          {onDismissLevelUp && (
            <button
              type="button"
              onClick={onDismissLevelUp}
              className="px-3 py-1.5 text-xs font-semibold bg-white/20 hover:bg-white/30 rounded-xl whitespace-nowrap shrink-0"
            >
              Continuar
            </button>
          )}
        </div>
      )}

      {/* Didactic Mode Switcher Tabs (Abas de Escolhas) */}
      <div
        role="tablist"
        aria-label="Escolha o modo de estudo ativo"
        className="grid grid-cols-1 sm:grid-cols-2 gap-3"
      >
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'quiz'}
          onClick={() => setSubTab('quiz')}
          className={`card-3d-interactive text-left p-4 rounded-2xl border transition-all flex items-start gap-3.5 ${
            subTab === 'quiz'
              ? 'bg-gradient-to-br from-orange-50 via-amber-50/70 to-white border-orange-500 ring-2 ring-orange-500/20 shadow-[0_6px_18px_-6px_rgba(234,88,12,0.25)]'
              : 'bg-white/90 border-stone-200 hover:border-stone-300'
          }`}
        >
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              subTab === 'quiz'
                ? 'bg-gradient-to-b from-orange-500 to-rose-600 text-white shadow-[0_3px_0_#9a3412]'
                : 'bg-stone-100 text-slate-600'
            }`}
          >
            <ListChecks className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900">
              Questionário ({quizzes.length})
            </p>
            <p className="text-xs text-slate-600 mt-0.5 leading-snug">
              Pratique com dicas dos parágrafos originais ao errar ou pular e ganhe XP por acerto.
            </p>
          </div>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'flashcards'}
          onClick={() => setSubTab('flashcards')}
          className={`card-3d-interactive text-left p-4 rounded-2xl border transition-all flex items-start gap-3.5 ${
            subTab === 'flashcards'
              ? 'bg-gradient-to-br from-emerald-50 via-teal-50/70 to-white border-emerald-500 ring-2 ring-emerald-500/25 shadow-[0_6px_18px_-6px_rgba(5,150,105,0.25)]'
              : 'bg-white/85 border-slate-200 hover:border-slate-300'
          }`}
        >
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              subTab === 'flashcards'
                ? 'bg-gradient-to-b from-emerald-500 to-teal-600 text-white shadow-[0_3px_0_#065f46]'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            <Layers className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900">
              Cartões SM-2 ({flashcards.length})
            </p>
            <p className="text-xs text-slate-600 mt-0.5 leading-snug">
              Vire os cartões 3D e avalie sua memória para calcular intervalos espaçados de revisão.
            </p>
          </div>
        </button>
      </div>

      {subTab === 'quiz' ? (
        <div className="space-y-6">
          {/* Didactic Interactive Generator & Saved Quiz Selector */}
          <section className="card-3d p-5 rounded-2xl space-y-5">
            {quizzes.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-700">
                  1. Escolha um questionário salvo para praticar agora
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {quizzes.map((q) => {
                    const selected = activeQuiz?.id === q.id;
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => {
                          setSelectedQuizId(q.id);
                          clearAttemptState();
                        }}
                        className={`text-left px-3.5 py-2.5 rounded-xl border transition-all flex items-center justify-between gap-2 ${
                          selected
                            ? 'bg-gradient-to-r from-teal-50 to-emerald-50 border-teal-500 text-slate-900 shadow-[0_2px_0_rgba(13,148,136,0.28)]'
                            : 'bg-stone-50/70 border-stone-200 text-slate-700 hover:bg-white'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold truncate">{q.title}</p>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            Nível {q.difficulty} · {q.questions.length} questões
                          </p>
                        </div>
                        <span className="text-[11px] font-mono font-semibold text-teal-800 shrink-0 tabular-nums">
                          {q.lastScore >= 0 ? `${q.lastScore}/${q.totalQuestions}` : 'Novo'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="pt-4 border-t border-amber-200/70 space-y-4">
              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-700">
                  2. Ou gere um novo teste personalizado — escolha a dificuldade:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {DIFFICULTY_CHOICES.map((opt) => {
                    const active = difficulty === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setDifficulty(opt.id)}
                        className={`text-left p-3 rounded-xl border transition-all ${
                          active
                            ? opt.activeClass
                            : 'bg-white border-stone-300 text-slate-700 hover:border-stone-400'
                        }`}
                      >
                        <p className="text-xs font-bold">{opt.label}</p>
                        <p className="text-[11px] opacity-85 mt-0.5 leading-snug">
                          {opt.subtitle}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div className="space-y-1.5 flex-1">
                  <p className="text-xs font-bold text-slate-700">Quantidade de questões:</p>
                  <div className="grid grid-cols-3 gap-2">
                    {COUNT_CHOICES.map((c) => {
                      const active = questionCount === c.count;
                      return (
                        <button
                          key={c.count}
                          type="button"
                          onClick={() => setQuestionCount(c.count)}
                          className={`px-3 py-2 rounded-xl border text-center transition-all ${
                            active
                              ? 'bg-gradient-to-b from-sky-50 to-blue-100/80 border-blue-500 text-blue-950 font-bold shadow-[0_2px_0_rgba(37,99,235,0.28)]'
                              : 'bg-white border-stone-300 text-slate-700 hover:border-stone-400'
                          }`}
                        >
                          <span className="block text-xs tabular-nums">{c.label}</span>
                          <span className="block text-[10px] text-slate-500">{c.tag}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isGenerating || !hasSources}
                  onClick={handleGenerate}
                  className="btn-3d-violet inline-flex items-center justify-center gap-2 px-5 py-3 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <ListChecks className="w-4 h-4" aria-hidden="true" />
                  {isGenerating ? 'Elaborando questões...' : 'Gerar Novo Questionário'}
                </button>
              </div>
            </div>
          </section>

          {quizError && (
            <p className="p-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl">
              {quizError}
            </p>
          )}

          {activeQuiz ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-xl font-bold text-slate-900">
                    {activeQuiz.title}
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                    Nível {activeQuiz.difficulty} · {activeQuiz.questions.length} questões
                    {activeQuiz.lastScore >= 0
                      ? ` · Última nota: ${activeQuiz.lastScore}/${activeQuiz.totalQuestions}`
                      : ''}
                  </p>
                </div>

                {isQuizSubmitted && (
                  <button
                    type="button"
                    onClick={handleResetQuiz}
                    className="btn-3d-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    Refazer teste
                  </button>
                )}
              </div>

              {isQuizSubmitted && isRewriting && (
                <div className="p-4 bg-indigo-50 border border-indigo-200 rounded-2xl flex items-center gap-3 text-xs text-indigo-950">
                  <RefreshCw className="w-4 h-4 animate-spin shrink-0 text-indigo-600" aria-hidden="true" />
                  <span>
                    Reescrevendo questões com dificuldade ou puladas em novas situações para evitar decoreba...
                  </span>
                </div>
              )}

              {isQuizSubmitted && rewrittenQuiz && (
                <div className="card-3d p-4 bg-gradient-to-r from-emerald-50 to-teal-50 border-emerald-300 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-emerald-950">
                      Reforço Anti-Decoreba criado ({rewrittenQuiz.questions.length}{' '}
                      {rewrittenQuiz.questions.length === 1 ? 'questão' : 'questões'})
                    </p>
                    <p className="text-xs text-emerald-800 mt-0.5">
                      As questões onde houve erro ou pulo foram reescritas com novo enunciado e alternativas embaralhadas.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleOpenRewrittenQuiz}
                    className="btn-3d-emerald px-4 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
                  >
                    Praticar Questões Reescritas
                  </button>
                </div>
              )}

              {isQuizSubmitted && rewriteError && (
                <p className="p-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl">
                  {rewriteError}
                </p>
              )}

              {activeQuiz.questions.map((q, qIdx) => {
                const chosen = answers[q.id];
                const wrongTried = wrongAttemptsByQ[q.id] ?? [];
                const isSolvedRight = chosen === q.correctIndex;
                const correctedAfterHint = isSolvedRight && Boolean(firstTryMissedIds[q.id]);
                const isSkipped = Boolean(skippedIds[q.id]) && !isSolvedRight;
                const hintTrigger = hintTriggerByQ[q.id];
                const showContextualHint = Boolean(hintTrigger) && !isSolvedRight;
                const contextualHint = showContextualHint
                  ? buildContextualHint(q, sources, hintTrigger)
                  : null;

                return (
                  <article
                    key={q.id}
                    className={`card-3d p-5 rounded-2xl space-y-3.5 transition-all ${
                      isSolvedRight
                        ? 'border-emerald-300 bg-gradient-to-b from-white to-emerald-50/35'
                        : hintTrigger === 'wrong'
                        ? 'border-amber-300'
                        : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="text-sm font-bold text-slate-900 leading-snug">
                        <span className="font-mono text-xs text-teal-800 mr-2 tabular-nums">
                          0{qIdx + 1}.
                        </span>
                        {q.question}
                      </h3>
                      <span className="text-xs font-medium text-orange-700 shrink-0">
                        {q.conceptTag}
                        {q.rewrittenFromId ? ' · Reescrita' : ''}
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {q.options.map((opt, optIdx) => {
                        const isCurrentlySelected = chosen === optIdx;
                        const wasTriedWrong = wrongTried.includes(optIdx);
                        const isRightNow = isSolvedRight && optIdx === q.correctIndex;
                        const revealCorrectOnSubmit = isQuizSubmitted && optIdx === q.correctIndex;

                        let btnClasses =
                          'w-full text-left px-3.5 py-2.5 text-sm rounded-xl border transition-all flex items-center justify-between gap-2 ';
                        if (isRightNow || revealCorrectOnSubmit) {
                          btnClasses +=
                            'bg-gradient-to-r from-emerald-50 to-teal-50 border-emerald-500 text-emerald-950 font-semibold shadow-[0_2px_0_rgba(16,185,129,0.38)]';
                        } else if (wasTriedWrong || (isQuizSubmitted && isCurrentlySelected && !isRightNow)) {
                          btnClasses +=
                            'bg-rose-50/90 border-rose-300 text-rose-900 shadow-[0_2px_0_rgba(244,63,94,0.22)]';
                        } else if (isCurrentlySelected) {
                          btnClasses +=
                            'bg-gradient-to-b from-sky-50 to-blue-100/70 border-blue-600 text-blue-950 font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_2px_0_rgba(37,99,235,0.32)]';
                        } else {
                          btnClasses +=
                            'bg-gradient-to-b from-white to-[#faf6ee] border-stone-200 text-slate-800 shadow-[inset_0_1px_0_#ffffff,0_2px_0_rgba(214,203,184,0.65)] hover:border-teal-400 hover:bg-teal-50/30 active:translate-y-0.5';
                        }

                        return (
                          <button
                            key={optIdx}
                            type="button"
                            onClick={() => handleSelectOption(q, optIdx)}
                            className={btnClasses}
                          >
                            <span>{opt}</span>
                            {(isRightNow || revealCorrectOnSubmit) && (
                              <CheckCircle2
                                className="w-4 h-4 text-emerald-600 shrink-0"
                                aria-hidden="true"
                              />
                            )}
                            {wasTriedWrong && !isRightNow && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700 shrink-0">
                                <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                Incorreta
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {/* Immediate Contextual Hint grounded in original study paragraphs */}
                    {contextualHint && !isQuizSubmitted && (
                      <div
                        role="region"
                        aria-label="Dica contextual do material original"
                        className="animate-pop-in p-4 rounded-xl border space-y-2.5 bg-gradient-to-br from-amber-50 via-yellow-50/75 to-white border-amber-300 text-amber-950"
                      >
                        <div className="flex items-start gap-2.5">
                          {hintTrigger === 'wrong' ? (
                            <AlertTriangle className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" aria-hidden="true" />
                          ) : (
                            <Lightbulb className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                          )}
                          <div className="space-y-1 flex-1">
                            <p className="text-xs font-bold">
                              {contextualHint.triggerLabel}
                            </p>
                            <p className="text-xs leading-relaxed">
                              {contextualHint.clue}
                            </p>
                          </div>
                        </div>

                        {contextualHint.excerpt && (
                          <div className="bg-white/95 border border-amber-200 rounded-xl p-3 space-y-1 shadow-[inset_0_1px_2px_rgba(28,25,23,0.04)]">
                            <p className="text-[11px] font-bold text-teal-800 flex items-center gap-1.5">
                              <BookOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              Parágrafo relevante de “{contextualHint.excerpt.sourceTitle}”
                            </p>
                            <blockquote className="text-xs text-slate-700 leading-relaxed italic">
                              “{contextualHint.excerpt.paragraph}”
                            </blockquote>
                          </div>
                        )}

                        <p className="text-[11px] font-semibold text-slate-700">
                          Escolha outra alternativa acima para corrigir imediatamente.
                        </p>
                      </div>
                    )}

                    {/* Immediate reinforcement once answered right */}
                    {isSolvedRight && (
                      <div className="animate-pop-in p-3.5 rounded-xl bg-emerald-50/90 border border-emerald-200 text-xs text-emerald-950 space-y-1">
                        <p className="font-bold flex items-center gap-1.5 text-emerald-800">
                          <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                          {correctedAfterHint
                            ? 'Corrigido na hora após consultar a dica contextual!'
                            : 'Resposta correta!'}
                        </p>
                        <p className="text-slate-700 leading-relaxed">{q.explanation}</p>
                      </div>
                    )}

                    {!isQuizSubmitted && !isSolvedRight && (
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] text-slate-500">
                          {isSkipped
                            ? 'Questão pulada (será reescrita após finalizar o teste).'
                            : hintTrigger
                            ? 'Dica liberada! Responda acima para ganhar XP ou confirme o pulo.'
                            : 'Em dúvida? Tentar pular ou errar revela o parágrafo relevante do material.'}
                        </span>
                        {!isSkipped && (
                          <button
                            type="button"
                            onClick={() => handleSkipAttempt(q.id)}
                            className="btn-3d-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
                          >
                            <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
                            {hintTrigger ? 'Confirmar pulo' : 'Pular questão'}
                          </button>
                        )}
                      </div>
                    )}

                    {isQuizSubmitted && !isSolvedRight && (
                      <div className="well-3d text-xs text-slate-700 rounded-xl p-3 space-y-1.5 leading-relaxed">
                        <p>
                          <strong className="font-bold text-slate-900">
                            {isSkipped ? 'Pulada — Explicação: ' : 'Explicação: '}
                          </strong>
                          {q.explanation}
                        </p>
                      </div>
                    )}
                  </article>
                );
              })}

              {!isQuizSubmitted && (
                <div className="card-3d p-4 rounded-2xl flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs text-slate-700 tabular-nums">
                    <Flame className="w-4 h-4 text-orange-600" aria-hidden="true" />
                    <span>
                      <strong>{completedCount}</strong> de{' '}
                      <strong>{activeQuiz.questions.length}</strong> concluídas
                      {skippedCount > 0 ? ` (${skippedCount} puladas)` : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={completedCount < activeQuiz.questions.length}
                    onClick={handleSubmitQuiz}
                    className="btn-3d-emerald px-5 py-2.5 text-sm font-semibold rounded-xl disabled:opacity-45"
                  >
                    Finalizar & Somar XP no Nível
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="card-3d p-8 text-center rounded-2xl">
              <HelpCircle className="w-6 h-6 text-teal-600 mx-auto mb-2" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-800">Nenhum questionário disponível</p>
              <p className="text-xs text-slate-600 mt-1">
                Escolha a dificuldade acima e clique em “Gerar Novo Questionário”.
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-medium text-slate-700 tabular-nums">
              {dueCards.length > 0
                ? `${dueCards.length} cartões pendentes para revisão imediata (+15 XP por cartão revisado)`
                : `Todos os ${flashcards.length} cartões revisados · Modo prática livre`}
              {quickFireStreak > 0 ? ` · Sequência Quick-Fire: ${quickFireStreak}d` : ''}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {onOpenQuickFire && (
                <button
                  type="button"
                  onClick={onOpenQuickFire}
                  className="btn-3d-coral inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap"
                >
                  <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                  {quickFireDoneToday
                    ? 'Quick-Fire (Meta ok)'
                    : quickFireDueCount > 0
                    ? `Quick-Fire (${quickFireDueCount} pendentes)`
                    : 'Quick-Fire Diário'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowNewCard((v) => !v)}
                className="btn-3d-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Novo cartão
              </button>
            </div>
          </div>

          {showNewCard && (
            <form
              onSubmit={handleAddCard}
              className="card-3d p-5 rounded-2xl space-y-3"
            >
              <input
                type="text"
                value={newFront}
                onChange={(e) => setNewFront(e.target.value)}
                placeholder="Pergunta (frente do cartão)"
                required
                className="well-3d w-full px-3 py-2 text-sm rounded-xl"
              />
              <textarea
                value={newBack}
                onChange={(e) => setNewBack(e.target.value)}
                placeholder="Resposta objetiva (verso)"
                rows={3}
                required
                className="well-3d w-full px-3 py-2 text-sm rounded-xl"
              />
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="btn-3d-emerald px-4 py-2 text-xs font-semibold rounded-xl"
                >
                  Adicionar cartão
                </button>
                <button
                  type="button"
                  onClick={() => setShowNewCard(false)}
                  className="px-3 py-2 text-xs font-medium text-slate-600"
                >
                  Cancelar
                </button>
              </div>
            </form>
          )}

          {currentCard ? (
            <div className="max-w-2xl mx-auto space-y-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-600 tabular-nums px-1">
                <span>
                  Cartão {(cardIndex % activeDeck.length) + 1} de {activeDeck.length}
                </span>
                <span>
                  Intervalo atual: {currentCard.intervalDays}d · Fator {currentCard.easeFactor.toFixed(2)}
                </span>
              </div>

              <div className="perspective-1200">
                <div
                  className={`relative min-h-[240px] preserve-3d transition-transform duration-500 motion-reduce:transition-none ${
                    showBack ? 'rotate-y-180' : ''
                  }`}
                >
                  {/* Front Face */}
                  <div className="card-3d rounded-2xl p-6 sm:p-8 min-h-[240px] flex flex-col justify-between backface-hidden bg-gradient-to-br from-[#fffdf8] via-emerald-50/50 to-teal-50/50">
                    <span className="text-[11px] font-bold text-emerald-700">
                      Pergunta · Recuperação Ativa
                    </span>
                    <p className="font-display text-xl sm:text-2xl font-semibold text-slate-900 leading-snug my-4">
                      {currentCard.front}
                    </p>
                    <span className="text-xs text-slate-500">
                      Tente responder em voz alta antes de virar o cartão.
                    </span>
                  </div>

                  {/* Back Face */}
                  <div className="card-3d rounded-2xl p-6 sm:p-8 min-h-[240px] flex flex-col justify-between backface-hidden rotate-y-180 absolute inset-0 bg-gradient-to-br from-[#fffdf8] via-amber-50/50 to-orange-50/45">
                    <span className="text-[11px] font-bold text-orange-700">
                      Resposta · Compare com sua evocação
                    </span>
                    <p className="text-sm sm:text-base text-slate-800 leading-relaxed whitespace-pre-wrap my-4">
                      {currentCard.back}
                    </p>
                    <span className="text-xs text-slate-500">
                      Avalie sua facilidade abaixo para ajustar o próximo ciclo SM-2 e ganhar XP.
                    </span>
                  </div>
                </div>
              </div>

              {!showBack ? (
                <button
                  type="button"
                  onClick={() => setShowBack(true)}
                  className="btn-3d-emerald w-full py-3.5 text-sm font-semibold rounded-xl"
                >
                  Virar Cartão e Ver Resposta
                </button>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {(
                    [
                      {
                        rating: 0 as Sm2Rating,
                        label: 'Errei',
                        style:
                          'bg-rose-50 text-rose-900 border-rose-300 hover:bg-rose-100 shadow-[0_3px_0_rgba(244,63,94,0.32)]',
                      },
                      {
                        rating: 1 as Sm2Rating,
                        label: 'Difícil',
                        style:
                          'bg-amber-50 text-amber-950 border-amber-300 hover:bg-amber-100 shadow-[0_3px_0_rgba(245,158,11,0.35)]',
                      },
                      {
                        rating: 2 as Sm2Rating,
                        label: 'Bom',
                        style:
                          'bg-sky-50 text-sky-950 border-sky-300 hover:bg-sky-100 shadow-[0_3px_0_rgba(14,165,233,0.35)]',
                      },
                      {
                        rating: 3 as Sm2Rating,
                        label: 'Fácil',
                        style:
                          'bg-emerald-50 text-emerald-950 border-emerald-300 hover:bg-emerald-100 shadow-[0_3px_0_rgba(16,185,129,0.38)]',
                      },
                    ] as const
                  ).map((btn) => {
                    const preview = calculateNextSm2Review(currentCard, btn.rating);
                    return (
                      <button
                        key={btn.rating}
                        type="button"
                        onClick={() => handleRateCard(btn.rating)}
                        className={`px-3 py-2.5 border rounded-xl text-center transition-all active:translate-y-0.5 ${btn.style}`}
                      >
                        <div className="text-xs font-bold">{btn.label}</div>
                        <div className="text-[11px] opacity-85 font-mono tabular-nums mt-0.5">
                          +{preview.intervalDays}d
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="card-3d p-8 text-center rounded-2xl">
              <p className="text-sm font-semibold text-slate-800">Sem cartões neste caderno</p>
              <p className="text-xs text-slate-500 mt-1">
                Gere o resumo na aba Resumo ou adicione um cartão manualmente.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
