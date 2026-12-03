import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  createEmbeddedImageKey,
  rawPdfPixelDataToRgba,
  type EmbeddedPdfImageRef,
} from './pdfImageHelpers';

export type { EmbeddedPdfImageRef } from './pdfImageHelpers';

export interface PdfPagePreview {
  pageNumber: number;
  thumbDataUrl: string;
  snippet: string;
}

export interface EmbeddedPdfImagePreview {
  ref: EmbeddedPdfImageRef;
  thumbDataUrl: string;
}

export interface RenderedPdfSlidePage {
  pageNumber: number;
  totalPages: number;
  title: string;
  dataUrl: string;
  pageTextHint: string;
  embeddedImageId?: string;
}

interface PdfDecodedImageObject {
  width?: number;
  height?: number;
  bitmap?: ImageBitmap | HTMLImageElement | HTMLCanvasElement;
  data?: Uint8ClampedArray | Uint8Array;
}

async function yieldToMainThread(): Promise<void> {
  await new Promise<void>((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

async function loadPdfDocument(fileOrBytes: File | Uint8Array) {
  if (typeof document === 'undefined') {
    throw new Error('Renderização de PDF requer um navegador.');
  }

  const pdfjsLib = await import('pdfjs-dist');
  if (pdfjsLib.GlobalWorkerOptions.workerSrc !== pdfWorkerUrl) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  }

  const data =
    fileOrBytes instanceof Uint8Array
      ? new Uint8Array(fileOrBytes)
      : new Uint8Array(await fileOrBytes.arrayBuffer());
  const loadingTask = pdfjsLib.getDocument({ data });
  const pdf = await loadingTask.promise;
  return { pdfjsLib, loadingTask, pdf };
}

async function resolvePdfObject(
  store: { get: (id: string, cb?: (data: unknown) => void, errCb?: (reason: unknown) => void) => unknown },
  objName: string,
  timeoutMs = 4000
): Promise<PdfDecodedImageObject | null> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, timeoutMs);

    try {
      store.get(
        objName,
        (data: unknown) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          resolve((data as PdfDecodedImageObject) ?? null);
        },
        () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          resolve(null);
        }
      );
    } catch {
      if (!settled) {
        settled = true;
        window.clearTimeout(timer);
        resolve(null);
      }
    }
  });
}

function drawDecodedImageToCanvas(
  img: PdfDecodedImageObject,
  maxDim?: number
): HTMLCanvasElement | null {
  const srcW = Math.max(0, Math.round(img.width ?? (img.bitmap ? (img.bitmap as { width?: number }).width ?? 0 : 0)));
  const srcH = Math.max(0, Math.round(img.height ?? (img.bitmap ? (img.bitmap as { height?: number }).height ?? 0 : 0)));
  if (srcW <= 0 || srcH <= 0) return null;

  const rawCanvas = document.createElement('canvas');
  rawCanvas.width = srcW;
  rawCanvas.height = srcH;
  const rawCtx = rawCanvas.getContext('2d', { willReadFrequently: true });
  if (!rawCtx) return null;

  if (img.bitmap) {
    rawCtx.drawImage(img.bitmap as CanvasImageSource, 0, 0, srcW, srcH);
  } else if (img.data) {
    const rgba = rawPdfPixelDataToRgba(img.data, srcW, srcH);
    const imageData = rawCtx.createImageData(srcW, srcH);
    imageData.data.set(rgba);
    rawCtx.putImageData(imageData, 0, 0);
  } else {
    return null;
  }

  if (!maxDim || Math.max(srcW, srcH) <= maxDim) {
    return rawCanvas;
  }

  const scale = maxDim / Math.max(srcW, srcH);
  const outW = Math.max(1, Math.round(srcW * scale));
  const outH = Math.max(1, Math.round(srcH * scale));
  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d', { willReadFrequently: true, alpha: false });
  if (!outCtx) return rawCanvas;
  outCtx.fillStyle = '#ffffff';
  outCtx.fillRect(0, 0, outW, outH);
  outCtx.drawImage(rawCanvas, 0, 0, outW, outH);
  rawCanvas.width = 0;
  rawCanvas.height = 0;
  return outCanvas;
}

