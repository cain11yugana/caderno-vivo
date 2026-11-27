import React, { useEffect, useState } from 'react';
import {
  Bell,
  BellOff,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  Flame,
  Layers,
  RotateCcw,
  X,
  Zap,
} from 'lucide-react';
import type { QuickFireCardItem, QuickFireDailyState } from '../utils/quickFire';
import { calculateNextSm2Review, type Sm2Rating } from '../utils/spacedRepetition';

interface QuickFireFlashcardPopupProps {
  dueItems: QuickFireCardItem[];
  totalFlashcardsCount: number;
  completedToday: boolean;
  streakDays: number;
  lastRatedSummary?: QuickFireDailyState['lastRatedSummary'];
  browserAlertsEnabled: boolean;
  onToggleBrowserAlerts: () => void;
  onAnswerCard: (item: QuickFireCardItem, rating: Sm2Rating) => Promise<void> | void;
  onSnoozeToday: () => void;
  onDismiss: () => void;
  onGoToFlashcards?: (notebookId: string) => void;
}

const SM2_BUTTONS: Array<{
  rating: Sm2Rating;
  label: string;
  className: string;
}> = [
  {
    rating: 0,
    label: 'Errei',
    className:
      'bg-rose-50 text-rose-900 border-rose-300 hover:bg-rose-100 shadow-[0_2px_0_rgba(244,63,94,0.28)]',
  },
  {
    rating: 1,
    label: 'Difícil',
    className:
      'bg-amber-50 text-amber-950 border-amber-300 hover:bg-amber-100 shadow-[0_2px_0_rgba(245,158,11,0.3)]',
  },
  {
    rating: 2,
    label: 'Bom',
    className:
      'bg-sky-50 text-sky-950 border-sky-300 hover:bg-sky-100 shadow-[0_2px_0_rgba(14,165,233,0.3)]',
  },
  {
    rating: 3,
    label: 'Fácil',
    className:
      'bg-emerald-50 text-emerald-950 border-emerald-300 hover:bg-emerald-100 shadow-[0_2px_0_rgba(16,185,129,0.32)]',
  },
];

