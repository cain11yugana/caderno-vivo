import React from 'react';
import { Clock } from 'lucide-react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import type { NotebookBundle } from '../utils/seedData';
import { computeStudyTimeBySubject } from '../utils/studyAnalytics';

interface StudyTimeDonutCardProps {
  bundles: NotebookBundle[];
  onGoToCalendarTab?: () => void;
}

export function StudyTimeDonutCard({
  bundles,
  onGoToCalendarTab,
}: StudyTimeDonutCardProps) {
  const distribution = computeStudyTimeBySubject(bundles);

  return (
    <section
      aria-label="Distribuição de tempo de estudo por matéria"
      className="card-3d rounded-2xl p-5 bg-gradient-to-br from-[#fffdf8] via-teal-50/45 to-amber-50/45 space-y-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
            <Clock className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
            Tempo de Estudo por Matéria (%)
          </h2>
          <p className="text-[11px] text-slate-600 mt-0.5">
            Calculado pelas sessões de revisão cadastradas na Agenda
          </p>
        </div>
        {distribution.totalMinutes > 0 && (
          <span className="font-mono text-xs font-bold text-teal-800 tabular-nums shrink-0">
            {distribution.totalMinutes} min · {distribution.totalSessions}{' '}
            {distribution.totalSessions === 1 ? 'sessão' : 'sessões'}
          </span>
        )}
      </div>

      {distribution.slices.length > 0 ? (
        <div className="space-y-4">
          <div className="relative h-52 w-full" data-testid="study-time-donut">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={distribution.slices}
                  dataKey="percentage"
                  nameKey="subject"
                  cx="50%"
                  cy="50%"
                  innerRadius={54}
                  outerRadius={80}
                  paddingAngle={3}
                  stroke="#ffffff"
                  strokeWidth={2}
                >
                  {distribution.slices.map((slice) => (
                    <Cell key={slice.subject} fill={slice.color} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value: unknown, _name: unknown, props: { payload?: { minutes?: number; subject?: string } }) => {
                    const mins = props?.payload?.minutes ?? 0;
                    return [`${value}% (${mins} min)`, props?.payload?.subject ?? 'Matéria'];
                  }}
                  contentStyle={{
                    borderRadius: '12px',
                    borderColor: '#cbd5e1',
                    fontSize: '12px',
                  }}
                />
              </PieChart>
            </ResponsiveContainer>

            {/* Center readout inside donut hole */}
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Total
              </span>
              <span className="font-mono text-base font-bold text-slate-900 tabular-nums">
                {distribution.totalMinutes}m
              </span>
            </div>
          </div>

          <ul className="space-y-2">
            {distribution.slices.map((slice) => (
              <li
                key={slice.subject}
                className="well-3d rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-3 h-3 rounded-sm shrink-0"
                    style={{ backgroundColor: slice.color }}
                    aria-hidden="true"
                  />
                  <span className="font-semibold text-slate-800 truncate">{slice.subject}</span>
                </div>
                <div className="font-mono font-bold text-slate-900 tabular-nums shrink-0">
                  {slice.percentage}%{' '}
                  <span className="font-sans font-normal text-slate-500">
                    ({slice.minutes} min)
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="well-3d rounded-xl p-4 text-center space-y-2.5">
          <p className="text-xs text-slate-600 leading-relaxed">
            Nenhuma sessão de revisão cadastrada ainda. Registre revisões na aba Agenda para acompanhar o percentual de tempo dedicado a cada matéria.
          </p>
          {onGoToCalendarTab && (
            <button
              type="button"
              onClick={onGoToCalendarTab}
              className="btn-3d-secondary inline-flex items-center justify-center px-3.5 py-1.5 text-xs font-semibold rounded-xl"
            >
              Cadastrar Sessão na Agenda
            </button>
          )}
        </div>
      )}
    </section>
  );
}
