import type { StudySource } from '../types/study';
import { tokenizeSignificant } from './ragRetriever';

export type SummaryAdjustmentAction = 'expand' | 'condense';

export interface SummaryFeasibilityResult {
  canProceed: boolean;
  insufficientInfo: boolean;
  reason?: string;
  uncoveredKeywords: string[];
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
}): SummaryFeasibilityResult {
  const currentWords = countWordsSimple(params.currentMarkdown);
  if (currentWords < 12) {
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
    if (currentWords <= 75) {
      return {
        canProceed: false,
        insufficientInfo: true,
        reason:
          'Este resumo já está no formato compacto essencial. Diminuir ainda mais removeria conceitos necessários para estudo.',
        uncoveredKeywords: [],
      };
    }
    return { canProceed: true, insufficientInfo: false, uncoveredKeywords: [] };
  }

  // Action === 'expand'
  if (nonEmptySources.length === 0 || totalSourceWords < 45) {
    return {
      canProceed: false,
      insufficientInfo: true,
      reason:
        'Não há informações suficientes nos materiais conectados para aumentar o resumo com novos tópicos sem inventar conteúdo. Adicione um PDF, slide, foto ou áudio mais completo na aba Materiais.',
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

  // If summary already covers almost everything and sources are short relative to current summary
  const hasThinSourceRoom = totalSourceWords < Math.max(90, Math.round(currentWords * 0.72));
  if (uncoveredKeywords.length < 4 && hasThinSourceRoom) {
    return {
      canProceed: false,
      insufficientInfo: true,
      reason:
        'O resumo atual já cobre quase todo o conteúdo disponível nas fontes enviadas. Para acrescentar novos tópicos sem inventar fatos, adicione mais materiais na aba Materiais.',
      uncoveredKeywords,
    };
  }

  return {
    canProceed: true,
    insufficientInfo: false,
    uncoveredKeywords: uncoveredKeywords.slice(0, 20),
  };
}
