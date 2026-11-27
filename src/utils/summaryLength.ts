import type { StudySource } from '../types/study';
import { tokenizeSignificant } from './ragRetriever';

export type SummaryAdjustmentAction = 'expand' | 'condense';

export interface SummaryFeasibilityResult {
  canProceed: boolean;
  insufficientInfo: boolean;
  reason?: string;
  uncoveredKeywords: string[];
}

export function extractSummaryTopics(markdown: string): string[] {
  const topics: string[] = [];
  const seen = new Set<string>();
  for (const rawLine of markdown.replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.trim();
    if (line.startsWith('## ')) {
      const title = line.slice(3).replace(/\*\*([^*]+)\*\*/g, '$1').trim();
      if (title && !seen.has(title.toLowerCase())) {
        seen.add(title.toLowerCase());
        topics.push(title);
      }
    }
  }
  return topics;
}

function countWordsSimple(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function assessSummaryAdjustmentFeasibility(params: {
  currentMarkdown: string;
  sources: StudySource[];
  action: SummaryAdjustmentAction;
  customInstruction?: string;
  targetTopic?: string;
}): SummaryFeasibilityResult {
  const currentWords = countWordsSimple(params.currentMarkdown);
  if (currentWords < 10) {
    return {
      canProceed: false,
      insufficientInfo: true,
      reason: 'Ainda não há um resumo gerado neste caderno para expandir ou diminuir.',
      uncoveredKeywords: [],
    };
  }

  const nonEmptySources = params.sources.filter((s) => s.content.trim().length > 0);
  const totalSourceWords = nonEmptySources.reduce(
    (sum, s) => sum + countWordsSimple(s.content),
    0
  );

  if (params.action === 'condense') {
    if (currentWords <= 35) {
      return {
        canProceed: false,
        insufficientInfo: true,
        reason:
          'Este resumo já está no formato ultra-compacto essencial. Reduzir mais removeria conceitos necessários para estudo.',
        uncoveredKeywords: [],
      };
    }
    return { canProceed: true, insufficientInfo: false, uncoveredKeywords: [] };
  }

  // Action === 'expand'
  if (nonEmptySources.length === 0 || totalSourceWords < 15) {
    return {
      canProceed: false,
      insufficientInfo: true,
      reason:
        'Não há informações suficientes nos materiais conectados para aumentar o resumo com novos tópicos sem inventar conteúdo. Adicione um PDF, slide, foto ou áudio na aba Materiais.',
      uncoveredKeywords: [],
    };
  }

  const combinedSourceText = nonEmptySources.map((s) => s.content).join('\n');
  const sourceTokens = new Set(tokenizeSignificant(combinedSourceText));
  const summaryTokens = new Set(tokenizeSignificant(params.currentMarkdown));

  const uncoveredKeywords: string[] = [];
  for (const tok of sourceTokens) {
    if (tok.length >= 4 && !summaryTokens.has(tok)) {
      uncoveredKeywords.push(tok);
    }
  }

  return {
    canProceed: true,
    insufficientInfo: false,
    uncoveredKeywords: uncoveredKeywords.slice(0, 30),
  };
}
