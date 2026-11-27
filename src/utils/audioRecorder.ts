import { normalizeAudioMimeType } from './podcastPlayer';

export function isMicrophoneSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined'
  );
}

export function pickSupportedRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'audio/webm';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const candidate of candidates) {
    if (MediaRecorder.isTypeSupported(candidate)) {
      return candidate;
    }
  }
  return '';
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function transcribeRecordedAudioBlob(
  blob: Blob,
  options?: { mode?: 'source' | 'podcast_prompt' | 'note'; fileName?: string }
): Promise<{ text: string; wordCount: number; model: string }> {
  if (blob.size < 256) {
    throw new Error('Gravação muito curta ou vazia. Fale por pelo menos 2 segundos.');
  }
  if (blob.size > 15 * 1024 * 1024) {
    throw new Error('A gravação excede o limite de 15 MB.');
  }

  const normalizedMime = normalizeAudioMimeType(blob.type || 'audio/webm') ?? 'audio/webm';
  const base64Data = await blobToBase64(blob);

  const res = await fetch('/api/audio/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      base64Data,
      mimeType: normalizedMime,
      fileName: options?.fileName ?? 'gravacao-microfone.webm',
      mode: options?.mode ?? 'source',
    }),
  });

  const data = (await res.json()) as {
    text?: string;
    wordCount?: number;
    model?: string;
    error?: string;
  };
  if (!res.ok || !data.text) {
    throw new Error(data.error || 'Não foi possível transcrever o áudio gravado.');
  }

  return {
    text: data.text,
    wordCount: data.wordCount ?? (data.text.trim() ? data.text.trim().split(/\s+/).length : 0),
    model: data.model ?? 'gemini-3.5-transcribe',
  };
}
