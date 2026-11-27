import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createAdditionalSheet,
  createBlankSheet,
  duplicateNotebookSheet,
  formatAllNotebookSheetsTxt,
  formatNotebookSheetTxt,
  getNotebookTemplate,
  migrateLegacySheetsMap,
  NOTEBOOK_CHECKLIST_ITEMS,
  NOTEBOOK_COLOR_CODES,
  NOTEBOOK_SYMBOLS,
  NOTEBOOK_TEMPLATES,
  populateSheetFromNotebook,
  type NotebookSheetData,
} from './notebookTemplates';
import type { StudyNotebook } from '../types/study';

test('NOTEBOOK_TEMPLATES inclui modelos das fotos (Cornell, Ciencias, Matematica, Historia, Recall, Folha Dupla)', () => {
  assert.equal(NOTEBOOK_TEMPLATES.length, 6);
  assert.equal(getNotebookTemplate('cornell').fields[0].key, 'topics');
  assert.equal(getNotebookTemplate('matematica').fields.some((f) => f.key === 'formulas'), true);
  assert.equal(getNotebookTemplate('historia').fields.some((f) => f.key === 'timeline'), true);
  assert.equal(getNotebookTemplate('recall').fields[0].key, 'remembered');
  assert.ok(NOTEBOOK_COLOR_CODES.length >= 6);
  assert.ok(NOTEBOOK_SYMBOLS.length >= 8);
  assert.ok(NOTEBOOK_CHECKLIST_ITEMS.length >= 7);
});

test('populateSheetFromNotebook preenche folha Cornell com tópicos, anotações e sumário', () => {
  const nb: StudyNotebook = {
    id: 'nb-1',
    title: 'Psicologia em Saúde',
    subject: 'Psicologia',
    summaryMarkdown:
      '## 1. Behaviorismo\n\nEstuda o comportamento observável.\n- Watson: Pequeno Albert\n- Skinner: Caixa de Skinner',
    feynmanSummary: 'Comportamento moldado por estímulos e consequências.',
    keyTakeaways: ['Clássico associa estímulos', 'Operante usa consequências'],
    updatedAtIso: '2026-11-27T00:00:00.000Z',
  };

  const sheet = populateSheetFromNotebook('cornell', nb);
  assert.match(sheet.sections.topics, /1\. Behaviorismo/);
  assert.match(sheet.sections.notes, /Watson: Pequeno Albert/);
  assert.match(sheet.sections.summary, /Clássico associa estímulos/);

  const txt = formatNotebookSheetTxt(sheet);
  assert.match(txt, /CADERNO: Psicologia em Saúde/);
  assert.match(txt, /TÓPICOS \/ PALAVRAS-CHAVE/);
});

test('createBlankSheet inicializa checklist e tarefas padrão', () => {
  const blank = createBlankSheet('folha_dupla');
  assert.equal(blank.templateId, 'folha_dupla');
  assert.ok(blank.id);
  assert.ok(blank.todos.length >= 2);
});

test('suporta múltiplas folhas por caderno, duplicação, migração legada e exportação completa', () => {
  const nb: StudyNotebook = {
    id: 'nb-bio',
    title: 'Biologia Celular',
    subject: 'Biologia',
    summaryMarkdown: '## Organelas\nMitocôndria gera ATP.',
    feynmanSummary: 'Fábrica celular.',
    keyTakeaways: ['ATP = energia'],
    updatedAtIso: '2026-11-27T00:00:00.000Z',
  };

  const f1 = createBlankSheet('cornell', nb, 1);
  const f2 = createAdditionalSheet('ciencias', nb, 1);
  const f3 = duplicateNotebookSheet(f2, 2);

  assert.notEqual(f1.id, f2.id);
  assert.notEqual(f2.id, f3.id);
  assert.match(f2.title, /Folha 2/);
  assert.match(f3.title, /Cópia 3/);

  const legacy: Record<string, NotebookSheetData> = {
    'nb-bio::cornell': f1,
    'nb-bio::historia': createBlankSheet('historia', nb),
  };
  const migrated = migrateLegacySheetsMap(legacy);
  assert.equal(migrated['nb-bio'].length, 2);

  const exportedAll = formatAllNotebookSheetsTxt([f1, f2, f3], nb.title);
  assert.match(exportedAll, /FOLHA 1 DE 3/);
  assert.match(exportedAll, /FOLHA 3 DE 3/);
});
