import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTheaSourceDocument,
  clampTheaQuestionCount,
  getTheaSummaryPromptDirective,
  normalizeTheaDifficulty,
  validateTheaKitInput,
} from './theaStudyKit';

test('validateTheaKitInput rejects missing subject or insufficient material', () => {
  const noSubject = validateTheaKitInput({
    subject: '   ',
    title: '',
    extraInfo: 'Texto detalhado suficiente para testar a validação de matéria vazia.',
    files: [],
  });
  assert.equal(noSubject.valid, false);
  assert.ok(noSubject.error?.toLowerCase().includes('matéria'));

  const noMaterial = validateTheaKitInput({
    subject: 'Biologia Celular',
    title: '',
    extraInfo: 'curto',
    files: [],
  });
  assert.equal(noMaterial.valid, false);
  assert.ok(noMaterial.error?.toLowerCase().includes('pdf'));
});

test('validateTheaKitInput derives clean title from subject and PDF filename when omitted', () => {
  const ok = validateTheaKitInput({
    subject: 'Anatomia Humana',
    title: '',
    extraInfo: 'Foco em sistema nervoso central e nervos cranianos.',
    files: [
      {
        id: 'f1',
        fileName: 'Aula_03_Sistema-Nervoso.pdf',
        sourceType: 'pdf',
        content: 'O encéfalo integra sinais sensoriais e motores.',
        wordCount: 7,
      },
    ],
  });

  assert.equal(ok.valid, true);
  assert.equal(ok.resolvedSubject, 'Anatomia Humana');
  assert.equal(ok.resolvedTitle, 'Anatomia Humana — Aula 03 Sistema Nervoso');
});

test('buildTheaSourceDocument combines subject, extra info, and file contents clearly', () => {
  const doc = buildTheaSourceDocument({
    subject: 'Farmacologia',
    title: 'Farmacocinética',
    extraInfo: 'Prova cai absorção e meia-vida.',
    files: [
      {
        id: 'f1',
        fileName: 'resumo-aula.pdf',
        sourceType: 'pdf',
        content: 'A biodisponibilidade representa a fração do fármaco que atinge a circulação sistêmica.',
        wordCount: 12,
      },
    ],
  });

  assert.ok(doc.includes('MATÉRIA / DISCIPLINA: Farmacologia'));
  assert.ok(doc.includes('INFORMAÇÕES E FOCO DO ALUNO:'));
  assert.ok(doc.includes('CONTEÚDO DO ARQUIVO "resumo-aula.pdf"'));
  assert.equal(clampTheaQuestionCount(20), 12);
  assert.equal(clampTheaQuestionCount(1), 3);
  assert.equal(normalizeTheaDifficulty('avancado'), 'avancado');
  assert.equal(normalizeTheaDifficulty('invalid'), 'intermediario');
  assert.ok(getTheaSummaryPromptDirective('focado_prova').includes('Pegadinhas'));
});
