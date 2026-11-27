import type { PodcastEpisode, PodcastFormat, PodcastLine, SourceType } from '../types/study';
import { getPodcastFormatLabel } from './podcastFormats';

export type PodcastVoicePresetId = 'studio' | 'professor' | 'debate';

export interface PodcastVoicePreset {
  id: PodcastVoicePresetId;
  label: string;
  description: string;
  anaVoice: 'Kore' | 'Zephyr';
  lucasVoice: 'Puck' | 'Charon' | 'Fenrir';
  anaStyle: string;
  lucasStyle: string;
}

export const PODCAST_VOICE_PRESETS: PodcastVoicePreset[] = [
  {
    id: 'studio',
    label: 'Estúdio Natural',
    description: 'Ana (Kore) e Lucas (Puck) em ritmo dinâmico de conversa',
    anaVoice: 'Kore',
    lucasVoice: 'Puck',
    anaStyle: 'Apresentadora brasileira entusiasta, didática e acolhedora',
    lucasStyle: 'Co-apresentador brasileiro analítico, curioso e claro',
  },
  {
    id: 'professor',
    label: 'Aula Didática',
    description: 'Ana (Zephyr) e Lucas (Charon) com cadência pausada e explicativa',
    anaVoice: 'Zephyr',
    lucasVoice: 'Charon',
    anaStyle: 'Professora calma, articulada e focada em clareza conceitual',
    lucasStyle: 'Tutor sereno, estruturado e paciente nas analogias',
  },
  {
    id: 'debate',
    label: 'Debate Intenso',
    description: 'Ana (Kore) e Lucas (Fenrir) confrontando teses e armadilhas',
    anaVoice: 'Kore',
    lucasVoice: 'Fenrir',
    anaStyle: 'Apresentadora questionadora, ágil e incisiva nos argumentos',
    lucasStyle: 'Debatedor firme, crítico e atento a contraexemplos',
  },
];

export function resolveVoicePreset(raw: unknown): PodcastVoicePreset {
  return (
    PODCAST_VOICE_PRESETS.find((preset) => preset.id === raw) ??
    PODCAST_VOICE_PRESETS[0]
  );
}

const SUPPORTED_AUDIO_MIMES = new Set([
  'audio/mp3',
  'audio/wav',
  'audio/mp4',
  'audio/ogg',
  'audio/webm',
]);

/**
 * Normalizes browser or file audio MIME types (e.g. stripping ';codecs=opus')
 * to the canonical MIME types supported by Gemini audio transcription.
 */
export function normalizeAudioMimeType(rawMime: string): string | null {
  const base = rawMime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!base) return null;
  if (base === 'audio/mpeg') return 'audio/mp3';
  if (base === 'audio/wave' || base === 'audio/x-wav') return 'audio/wav';
  if (base === 'audio/x-m4a' || base === 'audio/m4a') return 'audio/mp4';
  if (base === 'video/webm') return 'audio/webm';
  return SUPPORTED_AUDIO_MIMES.has(base) ? base : null;
}

export function formatPodcastTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '00:00';
  }
  const rounded = Math.floor(seconds);
  const hours = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function cleanSpokenCueTags(text: string): string {
  return text
    .replace(/<[^>]+>/g, '')
    .replace(/\|[^|]+\|/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface ScriptLineTiming {
  index: number;
  startSec: number;
  endSec: number;
}

export function estimateLineTimings(
  scriptLines: PodcastLine[],
  totalDurationSeconds: number
): ScriptLineTiming[] {
  if (scriptLines.length === 0) return [];
  const safeDuration = Math.max(scriptLines.length, totalDurationSeconds || scriptLines.length * 6);
  const weights = scriptLines.map((line) => Math.max(12, cleanSpokenCueTags(line.text).length));
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);

  let cursor = 0;
  return weights.map((weight, index) => {
    const span = (weight / totalWeight) * safeDuration;
    const startSec = cursor;
    const endSec = index === weights.length - 1 ? safeDuration : cursor + span;
    cursor = endSec;
    return { index, startSec, endSec };
  });
}

export function findActiveScriptLineIndex(
  timings: ScriptLineTiming[],
  currentTime: number
): number {
  if (timings.length === 0) return -1;
  const t = Math.max(0, currentTime);
  for (let i = 0; i < timings.length; i += 1) {
    if (t >= timings[i].startSec && t < timings[i].endSec) {
      return i;
    }
  }
  return timings.length - 1;
}

export function buildPodcastDownloadFilename(
  title: string,
  ext: 'mp3' | 'txt'
): string {
  const normalized = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);
  const prefix = ext === 'mp3' ? 'podcast' : 'roteiro-podcast';
  return `${prefix}-${normalized || 'caderno-vivo'}.${ext}`;
}

export function formatPodcastTranscriptTxt(episode: {
  title: string;
  format?: PodcastFormat;
  durationSeconds: number;
  scriptLines: PodcastLine[];
}): string {
  const lines: string[] = [
    episode.title,
    `Formato: ${getPodcastFormatLabel(episode.format)} | Duração estimada: ${formatPodcastTime(episode.durationSeconds)}`,
    'Apresentadores: Ana & Lucas',
    '='.repeat(60),
    '',
  ];

  for (const line of episode.scriptLines) {
    lines.push(`${line.speaker}: ${cleanSpokenCueTags(line.text)}`);
    lines.push('');
  }

  return lines.join('\n').trim() + '\n';
}

export function buildMicrophoneSourcePayload(
  transcript: string,
  titleHint?: string
): {
  title: string;
  sourceType: SourceType;
  content: string;
  wordCount: number;
} {
  const clean = transcript.replace(/\r\n/g, '\n').trim();
  const wordCount = clean ? clean.split(/\s+/).length : 0;
  const nowLabel = new Date().toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return {
    title: (titleHint?.trim() || `Gravação de Voz (${nowLabel})`).slice(0, 180),
    sourceType: 'audio',
    content: clean,
    wordCount,
  };
}

export function buildDeterministicWaveform(seedText: string, barCount = 44): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i += 1) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < barCount; i += 1) {
    hash ^= (i + 1) * 73856093;
    hash = Math.imul(hash, 16777619);
    const norm = ((hash >>> 0) % 100) / 100;
    bars.push(Math.round((0.24 + norm * 0.76) * 100) / 100);
  }
  return bars;
}

export function decodeBase64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export type EpisodeAudioStatus = 'ready' | 'script_only';

export function getEpisodeAudioStatus(episode: Pick<PodcastEpisode, 'audioBase64'>): EpisodeAudioStatus {
  return episode.audioBase64 ? 'ready' : 'script_only';
}
