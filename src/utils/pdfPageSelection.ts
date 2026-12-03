/**
 * Pure utilities for parsing, toggling, and summarizing custom PDF page selections.
 */

export function parsePageRangeSelection(input: string, maxPage: number): number[] {
  const safeMax = Math.max(1, Math.floor(maxPage));
  const raw = (input || '').trim();
  if (!raw) return [];

  const chosen = new Set<number>();
  const tokens = raw
    .split(/[,;\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  for (const token of tokens) {
    const rangeMatch = token.match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if (rangeMatch) {
      const a = Math.max(1, Math.min(safeMax, Number(rangeMatch[1])));
      const b = Math.max(1, Math.min(safeMax, Number(rangeMatch[2])));
      const start = Math.min(a, b);
      const end = Math.max(a, b);
      for (let p = start; p <= end; p += 1) {
        chosen.add(p);
      }
      continue;
    }

    const singleMatch = token.match(/^(\d+)$/);
    if (singleMatch) {
      const p = Number(singleMatch[1]);
      if (p >= 1 && p <= safeMax) {
        chosen.add(p);
      }
    }
  }

  return Array.from(chosen).sort((a, b) => a - b);
}

export function togglePageInSelection(
  currentSelected: number[],
  pageNumber: number,
  maxPage: number
): number[] {
  const safeMax = Math.max(1, Math.floor(maxPage));
  if (pageNumber < 1 || pageNumber > safeMax) {
    return currentSelected
      .filter((p) => p >= 1 && p <= safeMax)
      .sort((a, b) => a - b);
  }

  const set = new Set(
    currentSelected.filter((p) => p >= 1 && p <= safeMax)
  );
  if (set.has(pageNumber)) {
    set.delete(pageNumber);
  } else {
    set.add(pageNumber);
  }
  return Array.from(set).sort((a, b) => a - b);
}

export function formatPageSelectionList(pages: number[]): string {
  if (pages.length === 0) return '';
  const sorted = Array.from(new Set(pages)).sort((a, b) => a - b);
  const ranges: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];

  for (let i = 1; i <= sorted.length; i += 1) {
    const curr = sorted[i];
    if (curr === prev + 1) {
      prev = curr;
      continue;
    }
    if (start === prev) {
      ranges.push(`${start}`);
    } else {
      ranges.push(`${start}-${prev}`);
    }
    start = curr;
    prev = curr;
  }

  return ranges.join(', ');
}
