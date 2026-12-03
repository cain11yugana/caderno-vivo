import JSZip from 'jszip';
import type { SourceType } from '../types/study';

export const SOURCE_FILE_ACCEPT =
  '.pdf,application/pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.pptx,.ppt,application/vnd.openxmlformats-officedocument.presentationml.presentation,.txt,.md,.markdown,.csv,text/plain,text/markdown,text/csv,.png,.jpg,.jpeg,.webp,.heic,.heif,.gif,.bmp,image/*,.mp3,.wav,.m4a,.ogg,.webm,.mp4,.mov,audio/*,video/*';

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function sanitizeSourceText(text: string): string {
  return text.replace(/\r\n/g, '\n').trim();
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)));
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
      decodeXmlEntities(m[1]).trim()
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

/**
 * Extracts readable paragraphs from a Word (.docx) archive.
 */
export async function extractDocxText(arrayBuffer: ArrayBuffer): Promise<string> {
  const zip = await JSZip.loadAsync(arrayBuffer);
  const docFile = zip.files['word/document.xml'];
  if (!docFile) {
    throw new Error('Arquivo Word (.docx) inválido ou sem conteúdo principal.');
  }

  const extractParagraphsFromXml = (xml: string): string[] => {
    const normalized = xml
      .replace(/<w:tab\s*\/>/gi, '<w:t> </w:t>')
      .replace(/<w:br[^>]*\/>/gi, '<w:t>\n</w:t>');
    const paragraphBlocks = normalized.split(/<\/w:p>/i);
    const paragraphs: string[] = [];
    for (const block of paragraphBlocks) {
      const runs = Array.from(block.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/gi)).map((m) =>
        decodeXmlEntities(m[1])
      );
      const line = runs.join('').replace(/[ \t]+/g, ' ').trim();
      if (line) {
        paragraphs.push(line);
      }
    }
    return paragraphs;
  };

  const bodyXml = await docFile.async('string');
  const sections = extractParagraphsFromXml(bodyXml);

  if (sections.length === 0) {
    const extraXmlPaths = Object.keys(zip.files).filter((name) =>
      /^word\/(header|footer|footnotes)\d*\.xml$/i.test(name)
    );
    for (const extraPath of extraXmlPaths) {
      const xml = await zip.files[extraPath].async('string');
      sections.push(...extractParagraphsFromXml(xml));
    }
  }

  const result = sections.join('\n\n');
  if (!result.trim()) {
    throw new Error('O documento Word (.docx) não contém texto legível.');
  }
  return sanitizeSourceText(result);
}

export function detectSourceTypeFromFilename(fileName: string, mimeType = ''): SourceType {
  const lower = fileName.toLowerCase();
  const mime = mimeType.toLowerCase();

  if (lower.endsWith('.pdf') || mime === 'application/pdf') return 'pdf';
  if (
    lower.endsWith('.pptx') ||
    lower.endsWith('.ppt') ||
    lower.endsWith('.key') ||
    mime.includes('presentation') ||
    mime.includes('powerpoint')
  ) {
    return 'slides';
  }
  if (lower.endsWith('.md') || lower.endsWith('.markdown') || mime === 'text/markdown') {
    return 'markdown';
  }
  if (
    lower.endsWith('.png') ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg') ||
    lower.endsWith('.webp') ||
    lower.endsWith('.heic') ||
    lower.endsWith('.heif') ||
    lower.endsWith('.gif') ||
    lower.endsWith('.bmp') ||
    mime.startsWith('image/')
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
    lower.endsWith('.mov') ||
    mime.startsWith('audio/') ||
    mime.startsWith('video/')
  ) {
    return 'audio';
  }
  return 'text';
}

