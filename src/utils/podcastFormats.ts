import type { PodcastFormat, StudySource } from '../types/study';

export interface PodcastFormatOption {
  id: PodcastFormat;
  label: string;
  subtitle: string;
}

export const PODCAST_FORMAT_OPTIONS: PodcastFormatOption[] = [
  {
    id: 'deep_dive',
    label: 'Conversa aprofundada',
    subtitle: 'Diálogo completo conectando conceitos e exemplos',
  },
  {
    id: 'brief',
    label: 'Resumo curto',
    subtitle: 'Síntese rápida em poucos minutos para revisão ágil',
  },
  {
    id: 'critique',
    label: 'Crítica',
    subtitle: 'Análise de pontos fortes, lacunas e pegadinhas',
  },
  {
    id: 'debate',
    label: 'Debate',
    subtitle: 'Ana e Lucas confrontam hipóteses e perspectivas',
  },
];

export function normalizePodcastFormat(raw: unknown): PodcastFormat {
  if (raw === 'brief' || raw === 'critique' || raw === 'debate') {
    return raw;
  }
  return 'deep_dive';
}

export function getPodcastFormatLabel(format?: PodcastFormat): string {
  const normalized = normalizePodcastFormat(format);
  return PODCAST_FORMAT_OPTIONS.find((opt) => opt.id === normalized)?.label ?? 'Conversa aprofundada';
}

export function getPodcastFormatDirective(format: PodcastFormat): {
  lineRange: string;
  toneInstruction: string;
} {
  switch (format) {
    case 'brief':
      return {
        lineRange: '5 a 6 falas diretas e objetivas',
        toneInstruction:
          'Formato RESUMO CURTO (NotebookLM Brief): vá direto aos pontos centrais sem rodeios, focando no que mais cai em prova.',
      };
    case 'critique':
      return {
        lineRange: '8 a 10 falas analíticas',
        toneInstruction:
          'Formato CRÍTICA (NotebookLM Critique): Ana e Lucas examinam criticamente as premissas do material, apontam armadilhas comuns de prova, limitações e onde o aluno costuma errar.',
      };
    case 'debate':
      return {
        lineRange: '8 a 10 falas dinâmicas de contraponto',
        toneInstruction:
          'Formato DEBATE (NotebookLM Debate): Ana e Lucas assumem perspectivas contrastantes baseadas nos argumentos das fontes, questionando um ao outro de forma respeitosa para aprofundar a compreensão.',
      };
    case 'deep_dive':
    default:
      return {
        lineRange: '8 a 10 falas conversacionais',
        toneInstruction:
          'Formato CONVERSA APROFUNDADA (NotebookLM Deep Dive): Ana e Lucas exploram o tema com analogias, conexões entre seções diferentes dos materiais e exemplos concretos.',
      };
  }
}

export function assessPodcastFeasibility(sources: StudySource[]): {
  canGenerate: boolean;
  reason?: string;
} {
  const totalWords = sources.reduce((sum, s) => {
    const trimmed = s.content.trim();
    return sum + (trimmed ? trimmed.split(/\s+/).length : 0);
  }, 0);

  if (sources.length === 0 || totalWords < 20) {
    return {
      canGenerate: false,
      reason:
        'Não há informações suficientes nos materiais para produzir um episódio fundamentado. Adicione um PDF, slide, imagem ou áudio com conteúdo primeiro.',
    };
  }
  return { canGenerate: true };
}
