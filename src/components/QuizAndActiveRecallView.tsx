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
  LayoutList,
  Lightbulb,
  ListChecks,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  SlidersHorizontal,
  SquareCheck,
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
    activeClass: 'bg-emerald-50/90 border-emerald-500 text-emerald-950 ring-1 ring-emerald-500/30',
  },
  {
    id: 'intermediario',
    label: 'Intermediário',
    subtitle: 'Relação entre ideias e casos práticos',
    activeClass: 'bg-teal-50/90 border-teal-600 text-teal-950 ring-1 ring-teal-600/30',
  },
  {
    id: 'avancado',
    label: 'Avançado',
    subtitle: 'Análise crítica e cenários de prova',
    activeClass: 'bg-orange-50/90 border-orange-500 text-orange-950 ring-1 ring-orange-500/30',
  },
];

const COUNT_CHOICES: Array<{ count: number; label: string; tag: string }> = [
  { count: 3, label: '3 questões', tag: 'Rápido' },
  { count: 5, label: '5 questões', tag: 'Equilibrado' },
  { count: 8, label: '8 questões', tag: 'Simulado' },
];

export function QuizAndActiveRecallView({
  notebookId,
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
  const [quizLayoutMode, setQuizLayoutMode] = useState<'focus' | 'list'>('focus');
  const [showGeneratorDrawer, setShowGeneratorDrawer] = useState(quizzes.length === 0);

  const [difficulty, setDifficulty] = useState<QuizDifficulty>('intermediario');
  const [questionCount, setQuestionCount] = useState<number>(5);
  const [isGenerating, setIsGenerating] = useState(false);
  const [quizError, setQuizError] = useState<string | null>(null);

  const [selectedQuizId, setSelectedQuizId] = useState<string>(quizzes[0]?.id ?? '');
  const activeQuiz = quizzes.find((q) => q.id === selectedQuizId) ?? quizzes[0] ?? null;

  useEffect(() => {
    setSubTab(mode === 'flashcards' ? 'flashcards' : 'quiz');
    setSmartIndex(0);
  }, [mode, notebookId]);

  useEffect(() => {
    if (quizzes.length === 0) {
      setShowGeneratorDrawer(true);
    }
  }, [quizzes.length]);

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
    setSmartIndex(0);
  };

  const handleGenerate = async () => {
    setQuizError(null);
    setIsGenerating(true);
    try {
      await onGenerateQuiz(difficulty, questionCount);
      clearAttemptState();
      setShowGeneratorDrawer(false);
    } catch (err) {
      setQuizError(err instanceof Error ? err.message : 'Erro ao gerar questionário.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSelectOption = (question: QuizQuestion, optionIdx: number) => {
    if (activeQuiz && submittedQuizId === activeQuiz.id) return;

    setSkippedIds((prev) => {
      if (!prev[question.id]) return prev;
      const next = { ...prev };
      delete next[question.id];
      return next;
    });

    const isOptionCorrect = optionIdx === question.correctIndex;

    if (!isOptionCorrect) {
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

    setAnswers((prev) => ({ ...prev, [question.id]: optionIdx }));
  };

  const handleSkipAttempt = (questionId: string) => {
    if (activeQuiz && submittedQuizId === activeQuiz.id) return;
    if (
      answers[questionId] !== undefined &&
      !wrongAttemptsByQ[questionId]?.includes(answers[questionId])
    ) {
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
      } else {
        missedForRewrite.push(q);
      }
    }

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
  const firstTryRightCount = activeQuiz
    ? activeQuiz.questions.filter(
        (q) => answers[q.id] === q.correctIndex && !firstTryMissedIds[q.id] && !skippedIds[q.id]
      ).length
    : 0;
  const correctedWithHintCount = activeQuiz
    ? activeQuiz.questions.filter(
        (q) => answers[q.id] === q.correctIndex && Boolean(firstTryMissedIds[q.id])
      ).length
    : 0;

  const renderQuestionCard = (q: QuizQuestion, qIdx: number, compactHeader = false) => {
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
        className={`card-3d p-5 sm:p-6 rounded-2xl space-y-4 transition-colors ${
          isSolvedRight
            ? 'border-emerald-300 bg-emerald-50/15'
            : hintTrigger === 'wrong'
            ? 'border-amber-300'
            : ''
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-1 flex-1 min-w-[220px]">
            <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-500">
              <span className="font-mono text-teal-800 tabular-nums">
                Questão {String(qIdx + 1).padStart(2, '0')}
                {compactHeader && activeQuiz ? ` de ${String(activeQuiz.questions.length).padStart(2, '0')}` : ''}
              </span>
              {q.conceptTag && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-orange-700">{q.conceptTag}</span>
                </>
              )}
              {q.rewrittenFromId && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-teal-700">Reescrita</span>
                </>
              )}
            </div>
            <h3 className="font-display text-base sm:text-lg font-bold text-slate-900 leading-snug">
              {q.question}
            </h3>
          </div>
        </div>

        {/* Clean Lettered Option Grid (A-D) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {q.options.map((opt, optIdx) => {
            const letter = String.fromCharCode(65 + optIdx);
            const isCurrentlySelected = chosen === optIdx;
            const wasTriedWrong = wrongTried.includes(optIdx);
            const isRightNow = isSolvedRight && optIdx === q.correctIndex;
            const revealCorrectOnSubmit = isQuizSubmitted && optIdx === q.correctIndex;

            let tileClass =
              'w-full text-left p-3.5 rounded-xl border transition-all flex items-center justify-between gap-3 ';
            let badgeClass =
              'w-7 h-7 rounded-lg text-xs font-mono font-bold flex items-center justify-center shrink-0 border transition-colors ';

            if (isRightNow || revealCorrectOnSubmit) {
              tileClass +=
                'bg-emerald-50 border-emerald-500 text-emerald-950 font-semibold';
              badgeClass += 'bg-emerald-600 border-emerald-700 text-white';
            } else if (wasTriedWrong || (isQuizSubmitted && isCurrentlySelected && !isRightNow)) {
              tileClass += 'bg-rose-50/90 border-rose-300 text-rose-900';
              badgeClass += 'bg-rose-600 border-rose-700 text-white';
            } else if (isCurrentlySelected) {
              tileClass += 'bg-teal-50/80 border-teal-600 text-teal-950 font-medium';
              badgeClass += 'bg-teal-700 border-teal-800 text-white';
            } else {
              tileClass +=
                'bg-[#faf8f4] border-stone-200 text-slate-800 hover:border-teal-500 hover:bg-white';
              badgeClass += 'bg-white border-stone-300 text-slate-700';
            }

            return (
              <button
                key={optIdx}
                type="button"
                onClick={() => handleSelectOption(q, optIdx)}
                className={tileClass}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span className={badgeClass}>{letter}</span>
                  <span className="text-sm leading-snug pt-0.5">{opt}</span>
                </div>
                {(isRightNow || revealCorrectOnSubmit) && (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                )}
                {wasTriedWrong && !isRightNow && (
                  <XCircle className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>

        {/* Contextual Hint grounded in original study paragraphs */}
        {contextualHint && !isQuizSubmitted && (
          <div
            role="region"
            aria-label="Dica contextual do material original"
            className="animate-pop-in p-4 rounded-xl border space-y-2.5 bg-amber-50/75 border-amber-300 text-amber-950"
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
              <div className="bg-white border border-amber-200 rounded-xl p-3 space-y-1">
                <p className="text-[11px] font-bold text-teal-800 flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  Trecho de “{contextualHint.excerpt.sourceTitle}”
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
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-100">
            <span className="text-[11px] text-slate-500">
              {isSkipped
                ? 'Questão pulada (será reescrita no reforço ao finalizar).'
                : hintTrigger
                ? 'Dica liberada acima. Escolha a resposta ou confirme o pulo.'
                : 'Em dúvida? Tentar pular ou errar revela o trecho original.'}
            </span>
            {!isSkipped && (
              <button
                type="button"
                onClick={() => handleSkipAttempt(q.id)}
                className="btn-3d-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
              >
                <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
                {hintTrigger ? 'Confirmar pulo' : 'Dica / Pular'}
              </button>
            )}
          </div>
        )}

        {isQuizSubmitted && !isSolvedRight && (
          <div className="well-3d text-xs text-slate-700 rounded-xl p-3 space-y-1 leading-relaxed">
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
  };

  const renderQuestionStepperBar = (quiz: QuizSet, currentIdx: number, onSelectIdx: (i: number) => void) => {
    const progressPct = Math.round((completedCount / Math.max(1, quiz.questions.length)) * 100);
    return (
      <div className="card-3d rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-1 min-w-[200px]">
            <div className="flex-1 h-2.5 rounded-full bg-stone-200 overflow-hidden">
              <div
                className="h-full bg-teal-600 rounded-full transition-all duration-400"
                style={{ width: `${Math.max(4, progressPct)}%` }}
              />
            </div>
            <span className="text-xs font-mono font-bold text-slate-800 tabular-nums shrink-0">
              {completedCount}/{quiz.questions.length} ({progressPct}%)
            </span>
          </div>

          {mode !== 'smart' && (
            <div className="inline-flex items-center p-1 rounded-xl bg-stone-100 border border-stone-200">
              <button
                type="button"
                onClick={() => setQuizLayoutMode('focus')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-lg transition-colors ${
                  quizLayoutMode === 'focus'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <SquareCheck className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                Modo Foco
              </button>
              <button
                type="button"
                onClick={() => setQuizLayoutMode('list')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-lg transition-colors ${
                  quizLayoutMode === 'list'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <LayoutList className="w-3.5 h-3.5 text-orange-600" aria-hidden="true" />
                Lista Completa
              </button>
            </div>
          )}
        </div>

        {/* Clickable Question Stepper Grid */}
        <div className="flex flex-wrap items-center gap-1.5" role="navigation" aria-label="Navegação entre questões">
          {quiz.questions.map((q, idx) => {
            const isRight = answers[q.id] === q.correctIndex;
            const isWrong = !isRight && Boolean(hintTriggerByQ[q.id]);
            const isSkipped = Boolean(skippedIds[q.id]) && !isRight;
            const isCurrent = quizLayoutMode === 'focus' && idx === currentIdx;

            let stepClass =
              'w-8 h-8 rounded-lg text-xs font-mono font-bold border transition-all flex items-center justify-center tabular-nums ';
            if (isCurrent) {
              stepClass += 'ring-2 ring-teal-600 ring-offset-1 ';
            }
            if (isRight) {
              stepClass += 'bg-emerald-50 border-emerald-500 text-emerald-800';
            } else if (isSkipped) {
              stepClass += 'bg-amber-50 border-amber-300 text-amber-800';
            } else if (isWrong) {
              stepClass += 'bg-rose-50 border-rose-400 text-rose-800';
            } else if (isCurrent) {
              stepClass += 'bg-slate-900 border-slate-900 text-white';
            } else {
              stepClass += 'bg-white border-stone-200 text-slate-700 hover:border-teal-500';
            }

            return (
              <button
                key={q.id}
                type="button"
                onClick={() => {
                  onSelectIdx(idx);
                  if (quizLayoutMode === 'list') {
                    setQuizLayoutMode('focus');
                  }
                }}
                aria-label={`Ir para questão ${idx + 1}`}
                aria-current={isCurrent ? 'step' : undefined}
                className={stepClass}
              >
                {idx + 1}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  // Dedicated Estudo Guiado (Smart Focus) mode
  if (mode === 'smart' && activeQuiz && activeQuiz.questions.length > 0 && !isQuizSubmitted) {
    const safeIdx = Math.min(smartIndex, activeQuiz.questions.length - 1);
    const q = activeQuiz.questions[safeIdx];
    const smartPercent = Math.round((completedCount / activeQuiz.questions.length) * 100);
    const levelNumber = activeSubjectStat?.progress.level ?? 1;
    const starFilledCount =
      smartPercent >= 80 ? 3 : smartPercent >= 45 ? 2 : smartPercent > 0 ? 1 : 0;

    return (
      <div className="space-y-5 max-w-4xl mx-auto">
        <div className="card-3d rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 flex-1 min-w-[220px]">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-700">
              <span>Estudo Guiado · Nível {levelNumber}</span>
              <span className="font-mono text-teal-800 tabular-nums">{smartPercent}% concluído</span>
            </div>
            <div className="h-2.5 rounded-full bg-stone-200 overflow-hidden">
              <div
                className="h-full bg-teal-600 rounded-full transition-all duration-500"
                style={{ width: `${Math.max(8, smartPercent)}%` }}
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div
              className="inline-flex items-center gap-1"
              aria-label={`${starFilledCount} de 3 estrelas de progresso`}
            >
              {[0, 1, 2].map((sIdx) => (
                <Star
                  key={sIdx}
                  className={`w-4 h-4 ${
                    sIdx < starFilledCount
                      ? 'text-amber-400 fill-amber-400'
                      : 'text-stone-300 fill-stone-200'
                  }`}
                  aria-hidden="true"
                />
              ))}
            </div>

            {quizzes.length > 1 && (
              <select
                aria-label="Selecionar questionário"
                value={activeQuiz.id}
                onChange={(e) => {
                  setSelectedQuizId(e.target.value);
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

        {renderQuestionStepperBar(activeQuiz, safeIdx, setSmartIndex)}
        {renderQuestionCard(q, safeIdx, true)}

        <div className="card-3d rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            disabled={safeIdx === 0}
            onClick={() => setSmartIndex((i) => Math.max(0, i - 1))}
            className="btn-3d-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl disabled:opacity-40"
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
              className="btn-3d-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl"
            >
              Próxima questão
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              disabled={completedCount < activeQuiz.questions.length}
              onClick={handleSubmitQuiz}
              className="btn-3d-emerald px-5 py-2 text-xs font-semibold rounded-xl disabled:opacity-45"
            >
              Finalizar e Somar XP
            </button>
          )}
        </div>
      </div>
    );
  }

  const safeFocusIndex = activeQuiz
    ? Math.min(smartIndex, Math.max(0, activeQuiz.questions.length - 1))
    : 0;

  return (
    <div className="space-y-5">
      {/* Studio Header */}
      <div className="card-3d rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold text-teal-800 tabular-nums">
            Domínio do caderno: {mastery.masteryPercent}% · {mastery.dueCardsCount} cartões para hoje
            {mastery.averageQuizPercent !== null ? ` · Média em testes: ${mastery.averageQuizPercent}%` : ''}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Central de Testes e Flashcards
          </h1>
          <p className="text-xs text-slate-600 max-w-2xl">
            Questões organizadas por etapas com dicas dos parágrafos originais e cartões espaçados SM-2.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {/* Compact Segmented Switch: Questionário vs Cartões SM-2 */}
          <div
            role="tablist"
            aria-label="Escolha o modo de estudo ativo"
            className="inline-flex items-center p-1 rounded-xl bg-stone-100 border border-stone-200"
          >
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'quiz'}
              onClick={() => setSubTab('quiz')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                subTab === 'quiz'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ListChecks className="w-3.5 h-3.5 text-orange-600" aria-hidden="true" />
              Questionário ({quizzes.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'flashcards'}
              onClick={() => setSubTab('flashcards')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                subTab === 'flashcards'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
              Cartões SM-2 ({flashcards.length})
            </button>
          </div>

          {activeSubjectStat && (
            <div className="well-3d rounded-xl px-3.5 py-2 flex items-center gap-3">
              <CircularProgressRing
                progressPercent={activeSubjectStat.progress.progressPercent}
                level={activeSubjectStat.progress.level}
                theme={activeSubjectStat.progress.theme}
                size={46}
                strokeWidth={4.5}
              />
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 truncate max-w-[130px]">
                  {activeSubjectStat.subject}
                </p>
                <p
                  className="font-mono text-[11px] font-bold tabular-nums"
                  style={{ color: activeSubjectStat.progress.theme.accentHex }}
                >
                  {activeSubjectStat.progress.totalXp} XP · Nv.{activeSubjectStat.progress.level}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Live Level Up Notification */}
      {recentLevelUp && (
        <div
          role="status"
          className="animate-pop-in card-3d rounded-2xl p-4 bg-amber-50 border-amber-300 text-amber-950 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
              <Trophy className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-bold">
                Level Up! {recentLevelUp.subject} alcançou o Nível {recentLevelUp.toLevel}
              </p>
              <p className="text-xs text-amber-900 tabular-nums">
                XP acumulado subiu para {recentLevelUp.totalXp} XP com sua prática ativa.
              </p>
            </div>
          </div>
          {onDismissLevelUp && (
            <button
              type="button"
              onClick={onDismissLevelUp}
              className="btn-3d-secondary px-3 py-1.5 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
            >
              Continuar
            </button>
          )}
        </div>
      )}

      {subTab === 'quiz' ? (
        <div className="space-y-5">
          {/* Compact Saved Quizzes Bar + Toggle for New Quiz Configurator */}
          <section className="card-3d p-4 rounded-2xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[200px]">
                {quizzes.length > 0 ? (
                  quizzes.map((q) => {
                    const selected = activeQuiz?.id === q.id;
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => {
                          setSelectedQuizId(q.id);
                          clearAttemptState();
                        }}
                        className={`text-left px-3 py-2 rounded-xl border transition-all flex items-center gap-2.5 ${
                          selected
                            ? 'bg-teal-50 border-teal-600 text-teal-950 font-semibold'
                            : 'bg-[#faf8f4] border-stone-200 text-slate-700 hover:border-stone-300 hover:bg-white'
                        }`}
                      >
                        <span className="text-xs truncate max-w-[210px]">{q.title}</span>
                        <span className="text-[11px] font-mono text-slate-500 tabular-nums shrink-0">
                          {q.lastScore >= 0
                            ? `${q.lastScore}/${q.totalQuestions}`
                            : `${q.questions.length}q`}
                        </span>
                      </button>
                    );
                  })
                ) : (
                  <span className="text-xs font-medium text-slate-600">
                    Configure seu primeiro questionário abaixo com base nos materiais deste caderno.
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowGeneratorDrawer((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 ${
                  showGeneratorDrawer ? 'btn-3d-secondary' : 'btn-3d-coral'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                {showGeneratorDrawer ? 'Ocultar gerador' : '+ Novo Questionário'}
              </button>
            </div>

            {showGeneratorDrawer && (
              <div className="pt-4 border-t border-stone-200 space-y-4 animate-pop-in">
                <div className="space-y-2">
                  <p className="text-xs font-bold text-slate-700">
                    Escolha a dificuldade do novo teste:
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
                              : 'bg-white border-stone-200 text-slate-700 hover:border-stone-300'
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
                                ? 'bg-teal-50 border-teal-600 text-teal-950 font-bold'
                                : 'bg-white border-stone-200 text-slate-700 hover:border-stone-300'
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
                    className="btn-3d-coral inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <ListChecks className="w-4 h-4" aria-hidden="true" />
                    {isGenerating ? 'Elaborando questões...' : 'Gerar Novo Questionário'}
                  </button>
                </div>
              </div>
            )}
          </section>

          {quizError && (
            <p className="p-3 text-sm text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
              {quizError}
            </p>
          )}

          {activeQuiz ? (
            <div className="space-y-4">
              {/* Active Quiz Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 px-1">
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

              {/* Submitted Analytics Summary */}
              {isQuizSubmitted && (
                <section className="card-3d rounded-2xl p-5 bg-emerald-50/35 border-emerald-300 space-y-4 animate-pop-in">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-emerald-800">
                        Resultado do Questionário
                      </p>
                      <h3 className="font-display text-xl font-bold text-slate-900 tabular-nums">
                        {Math.round(
                          ((firstTryRightCount + correctedWithHintCount * 0.5) /
                            Math.max(1, activeQuiz.questions.length)) *
                            100
                        )}
                        % de aproveitamento
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setQuizLayoutMode('list')}
                      className="btn-3d-secondary px-3.5 py-1.5 text-xs font-semibold rounded-xl"
                    >
                      Revisar todas as questões
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="p-3 rounded-xl bg-white border border-stone-200 tabular-nums">
                      <span className="block text-[11px] text-slate-500">Total</span>
                      <strong className="font-mono text-base font-bold text-slate-900">
                        {activeQuiz.questions.length} questões
                      </strong>
                    </div>
                    <div className="p-3 rounded-xl bg-white border border-emerald-200 tabular-nums">
                      <span className="block text-[11px] text-emerald-700">De 1ª tentativa</span>
                      <strong className="font-mono text-base font-bold text-emerald-800">
                        {firstTryRightCount}
                      </strong>
                    </div>
                    <div className="p-3 rounded-xl bg-white border border-amber-200 tabular-nums">
                      <span className="block text-[11px] text-amber-800">Corrigidas c/ dica</span>
                      <strong className="font-mono text-base font-bold text-amber-800">
                        {correctedWithHintCount}
                      </strong>
                    </div>
                    <div className="p-3 rounded-xl bg-white border border-stone-200 tabular-nums">
                      <span className="block text-[11px] text-slate-500">Puladas</span>
                      <strong className="font-mono text-base font-bold text-slate-700">
                        {skippedCount}
                      </strong>
                    </div>
                  </div>
                </section>
              )}

              {isQuizSubmitted && isRewriting && (
                <div className="p-4 bg-teal-50 border border-teal-200 rounded-2xl flex items-center gap-3 text-xs text-teal-950">
                  <RefreshCw className="w-4 h-4 animate-spin shrink-0 text-teal-700" aria-hidden="true" />
                  <span>
                    Reescrevendo questões com dificuldade ou puladas em novas situações para evitar decoreba...
                  </span>
                </div>
              )}

              {isQuizSubmitted && rewrittenQuiz && (
                <div className="card-3d p-4 bg-teal-50/70 border-teal-300 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-teal-950">
                      Reforço Anti-Decoreba criado ({rewrittenQuiz.questions.length}{' '}
                      {rewrittenQuiz.questions.length === 1 ? 'questão' : 'questões'})
                    </p>
                    <p className="text-xs text-teal-800 mt-0.5">
                      As questões com erro ou pulo foram reescritas com novo enunciado e alternativas embaralhadas.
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

              {/* Stepper & Layout Bar */}
              {renderQuestionStepperBar(activeQuiz, safeFocusIndex, setSmartIndex)}

              {quizLayoutMode === 'focus' && !isQuizSubmitted ? (
                <>
                  {activeQuiz.questions[safeFocusIndex] &&
                    renderQuestionCard(activeQuiz.questions[safeFocusIndex], safeFocusIndex, true)}

                  <div className="card-3d p-4 rounded-2xl flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={safeFocusIndex === 0}
                        onClick={() => setSmartIndex((i) => Math.max(0, i - 1))}
                        className="btn-3d-secondary inline-flex items-center gap-1 px-3.5 py-2 text-xs font-semibold rounded-xl disabled:opacity-40"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                        Anterior
                      </button>

                      {safeFocusIndex < activeQuiz.questions.length - 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setSmartIndex((i) =>
                              Math.min(activeQuiz.questions.length - 1, i + 1)
                            )
                          }
                          className="btn-3d-primary inline-flex items-center gap-1 px-4 py-2 text-xs font-semibold rounded-xl"
                        >
                          Próxima
                          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="text-xs text-slate-600 tabular-nums hidden sm:inline">
                        <Flame className="w-3.5 h-3.5 text-orange-600 inline mr-1" aria-hidden="true" />
                        {completedCount}/{activeQuiz.questions.length} concluídas
                      </span>
                      <button
                        type="button"
                        disabled={completedCount < activeQuiz.questions.length}
                        onClick={handleSubmitQuiz}
                        className="btn-3d-emerald px-5 py-2.5 text-xs sm:text-sm font-semibold rounded-xl disabled:opacity-45"
                      >
                        Finalizar e Somar XP
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {activeQuiz.questions.map((q, qIdx) => renderQuestionCard(q, qIdx, false))}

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
                        Finalizar e Somar XP no Nível
                      </button>
                    </div>
                  )}
                </>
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
                  <div className="card-3d rounded-2xl p-6 sm:p-8 min-h-[240px] flex flex-col justify-between backface-hidden bg-white">
                    <span className="text-[11px] font-bold text-teal-700">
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
                  <div className="card-3d rounded-2xl p-6 sm:p-8 min-h-[240px] flex flex-col justify-between backface-hidden rotate-y-180 absolute inset-0 bg-[#fffdf8] border-amber-300">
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
                        style: 'bg-rose-50 text-rose-900 border-rose-300 hover:bg-rose-100',
                      },
                      {
                        rating: 1 as Sm2Rating,
                        label: 'Difícil',
                        style: 'bg-amber-50 text-amber-950 border-amber-300 hover:bg-amber-100',
                      },
                      {
                        rating: 2 as Sm2Rating,
                        label: 'Bom',
                        style: 'bg-sky-50 text-sky-950 border-sky-300 hover:bg-sky-100',
                      },
                      {
                        rating: 3 as Sm2Rating,
                        label: 'Fácil',
                        style: 'bg-emerald-50 text-emerald-950 border-emerald-300 hover:bg-emerald-100',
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
                Gere o resumo na aba Guia de Estudo ou adicione um cartão manualmente.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
