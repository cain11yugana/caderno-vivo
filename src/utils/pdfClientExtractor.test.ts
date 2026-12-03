import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildBoundedSourcesTextForRoute,
  chunkNumberList,
  classifyExtractedPdfPages,
  mergePdfPageTexts,
} from './pdfTextHelpers.ts';

test('classifyExtractedPdfPages separates native text pages and sparse/scanned pages without limits', () => {
  const pages = [
    { pageNumber: 1, text: 'Histologia Epitelial: classificação morfológica e função secretora completa.' },
    { pageNumber: 2, text: 'Fig. 2' },
    { pageNumber: 3, text: '' },
    { pageNumber: 4, text: 'Tecido conjuntivo propriamente dito: fibroblastos, macrófagos e fibras colágenas.' },
  ];

  const result = classifyExtractedPdfPages(pages, 45);
  assert.deepEqual(result.sparsePageNumbers, [2, 3]);
  assert.equal(result.pagesWithText.length, 3);
  assert.ok(result.totalChars > 100);
});

test('chunkNumberList splits large scanned page lists into safe small HTTP batches', () => {
  const allPages = Array.from({ length: 130 }, (_, i) => i + 1);
  const batches = chunkNumberList(allPages, 4);
  assert.equal(batches.length, 33);
  assert.deepEqual(batches[0], [1, 2, 3, 4]);
  assert.deepEqual(batches[batches.length - 1], [129, 130]);
});

test('mergePdfPageTexts preserves exact page order across arbitrary page counts', () => {
  const map = new Map<number, string>([
    [3, 'Capítulo 3: Músculo cardíaco'],
    [1, 'Capítulo 1: Introdução'],
    [2, 'Capítulo 2: Membrana basal'],
  ]);

  const merged = mergePdfPageTexts(3, map);
  assert.equal(
    merged,
    '--- Página 1 ---\nCapítulo 1: Introdução\n\n--- Página 2 ---\nCapítulo 2: Membrana basal\n\n--- Página 3 ---\nCapítulo 3: Músculo cardíaco'
  );
});

test('buildBoundedSourcesTextForRoute samples start, middle, and end evenly without exceeding cap', () => {
  const huge = Array.from({ length: 2000 }, (_, i) => `Parágrafo ${i + 1} conteúdo acadêmico denso.`).join('\n');
  const bounded = buildBoundedSourcesTextForRoute(huge, 4000);
  assert.ok(bounded.length <= 4000);
  assert.ok(bounded.includes('Parágrafo 1'));
  assert.ok(bounded.includes('Parágrafo 2000'));
});
