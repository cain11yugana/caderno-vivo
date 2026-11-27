import test from 'node:test';
import assert from 'node:assert/strict';
import type { StudyNotebook, StudySource } from '../types/study';
import {
  buildSummaryPdfBlocks,
  buildSummaryPdfFilename,
  generateSummaryPdfBlob,
  sanitizeForPdfFont,
} from './summaryPdf';

const sampleNotebook: StudyNotebook = {
  id: 'nb-pdf-1',
  title: 'Histologia e Anatomia Visual',
  subject: 'Biologia',
  summaryMarkdown: `## Visão Geral\nA retina converte energia luminosa em impulsos elétricos.\n\n### Estruturas Principais\n- Córnea: lente transparente externa.\n1. **Bastonetes**: visão escotópica em baixa luz.`,
  feynmanSummary: 'Pense no olho como uma câmera fotográfica com lente e filme neural.',
  keyTakeaways: ['Córnea refrata luz', 'Cones diferenciam cores'],
  updatedAtIso: '2026-05-10T10:00:00.000Z',
};

const sampleSources: StudySource[] = [
  {
    id: 's1',
    notebookId: 'nb-pdf-1',
    title: 'Anatomia Visual.pdf',
    sourceType: 'pdf',
    content: 'Texto base sobre retina e córnea.',
    wordCount: 6,
    createdAtIso: '2026-05-10T10:00:00.000Z',
  },
];

test('buildSummaryPdfFilename normaliza acentos e termina em .pdf', () => {
  assert.equal(
    buildSummaryPdfFilename('Fisiologia Renal & Ácido-Base'),
    'resumo-fisiologia-renal-acido-base.pdf'
  );
  assert.equal(buildSummaryPdfFilename(''), 'resumo-caderno-vivo.pdf');
});

test('sanitizeForPdfFont preserva acentos em português e limpa markdown', () => {
  assert.equal(
    sanitizeForPdfFont('**Potenciação** de longo prazo → retenção & ação'),
    'Potenciação de longo prazo -> retenção & ação'
  );
});

test('buildSummaryPdfBlocks estrutura títulos, listas, Feynman e takeaways', () => {
  const blocks = buildSummaryPdfBlocks(sampleNotebook);
  assert.ok(blocks.some((b) => b.kind === 'h2' && b.text === 'Visão Geral'));
  assert.ok(blocks.some((b) => b.kind === 'h3' && b.text === 'Estruturas Principais'));
  assert.ok(blocks.some((b) => b.kind === 'bullet' && b.text.includes('Córnea')));
  assert.ok(blocks.some((b) => b.kind === 'numbered' && b.prefix === '1.'));
  assert.ok(blocks.some((b) => b.kind === 'feynman'));
  assert.ok(blocks.some((b) => b.kind === 'takeaway' && b.prefix === '1.'));
});

test('generateSummaryPdfBlob cria um Blob PDF válido com cabeçalho %PDF', async () => {
  const blob = generateSummaryPdfBlob(sampleNotebook, sampleSources);
  assert.equal(blob.type, 'application/pdf');
  assert.ok(blob.size > 500);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const header = String.fromCharCode(...bytes.slice(0, 5));
  assert.equal(header, '%PDF-');
});