export function formatFriendlySourceError(
  err: unknown,
  fallback = 'Não foi possível adicionar este material. Tente novamente.'
): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const trimmed = raw.trim();
  if (!trimmed) return fallback;

  if (trimmed.startsWith('{') && trimmed.includes('"operationType"')) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: string };
      const inner = String(parsed.error ?? '').toLowerCase();
      if (inner.includes('permission') || inner.includes('insufficient')) {
        return 'Sem permissão para salvar na nuvem com esta conta. Saia e entre novamente no Gmail ou verifique sua conexão.';
      }
      if (inner.includes('offline') || inner.includes('network') || inner.includes('unavailable')) {
        return 'Você parece estar sem internet no momento. Reconecte-se para salvar este material na nuvem.';
      }
      if (inner.includes('resource-exhausted') || inner.includes('too large')) {
        return 'Este material é muito grande para salvar de uma vez na nuvem. Tente dividir o texto em partes menores.';
      }
    } catch {
      // fall through
    }
  }

  const lower = trimmed.toLowerCase();
  if (
    lower.includes('unexpected token') ||
    lower.includes('failed to execute \'json\'') ||
    lower.includes('not valid json')
  ) {
    return 'O servidor retornou uma resposta inesperada ao processar o arquivo. Se ele for grande, tente enviar uma versão menor.';
  }
  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('load failed')
  ) {
    return 'Falha de conexão ao enviar o arquivo. Verifique sua internet e tente novamente.';
  }

  return trimmed;
}

