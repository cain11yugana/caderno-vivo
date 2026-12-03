import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createEmbeddedImageKey,
  nextSorteadorDraw,
  rawPdfPixelDataToRgba,
} from './pdfImageHelpers.ts';

test('createEmbeddedImageKey deduplicates global g_ objects across pages and scopes local ones', () => {
  assert.equal(createEmbeddedImageKey(1, 'g_d0_f1'), 'g_d0_f1');
  assert.equal(createEmbeddedImageKey(14, 'g_d0_f1'), 'g_d0_f1');
  assert.equal(createEmbeddedImageKey(2, 'img_p2_1'), '2:img_p2_1');
  assert.equal(createEmbeddedImageKey(3, 'img_p2_1'), '3:img_p2_1');
});

test('nextSorteadorDraw draws without repeating until pool empties, then refills', () => {
  const items = [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
    { id: 'c', label: 'C' },
  ];

  const first = nextSorteadorDraw({
    items,
    remainingIds: ['a', 'b', 'c'],
    allowRepeat: false,
    getId: (i) => i.id,
    randomFraction: () => 0,
  });
  assert.equal(first.picked?.id, 'a');
  assert.deepEqual(first.nextRemainingIds, ['b', 'c']);
  assert.equal(first.remainingCount, 2);

  const second = nextSorteadorDraw({
    items,
    remainingIds: first.nextRemainingIds,
    allowRepeat: false,
    getId: (i) => i.id,
    randomFraction: () => 0.99,
  });
  assert.equal(second.picked?.id, 'c');
  assert.deepEqual(second.nextRemainingIds, ['b']);

  const third = nextSorteadorDraw({
    items,
    remainingIds: second.nextRemainingIds,
    allowRepeat: false,
    getId: (i) => i.id,
    randomFraction: () => 0,
  });
  assert.equal(third.picked?.id, 'b');
  assert.deepEqual(third.nextRemainingIds, []);

  // Empty pool automatically refills cleanly for next round
  const resetRound = nextSorteadorDraw({
    items,
    remainingIds: third.nextRemainingIds,
    allowRepeat: false,
    getId: (i) => i.id,
    randomFraction: () => 0.5,
  });
  assert.equal(resetRound.picked?.id, 'b');
  assert.equal(resetRound.remainingCount, 2);
});

test('nextSorteadorDraw preserves full pool when allowRepeat is true', () => {
  const items = [{ id: '1' }, { id: '2' }];
  const draw = nextSorteadorDraw({
    items,
    remainingIds: ['1'],
    allowRepeat: true,
    getId: (i) => i.id,
    randomFraction: () => 0.9,
  });
  assert.equal(draw.picked?.id, '2');
  assert.equal(draw.remainingCount, 2);
});

test('rawPdfPixelDataToRgba expands RGB and 1-bit pixel buffers to RGBA cleanly', () => {
  const rgb = new Uint8Array([10, 20, 30, 40, 50, 60]);
  const rgbaFromRgb = rawPdfPixelDataToRgba(rgb, 2, 1);
  assert.deepEqual(Array.from(rgbaFromRgb), [10, 20, 30, 255, 40, 50, 60, 255]);

  // 1-bit buffer: 0b10000000 -> first pixel white, second pixel black
  const oneBit = new Uint8Array([0b10000000]);
  const rgbaFromBits = rawPdfPixelDataToRgba(oneBit, 2, 1);
  assert.deepEqual(Array.from(rgbaFromBits), [255, 255, 255, 255, 0, 0, 0, 255]);
});
