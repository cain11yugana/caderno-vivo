import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessSummaryAdjustmentFeasibility,
  extractSummaryTopics,
} from './summaryLength';
import type { StudySource } from '../types/study';

const baseSource: StudySource = {
  id: 'src-1',
  notebookId: 'nb-1',
  title: 'Aula Psicobiologia.pdf',
  sourceType: 'pdf',
  content:
    'O behaviorismo estuda o comportamento observável. Watson aplicou condicionamento clássico no experimento do Pequeno Albert. Pavlov estudou reflexos condicionados com campainha em cães. Skinner desenvolveu condicionamento operante com reforço positivo na Caixa de Skinner. A história da saúde mental inclui período pré-psiquiátrico, Grécia com quatro humores, Idade Média, Pinel com tratamento moral e Tuke em York.',
  wordCount: 58,
  createdAtIso: '2026-11-26T10:00:00.000Z',
};

test('bloqueia expansão quando não há fontes ou há texto insuficiente', () => {
  const res = assessSummaryAdjustmentFeasibility({
    currentMarkdown: '## Visão Geral\n\nResumo curto sobre comportamento observável e reflexos.',
    sources: [],
    action: 'expand',
  });
  assert.equal(res.canProceed, false);
  assert.equal(res.insufficientInfo, true);
});

test('permite expansão gradual contínua quando existem fontes reais', () => {
  const res = assessSummaryAdjustmentFeasibility({
    currentMarkdown: '## 1. Behaviorismo\n\nO behaviorismo estuda o comportamento observável e aprendizagem.',
    sources: [baseSource],
    action: 'expand',
    customInstruction: 'Detalhar Pavlov, Skinner e Pinel',
    targetTopic: '1. Behaviorismo',
  });
  assert.equal(res.canProceed, true);
  assert.equal(res.insufficientInfo, false);
  assert.ok(res.uncoveredKeywords.length > 0);
});

test('impede condensação apenas quando resumo já é ultra-compacto', () => {
  const res = assessSummaryAdjustmentFeasibility({
    currentMarkdown: '## Síntese\n\n- Behaviorismo estuda comportamento.\n- Pavlov e Skinner.',
    sources: [baseSource],
    action: 'condense',
  });
  assert.equal(res.canProceed, false);
  assert.equal(res.insufficientInfo, true);
});

test('extractSummaryTopics extrai tópicos ## únicos removendo negrito markdown', () => {
  const topics = extractSummaryTopics(
    '## **1. Behaviorismo**\nTexto\n## 2. Condicionamento\n### Subtópico\n## 1. Behaviorismo\n## Resumo Final para Memorização'
  );
  assert.deepEqual(topics, [
    '1. Behaviorismo',
    '2. Condicionamento',
    'Resumo Final para Memorização',
  ]);
});