export function QuickFireFlashcardPopup({
  dueItems,
  totalFlashcardsCount,
  completedToday,
  streakDays,
  lastRatedSummary,
  browserAlertsEnabled,
  onToggleBrowserAlerts,
  onAnswerCard,
  onSnoozeToday,
  onDismiss,
  onGoToFlashcards,
}: QuickFireFlashcardPopupProps) {
  const [isMinimized, setIsMinimized] = useState(false);
  const [isRevealed, setIsRevealed] = useState(false);
  const [isPracticeExtra, setIsPracticeExtra] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const activeItem = dueItems[0] ?? null;

  useEffect(() => {
    setIsRevealed(false);
  }, [activeItem?.card.id]);

  const handleCloseClick = () => {
    if (!completedToday) {
      onSnoozeToday();
    } else {
      onDismiss();
    }
  };

  const handleRate = async (rating: Sm2Rating) => {
    if (!activeItem || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await onAnswerCard(activeItem, rating);
      setIsRevealed(false);
      setIsPracticeExtra(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  const showDoneView = completedToday && !isPracticeExtra;

  return (
    <aside
      role="region"
      aria-label="Quick-Fire diário de flashcards"
      data-testid="quickfire-popup"
      className="animate-pop-in fixed bottom-4 left-4 lg:left-[256px] z-40 w-[calc(100vw-2rem)] sm:w-[392px] bg-[#fffdf9] border border-stone-300 rounded-2xl shadow-[0_22px_46px_-12px_rgba(22,35,54,0.32),0_4px_0_rgba(214,211,209,0.7)] overflow-hidden"
    >
      {/* Oxford Navy Header Bar */}
      <div className="px-3.5 py-2.5 bg-[#162336] border-b border-[#0f1927] text-white flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-6 h-6 rounded-lg bg-gradient-to-br from-orange-500 to-amber-500 text-white flex items-center justify-center shrink-0">
            <Zap className="w-3.5 h-3.5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-bold leading-tight truncate">Quick-Fire Diário</p>
            <p className="text-[11px] text-amber-300 font-medium tabular-nums truncate">
              {streakDays > 0
                ? `Sequência: ${streakDays} ${streakDays === 1 ? 'dia' : 'dias'}`
                : '1 cartão rápido por dia'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onToggleBrowserAlerts}
            title={
              browserAlertsEnabled
                ? 'Lembretes diários do navegador ativados'
                : 'Ativar notificação diária do navegador'
            }
            aria-label={
              browserAlertsEnabled
                ? 'Desativar notificação diária do navegador'
                : 'Ativar notificação diária do navegador'
            }
            className={`p-1.5 rounded-lg transition-colors ${
              browserAlertsEnabled
                ? 'text-amber-300 bg-white/12 hover:bg-white/18'
                : 'text-slate-300 hover:text-white hover:bg-white/10'
            }`}
          >
            {browserAlertsEnabled ? (
              <Bell className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <BellOff className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setIsMinimized((v) => !v)}
            aria-label={isMinimized ? 'Expandir Quick-Fire' : 'Minimizar Quick-Fire'}
            className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg"
          >
            {isMinimized ? (
              <ChevronUp className="w-4 h-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={handleCloseClick}
            aria-label={completedToday ? 'Fechar Quick-Fire' : 'Adiar Quick-Fire para depois'}
            className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {isMinimized ? (
        <div className="px-4 py-3 flex items-center justify-between gap-3 bg-[#fffdf9]">
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-900 truncate">
              {completedToday
                ? 'Meta de hoje concluída'
                : activeItem
                ? activeItem.card.front
                : 'Nenhum cartão pendente'}
            </p>
            <p className="text-[11px] text-slate-600 tabular-nums mt-0.5">
              {dueItems.length > 0
                ? `${dueItems.length} pendente${dueItems.length === 1 ? '' : 's'} para revisar`
                : 'Revisões em dia'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsMinimized(false)}
            className="btn-3d-coral px-3 py-1.5 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
          >
            Responder
          </button>
        </div>
      ) : showDoneView ? (
        <div className="p-4 space-y-3.5 bg-gradient-to-b from-emerald-50/55 to-[#fffdf9]">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-[0_2px_0_#065f46]">
              <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="space-y-1 min-w-0">
              <p className="text-sm font-bold text-emerald-950">
                Meta diária concluída! (+15 XP)
              </p>
              <p className="text-xs text-slate-700 leading-relaxed">
                {lastRatedSummary
                  ? `Próxima revisão de "${lastRatedSummary.subject}" agendada para daqui a ${lastRatedSummary.intervalDays} ${
                      lastRatedSummary.intervalDays === 1 ? 'dia' : 'dias'
                    }.`
                  : 'Sua repetição espaçada de hoje está garantida.'}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-600 pt-1 border-t border-stone-200/80 tabular-nums">
            <span className="inline-flex items-center gap-1.5 font-semibold text-orange-700">
              <Flame className="w-3.5 h-3.5" aria-hidden="true" />
              {streakDays} {streakDays === 1 ? 'dia seguido' : 'dias seguidos'}
            </span>
            <span>
              {dueItems.length > 0
                ? `${dueItems.length} ${dueItems.length === 1 ? 'cartão restante' : 'cartões restantes'}`
                : 'Tudo em dia'}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            {dueItems.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setIsPracticeExtra(true);
                  setIsRevealed(false);
                }}
                className="btn-3d-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                Responder mais 1
              </button>
            )}
            <button
              type="button"
              onClick={onDismiss}
              className="btn-3d-emerald px-4 py-2 text-xs font-semibold rounded-xl whitespace-nowrap"
            >
              Concluir
            </button>
          </div>
        </div>
      ) : activeItem ? (
        <div className="p-4 space-y-3.5">
          {/* Quiet Unboxed Metadata Line */}
          <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
            <span className="truncate font-semibold text-teal-800">
              {activeItem.subject} · {activeItem.notebookTitle}
            </span>
            <span className="font-mono text-[11px] tabular-nums shrink-0 text-orange-700 font-semibold">
              {dueItems.length} pendente{dueItems.length === 1 ? '' : 's'}
            </span>
          </div>

          {/* Flashcard Front & Optional Answer */}
          <div className="rounded-xl border border-stone-200 bg-[#faf6ee] p-3.5 space-y-3">
            <p className="text-sm font-bold text-slate-900 leading-snug">
              {activeItem.card.front}
            </p>

            {isRevealed && (
              <div className="pt-2.5 border-t border-stone-200/90 space-y-1">
                <p className="text-[11px] font-bold text-emerald-800">Resposta</p>
                <p className="text-xs text-slate-800 leading-relaxed whitespace-pre-wrap">
                  {activeItem.card.back}
                </p>
              </div>
            )}
          </div>

          {!isRevealed ? (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleCloseClick}
                className="btn-3d-secondary px-3 py-2 text-xs font-semibold rounded-xl whitespace-nowrap"
              >
                {completedToday ? 'Fechar' : 'Lembrar depois'}
              </button>
              <button
                type="button"
                onClick={() => setIsRevealed(true)}
                className="btn-3d-coral flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl whitespace-nowrap"
              >
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                Mostrar resposta
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-[11px] font-semibold text-slate-600">
                Como você foi? Escolha para agendar o próximo intervalo SM-2:
              </p>
              <div className="grid grid-cols-4 gap-1.5">
                {SM2_BUTTONS.map((btn) => {
                  const preview = calculateNextSm2Review(activeItem.card, btn.rating);
                  return (
                    <button
                      key={btn.rating}
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => void handleRate(btn.rating)}
                      className={`px-2 py-2 border rounded-xl text-center transition-all disabled:opacity-50 ${btn.className}`}
                    >
                      <span className="block text-[11px] font-bold">{btn.label}</span>
                      <span className="block text-[10px] font-mono tabular-nums opacity-85">
                        +{preview.intervalDays}d
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {onGoToFlashcards && (
            <div className="pt-1 border-t border-stone-200/70 flex items-center justify-between text-[11px] text-slate-500">
              <span>Ciclo atual: {activeItem.card.intervalDays}d</span>
              <button
                type="button"
                onClick={() => {
                  onGoToFlashcards(activeItem.notebookId);
                  onDismiss();
                }}
                className="font-semibold text-blue-700 hover:underline inline-flex items-center gap-1"
              >
                <Layers className="w-3 h-3" aria-hidden="true" />
                Abrir baralho completo
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="p-4 space-y-3 text-center">
          <p className="text-sm font-bold text-slate-900">
            {totalFlashcardsCount > 0
              ? 'Todos os flashcards estão em dia!'
              : 'Nenhum flashcard criado ainda'}
          </p>
          <p className="text-xs text-slate-600 leading-relaxed">
            {totalFlashcardsCount > 0
              ? 'Você já revisou os cartões agendados para hoje. Amanhã um novo cartão pendente aparecerá aqui.'
              : 'Crie um kit de estudos ou adicione cartões na aba Flashcards para ativar o Quick-Fire diário.'}
          </p>
          <button
            type="button"
            onClick={onDismiss}
            className="btn-3d-secondary px-4 py-2 text-xs font-semibold rounded-xl"
          >
            Fechar
          </button>
        </div>
      )}
    </aside>
  );
}
