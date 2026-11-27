import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildContextualHint,
  findRelevantSourceParagraph,
  splitSourceIntoParagraphs,
} from './contextualHints';
import { createSeedNotebooks } from './seedData';

test('splitSourceIntoParagraphs segments sources and keeps provenance', () => {
  const bundles = createSeedNotebooks(new Date('2026-11-25T12:00:00.000Z'));
  const chunks = splitSourceIntoParagraphs(bundles[0].sources);
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.some((c) => c.sourceTitle.includes('Consolidação Sináptica')));
});

test('findRelevantSourceParagraph matches original paragraph containing question concepts', () => {
  const bundles = createSeedNotebooks(new Date('2026-11-25T12:00:00.000Z'));
  const sources = bundles[0].sources;
  const dualCodingQ = bundles[0].quizzes[0].questions[2]; // Codificação Dual

  const match = findRelevantSourceParagraph(dualCodingQ, sources);
  assert.ok(match);
  assert.ok(match.paragraph.toLowerCase().includes('codificação dual') || match.paragraph.toLowerCase().includes('paivio'));
  assert.ok(match.score > 0);
});

test('buildContextualHint supplies guiding clue and original paragraph excerpt for both skip and wrong triggers', () => {
  const bundles = createSeedNotebooks(new Date('2026-11-25T12:00:00.000Z'));
  const sources = bundles[0].sources;
  const hippoQ = bundles[0].quizzes[0].questions[1];

  const wrongHint = buildContextualHint(hippoQ, sources, 'wrong');
  assert.ok(wrongHint.triggerLabel.toLowerCase().includes('incorreta'));
  assert.ok(wrongHint.clue.length > 10);
  assert.ok(wrongHint.excerpt);
  assert.ok(wrongHint.excerpt.paragraph.toLowerCase().includes('hipocampo'));

  const skipHint = buildContextualHint(hippoQ, sources, 'skip');
  assert.ok(skipHint.triggerLabel.toLowerCase().includes('pular'));
  assert.ok(skipHint.excerpt);

  const noSourcesHint = buildContextualHint(hippoQ, [], 'wrong');
  assert.equal(noSourcesHint.excerpt, null);
  assert.ok(noSourcesHint.clue.length > 10);
});