export interface PdfDocumentSession {
  totalPdfPages: number;
  baseTitle: string;
  scanEmbeddedImages: (options?: {
    minDim?: number;
    onProgress?: (page: number, total: number, foundCount: number) => void;
  }) => Promise<EmbeddedPdfImageRef[]>;
  renderEmbeddedImagePreviews: (
    refs: EmbeddedPdfImageRef[],
    thumbMaxDim?: number
  ) => Promise<EmbeddedPdfImagePreview[]>;
  renderEmbeddedImage: (
    ref: EmbeddedPdfImageRef,
    options?: {
      maxDim?: number;
      jpegQuality?: number;
    }
  ) => Promise<RenderedPdfSlidePage | null>;
  renderPreviewWindow: (
    startPage: number,
    pageCount?: number,
    thumbMaxDim?: number
  ) => Promise<PdfPagePreview[]>;
  renderSelectedPages: (
    pageNumbers: number[],
    options?: {
      maxDim?: number;
      jpegQuality?: number;
      onProgress?: (completedCount: number, totalSelected: number, currentPageNumber: number) => void;
    }
  ) => Promise<RenderedPdfSlidePage[]>;
  close: () => void;
}

export async function openPdfDocumentSession(file: File): Promise<PdfDocumentSession> {
  const { pdfjsLib, loadingTask, pdf } = await loadPdfDocument(file);
  const totalPdfPages = pdf.numPages;
  const baseTitle = file.name.replace(/\.pdf$/i, '').trim() || 'Documento PDF';
  let closed = false;

  const renderPageToCanvas = async (
    pageNum: number,
    targetMaxDim: number,
    jpegQuality: number,
    minScale: number,
    maxScale: number
  ): Promise<{ dataUrl: string; pageTextHint: string }> => {
    const page = await pdf.getPage(pageNum);
    const pageTextHint = await extractPageHint(page);
    const baseViewport = page.getViewport({ scale: 1 });
    const longestSide = Math.max(baseViewport.width, baseViewport.height, 1);
    const scale = Math.min(maxScale, Math.max(minScale, targetMaxDim / longestSide));
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));

    const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
    if (!ctx) {
      throw new Error('Falha ao inicializar prévia de páginas do PDF.');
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
    return { dataUrl, pageTextHint };
  };

  const renderSingleEmbeddedRef = async (
    ref: EmbeddedPdfImageRef,
    maxDim: number,
    jpegQuality: number
  ): Promise<{ dataUrl: string; pageTextHint: string } | null> => {
    const page = await pdf.getPage(ref.pageNumber);
    try {
      await page.getOperatorList();
      const store = ref.name.startsWith('g_') ? page.commonObjs : page.objs;
      const decoded = await resolvePdfObject(
        store as unknown as {
          get: (id: string, cb?: (data: unknown) => void, errCb?: (reason: unknown) => void) => unknown;
        },
        ref.name
      );
      if (!decoded) return null;
      const canvas = drawDecodedImageToCanvas(decoded, maxDim);
      if (!canvas) return null;
      const dataUrl = canvas.toDataURL('image/jpeg', jpegQuality);
      canvas.width = 0;
      canvas.height = 0;
      const pageTextHint = await extractPageHint(page);
      return { dataUrl, pageTextHint };
    } catch {
      return null;
    }
  };

  return {
    totalPdfPages,
    baseTitle,
    async scanEmbeddedImages(options) {
      if (closed) {
        throw new Error('Sessão do PDF foi encerrada.');
      }
      const minDim = options?.minDim ?? 80;
      const images: EmbeddedPdfImageRef[] = [];
      const seen = new Set<string>();
      const targetOp = pdfjsLib.OPS.paintImageXObject;

      for (let p = 1; p <= totalPdfPages; p += 1) {
        if (closed) break;
        const page = await pdf.getPage(p);
        const ops = await page.getOperatorList();
        for (let i = 0; i < ops.fnArray.length; i += 1) {
          if (ops.fnArray[i] !== targetOp) continue;
          const args = ops.argsArray[i] as unknown[];
          const objName = typeof args?.[0] === 'string' ? args[0] : '';
          if (!objName) continue;

          const key = createEmbeddedImageKey(p, objName);
          if (seen.has(key)) continue;

          let w = typeof args?.[1] === 'number' ? Math.round(args[1]) : 0;
          let h = typeof args?.[2] === 'number' ? Math.round(args[2]) : 0;

          if (w <= 0 || h <= 0) {
            const store = objName.startsWith('g_') ? page.commonObjs : page.objs;
            const decoded = await resolvePdfObject(
              store as unknown as {
                get: (id: string, cb?: (data: unknown) => void, errCb?: (reason: unknown) => void) => unknown;
              },
              objName,
              1500
            );
            w = Math.round(
              decoded?.width ??
                (decoded?.bitmap ? (decoded.bitmap as { width?: number }).width ?? 0 : 0)
            );
            h = Math.round(
              decoded?.height ??
                (decoded?.bitmap ? (decoded.bitmap as { height?: number }).height ?? 0 : 0)
            );
          }

          if (w < minDim || h < minDim) continue;
          seen.add(key);
          images.push({
            id: key,
            pageNumber: p,
            name: objName,
            width: w,
            height: h,
          });
        }

        if (p === 1 || p % 5 === 0 || p === totalPdfPages) {
          options?.onProgress?.(p, totalPdfPages, images.length);
          await yieldToMainThread();
        }
      }

      return images;
    },
    async renderEmbeddedImagePreviews(refs, thumbMaxDim = 340) {
      if (closed) {
        throw new Error('Sessão do PDF foi encerrada.');
      }
      const previews: EmbeddedPdfImagePreview[] = [];
      for (let i = 0; i < refs.length; i += 1) {
        if (closed) break;
        const ref = refs[i];
        const rendered = await renderSingleEmbeddedRef(ref, thumbMaxDim, 0.72);
        if (rendered?.dataUrl) {
          previews.push({ ref, thumbDataUrl: rendered.dataUrl });
        }
        if ((i + 1) % 4 === 0) {
          await yieldToMainThread();
        }
      }
      return previews;
    },
    async renderEmbeddedImage(ref, options) {
      if (closed) {
        throw new Error('Sessão do PDF foi encerrada.');
      }
      const maxDim = options?.maxDim ?? 1800;
      const jpegQuality = options?.jpegQuality ?? 0.9;
      const rendered = await renderSingleEmbeddedRef(ref, maxDim, jpegQuality);
      if (!rendered) return null;
      return {
        pageNumber: ref.pageNumber,
        totalPages: totalPdfPages,
        title: `${baseTitle} · Pág. ${ref.pageNumber} (${ref.width}×${ref.height})`,
        dataUrl: rendered.dataUrl,
        pageTextHint: rendered.pageTextHint,
        embeddedImageId: ref.id,
      };
    },
    async renderPreviewWindow(startPage: number, pageCount = 24, thumbMaxDim = 340) {
      if (closed) {
        throw new Error('Sessão do PDF foi encerrada.');
      }
      const safeStart = Math.max(1, Math.min(totalPdfPages, startPage));
      const safeEnd = Math.min(totalPdfPages, safeStart + Math.max(1, pageCount) - 1);
      const previews: PdfPagePreview[] = [];

      for (let pageNum = safeStart; pageNum <= safeEnd; pageNum += 1) {
        if (closed) break;
        try {
          const rendered = await Promise.race([
            renderPageToCanvas(pageNum, thumbMaxDim, 0.72, 0.28, 1.1),
            new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 12000)),
          ]);
          if (rendered) {
            previews.push({
              pageNumber: pageNum,
              thumbDataUrl: rendered.dataUrl,
              snippet: rendered.pageTextHint.slice(0, 120),
            });
          }
        } catch {
          // Keep remaining previews loading even if a single page fails
        }
        if ((pageNum - safeStart + 1) % 4 === 0) {
          await yieldToMainThread();
        }
      }
      return previews;
    },
    async renderSelectedPages(pageNumbers, options) {
      if (closed) {
        throw new Error('Sessão do PDF foi encerrada.');
      }
      const maxDim = options?.maxDim ?? 1600;
      const jpegQuality = options?.jpegQuality ?? 0.88;
      const validPages = Array.from(
        new Set(
          pageNumbers
            .map((n) => Math.floor(n))
            .filter((n) => n >= 1 && n <= totalPdfPages)
        )
      ).sort((a, b) => a - b);

      const rendered: RenderedPdfSlidePage[] = [];
      for (let i = 0; i < validPages.length; i += 1) {
        if (closed) break;
        const pageNum = validPages[i];
        options?.onProgress?.(i + 1, validPages.length, pageNum);
        const { dataUrl, pageTextHint } = await renderPageToCanvas(
          pageNum,
          maxDim,
          jpegQuality,
          1.1,
          2.2
        );
        rendered.push({
          pageNumber: pageNum,
          totalPages: totalPdfPages,
          title:
            totalPdfPages > 1
              ? `${baseTitle} · Pág. ${pageNum}`
              : baseTitle,
          dataUrl,
          pageTextHint,
        });
        if ((i + 1) % 3 === 0) {
          await yieldToMainThread();
        }
      }
      return rendered;
    },
    close() {
      if (closed) return;
      closed = true;
      void Promise.resolve()
        .then(() => pdf.cleanup())
        .catch(() => {})
        .finally(() => {
          void Promise.resolve()
            .then(() => loadingTask.destroy())
            .catch(() => {});
        });
    },
  };
}

