import React, { useId } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Award, Flame, Layers, Repeat, Trophy, X } from 'lucide-react';
import {
  isSubjectCelebrating,
  type LevelTierTheme,
  type SubjectLevelStat,
  type SubjectLevelUpEvent,
} from '../utils/levelProgression';

export type LevelUpEvent = SubjectLevelUpEvent;

interface SubjectLevelCardProps {
  activeSubject: string;
  subjectLevels: SubjectLevelStat[];
  recentLevelUp?: LevelUpEvent | null;
  onDismissLevelUp?: () => void;
  onSelectSubjectNotebook?: (notebookId: string) => void;
  compact?: boolean;
}

export function CircularProgressRing({
  progressPercent,
  level,
  theme,
  size = 100,
  strokeWidth = 9,
  highlightGlow = false,
}: {
  progressPercent: number;
  level: number;
  theme: LevelTierTheme;
  size?: number;
  strokeWidth?: number;
  highlightGlow?: boolean;
}) {
  const uid = useId().replace(/:/g, '');
  const prefersReducedMotion = useReducedMotion();
  const gradId = `ring-grad-${uid}`;
  const shadowId = `ring-shadow-${uid}`;
  const radius = (size - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, progressPercent));
  const strokeDashoffset = circumference - (clamped / 100) * circumference;

  const innerMedallionSize = Math.round(size - strokeWidth * 3.05);

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      {/* Soft radial ambient glow around newly reached level ring */}
      <AnimatePresence>
        {highlightGlow && (
          <motion.div
            key={`aura-${level}`}
            aria-hidden="true"
            initial={{ opacity: 0, scale: 0.85 }}
            animate={
              prefersReducedMotion
                ? { opacity: 0.55, scale: 1.06 }
                : {
                    opacity: [0.38, 0.72, 0.38],
                    scale: [0.98, 1.12, 0.98],
                  }
            }
            exit={{ opacity: 0, scale: 0.9 }}
            transition={
              prefersReducedMotion
                ? { duration: 0.2 }
                : {
                    duration: 2.8,
                    repeat: Infinity,
                    ease: 'easeInOut',
                  }
            }
            className="pointer-events-none absolute -inset-2.5 rounded-full blur-md"
            style={{
              background: `radial-gradient(circle, ${theme.gradientStart}66 0%, ${theme.gradientEnd}2b 58%, transparent 78%)`,
            }}
          />
        )}
      </AnimatePresence>

      <div
        className="relative inline-flex items-center justify-center rounded-full bg-gradient-to-b from-slate-100 to-slate-200/80 transition-shadow duration-500"
        style={{
          width: size,
          height: size,
          boxShadow: highlightGlow
            ? `inset 0 2px 6px rgba(15,23,42,0.14), 0 0 22px 3px ${theme.ringShadowHex}44`
            : 'inset 0 2px 6px rgba(15,23,42,0.14), 0 1px 0 rgba(255,255,255,0.95)',
        }}
      >
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90"
          role="img"
          aria-label={`Nível ${level}, ${clamped}% para o próximo nível`}
        >
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={theme.gradientStart} />
              <stop offset="100%" stopColor={theme.gradientEnd} />
            </linearGradient>
            <filter id={shadowId} x="-25%" y="-25%" width="150%" height="150%">
              <feDropShadow
                dx="0"
                dy="2"
                stdDeviation={highlightGlow ? '3.5' : '2'}
                floodColor={theme.ringShadowHex}
                floodOpacity={highlightGlow ? '0.62' : '0.4'}
              />
            </filter>
          </defs>

          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="rgba(148, 163, 184, 0.24)"
            strokeWidth={strokeWidth}
          />
          <motion.circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            initial={
              highlightGlow && !prefersReducedMotion
                ? { strokeDashoffset: circumference }
                : false
            }
            animate={{ strokeDashoffset }}
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { duration: 0.75, ease: [0.16, 1, 0.3, 1] }
            }
            filter={`url(#${shadowId})`}
          />
        </svg>

        {/* Raised 3D porcelain center dial */}
        <motion.div
          key={`dial-${level}-${highlightGlow ? 'glow' : 'steady'}`}
          initial={
            highlightGlow && !prefersReducedMotion
              ? { scale: 0.78, opacity: 0.65 }
              : false
          }
          animate={{ scale: 1, opacity: 1 }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { type: 'spring', stiffness: 320, damping: 20 }
          }
          className="absolute rounded-full bg-gradient-to-b from-white to-slate-50 border flex flex-col items-center justify-center text-center leading-none"
          style={{
            width: innerMedallionSize,
            height: innerMedallionSize,
            borderColor: highlightGlow ? `${theme.accentHex}70` : 'rgba(226, 232, 240, 0.9)',
            boxShadow: highlightGlow
              ? `0 4px 16px ${theme.ringShadowHex}38, inset 0 1px 0 #ffffff`
              : '0 4px 12px rgba(15,23,42,0.13), inset 0 1px 0 #ffffff',
          }}
        >
          {size >= 84 ? (
            <>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Nível
              </span>
              <span
                className="font-display text-2xl font-bold tabular-nums mt-0.5"
                style={{
                  color: theme.accentHex,
                  textShadow: highlightGlow ? `0 0 14px ${theme.ringShadowHex}44` : undefined,
                }}
              >
                {level}
              </span>
            </>
          ) : (
            <span
              className="font-mono text-xs font-bold tabular-nums"
              style={{ color: theme.accentHex }}
            >
              N{level}
            </span>
          )}
        </motion.div>
      </div>
    </div>
  );
}

