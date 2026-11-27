import type { QuizDifficulty, SourceType } from '../types/study';

export type TheaSummaryStyle = 'guia_completo' | 'focado_prova' | 'didatico_passos';

export interface TheaFileDraft {
  id: string;
  fileName: string;
  sourceType: SourceType;
  content: string;
  wordCount: number;
  previewDataUrl?: string;
}

export interface TheaKitValidationInput {
  subject: string;
  title?: string;
  extraInfo: string;
  files: TheaFileDraft[];
}

export interface TheaKitValidationResult {
  valid: boolean;
  error: string | null;
  resolvedSubject: string;
  resolvedTitle: string;
}

export const THEA_SUMMARY_STYLES: Array<{
  id: TheaSummaryStyle;
  label: string;
  subtitle: string;
  promptDirective: string;
}> = [
  {
    id: 'guia_completo',
    label: 'Guia Completo Thea',
    subtitle: 'Visão geral + conceitos-chave + síntese ativa',
    promptDirective:
      'Estruture o resumo como um Guia de Estudo Thea completo cobrindo TODOS os capítulos e seções do material, com ## Visão Geral da Matéria, seções numeradas ## 1., ## 2., subtópicos ###, conexões & pontos de prova, esquemas/imagens descritos e ## Resumo Final para Memorização.',
  },
  {
    id: 'focado_prova',
    label: 'Focado em Prova',
    subtitle: 'Alta incidência, pegadinhas e checklist de revisão',
    promptDirective:
      'Estruture o resumo com foco máximo em avaliação cobrindo TODOS os capítulos e tópicos do material: ## Tópicos de Maior Incidência por Capítulo, ### Pegadinhas Comuns & Distinções Críticas, ### Fórmulas/Conceitos & Imagens Explicadas e ## Checklist de Domínio para Prova.',
  },
  {
    id: 'didatico_passos',
    label: 'Didático Passo a Passo',
    subtitle: 'Explicação progressiva, exemplos e fixação',
    promptDirective:
      'Estruture o resumo em etapas didáticas progressivas cobrindo TODOS os capítulos do material sem omissões: ## Ponto de Partida, seções ## 1., ## 2. com explicações passo a passo, ### Exemplos Práticos & Esquemas Comentados e ## Resumo Final para Memorização.',
  },
];

export function validateTheaKitInput(input: TheaKitValidationInput): TheaKitValidationResult {
  const resolvedSubject = input.subject.trim();
  const extraInfo = input.extraInfo.trim();
  const hasFileContent = input.files.some((f) => f.content.trim().length > 0);

  if (!resolvedSubject) {
    return {
      valid: false,
      error: 'Informe a matéria ou disciplina (ex: Fisiologia, Direito Civil, Cálculo I).',
      resolvedSubject: '',
      resolvedTitle: '',
    };
  }

  if (!hasFileContent && extraInfo.length < 20) {
    return {
      valid: false,
      error:
        'Envie pelo menos um PDF/arquivo de estudo ou escreva informações detalhadas (mínimo 20 caracteres) para criar seu resumo e perguntas.',
      resolvedSubject,
      resolvedTitle: '',
    };
  }

  const explicitTitle = (input.title ?? '').trim();
  let resolvedTitle = explicitTitle;

  if (!resolvedTitle) {
    const firstFile = input.files[0]?.fileName;
    if (firstFile) {
      const cleanName = firstFile.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      resolvedTitle = `${resolvedSubject} — ${cleanName}`.slice(0, 150);
    } else {
      resolvedTitle = `Guia de Estudo: ${resolvedSubject}`.slice(0, 150);
    }
  }

  return {
    valid: true,
    error: null,
    resolvedSubject: resolvedSubject.slice(0, 100),
    resolvedTitle: resolvedTitle.slice(0, 160),
  };
}

export function buildTheaSourceDocument(params: {
  subject: string;
  title: string;
  extraInfo: string;
  files: TheaFileDraft[];
}): string {
  const sections: string[] = [];

  sections.push(`MATÉRIA / DISCIPLINA: ${params.subject.trim()}`);
  sections.push(`TÍTULO DO ESTUDO: ${params.title.trim()}`);

  const info = params.extraInfo.trim();
  if (info) {
    sections.push(`INFORMAÇÕES E FOCO DO ALUNO:\n${info}`);
  }

  for (const file of params.files) {
    if (file.content.trim()) {
      sections.push(`CONTEÚDO DO ARQUIVO "${file.fileName}" (${file.sourceType.toUpperCase()}):\n${file.content.trim()}`);
    }
  }

  return sections.join('\n\n');
}

export function getTheaSummaryPromptDirective(style: TheaSummaryStyle): string {
  return (
    THEA_SUMMARY_STYLES.find((s) => s.id === style)?.promptDirective ??
    THEA_SUMMARY_STYLES[0].promptDirective
  );
}

export function clampTheaQuestionCount(count: number): number {
  return Math.min(12, Math.max(3, Math.round(count) || 5));
}

export function normalizeTheaDifficulty(raw: string): QuizDifficulty {
  if (raw === 'basico' || raw === 'intermediario' || raw === 'avancado') {
    return raw;
  }
  return 'intermediario';
}
