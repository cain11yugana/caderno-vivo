import test from 'node:test';
import assert from 'node:assert/strict';
import type { StudySource } from '../types/study';
import { computeDaysUntilExam, validateExamPlanInput } from './examPlanner';

const refToday = new Date(2026, 4, 10, 12, 0, 0); // 2026-05-10

const validSource: StudySource = {
  id: 's1',
  notebookId: 'n1',
  title: 'Farmacologia.pdf',
  sourceType: 'pdf',
  content:
    'Farmacocinética envolve absorção, distribuição tecidual, biotransformação hepática pelas enzimas do citocromo P450 e excreção renal. A biodisponibilidade mede exatamente a fração do fármaco administrado que atinge a circulação sistêmica sem sofrer alterações metabólicas prévias de primeira passagem.',
  wordCount: 38,
  createdAtIso: '2026-05-10T00:00:00.000Z',
};

test('computeDaysUntilExam rejeita datas no passado e calcula diferença exata', () => {
  assert.equal(computeDaysUntilExam('2026-05-09', refToday), -1);
  assert.equal(computeDaysUntilExam('2026-05-10', refToday), 0);
  assert.equal(computeDaysUntilExam('2026-05-17', refToday), 7);
});

test('validateExamPlanInput exige data futura/atual e conteúdo suficiente', () => {
  const pastCheck = validateExamPlanInput({
    examDateIso: '2026-05-01',
    sources: [validSource],
    summaryMarkdown: '',
    todayDate: refToday,
  });
  assert.equal(pastCheck.valid, false);
  assert.equal(pastCheck.insufficientInfo, false);

  const sparseCheck = validateExamPlanInput({
    examDateIso: '2026-05-15',
    sources: [],
    summaryMarkdown: 'Pouco texto.',
    todayDate: refToday,
  });
  assert.equal(sparseCheck.valid, false);
  assert.equal(sparseCheck.insufficientInfo, true);

  const okCheck = validateExamPlanInput({
    examDateIso: '2026-05-15',
    sources: [validSource],
    summaryMarkdown: '',
    todayDate: refToday,
  });
  assert.equal(okCheck.valid, true);
  assert.equal(okCheck.daysUntilExam, 5);
});