export function SubjectLevelCard({
  activeSubject,
  subjectLevels,
  recentLevelUp,
  onDismissLevelUp,
  onSelectSubjectNotebook,
  compact = false,
}: SubjectLevelCardProps) {
  const prefersReducedMotion = useReducedMotion();
  const activeStat =
    subjectLevels.find(
      (s) => s.subject.toLowerCase() === activeSubject.trim().toLowerCase()
    ) ?? subjectLevels[0];

  if (!activeStat) return null;

  const { progress, breakdown } = activeStat;
  const isCelebratingActive = isSubjectCelebrating(recentLevelUp, activeStat.subject);
  const celebratingStat = recentLevelUp
    ? subjectLevels.find((s) => isSubjectCelebrating(recentLevelUp, s.subject))
    : undefined;
  const glowColorHex =
    celebratingStat?.progress.theme.ringShadowHex ?? progress.theme.ringShadowHex;

  return (
    <motion.section
      aria-label="Level Up e progresso circular por matéria"
      data-levelup-active={recentLevelUp ? 'true' : 'false'}
      animate={
        recentLevelUp
          ? {
              boxShadow: prefersReducedMotion
                ? `0 0 0 1px ${glowColorHex}44, 0 12px 32px -8px ${glowColorHex}38`
                : [
                    `0 0 0 1px ${glowColorHex}38, 0 12px 28px -8px ${glowColorHex}2e`,
                    `0 0 0 1.5px ${glowColorHex}66, 0 16px 36px -6px ${glowColorHex}48`,
                    `0 0 0 1px ${glowColorHex}38, 0 12px 28px -8px ${glowColorHex}2e`,
                  ],
            }
          : {
              boxShadow:
                'inset 0 1px 0 rgba(255, 255, 255, 0.96), 0 3px 0 rgba(208, 196, 176, 0.65), 0 14px 30px -14px rgba(28, 25, 23, 0.11)',
            }
      }
      transition={
        recentLevelUp && !prefersReducedMotion
          ? { duration: 2.8, repeat: Infinity, ease: 'easeInOut' }
          : { duration: 0.3 }
      }
      className="card-3d rounded-2xl overflow-hidden"
    >
      {/* Celebratory Level Up Banner with Framer Motion */}
      <AnimatePresence mode="wait">
        {recentLevelUp && (
          <motion.div
            key={`banner-${recentLevelUp.subject}-${recentLevelUp.toLevel}`}
            role="status"
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: -12, scale: 0.97 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: -8, scale: 0.97 }
            }
            transition={{ type: 'spring', stiffness: 300, damping: 24 }}
            className="relative overflow-hidden bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 text-white px-4 py-3 flex items-center justify-between gap-3"
          >
            {/* Soft horizontal light sheen sweep */}
            {!prefersReducedMotion && (
              <motion.div
                aria-hidden="true"
                initial={{ x: '-110%' }}
                animate={{ x: '220%' }}
                transition={{ duration: 1.4, ease: [0.16, 1, 0.3, 1], delay: 0.12 }}
                className="pointer-events-none absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/30 to-transparent skew-x-[-18deg]"
              />
            )}

            <div className="relative flex items-center gap-2.5 min-w-0">
              <motion.div
                initial={prefersReducedMotion ? false : { scale: 0.7, rotate: -12 }}
                animate={{ scale: 1, rotate: 0 }}
                transition={{ type: 'spring', stiffness: 360, damping: 18, delay: 0.08 }}
                className="shrink-0"
              >
                <Trophy className="w-5 h-5" aria-hidden="true" />
              </motion.div>
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wide">
                  Level Up em {recentLevelUp.subject}!
                </p>
                <p className="text-xs text-white/95 tabular-nums">
                  Você subiu do Nível {recentLevelUp.fromLevel} para o Nível{' '}
                  {recentLevelUp.toLevel} ({recentLevelUp.totalXp} XP)
                </p>
              </div>
            </div>
            {onDismissLevelUp && (
              <button
                type="button"
                onClick={onDismissLevelUp}
                aria-label="Fechar aviso de Level Up"
                className="relative p-1 rounded-lg hover:bg-white/20 transition-colors shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Active Subject Hero Dial */}
      <div className={`relative p-5 bg-gradient-to-br ${progress.theme.surfaceTintClass} space-y-4`}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
              <Award className="w-3.5 h-3.5" style={{ color: progress.theme.accentHex }} aria-hidden="true" />
              {isCelebratingActive
                ? `Novo nível alcançado · Nível ${progress.level}`
                : 'Level Up · Matéria Ativa'}
            </p>
            <h2 className="font-display text-lg font-bold text-slate-900 mt-0.5">
              {activeStat.subject}
            </h2>
          </div>
          <div className="text-right shrink-0">
            <p
              className="font-mono text-sm font-bold tabular-nums"
              style={{ color: progress.theme.accentHex }}
            >
              {progress.totalXp} XP
            </p>
            <p className="text-[11px] font-medium text-slate-500">
              {progress.rankLabel}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <CircularProgressRing
            progressPercent={progress.progressPercent}
            level={progress.level}
            theme={progress.theme}
            size={104}
            strokeWidth={9.5}
            highlightGlow={isCelebratingActive}
          />
          <div className="min-w-0 space-y-1.5 flex-1">
            <p className="text-sm font-semibold text-slate-900">
              {progress.comprehensionLabel}
            </p>
            <p className="text-xs font-mono font-medium text-slate-700 tabular-nums">
              {progress.xpIntoLevel} / {progress.xpForNextLevel} XP ({progress.progressPercent}%)
            </p>
            <p className="text-[11px] text-slate-600 leading-snug">
              {progress.nextMilestoneLabel}
            </p>
          </div>
        </div>

        {/* XP Breakdown: Quiz Performance + Review Frequency */}
        <div className="space-y-2 pt-1">
          <div className="well-3d rounded-xl px-3 py-2 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-violet-700 flex items-center gap-1.5">
              <Flame className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Questionários
            </span>
            <span className="text-xs font-mono font-bold text-slate-900 tabular-nums">
              +{breakdown.quizXp} XP{' '}
              <span className="font-sans font-normal text-slate-500">
                {breakdown.quizAccuracyPercent !== null
                  ? `(${breakdown.quizAccuracyPercent}% média)`
                  : '· aguardando teste'}
              </span>
            </span>
          </div>

          <div className="well-3d rounded-xl px-3 py-2 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
              <Repeat className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Revisões
            </span>
            <span className="text-xs font-mono font-bold text-slate-900 tabular-nums">
              +{breakdown.reviewFrequencyXp} XP{' '}
              <span className="font-sans font-normal text-slate-500">
                · {breakdown.completedReviewsCount} ag · {breakdown.reviewedFlashcardsCount} cartões
              </span>
            </span>
          </div>

          <div className="well-3d rounded-xl px-3 py-2 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-sky-700 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Materiais & Mapas
            </span>
            <span className="text-xs font-mono font-bold text-slate-900 tabular-nums">
              +{breakdown.studyMaterialXp} XP
            </span>
          </div>
        </div>
      </div>

      {/* All Subjects Circular Progress Grid */}
      {!compact && subjectLevels.length > 0 && (
        <div className="p-5 pt-4 bg-white border-t border-slate-200/75 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-700">
              Evolução Circular por Matéria ({subjectLevels.length})
            </h3>
            <span className="text-[10px] text-slate-500">
              Clique para alternar
            </span>
          </div>

          <div className="space-y-2">
            {subjectLevels.map((item) => {
              const isCurrent =
                item.subject.toLowerCase() === activeStat.subject.toLowerCase();
              const isCelebratingRow = isSubjectCelebrating(recentLevelUp, item.subject);
              return (
                <motion.button
                  key={item.subject}
                  type="button"
                  onClick={() => onSelectSubjectNotebook?.(item.primaryNotebookId)}
                  animate={
                    isCelebratingRow
                      ? {
                          boxShadow: prefersReducedMotion
                            ? `0 0 0 1px ${item.progress.theme.accentHex}55, 0 6px 18px -4px ${item.progress.theme.ringShadowHex}38`
                            : [
                                `0 0 0 1px ${item.progress.theme.accentHex}45, 0 4px 14px -4px ${item.progress.theme.ringShadowHex}26`,
                                `0 0 0 1.5px ${item.progress.theme.accentHex}85, 0 8px 22px -4px ${item.progress.theme.ringShadowHex}44`,
                                `0 0 0 1px ${item.progress.theme.accentHex}45, 0 4px 14px -4px ${item.progress.theme.ringShadowHex}26`,
                              ],
                        }
                      : { boxShadow: '0 0 0 0 rgba(0,0,0,0)' }
                  }
                  transition={
                    isCelebratingRow && !prefersReducedMotion
                      ? { duration: 2.6, repeat: Infinity, ease: 'easeInOut' }
                      : { duration: 0.25 }
                  }
                  className={`w-full text-left p-2.5 rounded-xl border transition-colors flex items-center justify-between gap-3 ${
                    isCurrent || isCelebratingRow
                      ? `bg-gradient-to-r ${item.progress.theme.surfaceTintClass} ${item.progress.theme.borderTintClass}`
                      : 'bg-slate-50/70 border-slate-200/80 hover:bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <CircularProgressRing
                      progressPercent={item.progress.progressPercent}
                      level={item.progress.level}
                      theme={item.progress.theme}
                      size={50}
                      strokeWidth={5}
                      highlightGlow={isCelebratingRow}
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">
                        {item.subject}
                      </p>
                      <p className="text-[11px] text-slate-600 truncate">
                        {isCelebratingRow && (
                          <span
                            className="font-semibold"
                            style={{ color: item.progress.theme.accentHex }}
                          >
                            Novo nível ·{' '}
                          </span>
                        )}
                        {item.progress.rankLabel} · {item.notebookCount}{' '}
                        {item.notebookCount === 1 ? 'caderno' : 'cadernos'}
                      </p>
                      <p className="text-[10px] text-slate-500 tabular-nums truncate">
                        Quiz +{item.breakdown.quizXp} XP · Revisões +{item.breakdown.reviewFrequencyXp} XP
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className="text-xs font-mono font-bold tabular-nums"
                      style={{ color: item.progress.theme.accentHex }}
                    >
                      {item.progress.totalXp} XP
                    </p>
                    <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                      {item.progress.progressPercent}%
                    </p>
                  </div>
                </motion.button>
              );
            })}
          </div>

          <p className="text-[10px] text-slate-500 pt-1 leading-relaxed">
            Escala de evolução: Azul-Céu (N1) → Índigo (N2) → Esmeralda (N3–4) → Violeta (N5–7) → Ouro (N8+).
          </p>
        </div>
      )}
    </motion.section>
  );
}