async function extractPageHint(page: { getTextContent: () => Promise<{ items: unknown[] }> }): Promise<string> {
  try {
    const textContent = await page.getTextContent();
    return textContent.items
      .map((item) =>
        item && typeof item === 'object' && 'str' in item && typeof (item as { str: unknown }).str === 'string'
          ? (item as { str: string }).str
          : ''
      )
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 6000);
  } catch {
    return '';
  }
}

export async function inspectPdfPagesRange(
  file: File,
  options?: {
    startPage?: number;
    pageCount?: number;
    thumbMaxDim?: number;
    onProgress?: (page: number, total: number) => void;
  }
): Promise<{
  previews: PdfPagePreview[];
  totalPdfPages: number;
  startPage: number;
  endPage: number;
}> {
  const session = await openPdfDocumentSession(file);
  const totalPdfPages = session.totalPdfPages;
  const pageCount = Math.max(1, options?.pageCount ?? 24);
  const startPage = Math.max(1, Math.min(totalPdfPages, options?.startPage ?? 1));
  const endPage = Math.min(totalPdfPages, startPage + pageCount - 1);
  try {
    const previews = await session.renderPreviewWindow(
      startPage,
      pageCount,
      options?.thumbMaxDim ?? 340
    );
    options?.onProgress?.(previews.length, previews.length);
    return { previews, totalPdfPages, startPage, endPage };
  } finally {
    session.close();
  }
}

