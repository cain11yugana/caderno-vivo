import JSZip from 'jszip';
import type { SourceType } from '../types/study';
import { BLUEPRINT_LIMITS } from '../types/study';

export const SOURCE_FILE_ACCEPT =
  '.pdf,.pptx,.txt,.md,.csv,.png,.jpg,.jpeg,.webp,.mp3,.wav,.m4a,.ogg,.webm';

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function sanitizeSourceText(text: string): string {
  return text.replace(/\r\n/g, '\n').trim().slice(0, BLUEPRINT_LIMITS.SOURCE_CONTENT_MAX);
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
    lower.endsWith('.webm')
  ) {
    return 'audio';
  }
  return 'text';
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

export async function readSourceFileToContent(file: File): Promise<{
  title: string;
  sourceType: SourceType;
  content: string;
  wordCount: number;
}> {
  const sourceType = detectSourceTypeFromFilename(file.name);
  let extractedText = '';

  if (sourceType === 'pdf') {
    if (file.size > 15 * 1024 * 1024) {
      throw new Error('O arquivo PDF excede o limite de 15 MB.');
    }
    const base64Data = await fileToBase64(file);
    const res = await fetch('/api/sources/extract-pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName: file.name, base64Data }),
    });
    const data = (await res.json()) as { text?: string; error?: string };
    if (!res.ok || !data.text) {
      throw new Error(data.error || 'Falha ao extrair texto do PDF.');
    }
    extractedText = sanitizeSourceText(data.text);
  } else if (sourceType === 'image' || sourceType === 'audio') {
    if (file.size > 15 * 1024 * 1024) {
      throw new Error('O arquivo de mídia excede o limite de 15 MB.');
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
  };
}
