import test from 'node:test';
import assert from 'node:assert/strict';
import type { NotebookBundle } from './seedData';
import {
  buildSummaryTxtFilename,
  computeStudyTimeBySubject,
  formatStudySummaryTxt,
  normalizeMarkdownBlock,
} from './studyAnalytics';

function makeBundle(subject: string, minutesList: number[]): NotebookBundle {
  return {
    notebook: {
      id: `nb-${subject}`,
      title: `Caderno ${subject}`,
      subject,
      summaryMarkdown: '## Visao Geral\n- **ATP** e a moeda energetica.',
      feynmanSummary: 'Pense na mitocondria como uma usina eletrica celular.',
      keyTakeaways: ['Glicolise ocorre no citosol.', 'Ciclo de Krebs na matriz.'],
      updatedAtIso: '2026-11-26T10:00:00.000Z',
    },
    sources: [
      {
        id: 'src-1',
        notebookId: `nb-${subject}`,
        title: 'aula.pdf',
        sourceType: 'pdf',
        content: 'Conteudo',
        wordCount: 100,
        createdAtIso: '2026-11-26T10:00:00.000Z',
      },
    ],
    quizzes: [],
    flashcards: [],
    mindMap: null,
    podcasts: [],
    reviews: minutesList.map((mins, idx) => ({
      id: `rev-${subject}-${idx}`,
      notebookId: `nb-${subject}`,
      title: `Revisao ${idx + 1}`,
      startIso: '2026-11-26T10:00:00.000Z',
      endIso: new Date(Date.parse('2026-11-26T10:00:00.000Z') + mins * 60000).toISOString(),
      status: 'completed',
    })),
  };
}

test('computeStudyTimeBySubject returns empty distribution when no reviews exist', () => {
  const result = computeStudyTimeBySubject([makeBundle('Biologia', [])]);
  assert.equal(result.totalMinutes, 0);
  assert.equal(result.slices.length, 0);
});

test('computeStudyTimeBySubject aggregates minutes and percentage per subject', () => {
  const result = computeStudyTimeBySubject([
    makeBundle('Biologia', [60, 30]),
    makeBundle('Anatomia', [30]),
  ]);

  assert.equal(result.totalMinutes, 120);
  assert.equal(result.totalSessions, 3);
  assert.equal(result.slices[0].subject, 'Biologia');
  assert.equal(result.slices[0].minutes, 90);
  assert.equal(result.slices[0].percentage, 75);
  assert.equal(result.slices[1].subject, 'Anatomia');
  assert.equal(result.slices[1].percentage, 25);
});

test('normalizeMarkdownBlock splits inline Gemini headings and numbered items cleanly', () => {
  const raw =
    '## Visão Geral da Matéria A célula é viva. ### Conceitos Essenciais do PDF 1. **Núcleo**: guarda DNA. 2. **ATP**: energia.';
  const lines = normalizeMarkdownBlock(raw)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  assert.equal(lines[0], '## Visão Geral da Matéria');
  assert.equal(lines[1], 'A célula é viva.');
  assert.equal(lines[2], '### Conceitos Essenciais do PDF');
  assert.equal(lines[3], '1. **Núcleo**: guarda DNA.');
});

test('formatStudySummaryTxt renders structured summary, feynman, and takeaways cleanly', () => {
  const bundle = makeBundle('Biologia Celular', [45]);
  const txt = formatStudySummaryTxt(bundle.notebook, bundle.sources);
  assert.ok(txt.includes('CADERNO BIOLOGIA CELULAR'));
  assert.ok(txt.includes('RESUMO ESTRUTURADO'));
  assert.ok(txt.includes('ATP e a moeda energetica.'));
  assert.ok(txt.includes('EXPLICACAO INTUITIVA (METODO FEYNMAN)'));
  assert.ok(txt.includes('PONTOS-CHAVE DE RETENCAO'));
  assert.ok(txt.includes('[1] Glicolise ocorre no citosol.'));
  assert.equal(buildSummaryTxtFilename('Anatomia Clínica: Módulo 1'), 'resumo-anatomia-clinica-modulo-1.txt');
});
