import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatPageSelectionList,
  parsePageRangeSelection,
  togglePageInSelection,
} from './pdfPageSelection.ts';

test('parsePageRangeSelection parses ranges, single pages, and reversed ranges cleanly', () => {
  assert.deepEqual(parsePageRangeSelection('1-3, 5, 9-7', 10), [1, 2, 3, 5, 7, 8, 9]);
  assert.deepEqual(parsePageRangeSelection('2; 4 4, 99, 0', 6), [2, 4]);
  assert.deepEqual(parsePageRangeSelection('  ', 5), []);
});

test('togglePageInSelection adds and removes pages in ascending order', () => {
  assert.deepEqual(togglePageInSelection([1, 3], 2, 5), [1, 2, 3]);
  assert.deepEqual(togglePageInSelection([1, 2, 3], 2, 5), [1, 3]);
  assert.deepEqual(togglePageInSelection([1, 3], 9, 5), [1, 3]);
});

test('formatPageSelectionList collapses consecutive pages into compact ranges', () => {
  assert.equal(formatPageSelectionList([1, 2, 3, 5, 7, 8]), '1-3, 5, 7-8');
  assert.equal(formatPageSelectionList([]), '');
});
