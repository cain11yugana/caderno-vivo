export interface EmbeddedPdfImageRef {
  id: string;
  pageNumber: number;
  name: string;
  width: number;
  height: number;
}

export type PdfSorteadorMode = 'img' | 'page';

export function createEmbeddedImageKey(pageNumber: number, objName: string): string {
  return objName.startsWith('g_') ? objName : `${pageNumber}:${objName}`;
}

export function cryptoRandomIndex(length: number, randomFraction?: () => number): number {
  if (length <= 1) return 0;
  if (randomFraction) {
    const raw = Math.floor(randomFraction() * length);
    return Math.max(0, Math.min(length - 1, raw));
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return arr[0] % length;
  }
  return Math.floor(Math.random() * length) % length;
}

export function nextSorteadorDraw<T>(params: {
  items: readonly T[];
  remainingIds: readonly string[];
  allowRepeat: boolean;
  getId: (item: T) => string;
  randomFraction?: () => number;
}): {
  picked: T | null;
  nextRemainingIds: string[];
  remainingCount: number;
} {
  const { items, allowRepeat, getId, randomFraction } = params;
  if (items.length === 0) {
    return { picked: null, nextRemainingIds: [], remainingCount: 0 };
  }

  if (allowRepeat) {
    const idx = cryptoRandomIndex(items.length, randomFraction);
    return {
      picked: items[idx],
      nextRemainingIds: params.remainingIds.length > 0
        ? [...params.remainingIds]
        : items.map(getId),
      remainingCount: items.length,
    };
  }

  const itemById = new Map<string, T>();
  for (const item of items) {
    itemById.set(getId(item), item);
  }

  let poolIds = params.remainingIds.filter((id) => itemById.has(id));
  if (poolIds.length === 0) {
    poolIds = items.map(getId);
  }

  const pickIdx = cryptoRandomIndex(poolIds.length, randomFraction);
  const pickedId = poolIds[pickIdx];
  const nextRemainingIds = poolIds.filter((_, idx) => idx !== pickIdx);

  return {
    picked: itemById.get(pickedId) ?? items[0],
    nextRemainingIds,
    remainingCount: nextRemainingIds.length,
  };
}

/**
 * Converts PDF.js decoded image pixel buffers (RGBA 4-channel, RGB 3-channel,
 * or 1-bit monochrome mask/bitmap) into tightly packed RGBA ImageData bytes.
 */
export function rawPdfPixelDataToRgba(
  data: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): Uint8ClampedArray {
  const pixelCount = Math.max(0, width) * Math.max(0, height);
  const out = new Uint8ClampedArray(pixelCount * 4);
  if (pixelCount === 0) return out;

  if (data.length === out.length) {
    out.set(data);
    return out;
  }

  if (data.length === pixelCount * 3) {
    for (let i = 0, j = 0; i < data.length; i += 3, j += 4) {
      out[j] = data[i];
      out[j + 1] = data[i + 1];
      out[j + 2] = data[i + 2];
      out[j + 3] = 255;
    }
    return out;
  }

  // 1-bit per pixel grayscale fallback
  const rowBytes = (width + 7) >> 3;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const byteIdx = y * rowBytes + (x >> 3);
      const bit = byteIdx < data.length ? (data[byteIdx] >> (7 - (x & 7))) & 1 : 0;
      const val = bit ? 255 : 0;
      const j = (y * width + x) * 4;
      out[j] = val;
      out[j + 1] = val;
      out[j + 2] = val;
      out[j + 3] = 255;
    }
  }
  return out;
}
