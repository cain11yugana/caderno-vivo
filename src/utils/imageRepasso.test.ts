import test from 'node:test';
import assert from 'node:assert/strict';
import {
  boxFromGeminiNormalized,
  buildFiveOptionsForSpot,
  buildMultiSlidePracticeQueue,
  buildShuffledTranscribedBank,
  computeRepassoSessionScore,
  evaluateWrittenRepassoAnswer,
  extractMaterialCandidateTerms,
  maskAnswersInTranscription,
  normalizeDragBox,
  padEraseBox,
  type ImageOcclusionSpot,
  type ImageRepassoSlide,
} from './imageRepasso';

test('normalizeDragBox handles reverse drags, clamping, and single-click placement cleanly', () => {
  const dragged = normalizeDragBox(80, 60, 50, 40);
  assert.equal(dragged.xPct, 50);
  assert.equal(dragged.yPct, 40);
  assert.equal(dragged.wPct, 30);
  assert.equal(dragged.hPct, 20);

  const clicked = normalizeDragBox(50, 50, 50.5, 50.5);
  assert.equal(clicked.wPct, 18);
  assert.equal(clicked.hPct, 7);

  const geminiBox = boxFromGeminiNormalized(120, 250, 200, 450);
  assert.equal(geminiBox.xPct, 25);
  assert.equal(geminiBox.yPct, 12);
  assert.equal(geminiBox.wPct, 20);
  assert.equal(geminiBox.hPct, 8);

  const padded = padEraseBox(geminiBox);
  assert.ok(padded.xPct < geminiBox.xPct);
  assert.ok(padded.yPct < geminiBox.yPct);
  assert.ok(padded.wPct > geminiBox.wPct);
  assert.ok(padded.hPct > geminiBox.hPct);
  assert.ok(padded.xPct + padded.wPct <= 100);
  assert.ok(padded.yPct + padded.hPct <= 100);
});

test('evaluateWrittenRepassoAnswer accepts accent differences and minor 1-char typos', () => {
  assert.equal(
    evaluateWrittenRepassoAnswer('epitelio pseudoestratificado', 'Epitélio Pseudoestratificado')
      .isCorrect,
    true
  );
  const close = evaluateWrittenRepassoAnswer('Mitocondra', 'Mitocôndria');
  assert.equal(close.isCorrect, true);
  assert.equal(close.isCloseMatch, true);

  assert.equal(
    evaluateWrittenRepassoAnswer('Complexo de Golgi', 'Retículo Endoplasmático').isCorrect,
    false
  );
});

test('buildFiveOptionsForSpot always produces 5 unique options using spot distractors and notebook materials', () => {
  const spot1: ImageOcclusionSpot = {
    id: 'sp-1',
    xPct: 10,
    yPct: 15,
    wPct: 20,
    hPct: 8,
    answer: 'Epitélio Simples Cúbico',
    distractors: ['Tecido Conjuntivo Frouxo', 'Cartilagem Hialina'],
  };
  const spot2: ImageOcclusionSpot = {
    id: 'sp-2',
    xPct: 40,
    yPct: 50,
    wPct: 20,
    hPct: 8,
    answer: 'Lâmina Basal',
    distractors: [],
  };

  const slide: ImageRepassoSlide = {
    id: 'sl-1',
    notebookId: 'nb-histo',
    title: 'Lâmina Rim',
    spots: [spot1, spot2],
    createdAtIso: '2026-11-28T10:00:00.000Z',
    updatedAtIso: '2026-11-28T10:00:00.000Z',
  };

  const notebook = {
    subject: 'Histologia',
    summaryMarkdown:
      '## Túbulo Contorcido Proximal\nRevestido por **Borda em Escova**.\n## Glomérulo Renal\nCapilares fenestrados.',
    keyTakeaways: ['Podócitos revestem capilares'],
  };

  const terms = extractMaterialCandidateTerms({
    notebook,
    sources: [{ title: 'Laminário.txt', content: 'Mácula Densa: região justa-glomerular' }],
    flashcards: [{ front: 'O que reveste o túbulo?', back: 'Células Cúbicas' }],
    slides: [slide],
  });
  assert.ok(terms.includes('Túbulo Contorcido Proximal'));
  assert.ok(terms.includes('Borda em Escova'));

  const result = buildFiveOptionsForSpot({
    spot: spot1,
    slides: [slide],
    notebook,
    sources: [{ title: 'Laminário.txt', content: 'Mácula Densa: região justa-glomerular' }],
    flashcards: [{ front: 'O que reveste o túbulo?', back: 'Células Cúbicas' }],
  });

  assert.equal(result.options.length, 5);
  assert.equal(new Set(result.options).size, 5);
  assert.equal(result.options[result.correctIndex], 'Epitélio Simples Cúbico');
  assert.ok(result.options.includes('Tecido Conjuntivo Frouxo'));
  assert.ok(result.options.includes('Lâmina Basal'));
});