export async function safeReadApiJson<T extends { error?: string }>(
  res: Response,
  fallbackError: string
): Promise<T> {
  if (res.status === 413) {
    throw new Error(
      'O arquivo excede o limite de envio do servidor (32 MB). Compacte ou divida o arquivo antes de enviar.'
    );
  }
  const rawText = await res.text();
  if (!rawText.trim()) {
    if (!res.ok) {
      throw new Error(
        res.status >= 502 && res.status <= 504
          ? 'O servidor demorou para responder ao processar este arquivo. Tente novamente ou envie um arquivo menor.'
          : fallbackError
      );
    }
    return {} as T;
  }

  try {
    return JSON.parse(rawText) as T;
  } catch {
    if (res.status >= 502 && res.status <= 504) {
      throw new Error(
        'O servidor demorou para responder ao processar este arquivo. Tente novamente ou envie um arquivo menor.'
      );
    }
    throw new Error(fallbackError);
  }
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
    if (lower.endsWith('.heic')) return 'image/heic';
    if (lower.endsWith('.heif')) return 'image/heif';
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

export function parseDataUrlPayload(dataUrl: string): { mimeType: string; base64Data: string } | null {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  return {
    mimeType: match[1].toLowerCase(),
    base64Data: match[2],
  };
}

export async function buildCompressedImagePreview(
  file: File,
  maxDim = 1600,
  quality = 0.85
): Promise<string | undefined> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return undefined;
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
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
        resolve(canvas.toDataURL('image/jpeg', quality));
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

export async function readSourceFileToContent(
  file: File,
  options?: {
    onProgress?: (message: string) => void;
  }
): Promise<{
  title: string;
  sourceType: SourceType;
  content: string;
  wordCount: number;
  previewDataUrl?: string;
}> {
  const lowerName = file.name.toLowerCase();
  const sourceType = detectSourceTypeFromFilename(file.name, file.type);
  let extractedText = '';
  let previewDataUrl: string | undefined;

  if (sourceType === 'pdf') {
    options?.onProgress?.(`Abrindo PDF "${file.name}" sem limites...`);
    try {
      const { extractPdfContentClientFirst } = await import('./pdfClientExtractor');
      const clientExtracted = await extractPdfContentClientFirst(file, {
        onProgress: (prog) => {
          options?.onProgress?.(prog.message);
        },
      });
      extractedText = sanitizeSourceText(clientExtracted.text);
    } catch (clientErr) {
      if (file.size > 24 * 1024 * 1024) {
        throw clientErr instanceof Error
          ? clientErr
          : new Error(`Não foi possível ler as páginas do PDF "${file.name}".`);
      }
    }

    if (!extractedText && file.size <= 24 * 1024 * 1024) {
      options?.onProgress?.(`Processando leitura visual completa de "${file.name}"...`);
      const payloadBuffer = await file.arrayBuffer();
      const res = await fetch('/api/sources/extract-pdf', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/pdf',
          'X-File-Name': encodeURIComponent(file.name),
        },
        body: payloadBuffer,
      });
      const data = await safeReadApiJson<{ text?: string; error?: string }>(
        res,
        'Falha ao extrair texto do PDF.'
      );
      if (!res.ok || !data.text) {
        throw new Error(data.error || 'Falha ao extrair texto do PDF.');
      }
      extractedText = sanitizeSourceText(data.text);
    }
  } else if (sourceType === 'audio' && isVideoFile(file)) {
    if (file.size > 90 * 1024 * 1024) {
      throw new Error('O arquivo de vídeo excede o limite de 90 MB.');
    }
    const payloadBuffer = await file.arrayBuffer();
    const res = await fetch('/api/sources/extract-lecture', {
      method: 'POST',
      headers: {
        'Content-Type': file.type || 'video/mp4',
        'X-File-Name': encodeURIComponent(file.name),
      },
      body: payloadBuffer,
    });
    const data = await safeReadApiJson<{ text?: string; error?: string }>(
      res,
      'Não foi possível transcrever e analisar a aula em vídeo.'
    );
    if (!res.ok || !data.text) {
      throw new Error(data.error || 'Não foi possível transcrever e analisar a aula em vídeo.');
    }
    extractedText = sanitizeSourceText(data.text);
  } else if (sourceType === 'image') {
    if (file.size > 35 * 1024 * 1024) {
      throw new Error('A imagem excede o limite de 35 MB.');
    }
    previewDataUrl = await buildCompressedImagePreview(file, 1600, 0.85);
    const rawMime = inferMediaMimeType(file, 'image').toLowerCase();
    const compressedPayload = previewDataUrl ? parseDataUrlPayload(previewDataUrl) : null;
    const isDirectlySupportedMime = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(
      rawMime
    );

    let uploadMime = rawMime;
    let uploadBase64 = '';
    if (compressedPayload && (file.size > 3.5 * 1024 * 1024 || !isDirectlySupportedMime)) {
      uploadMime = compressedPayload.mimeType;
      uploadBase64 = compressedPayload.base64Data;
    } else {
      uploadBase64 = await fileToBase64(file);
      if (compressedPayload && uploadBase64.length > 12_000_000) {
        uploadMime = compressedPayload.mimeType;
        uploadBase64 = compressedPayload.base64Data;
      }
    }

    try {
      const res = await fetch('/api/sources/extract-media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: uploadMime,
          mediaKind: 'image',
          base64Data: uploadBase64,
        }),
      });
      const data = await safeReadApiJson<{ text?: string; error?: string }>(
        res,
        'Não foi possível analisar a imagem enviada.'
      );
      if (res.ok && data.text) {
        extractedText = sanitizeSourceText(data.text);
      } else if (!previewDataUrl) {
        throw new Error(data.error || 'Não foi possível extrair conteúdo desta imagem.');
      }
    } catch (err) {
      if (!previewDataUrl) {
        throw err;
      }
    }

    if (!extractedText && previewDataUrl) {
      extractedText = `Imagem anexada (${file.name}) — disponível para visualização nos Materiais e estudo no Repasso por Imagem.`;
    }
  } else if (sourceType === 'audio') {
    if (file.size > 30 * 1024 * 1024) {
      throw new Error('O arquivo de áudio excede o limite de 30 MB.');
    }
    const base64Data = await fileToBase64(file);
    const mimeType = inferMediaMimeType(file, 'audio');
    const res = await fetch('/api/sources/extract-media', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileName: file.name,
        mimeType,
        mediaKind: 'audio',
        base64Data,
      }),
    });
    const data = await safeReadApiJson<{ text?: string; error?: string }>(
      res,
      'Não foi possível transcrever o áudio enviado.'
    );
    if (!res.ok || !data.text) {
      throw new Error(data.error || 'Não foi possível transcrever o áudio enviado.');
    }
    extractedText = sanitizeSourceText(data.text);
  } else if (lowerName.endsWith('.pptx')) {
    const buffer = await file.arrayBuffer();
    extractedText = await extractPptxSlidesText(buffer);
  } else if (lowerName.endsWith('.ppt') || lowerName.endsWith('.key')) {
    throw new Error(
      'Arquivos antigos (.ppt / .key) não são suportados diretamente. Exporte como .pptx ou PDF e tente novamente.'
    );
  } else if (
    lowerName.endsWith('.docx') ||
    file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const buffer = await file.arrayBuffer();
    extractedText = await extractDocxText(buffer);
  } else if (lowerName.endsWith('.doc')) {
    throw new Error(
      'Arquivos .doc antigos não são suportados diretamente. Salve como .docx ou PDF e envie novamente.'
    );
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
