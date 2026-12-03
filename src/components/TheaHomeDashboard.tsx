import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BookOpen,
  BookPlus,
  Compass,
  Dna,
  Globe,
  ListChecks,
  ScanSearch,
  Search,
  Share2,
  Star,
} from 'lucide-react';
import type { NotebookBundle } from '../utils/seedData';
import type { SubjectLevelStat } from '../utils/levelProgression';
import { calculateNotebookMastery } from '../utils/spacedRepetition';
import { CircularProgressRing } from './SubjectLevelCard';

interface TheaHomeDashboardProps {
  bundles: NotebookBundle[];
  subjectLevels: SubjectLevelStat[];
  onOpenCreator: () => void;
  onSelectKit: (notebookId: string) => void;
  onQuickOpenQuiz?: (notebookId: string) => void;
  onQuickOpenRepasso?: (notebookId: string) => void;
  onShareKit?: (notebookId: string) => void;
}

const FOLIO_ACCENTS = [
  {
    topBar: 'bg-teal-600',
    iconBg: 'bg-teal-50 text-teal-700 border-teal-200',
    progressFill: 'bg-teal-600',
  },
  {
    topBar: 'bg-orange-500',
    iconBg: 'bg-orange-50 text-orange-700 border-orange-200',
    progressFill: 'bg-orange-500',
  },
  {
    topBar: 'bg-blue-600',
    iconBg: 'bg-blue-50 text-blue-700 border-blue-200',
    progressFill: 'bg-blue-600',
  },
  {
    topBar: 'bg-emerald-600',
    iconBg: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    progressFill: 'bg-emerald-600',
  },
  {
    topBar: 'bg-amber-500',
    iconBg: 'bg-amber-50 text-amber-700 border-amber-200',
    progressFill: 'bg-amber-500',
  },
];

function getSubjectIcon(subject: string, idx: number) {
  const lower = subject.toLowerCase();
  if (lower.includes('bio') || lower.includes('genet') || lower.includes('histo')) {
    return Dna;
  }
  if (
    lower.includes('med') ||
    lower.includes('anat') ||
    lower.includes('fisiol') ||
    lower.includes('semestre')
  ) {
    return Activity;
  }
  if (lower.includes('ling') || lower.includes('hist') || lower.includes('geo')) {
    return Globe;
  }
  return idx % 2 === 0 ? BookOpen : Compass;
}

