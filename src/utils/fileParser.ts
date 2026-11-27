import JSZip from 'jszip';
import type { SourceType } from '../types/study';

export const SOURCE_FILE_ACCEPT =
  '.pdf,.pptx,.txt,.md,.csv,.png,.jpg,.jpeg,.webp,.mp3,.wav,.m4a,.ogg,.webm,.mp4,.mov';

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function sanitizeSourceText(text: string): string {
  return text.replace(/\r\n/g, '\n').trim();
}

/**
 * Extracts text from PPTX slide XML files inside a zip archive.
 */
export async function extractPptxSlidesText(arrayBuffer: ArrayBuffer): Promise<string> {
  const zip = await JSZip.loadAsync(arrayBuffer);
  const slidePaths = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const numA = Number(a.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
      const numB = Number(b.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
      return numA - numB;
    });

  if (slidePaths.length === 0) {
    throw new Error('Nenhum slide encontrado no arquivo PPTX.');
  }

  const sections: string[] = [];
  for (let i = 0; i < slidePaths.length; i += 1) {
    const xml = await zip.files[slidePaths[i]].async('string');
    const textMatches = Array.from(xml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g)).map((m) =>
      m[1]
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .trim()
    );
    const cleaned = textMatches.filter(Boolean).join(' ');
    if (cleaned) {
      sections.push(`Slide ${i + 1}: ${cleaned}`);
    }
  }

  const result = sections.join('\n\n');
  if (!result.trim()) {
    throw new Error('Os slides não contêm texto legível.');
  }
  return sanitizeSourceText(result);
}

export function detectSourceTypeFromFilename(fileName: string): SourceType {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf')) return 'pdf';
  if (lower.endsWith('.pptx') || lower.endsWith('.ppt') || lower.endsWith('.key')) return 'slides';
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'markdown';
  if (
    lower.endsWith('.png') ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg') ||
    lower.endsWith('.webp')
  ) {
    return 'image';
  }
  if (
    lower.endsWith('.mp3') ||
    lower.endsWith('.wav') ||
    lower.endsWith('.m4a') ||
    lower.endsWith('.ogg') ||
    lower.endsWith('.webm') ||
    lower.endsWith('.mp4') ||
    lower.endsWith('.mov')
  ) {
    return 'audio';
  }
  return 'text';
}

function isVideoFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return (
    file.type.startsWith('video/') ||
    lower.endsWith('.mp4') ||
    lower.endsWith('.mov') ||
    lower.endsWith('.webm')
  );
}

function inferMediaMimeType(file: File, sourceType: 'image' | 'audio'): string {
  if (file.type && file.type.trim()) {
    if (file.type === 'audio/mpeg') return 'audio/mp3';
    return file.type;
  }
  const lower = file.name.toLowerCase();
  if (sourceType === 'image') {
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.webp')) return 'image/webp';
    return 'image/jpeg';
  }
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.webm')) return 'audio/webm';
  return 'audio/mp3';
}

async function fileToBase64(file: File): Promise<string> {
  const arrayBuf = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function buildCompressedImagePreview(file: File): Promise<string | undefined> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return undefined;
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 1100;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(undefined);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      } catch {
        resolve(undefined);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(undefined);
    };
    img.src = objectUrl;
  });
}

export async function readSourceFileToContent(file: File): Promise<{
  title: string;
  sourceType: SourceType;
  content: string;
  wordCount: number;
  previewDataUrl?: string;
}> {
  const sourceType = detectSourceTypeFromFilename(file.name);
  let extractedText = '';
  let previewDataUrl: string | undefined;

  if (sourceType === 'pdf') {
    if (file.size > 95 * 1024 * 1024) {
      throw new Error('O arquivo PDF excede o limite de 95 MB.');
    }
    const res = await fetch('/api/sources/extract-pdf', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/pdf',
        'X-File-Name': encodeURIComponent(file.name),
      },
      body: file,
    });
    const data = (await res.json()) as { text?: string; error?: string };
    if (!res.ok || !data.text) {
      throw new Error(data.error || 'Falha ao extrair texto do PDF.');
    }
    extractedText = sanitizeSourceText(data.text);
  } else if (sourceType === 'audio' && isVideoFile(file)) {
    if (file.size > 90 * 1024 * 1024) {
      throw new Error('O arquivo de vídeo excede o limite de 90 MB.');
    }
    const res = await fetch('/api/sources/extract-lecture', {
      method: 'POST',
      headers: {
        'Content-Type': file.type || 'video/mp4',
        'X-File-Name': encodeURIComponent(file.name),
      },
      body: file,
    });
    const data = (await res.json()) as { text?: string; error?: string };
    if (!res.ok || !data.text) {
      throw new Error(data.error || 'Não foi possível transcrever e analisar a aula em vídeo.');
    }
    extractedText = sanitizeSourceText(data.text);
  } else if (sourceType === 'image' || sourceType === 'audio') {
    if (file.size > 35 * 1024 * 1024) {
      throw new Error('O arquivo de mídia excede o limite de 35 MB.');
    }
    if (sourceType === 'image') {
      previewDataUrl = await buildCompressedImagePreview(file);
    }
    const base64Data = await fileToBase64(file);
    const mimeType = inferMediaMimeType(file, sourceType);
    const res = await fetch('/api/sources/extract-media', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileName: file.name,
        mimeType,
        mediaKind: sourceType,
        base64Data,
      }),
    });
    const data = (await res.json()) as { text?: string; error?: string };
    if (!res.ok || !data.text) {
      throw new Error(
        data.error ||
          (sourceType === 'image'
            ? 'Não foi possível extrair texto legível da imagem.'
            : 'Não foi possível transcrever o áudio enviado.')
      );
    }
    extractedText = sanitizeSourceText(data.text);
  } else if (file.name.toLowerCase().endsWith('.pptx')) {
    const buffer = await file.arrayBuffer();
    extractedText = await extractPptxSlidesText(buffer);
  } else {
    const raw = await file.text();
    extractedText = sanitizeSourceText(raw);
  }

  if (!extractedText) {
    throw new Error(`O arquivo "${file.name}" está vazio ou não contém texto legível.`);
  }

  return {
    title: file.name.slice(0, 200),
    sourceType,
    content: extractedText,
    wordCount: countWords(extractedText),
    previewDataUrl,
  };
}