export async function inspectPdfPagesPreview(
  file: File,
  options?: {
    maxPreviewPages?: number;
    thumbMaxDim?: number;
    onProgress?: (page: number, total: number) => void;
  }
): Promise<{ previews: PdfPagePreview[]; totalPdfPages: number }> {
  const { previews, totalPdfPages } = await inspectPdfPagesRange(file, {
    startPage: 1,
    pageCount: options?.maxPreviewPages ?? 24,
    thumbMaxDim: options?.thumbMaxDim,
    onProgress: options?.onProgress,
  });
  return { previews, totalPdfPages };
}

export async function renderSelectedPdfPages(
  file: File,
  pageNumbers: number[],
  options?: {
    maxDim?: number;
    jpegQuality?: number;
    onProgress?: (completedCount: number, totalSelected: number, currentPageNumber: number) => void;
  }
): Promise<{ pages: RenderedPdfSlidePage[]; totalPdfPages: number }> {
  const session = await openPdfDocumentSession(file);
  try {
    const pages = await session.renderSelectedPages(pageNumbers, options);
    return { pages, totalPdfPages: session.totalPdfPages };
  } finally {
    session.close();
  }
}

export async function renderPdfFileToSlides(
  file: File,
  options?: {
    maxPages?: number;
    maxDim?: number;
    jpegQuality?: number;
    onProgress?: (page: number, total: number) => void;
  }
): Promise<{ pages: RenderedPdfSlidePage[]; totalPdfPages: number }> {
  const session = await openPdfDocumentSession(file);
  try {
    const count = options?.maxPages
      ? Math.max(1, Math.min(session.totalPdfPages, options.maxPages))
      : session.totalPdfPages;
    const initialNumbers = Array.from({ length: count }, (_, idx) => idx + 1);
    const pages = await session.renderSelectedPages(initialNumbers, {
      maxDim: options?.maxDim,
      jpegQuality: options?.jpegQuality,
      onProgress: (completed, totalSelected) => {
        options?.onProgress?.(completed, totalSelected);
      },
    });
    return { pages, totalPdfPages: session.totalPdfPages };
  } finally {
    session.close();
  }
}
