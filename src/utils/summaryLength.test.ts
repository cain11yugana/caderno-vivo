import test from 'node:test';
import assert from 'node:assert/strict';
import type { StudySource } from '../types/study';
import { assessSummaryAdjustmentFeasibility } from './summaryLength';

test('bloqueia expansão quando não há fontes ou há texto insuficiente', () => {
  const resEmpty = assessSummaryAdjustmentFeasibility({
    currentMarkdown: '## Visão Geral\nResumo inicial com mais de quinze palavras para testar a lógica de validação.',
    sources: [],
    action: 'expand',
  });
  assert.equal(resEmpty.canProceed, false);
  assert.equal(resEmpty.insufficientInfo, true);
  assert.ok(resEmpty.reason?.includes('Não há informações suficientes'));

  const shortSource: StudySource = {
    id: 's1',
    notebookId: 'n1',
    title: 'Nota.txt',
    sourceType: 'text',
    content: 'Mitocôndria produz ATP.',
    wordCount: 3,
    createdAtIso: '2026-01-01T00:00:00.000Z',
  };
  const resShort = assessSummaryAdjustmentFeasibility({
    currentMarkdown: '## Visão Geral\nA mitocôndria produz ATP para a célula respirar e funcionar diariamente.',
    sources: [shortSource],
    action: 'expand',
  });
  assert.equal(resShort.canProceed, false);
  assert.equal(resShort.insufficientInfo, true);
});

test('permite expansão quando as fontes contêm tópicos ainda não detalhados no resumo', () => {
  const richSource: StudySource = {
    id: 's2',
    notebookId: 'n1',
    title: 'Apostila Bioquímica.pdf',
    sourceType: 'pdf',
    content:
      'A glicólise ocorre no citosol e converte glicose em piruvato gerando saldo líquido de 2 ATP e 2 NADH. ' +
      'Em seguida, o complexo piruvato desidrogenase converte piruvato em acetil-CoA dentro da matriz mitocondrial. ' +
      'No ciclo de Krebs, o oxaloacetato condensa-se com acetil-CoA formando citrato pela citrato sintase. ' +
      'As desidrogenases geram NADH e FADH2 que alimentam os complexos I, II, III e IV da cadeia transportadora de elétrons ' +
      'bombeando prótons para o espaço intermembranas e acionando a ATP sintase por força próton-motriz.',
    wordCount: 82,
    createdAtIso: '2026-01-01T00:00:00.000Z',
  };

  const res = assessSummaryAdjustmentFeasibility({
    currentMarkdown:
      '## Respiração Celular\nA glicólise gera piruvato e ATP no citosol antes da etapa mitocondrial.',
    sources: [richSource],
    action: 'expand',
  });
  assert.equal(res.canProceed, true);
  assert.equal(res.insufficientInfo, false);
  assert.ok(res.uncoveredKeywords.length >= 4);
});

test('impede condensação quando o resumo já é compacto', () => {
  const res = assessSummaryAdjustmentFeasibility({
    currentMarkdown: '## Resumo Curto\nApenas vinte palavras explicando o conceito básico da célula eucarionte com núcleo definido.',
    sources: [],
    action: 'condense',
  });
  assert.equal(res.canProceed, false);
  assert.equal(res.insufficientInfo, true);
});
