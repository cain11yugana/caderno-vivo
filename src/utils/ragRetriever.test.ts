import test from 'node:test';
import assert from 'node:assert/strict';
import type { StudySource } from '../types/study';
import { buildStructuredChunks, retrieveRelevantChunks } from './ragRetriever';

const sampleSources: StudySource[] = [
  {
    id: 'src-1',
    notebookId: 'nb-1',
    title: 'Fisiologia Renal.pdf',
    sourceType: 'pdf',
    content: `## Néfron e Filtração Glomerular\n\nO néfron é a unidade funcional do rim. A filtração glomerular ocorre nos capilares do glomérulo para a cápsula de Bowman.\n\n## Reabsorção Tubular\n\nCerca de 65% do sódio e da água filtrados são reabsorvidos no túbulo contorcido proximal.`,
    wordCount: 44,
    createdAtIso: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'src-2',
    notebookId: 'nb-1',
    title: 'Equilíbrio Ácido-Base.pptx',
    sourceType: 'slides',
    content: `Slide 1: Sistema Tampão Bicarbonato.\n\nSlide 2: A enzima anidrase carbônica catalisa a conversão de CO2 e água em ácido carbônico.`,
    wordCount: 24,
    createdAtIso: '2026-01-01T00:00:00.000Z',
  },
];

test('buildStructuredChunks preserva títulos de seção e slides', () => {
  const chunks = buildStructuredChunks(sampleSources);
  assert.ok(chunks.length >= 2);
  assert.equal(chunks[0].sourceTitle, 'Fisiologia Renal.pdf');
  assert.ok(chunks.some((c) => c.heading.includes('Reabsorção Tubular')));
});

test('retrieveRelevantChunks encontra trechos corretos com acentos e gera citações', () => {
  const { results, hasStrongMatch, citations } = retrieveRelevantChunks(
    'Onde ocorre a reabsorcao de sodio no nefron?',
    sampleSources
  );
  assert.equal(hasStrongMatch, true);
  assert.ok(results.length > 0);
  assert.equal(results[0].chunk.sourceTitle, 'Fisiologia Renal.pdf');
  assert.ok(citations.length > 0);
  assert.ok(citations[0].excerpt.toLowerCase().includes('reabsorvidos'));
});

test('retrieveRelevantChunks sinaliza ausência de correspondência forte para assunto fora das fontes', () => {
  const { hasStrongMatch, citations } = retrieveRelevantChunks(
    'Qual foi a receita do bolo de cenoura medieval na França?',
    sampleSources
  );
  assert.equal(hasStrongMatch, false);
  assert.equal(citations.length, 0);
});