test('computeRepassoSessionScore accurately tracks accuracy and missed spots', () => {
  const spots: ImageOcclusionSpot[] = [
    { id: '1', xPct: 10, yPct: 10, wPct: 15, hPct: 6, answer: 'A', distractors: [] },
    { id: '2', xPct: 30, yPct: 30, wPct: 15, hPct: 6, answer: 'B', distractors: [] },
    { id: '3', xPct: 50, yPct: 50, wPct: 15, hPct: 6, answer: 'C', distractors: [] },
  ];
  const score = computeRepassoSessionScore(spots, {
    '1': { spotId: '1', isCorrect: true, userAnswer: 'A' },
    '2': { spotId: '2', isCorrect: false, userAnswer: 'X' },
  });
  assert.equal(score.total, 3);
  assert.equal(score.answered, 2);
  assert.equal(score.correct, 1);
  assert.equal(score.accuracyPct, 50);
  assert.deepEqual(score.missedSpotIds, ['2']);
});

test('buildShuffledTranscribedBank deduplicates erased terms and maskAnswersInTranscription conceals only unanswered spots', () => {
  const spots: ImageOcclusionSpot[] = [
    { id: 's1', xPct: 10, yPct: 10, wPct: 20, hPct: 6, answer: 'Epitélio Simples', distractors: [] },
    { id: 's2', xPct: 10, yPct: 30, wPct: 20, hPct: 6, answer: 'Lâmina Basal', distractors: [] },
    { id: 's3', xPct: 10, yPct: 50, wPct: 20, hPct: 6, answer: 'epitelio simples', distractors: [] },
  ];

  const bank = buildShuffledTranscribedBank(spots, 'seed-1');
  assert.equal(bank.length, 2);
  assert.ok(bank.some((b) => b.answer === 'Epitélio Simples'));
  assert.ok(bank.some((b) => b.answer === 'Lâmina Basal'));

  const transcript = 'Na lâmina observamos o Epitélio Simples apoiado diretamente sobre a Lâmina Basal.';
  const maskedBefore = maskAnswersInTranscription(transcript, spots, {}, false);
  assert.ok(maskedBefore.includes('[ _____ #1 ]'));
  assert.ok(maskedBefore.includes('[ _____ #2 ]'));
  assert.equal(maskedBefore.includes('Lâmina Basal'), false);

  const maskedPartial = maskAnswersInTranscription(
    transcript,
    spots,
    { s1: { spotId: 's1', isCorrect: true, userAnswer: 'Epitélio Simples' } },
    false
  );
  assert.ok(maskedPartial.includes('Epitélio Simples'));
  assert.ok(maskedPartial.includes('[ _____ #2 ]'));

  const revealed = maskAnswersInTranscription(transcript, spots, {}, true);
  assert.equal(revealed, transcript);
});

test('buildMultiSlidePracticeQueue orders spots across only selected slides and respects error-retry filters', () => {
  const mkSlide = (id: string, title: string, answers: string[]): ImageRepassoSlide => ({
    id,
    notebookId: 'nb-1',
    title,
    spots: answers.map((answer, i) => ({
      id: `${id}-sp-${i + 1}`,
      xPct: 10,
      yPct: 10 + i * 20,
      wPct: 20,
      hPct: 8,
      answer,
      distractors: [],
    })),
    createdAtIso: '2026-11-29T00:00:00.000Z',
    updatedAtIso: '2026-11-29T00:00:00.000Z',
  });

  const s1 = mkSlide('sl-1', 'Pág 1', ['Córtex', 'Medula']);
  const s2 = mkSlide('sl-2', 'Pág 2', ['Cápsula']);
  const s3 = mkSlide('sl-3', 'Pág 3', ['Hilo']);

  const queue = buildMultiSlidePracticeQueue([s1, s2, s3], ['sl-1', 'sl-3']);
  assert.equal(queue.length, 3);
  assert.deepEqual(
    queue.map((e) => e.spot.answer),
    ['Córtex', 'Medula', 'Hilo']
  );
  assert.equal(queue[2].selectedSlideOrder, 2);
  assert.equal(queue[2].selectedSlideTotal, 2);

  const missedOnly = buildMultiSlidePracticeQueue([s1, s2, s3], ['sl-1', 'sl-3'], ['sl-3-sp-1']);
  assert.equal(missedOnly.length, 1);
  assert.equal(missedOnly[0].slideId, 'sl-3');
});
