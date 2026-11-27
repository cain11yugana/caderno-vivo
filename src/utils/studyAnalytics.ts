import type { StudyNotebook, StudySource } from '../types/study';
import type { NotebookBundle } from './seedData';

export interface SubjectStudyTimeSlice {
  subject: string;
  minutes: number;
  percentage: number;
  sessionCount: number;
  color: string;
}

export interface StudyTimeDistribution {
  totalMinutes: number;
  totalSessions: number;
  slices: SubjectStudyTimeSlice[];
}

const DONUT_PALETTE = [
  '#0d9488', // teal-600
  '#ea580c', // orange-600
  '#2563eb', // cobalt-600
  '#d97706', // amber-600
  '#e11d48', // rose-600
  '#059669', // emerald-600
  '#0284c7', // sky-600
  '#b45309', // amber-700
];

export function computeReviewDurationMinutes(startIso: string, endIso: string): number {
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    return 30;
  }
  const diffMin = Math.round((endMs - startMs) / 60000);
  return Math.max(5, Math.min(480, diffMin));
}

export function computeStudyTimeBySubject(bundles: NotebookBundle[]): StudyTimeDistribution {
  const bySubject = new Map<
    string,
    { subject: string; minutes: number; sessionCount: number }
  >();

  for (const bundle of bundles) {
    if (!bundle.reviews || bundle.reviews.length === 0) continue;
    const rawSubject = bundle.notebook.subject.trim() || 'Estudos Gerais';
    const key = rawSubject.toLowerCase();

    const entry = bySubject.get(key) ?? {
      subject: rawSubject,
      minutes: 0,
      sessionCount: 0,
    };

    for (const rev of bundle.reviews) {
      entry.minutes += computeReviewDurationMinutes(rev.startIso, rev.endIso);
      entry.sessionCount += 1;
    }

    bySubject.set(key, entry);
  }

  const entries = Array.from(bySubject.values()).sort((a, b) => b.minutes - a.minutes);
  const totalMinutes = entries.reduce((sum, item) => sum + item.minutes, 0);
  const totalSessions = entries.reduce((sum, item) => sum + item.sessionCount, 0);

  if (totalMinutes <= 0 || entries.length === 0) {
    return { totalMinutes: 0, totalSessions: 0, slices: [] };
  }

  const slices: SubjectStudyTimeSlice[] = entries.map((item, idx) => ({
    subject: item.subject,
    minutes: item.minutes,
    percentage: Number(((item.minutes / totalMinutes) * 100).toFixed(1)),
    sessionCount: item.sessionCount,
    color: DONUT_PALETTE[idx % DONUT_PALETTE.length],
  }));

  return {
    totalMinutes,
    totalSessions,
    slices,
  };
}

function stripInlineMarkdown(line: string): string {
  return line
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

const KNOWN_HEADING_TITLES = [
  'Visão Geral da Matéria',
  'Visão Geral',
  'Conceitos Essenciais do PDF',
  'Conceitos Fundamentais',
  'Conexões & Pontos de Prova',
  'Síntese Rápida',
  'Síntese Cornell',
  'Tópicos de Maior Incidência',
  'Pegadinhas Comuns & Distinções Críticas',
  'Checklist de Domínio para Prova',
  'Ponto de Partida',
  'Exemplos Práticos Comentados',
];

export function normalizeMarkdownBlock(markdown: string): string {
  const escapedTitles = [...KNOWN_HEADING_TITLES]
    .sort((a, b) => b.length - a.length)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');

  const headingSplitRx = new RegExp(
    `^(#{2,3}\\s+(?:${escapedTitles}))\\s+([^\\n#].+)$`,
    'gm'
  );

  return markdown
    .replace(/\r\n/g, '\n')
    .replace(/\s+(#{2,3}\s+)/g, '\n\n$1')
    .replace(/\s+(\d+\.\s+\*\*)/g, '\n$1')
    .replace(/\s+([-*]\s+\*\*)/g, '\n$1')
    .replace(headingSplitRx, '$1\n$2')
    .trim();
}

export function formatStudySummaryTxt(
  notebook: StudyNotebook,
  sources: StudySource[]
): string {
  const lines: string[] = [];
  const separator = '============================================================';
  const subSeparator = '------------------------------------------------------------';

  lines.push(separator);
  lines.push(notebook.title.toUpperCase());
  lines.push(`Materia: ${notebook.subject}`);
  if (sources.length > 0) {
    lines.push(`Fontes conectadas: ${sources.map((s) => s.title).join(', ')}`);
  }
  lines.push(separator);
  lines.push('');

  lines.push('RESUMO ESTRUTURADO');
  lines.push(subSeparator);

  const summaryRaw = normalizeMarkdownBlock(notebook.summaryMarkdown);
  if (summaryRaw) {
    for (const rawLine of summaryRaw.split('\n')) {
      const trimmed = rawLine.trim();
      if (!trimmed) {
        lines.push('');
        continue;
      }
      if (trimmed.startsWith('## ')) {
        lines.push('');
        lines.push(stripInlineMarkdown(trimmed.slice(3)).toUpperCase());
      } else if (trimmed.startsWith('### ')) {
        lines.push('');
        lines.push(`> ${stripInlineMarkdown(trimmed.slice(4))}`);
      } else if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
        lines.push(`  • ${stripInlineMarkdown(trimmed.slice(2))}`);
      } else {
        lines.push(stripInlineMarkdown(trimmed));
      }
    }
  } else {
    lines.push('Nenhum resumo estruturado foi gerado ainda.');
  }

  lines.push('');
  lines.push('');
  lines.push('EXPLICACAO INTUITIVA (METODO FEYNMAN)');
  lines.push(subSeparator);
  lines.push(
    notebook.feynmanSummary.trim() ||
      'Nenhuma explicacao Feynman registrada neste caderno.'
  );

  lines.push('');
  lines.push('');
  lines.push('PONTOS-CHAVE DE RETENCAO');
  lines.push(subSeparator);
  if (notebook.keyTakeaways.length > 0) {
    notebook.keyTakeaways.forEach((point, idx) => {
      lines.push(`[${idx + 1}] ${stripInlineMarkdown(point)}`);
    });
  } else {
    lines.push('Nenhum ponto-chave listado.');
  }

  lines.push('');
  return lines.join('\n');
}

export function buildSummaryTxtFilename(title: string): string {
  const slug = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `resumo-${slug || 'caderno-vivo'}.txt`;
}
