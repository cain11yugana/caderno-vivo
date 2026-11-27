import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateSubjectLevels,
  buildQuestionHint,
  buildSubjectLevelMap,
  computeBundleXp,
  computeLevelFromXp,
  detectSubjectLevelUp,
  getTierThemeForLevel,
  isSubjectCelebrating,
  xpThresholdForLevel,
} from './levelProgression';
import { createSeedNotebooks } from './seedData';

test('Level curve thresholds increase monotonically and map XP accurately', () => {
  assert.equal(xpThresholdForLevel(1), 0);
  assert.ok(xpThresholdForLevel(2) < xpThresholdForLevel(3));
  assert.ok(xpThresholdForLevel(3) < xpThresholdForLevel(4));

  const lvl1 = computeLevelFromXp(0);
  assert.equal(lvl1.level, 1);
  assert.equal(lvl1.progressPercent, 0);
  assert.equal(lvl1.theme.id, 'sky');

  const lvl2Floor = xpThresholdForLevel(2);
  const lvl2 = computeLevelFromXp(lvl2Floor);
  assert.equal(lvl2.level, 2);
  assert.equal(lvl2.comprehensionLabel, 'Base em formação');
  assert.equal(lvl2.theme.id, 'indigo');

  const high = computeLevelFromXp(xpThresholdForLevel(5) + 10);
  assert.equal(high.level, 5);
  assert.equal(high.rankLabel, 'Especialista');
  assert.equal(high.theme.id, 'violet');

  assert.equal(getTierThemeForLevel(8).id, 'amber');
});

test('Bundle XP and Subject aggregation break down quiz performance and review frequency', () => {
  const bundles = createSeedNotebooks(new Date('2026-11-25T12:00:00.000Z'));
  const baseXp = computeBundleXp(bundles[0]);
  assert.ok(baseXp > 100);

  const boosted = {
    ...bundles[0],
    quizzes: bundles[0].quizzes.map((q) => ({ ...q, lastScore: 3 })),
    reviews: bundles[0].reviews.map((r) => ({ ...r, status: 'completed' as const })),
  };
  const boostedXp = computeBundleXp(boosted);
  // 3 * 25 + 25 accuracy bonus (=100) + 2 completed reviews * 50 (=100)
  assert.equal(boostedXp, baseXp + 100 + 100);

  const subjects = aggregateSubjectLevels([boosted, bundles[1]]);
  assert.equal(subjects.length, 2);
  assert.equal(subjects[0].subject, 'Ciências Cognitivas');
  assert.ok(subjects[0].progress.level >= 3);
  assert.equal(subjects[0].breakdown.quizXp, 100);
  assert.equal(subjects[0].breakdown.completedReviewsCount, 2);
  assert.equal(subjects[0].breakdown.quizAccuracyPercent, 100);
});

test('buildQuestionHint returns explicit hint or safe concept guidance', () => {
  const explicit = buildQuestionHint({
    hint: 'Observe o papel da consolidação noturna.',
    conceptTag: 'Sono',
    options: ['A', 'B'],
    correctIndex: 0,
  });
  assert.equal(explicit, 'Observe o papel da consolidação noturna.');

  const derived = buildQuestionHint({
    conceptTag: 'Quórum',
    explanation: 'A maioria simples garante interseção entre leituras e escritas.',
    options: ['2 nós', '3 nós'],
    correctIndex: 1,
  });
  assert.ok(derived.includes('Quórum'));
  assert.ok(!derived.includes('3 nós'));
});

test('detectSubjectLevelUp identifies mastery level increases and matches celebrating subject', () => {
  const bundles = createSeedNotebooks(new Date('2026-11-25T12:00:00.000Z'));
  const lowBundle = {
    ...bundles[0],
    sources: bundles[0].sources.slice(0, 1),
    mindMap: null,
    podcasts: [],
    quizzes: bundles[0].quizzes.map((q) => ({ ...q, lastScore: -1 })),
    flashcards: bundles[0].flashcards.map((f) => ({ ...f, repetitions: 0 })),
    reviews: [],
  };

  const beforeStats = aggregateSubjectLevels([lowBundle]);
  assert.equal(beforeStats[0].progress.level, 1);

  const prevMap = buildSubjectLevelMap(beforeStats);
  assert.equal(detectSubjectLevelUp(null, beforeStats), null);
  assert.equal(detectSubjectLevelUp(prevMap, beforeStats), null);

  const leveledUpBundle = {
    ...lowBundle,
    quizzes: lowBundle.quizzes.map((q) => ({ ...q, lastScore: 3 })),
  };
  const afterStats = aggregateSubjectLevels([leveledUpBundle]);
  assert.ok(afterStats[0].progress.level > 1);

  const event = detectSubjectLevelUp(prevMap, afterStats);
  assert.ok(event !== null);
  assert.equal(event.subject, 'Ciências Cognitivas');
  assert.equal(event.fromLevel, 1);
  assert.equal(event.toLevel, afterStats[0].progress.level);
  assert.equal(isSubjectCelebrating(event, '  ciências cognitivas '), true);
  assert.equal(isSubjectCelebrating(event, 'Anatomia'), false);
  assert.equal(isSubjectCelebrating(null, 'Ciências Cognitivas'), false);
});
