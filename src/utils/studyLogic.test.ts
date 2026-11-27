import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  calculateNextSm2Review,
  calculateNotebookMastery,
  findOptimalReviewSlots,
} from './spacedRepetition';
import { encodeWavToMp3, parseWavHeader } from './audioMp3';
import { extractPptxSlidesText } from './fileParser';
import { createSeedNotebooks } from './seedData';

function createSyntheticWav(sampleRate = 24000, durationSec = 0.25): Uint8Array {
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataBytes = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  for (let i = 0; i < numSamples; i += 1) {
    const sample = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 12000;
    view.setInt16(44 + i * 2, Math.round(sample), true);
  }

  return new Uint8Array(buffer);
}

test('SM-2 spaced repetition advances interval and resets cleanly on failure', () => {
  const now = new Date('2026-11-25T10:00:00.000Z');
  const firstGood = calculateNextSm2Review(
    { easeFactor: 2.5, intervalDays: 1, repetitions: 0 },
    2,
    now
  );
  assert.equal(firstGood.repetitions, 1);
  assert.equal(firstGood.intervalDays, 1);

  const secondGood = calculateNextSm2Review(firstGood, 2, now);
  assert.equal(secondGood.repetitions, 2);
  assert.equal(secondGood.intervalDays, 6);

  const thirdEasy = calculateNextSm2Review(secondGood, 3, now);
  assert.equal(thirdEasy.repetitions, 3);
  assert.ok(thirdEasy.intervalDays >= 14);

  const lapsed = calculateNextSm2Review(thirdEasy, 0, now);
  assert.equal(lapsed.repetitions, 0);
  assert.equal(lapsed.intervalDays, 1);
});

test('Optimal calendar slot finder avoids busy events', () => {
  const baseDate = new Date(2026, 10, 25, 8, 0, 0); // Local Nov 25 2026
  const busyStart = new Date(2026, 10, 26, 9, 0, 0).toISOString();
  const busyEnd = new Date(2026, 10, 26, 10, 30, 0).toISOString();

  const slots = findOptimalReviewSlots({
    notebookTitle: 'Neurociência',
    baseDate,
    durationMinutes: 45,
    preferredStartHour: 9,
    preferredEndHour: 18,
    dayOffsets: [1, 3],
    existingEvents: [
      {
        id: 'ev-1',
        summary: 'Reunião',
        startIso: busyStart,
        endIso: busyEnd,
      },
    ],
  });

  assert.equal(slots.length, 2);
  const firstSlotStart = new Date(slots[0].startIso).getTime();
  assert.ok(firstSlotStart >= new Date(busyEnd).getTime());
});

test('WAV to MP3 encoder produces valid MPEG audio frames', () => {
  const wav = createSyntheticWav(24000, 0.25);
  const meta = parseWavHeader(wav);
  assert.equal(meta.sampleRate, 24000);
  assert.equal(meta.numChannels, 1);

  const mp3 = encodeWavToMp3(wav, 128);
  assert.ok(mp3.length > 500);
  // MPEG frame sync starts with 0xFF 0xFB or 0xFF 0xF3
  assert.equal(mp3[0], 0xff);
});

test('PPTX slide extractor extracts ordered slide text', async () => {
  const zip = new JSZip();
  zip.file(
    'ppt/slides/slide2.xml',
    '<p:sld><a:t>Segundo Slide</a:t><a:t>Conteúdo B</a:t></p:sld>'
  );
  zip.file(
    'ppt/slides/slide1.xml',
    '<p:sld><a:t>Primeiro Slide</a:t><a:t>Introdução &amp; Conceitos</a:t></p:sld>'
  );
  const buffer = await zip.generateAsync({ type: 'arraybuffer' });
  const text = await extractPptxSlidesText(buffer);

  assert.ok(text.startsWith('Slide 1: Primeiro Slide Introdução & Conceitos'));
  assert.ok(text.includes('Slide 2: Segundo Slide Conteúdo B'));
});

test('Notebook mastery calculation reflects flashcards and quiz scores', () => {
  const [bundle] = createSeedNotebooks(new Date('2026-11-25T12:00:00.000Z'));
  const stats = calculateNotebookMastery(
    bundle.flashcards,
    bundle.quizzes.map((q) => ({ ...q, lastScore: 3 })),
    new Date('2026-11-25T12:00:00.000Z')
  );
  assert.equal(stats.dueCardsCount, 2);
  assert.equal(stats.masteredCardsCount, 1);
  assert.equal(stats.averageQuizPercent, 100);
  assert.ok(stats.masteryPercent > 50);
});
