import type { PDFPageProxy } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  chunkNumberList,
  classifyExtractedPdfPages,
  mergePdfPageTexts,
  type ExtractedPdfPageText,
} from './pdfTextHelpers';

export { buildBoundedSourcesTextForRoute, chunkNumberList, classifyExtractedPdfPages, mergePdfPageTexts, type ExtractedPdfPageText } from './pdfTextHelpers';

export interface PdfExtractionProgress {
  phase: 'reading_pages' | 'ocr_batch' | 'done';
  current: number;
  total: number;
  message: string;
}

function reconstructPdfPageLines(items: unknown[]): string {
  const lines: string[] = [];
  let currentLine = '';

  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const str =
      'str' in item && typeof (item as { str: unknown }).str === 'string'
        ? (item as { str: string }).str
        : '';
    const hasEol =
      'hasEOL' in item && Boolean((item as { hasEOL?: unknown }).hasEOL);

    if (str) {
      if (currentLine && !currentLine.endsWith(' ') && !str.startsWith(' ')) {
        currentLine += ' ';
      }
      currentLine += str;
    }

    if (hasEol) {
      const cleanedLine = currentLine.replace(/[ \t]+/g, ' ').trim();
      if (cleanedLine) {
        lines.push(cleanedLine);
      }
      currentLine = '';
    }
  }

  const tail = currentLine.replace(/[ \t]+/g, ' ').trim();
  if (tail) {
    lines.push(tail);
  }

  return lines.join('\n').trim();
}

async function renderPdfPageToJpegBase64(
  page: PDFPageProxy,
  maxDim = 1280,
  jpegQuality = 0.78
): Promise<{ mimeType: string; base64Data: string }> {
  const baseViewport = page.getViewport({ scale: 1 });
  const longestSide = Math.max(baseViewport.width, baseViewport.height, 1);
  const scale = Math.min(2.0, Math.max(0.8, maxDim / longestSide));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));

  const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
  if (!ctx) {
    throw new Error('Falha ao inicializar canvas para leitura de página PDF.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvas: null,
    canvasContext: ctx,
    viewport,
  }).promise;

  const dataUrl = canvas.toDataURL('image/jpeg', jpegQuality);
  canvas.width = 0;
  canvas.height = 0;

  const base64Data = dataUrl.split(',')[1] ?? '';
  return {
    mimeType: 'image/jpeg',
    base64Data,
  };
}

export async function extractPdfContentClientFirst(
  file: File,
  options?: {
    onProgress?: (progress: PdfExtractionProgress) => void;
  }
): Promise<{
  text: string;
  totalPages: number;
  usedOcrPages: number;
}> {
  const pdfjsLib = await import('pdfjs-dist');
  if (pdfjsLib.GlobalWorkerOptions.workerSrc !== pdfWorkerUrl) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  }

  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;
  const totalPages = pdf.numPages;

  const pageMap = new Map<number, string>();
  const extractedPages: ExtractedPdfPageText[] = [];
  let usedOcrPages = 0;

  try {
    for (let pageNum = 1; pageNum <= totalPages; pageNum += 1) {
      if (pageNum === 1 || pageNum % 5 === 0 || pageNum === totalPages) {
        options?.onProgress?.({
          phase: 'reading_pages',
          current: pageNum,
          total: totalPages,
          message: `Lendo página ${pageNum} de ${totalPages} do PDF...`,
        });
      }

      const page = await pdf.getPage(pageNum);
      try {
        const textContent = await page.getTextContent();
        const text = reconstructPdfPageLines(textContent.items);
        extractedPages.push({ pageNumber: pageNum, text });
        if (text) {
          pageMap.set(pageNum, text);
        }
      } finally {
        page.cleanup();
      }
    }

    const { sparsePageNumbers } = classifyExtractedPdfPages(extractedPages, 45);

    // Run compact chunked visual OCR ONLY for sparse/scanned/diagram pages (batches of 4 pages < 3 MB each)
    if (
      sparsePageNumbers.length > 0 &&
      typeof document !== 'undefined' &&
      typeof fetch !== 'undefined'
    ) {
      const batches = chunkNumberList(sparsePageNumbers, 4);
      let processedSparse = 0;

      for (const batch of batches) {
        options?.onProgress?.({
          phase: 'ocr_batch',
          current: processedSparse + 1,
          total: sparsePageNumbers.length,
          message: `Analisando páginas visuais/escaneadas (${processedSparse + 1}–${Math.min(
            sparsePageNumbers.length,
            processedSparse + batch.length
          )} de ${sparsePageNumbers.length})...`,
        });

        const payloadPages: Array<{
          pageNumber: number;
          mimeType: string;
          base64Data: string;
        }> = [];

        for (const pageNum of batch) {
          const page = await pdf.getPage(pageNum);
          try {
            const rendered = await renderPdfPageToJpegBase64(page, 1280, 0.78);
            if (rendered.base64Data) {
              payloadPages.push({
                pageNumber: pageNum,
                mimeType: rendered.mimeType,
                base64Data: rendered.base64Data,
              });
            }
          } finally {
            page.cleanup();
          }
        }

        if (payloadPages.length > 0) {
          try {
            const res = await fetch('/api/sources/extract-pdf-pages', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                fileName: file.name,
                pages: payloadPages,
              }),
            });
            if (res.ok) {
              const data = (await res.json()) as {
                pages?: Array<{ pageNumber: number; text: string }>;
              };
              for (const item of data.pages ?? []) {
                const ocrText = (item.text ?? '').trim();
                if (ocrText) {
                  const existing = pageMap.get(item.pageNumber)?.trim() ?? '';
                  pageMap.set(
                    item.pageNumber,
                    existing ? `${existing}\n\n${ocrText}` : ocrText
                  );
                  usedOcrPages += 1;
                }
              }
            }
          } catch {
            // Continue smoothly if network is unavailable or one batch fails
          }
        }

        processedSparse += batch.length;
      }
    }

    options?.onProgress?.({
      phase: 'done',
      current: totalPages,
      total: totalPages,
      message: `PDF processado (${totalPages} páginas).`,
    });

    return {
      text: mergePdfPageTexts(totalPages, pageMap),
      totalPages,
      usedOcrPages,
    };
  } finally {
    void Promise.resolve()
      .then(() => pdf.cleanup())
      .catch(() => {})
      .finally(() => {
        void Promise.resolve()
          .then(() => loadingTask.destroy())
          .catch(() => {});
      });
  }
}
