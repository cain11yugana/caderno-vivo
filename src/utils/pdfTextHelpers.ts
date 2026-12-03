export interface ExtractedPdfPageText {
  pageNumber: number;
  text: string;
}

export function classifyExtractedPdfPages(
  pages: ExtractedPdfPageText[],
  minCharsThreshold = 45
): {
  pagesWithText: ExtractedPdfPageText[];
  sparsePageNumbers: number[];
  totalChars: number;
} {
  const pagesWithText: ExtractedPdfPageText[] = [];
  const sparsePageNumbers: number[] = [];
  let totalChars = 0;

  for (const page of pages) {
    const clean = (page.text || '').replace(/\s+/g, ' ').trim();
    totalChars += clean.length;
    if (clean.length >= minCharsThreshold) {
      pagesWithText.push({ pageNumber: page.pageNumber, text: page.text.trim() });
    } else {
      if (clean.length > 0) {
        pagesWithText.push({ pageNumber: page.pageNumber, text: page.text.trim() });
      }
      sparsePageNumbers.push(page.pageNumber);
    }
  }

  return { pagesWithText, sparsePageNumbers, totalChars };
}

export function chunkNumberList<T>(items: T[], batchSize: number): T[][] {
  const safeSize = Math.max(1, Math.floor(batchSize));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    chunks.push(items.slice(i, i + safeSize));
  }
  return chunks;
}

export function mergePdfPageTexts(
  totalPages: number,
  pageMap: ReadonlyMap<number, string>
): string {
  const sections: string[] = [];
  const maxPage = Math.max(totalPages, ...Array.from(pageMap.keys()), 0);
  for (let p = 1; p <= maxPage; p += 1) {
    const txt = (pageMap.get(p) ?? '').trim();
    if (!txt) continue;
    if (maxPage > 1) {
      sections.push(`--- Página ${p} ---\n${txt}`);
    } else {
      sections.push(txt);
    }
  }
  return sections.join('\n\n').trim();
}

export function buildBoundedSourcesTextForRoute(
  rawText: string,
  maxChars = 120000
): string {
  const clean = (rawText || '').replace(/\r\n/g, '\n').trim();
  if (clean.length <= maxChars) return clean;
  if (maxChars <= 200) return clean.slice(0, maxChars);

  // Sample evenly across beginning, middle segments, and end so giant books retain full-scope context
  const sliceCount = 5;
  const perSliceBudget = Math.floor((maxChars - 300) / sliceCount);
  const step = Math.floor((clean.length - perSliceBudget) / (sliceCount - 1));
  const parts: string[] = [];

  for (let i = 0; i < sliceCount; i += 1) {
    const start = Math.min(Math.max(0, i * step), Math.max(0, clean.length - perSliceBudget));
    const segment = clean.slice(start, start + perSliceBudget).trim();
    if (segment) {
      parts.push(`[Trecho ${i + 1}/${sliceCount} do material]\n${segment}`);
    }
  }

  return parts.join('\n\n').slice(0, maxChars).trim();
}