export function TheaHomeDashboard({
  bundles,
  subjectLevels,
  onOpenCreator,
  onSelectKit,
  onQuickOpenQuiz,
  onQuickOpenRepasso,
  onShareKit,
}: TheaHomeDashboardProps) {
  const [searchQuery, setSearchQuery] = useState('');

  const librarySummary = useMemo(() => {
    let totalQuestions = 0;
    let totalFlashcards = 0;
    for (const b of bundles) {
      totalQuestions += b.quizzes.reduce((sum, q) => sum + q.questions.length, 0);
      totalFlashcards += b.flashcards.length;
    }
    return {
      kitsCount: bundles.length,
      totalQuestions,
      totalFlashcards,
    };
  }, [bundles]);

  const groupedBySubject = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = bundles.filter((b) => {
      if (!q) return true;
      return (
        b.notebook.title.toLowerCase().includes(q) ||
        b.notebook.subject.toLowerCase().includes(q)
      );
    });

    const groups = new Map<string, { subject: string; items: NotebookBundle[] }>();
    for (const bundle of filtered) {
      const subjectName = bundle.notebook.subject.trim() || 'Estudos Gerais';
      const key = subjectName.toLowerCase();
      const existing = groups.get(key) ?? { subject: subjectName, items: [] };
      existing.items.push(bundle);
      groups.set(key, existing);
    }

    return Array.from(groups.values());
  }, [bundles, searchQuery]);

  return (
    <div className="space-y-6">
      {/* Clean Hero Action Row + Workspace Metrics */}
      <section className="card-3d rounded-2xl p-4 sm:p-5 bg-white">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <button
            type="button"
            onClick={onOpenCreator}
            className="card-3d-interactive text-left px-4 py-3.5 rounded-xl border border-orange-300 bg-orange-50/70 hover:bg-orange-50 flex items-center justify-between gap-4 flex-1 max-w-xl"
          >
            <div className="flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-orange-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                <BookPlus className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-sm font-bold text-slate-900">Crie um kit de estudo</p>
                <p className="text-xs text-slate-600">
                  Envie PDF, foto ou áudio para gerar guia, quiz e revisão SM-2
                </p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-orange-700 shrink-0" aria-hidden="true" />
          </button>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            {bundles.length > 0 && (
              <div className="flex items-center gap-4 px-3.5 py-2 rounded-xl bg-stone-50 border border-stone-200 text-xs text-slate-600 tabular-nums">
                <div>
                  <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Kits
                  </span>
                  <strong className="font-mono text-sm font-bold text-slate-900">
                    {librarySummary.kitsCount}
                  </strong>
                </div>
                <div className="h-6 w-px bg-stone-200" aria-hidden="true" />
                <div>
                  <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Questões
                  </span>
                  <strong className="font-mono text-sm font-bold text-slate-900">
                    {librarySummary.totalQuestions}
                  </strong>
                </div>
                <div className="h-6 w-px bg-stone-200" aria-hidden="true" />
                <div>
                  <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Cartões
                  </span>
                  <strong className="font-mono text-sm font-bold text-slate-900">
                    {librarySummary.totalFlashcards}
                  </strong>
                </div>
              </div>
            )}

            <div className="relative min-w-[230px] sm:w-64">
              <Search
                className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Pesquisar kits ou matérias..."
                aria-label="Pesquisar kits de estudo ou matérias"
                className="well-3d w-full pl-9 pr-3.5 py-2 text-xs text-slate-900 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Empty Library State */}
      {bundles.length === 0 ? (
        <section className="card-3d rounded-2xl p-8 sm:p-10 text-center space-y-3.5">
          <div className="w-12 h-12 rounded-2xl bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center mx-auto">
            <BookOpen className="w-6 h-6" aria-hidden="true" />
          </div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            Sua biblioteca começa em branco
          </h2>
          <p className="text-sm text-slate-600 max-w-lg mx-auto leading-relaxed">
            Não há perguntas pré-criadas. Clique em “Crie um kit de estudo” acima para enviar seu PDF, slides ou imagens, escolher a matéria e montar seu Guia de Estudo e Questionário personalizados.
          </p>
          <button
            type="button"
            onClick={onOpenCreator}
            className="btn-3d-coral inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-xl mt-1"
          >
            <BookPlus className="w-4 h-4" aria-hidden="true" />
            Criar Meu Primeiro Kit
          </button>
        </section>
      ) : groupedBySubject.length === 0 ? (
        <div className="card-3d rounded-2xl p-6 text-center text-sm text-slate-600">
          Nenhum kit encontrado para “{searchQuery}”.
        </div>
      ) : (
        <div className="space-y-8">
          {groupedBySubject.map((group, groupIdx) => {
            const subjectStat = subjectLevels.find(
              (s) => s.subject.toLowerCase() === group.subject.toLowerCase()
            );

            return (
              <section key={group.subject} className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    {subjectStat && (
                      <CircularProgressRing
                        progressPercent={subjectStat.progress.progressPercent}
                        level={subjectStat.progress.level}
                        theme={subjectStat.progress.theme}
                        size={44}
                        strokeWidth={4.5}
                      />
                    )}
                    <div>
                      <h2 className="font-display text-xl font-bold text-slate-900">
                        {group.subject}
                      </h2>
                      {subjectStat && (
                        <p className="text-xs text-slate-600 tabular-nums">
                          Nível {subjectStat.progress.level} ({subjectStat.progress.rankLabel}) ·{' '}
                          {subjectStat.progress.totalXp} XP · {group.items.length}{' '}
                          {group.items.length === 1 ? 'kit' : 'kits'}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {group.items.map((bundle, cardIdx) => {
                    const mastery = calculateNotebookMastery(bundle.flashcards, bundle.quizzes);
                    const totalQuestions = bundle.quizzes.reduce(
                      (sum, q) => sum + q.questions.length,
                      0
                    );
                    const starCount =
                      mastery.masteryPercent >= 80
                        ? 3
                        : mastery.masteryPercent >= 45
                        ? 2
                        : mastery.masteryPercent > 0
                        ? 1
                        : 0;
                    const accent =
                      FOLIO_ACCENTS[(groupIdx * 2 + cardIdx) % FOLIO_ACCENTS.length];
                    const SubjectIcon = getSubjectIcon(group.subject, cardIdx);

                    return (
                      <article
                        key={bundle.notebook.id}
                        className="card-3d card-3d-interactive rounded-2xl overflow-hidden flex flex-col justify-between"
                      >
                        <div className={`h-1.5 w-full ${accent.topBar}`} aria-hidden="true" />

                        <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                          <div className="flex items-start justify-between gap-2.5">
                            <button
                              type="button"
                              onClick={() => onSelectKit(bundle.notebook.id)}
                              className="text-left flex items-start gap-2.5 min-w-0 flex-1 group"
                            >
                              <span
                                className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${accent.iconBg}`}
                              >
                                <SubjectIcon className="w-4 h-4" aria-hidden="true" />
                              </span>
                              <div className="min-w-0 space-y-0.5">
                                <h3 className="text-sm font-bold leading-snug line-clamp-2 text-slate-900 group-hover:text-teal-800 transition-colors">
                                  {bundle.notebook.title}
                                </h3>
                                <p className="text-[11px] text-slate-500 tabular-nums">
                                  {bundle.sources.length}{' '}
                                  {bundle.sources.length === 1 ? 'material' : 'materiais'} ·{' '}
                                  {totalQuestions} questões
                                </p>
                              </div>
                            </button>

                            {onShareKit && (
                              <button
                                type="button"
                                onClick={() => onShareKit(bundle.notebook.id)}
                                aria-label={`Compartilhar ${bundle.notebook.title}`}
                                title="Compartilhar kit"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-stone-100 transition-colors shrink-0"
                              >
                                <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>

                          <div className="space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex-1 h-1.5 bg-stone-200/80 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-500 ${accent.progressFill}`}
                                  style={{ width: `${Math.max(6, mastery.masteryPercent)}%` }}
                                />
                              </div>
                              <div
                                className="inline-flex items-center gap-0.5 shrink-0"
                                aria-label={`${starCount} de 3 estrelas de domínio`}
                              >
                                {[0, 1, 2].map((starIdx) => (
                                  <Star
                                    key={starIdx}
                                    className={`w-3.5 h-3.5 ${
                                      starIdx < starCount
                                        ? 'text-amber-400 fill-amber-400'
                                        : 'text-stone-300'
                                    }`}
                                    aria-hidden="true"
                                  />
                                ))}
                              </div>
                            </div>

                            <div className="pt-2 border-t border-stone-100 flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => onSelectKit(bundle.notebook.id)}
                                className="text-xs font-semibold text-slate-700 hover:text-teal-800 transition-colors"
                              >
                                Abrir caderno
                              </button>
                              <div className="flex items-center gap-1.5">
                                {onQuickOpenQuiz && (
                                  <button
                                    type="button"
                                    onClick={() => onQuickOpenQuiz(bundle.notebook.id)}
                                    title="Abrir Teste deste kit"
                                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-lg bg-stone-100 hover:bg-teal-50 text-slate-700 hover:text-teal-800 transition-colors"
                                  >
                                    <ListChecks className="w-3 h-3" aria-hidden="true" />
                                    Quiz
                                  </button>
                                )}
                                {onQuickOpenRepasso && (
                                  <button
                                    type="button"
                                    onClick={() => onQuickOpenRepasso(bundle.notebook.id)}
                                    title="Abrir Repasso por Imagem/PDF"
                                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-lg bg-stone-100 hover:bg-orange-50 text-slate-700 hover:text-orange-800 transition-colors"
                                  >
                                    <ScanSearch className="w-3 h-3" aria-hidden="true" />
                                    Imagem
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
