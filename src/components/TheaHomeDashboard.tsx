import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BookOpen,
  BookPlus,
  Compass,
  Dna,
  Globe,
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
  onShareKit?: (notebookId: string) => void;
}

const CARD_THEMES = [
  'bg-gradient-to-br from-emerald-600 via-emerald-600 to-teal-700 border-emerald-800/70 shadow-[0_6px_0_rgba(6,95,70,0.48),0_14px_26px_-10px_rgba(5,150,105,0.34)]',
  'bg-gradient-to-br from-orange-500 via-orange-600 to-rose-600 border-orange-700/70 shadow-[0_6px_0_rgba(154,52,18,0.48),0_14px_26px_-10px_rgba(234,88,12,0.34)]',
  'bg-gradient-to-br from-blue-600 via-blue-700 to-sky-700 border-blue-800/70 shadow-[0_6px_0_rgba(30,58,138,0.48),0_14px_26px_-10px_rgba(37,99,235,0.34)]',
  'bg-gradient-to-br from-amber-500 via-amber-600 to-orange-600 border-amber-700/70 shadow-[0_6px_0_rgba(146,64,14,0.48),0_14px_26px_-10px_rgba(217,119,6,0.34)]',
  'bg-gradient-to-br from-teal-600 via-cyan-700 to-sky-700 border-teal-800/70 shadow-[0_6px_0_rgba(17,94,89,0.48),0_14px_26px_-10px_rgba(13,148,136,0.34)]',
];

function getWatermarkIcon(subject: string, idx: number) {
  const lower = subject.toLowerCase();
  if (lower.includes('bio') || lower.includes('genet') || lower.includes('histo')) {
    return Dna;
  }
  if (lower.includes('med') || lower.includes('anat') || lower.includes('fisiol') || lower.includes('semestre')) {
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
  onShareKit,
}: TheaHomeDashboardProps) {
  const [searchQuery, setSearchQuery] = useState('');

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
      {/* Top Action Card + Search Bar */}
      <div className="space-y-4">
        <button
          type="button"
          onClick={onOpenCreator}
          className="card-3d-interactive w-full sm:w-auto min-w-[290px] text-left px-5 py-4 rounded-2xl border-2 border-orange-400 bg-gradient-to-r from-amber-50 via-orange-50 to-rose-50 flex items-center justify-between gap-5 shadow-[0_4px_0_rgba(234,88,12,0.28)]"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-orange-500 to-rose-500 text-white flex items-center justify-center shadow-[0_3px_0_#9a3412] shrink-0">
              <BookPlus className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900">Crie um kit de estudo</p>
              <p className="text-[11px] text-slate-600">
                Envie seu PDF, informe a matéria e monte resumo + perguntas
              </p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-orange-600 shrink-0" aria-hidden="true" />
        </button>

        <div className="relative max-w-md">
          <Search
            className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Pesquisar kits ou matérias..."
            aria-label="Pesquisar kits de estudo ou matérias"
            className="well-3d w-full pl-10 pr-4 py-2.5 text-sm text-slate-900 rounded-full focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
        </div>
      </div>

      {/* Empty Library State */}
      {bundles.length === 0 ? (
        <section className="card-3d rounded-2xl p-8 text-center space-y-3 bg-gradient-to-br from-amber-50/70 via-[#fffdf8] to-teal-50/60 border-amber-200/80">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-teal-500 to-emerald-600 text-white flex items-center justify-center mx-auto shadow-[0_4px_0_#065f46]">
            <BookOpen className="w-6 h-6" aria-hidden="true" />
          </div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            Sua biblioteca começa em branco
          </h2>
          <p className="text-sm text-slate-600 max-w-lg mx-auto leading-relaxed">
            Não há perguntas pré-criadas. Clique em “Crie um kit de estudo” acima para enviar seu PDF ou slides, escolher a matéria e montar seu Guia de Estudo e Questionário personalizados.
          </p>
          <button
            type="button"
            onClick={onOpenCreator}
            className="btn-3d-coral inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-xl mt-2"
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
              <section key={group.subject} className="space-y-3">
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
                    const starCount =
                      mastery.masteryPercent >= 80
                        ? 3
                        : mastery.masteryPercent >= 45
                        ? 2
                        : mastery.masteryPercent > 0
                        ? 1
                        : 0;
                    const themeClass =
                      CARD_THEMES[(groupIdx * 2 + cardIdx) % CARD_THEMES.length];
                    const WatermarkIcon = getWatermarkIcon(group.subject, cardIdx);

                    return (
                      <div key={bundle.notebook.id} className="relative group">
                        <button
                          type="button"
                          onClick={() => onSelectKit(bundle.notebook.id)}
                          className={`card-3d-interactive w-full relative overflow-hidden text-left p-4 rounded-2xl border text-white min-h-[146px] flex flex-col justify-between ${themeClass}`}
                        >
                          <WatermarkIcon
                            className="w-20 h-20 text-white/18 absolute -right-2 -bottom-2 pointer-events-none"
                            aria-hidden="true"
                          />

                          <div className="relative z-10 space-y-1 pr-9">
                            <h3 className="text-sm font-bold leading-snug line-clamp-2 text-white">
                              {bundle.notebook.title}
                            </h3>
                            <p className="text-[11px] text-white/90 tabular-nums">
                              {bundle.sources.length} {bundle.sources.length === 1 ? 'material' : 'materiais'} ·{' '}
                              {bundle.quizzes.reduce((sum, q) => sum + q.questions.length, 0)} questões
                            </p>
                          </div>

                          <div className="relative z-10 pt-3 flex items-center justify-between gap-2">
                            <div className="flex-1 h-2 bg-black/25 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-amber-300 rounded-full transition-all duration-500"
                                style={{ width: `${Math.max(8, mastery.masteryPercent)}%` }}
                              />
                            </div>

                            <div
                              className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-black/20"
                              aria-label={`${starCount} de 3 estrelas de domínio`}
                            >
                              {[0, 1, 2].map((starIdx) => (
                                <Star
                                  key={starIdx}
                                  className={`w-3 h-3 ${
                                    starIdx < starCount
                                      ? 'text-amber-300 fill-amber-300'
                                      : 'text-white/50'
                                  }`}
                                  aria-hidden="true"
                                />
                              ))}
                            </div>
                          </div>
                        </button>

                        {onShareKit && (
                          <button
                            type="button"
                            onClick={() => onShareKit(bundle.notebook.id)}
                            aria-label={`Compartilhar ${bundle.notebook.title}`}
                            title="Compartilhar kit"
                            className="absolute top-3 right-3 z-20 p-1.5 rounded-lg bg-black/25 hover:bg-black/45 text-white transition-colors"
                          >
                            <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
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
