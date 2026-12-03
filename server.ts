import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type, createPartFromUri } from '@google/genai';
import { encodeWavToMp3, estimateWavDurationSeconds } from './src/utils/audioMp3.ts';
import type { MusicTrack, PodcastFormat, PodcastLine, QuizDifficulty, RagCitation } from './src/types/study.ts';
import {
  clampTheaQuestionCount,
  getTheaSummaryPromptDirective,
  normalizeTheaDifficulty,
  type TheaSummaryStyle,
} from './src/utils/theaStudyKit.ts';
import {
  getPodcastFormatDirective,
  normalizePodcastFormat,
} from './src/utils/podcastFormats.ts';
import {
  normalizeAudioMimeType,
  resolveVoicePreset,
} from './src/utils/podcastPlayer.ts';
import { boxFromGeminiNormalized, padEraseBox } from './src/utils/imageRepasso.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

function getGeminiClient(apiVersion?: string): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY não configurada no servidor.');
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function safeTrimText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function safeString(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function extractJsonText(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }
  return trimmed;
}

function formatGeminiError(err: unknown, fallbackMessage: string): string {
  const raw = err instanceof Error ? err.message : fallbackMessage;
  if (raw.includes('GEMINI_API_KEY')) return raw;
  if (raw.includes('503') || raw.includes('UNAVAILABLE') || raw.includes('high demand')) {
    return 'Os servidores de IA estão com alta demanda momentânea. Aguarde alguns segundos e tente novamente.';
  }
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID') || raw.includes('403')) {
    return 'Chave de API inválida ou sem permissão. Verifique em Settings > Secrets.';
  }
  const clean = raw.replace(/\s+/g, ' ').slice(0, 240);
  return clean ? `${fallbackMessage} (${clean})` : fallbackMessage;
}

async function sleepMs(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateWithFallback(
  ai: GoogleGenAI,
  params: Omit<Parameters<GoogleGenAI['models']['generateContent']>[0], 'model'>
) {
  const betaAi = getGeminiClient('v1beta');
  const baseConfig = params.config ? { ...params.config } : undefined;
  const attempts: Array<{
    client: GoogleGenAI;
    model: string;
    useLowThinking: boolean;
    delayBeforeMs: number;
  }> = [
    { client: ai, model: 'gemini-4-hydrogen', useLowThinking: true, delayBeforeMs: 0 },
    { client: betaAi, model: 'gemini-3.1-flash-lite', useLowThinking: false, delayBeforeMs: 400 },
    { client: betaAi, model: 'gemini-2.5-flash', useLowThinking: false, delayBeforeMs: 800 },
    { client: ai, model: 'gemini-4-hydrogen', useLowThinking: true, delayBeforeMs: 1400 },
  ];

  let lastErr: unknown;
  for (const attempt of attempts) {
    if (attempt.delayBeforeMs > 0) {
      await sleepMs(attempt.delayBeforeMs);
    }
    try {
      return await attempt.client.models.generateContent({
        model: attempt.model,
        ...params,
        config: attempt.useLowThinking
          ? { ...baseConfig, thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : baseConfig,
      });
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

async function uploadBufferToGeminiFile(
  ai: GoogleGenAI,
  buffer: Buffer,
  mimeType: string,
  displayName: string
): Promise<{ name: string; uri: string; mimeType: string }> {
  const blob = new Blob([new Uint8Array(buffer)], { type: mimeType });
  const uploaded = await ai.files.upload({
    file: blob,
    config: { mimeType, displayName: displayName.slice(0, 120) },
  });

  if (!uploaded.name) {
    throw new Error('Falha ao registrar arquivo para processamento.');
  }

  let current = uploaded;
  const started = Date.now();
  while (current.state === 'PROCESSING' && Date.now() - started < 90_000) {
    await sleepMs(1500);
    current = await ai.files.get({ name: uploaded.name });
  }

  if (current.state === 'FAILED') {
    await ai.files.delete({ name: uploaded.name }).catch(() => {});
    throw new Error('O arquivo enviado não pôde ser processado pelo servidor.');
  }

  return {
    name: uploaded.name,
    uri: current.uri || uploaded.uri || '',
    mimeType: current.mimeType || mimeType,
  };
}

async function generateTextWithContinuation(
  ai: GoogleGenAI,
  contents: Parameters<GoogleGenAI['models']['generateContent']>[0]['contents'],
  systemInstruction?: string,
  maxContinuations = 6
): Promise<string> {
  try {
    const chat = ai.chats.create({
      model: 'gemini-4-hydrogen',
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        ...(systemInstruction ? { systemInstruction } : {}),
      },
    });
    let response = await chat.sendMessage({ message: contents as never });
    const chunks: string[] = [(response.text ?? '').trim()];
    let step = 0;

    while (
      response.candidates?.[0]?.finishReason === 'MAX_TOKENS' &&
      step < maxContinuations
    ) {
      step += 1;
      response = await chat.sendMessage({
        message:
          'Continue exatamente de onde parou, preservando a mesma estrutura Markdown sem repetir trechos já escritos e sem interromper frases ou seções.',
      });
      const nextText = (response.text ?? '').trim();
      if (!nextText) break;
      chunks.push(nextText);
    }

    const joined = chunks.filter(Boolean).join('\n\n').trim();
    if (joined) return joined;
  } catch {
    // Fallback to standard generateWithFallback
  }

  const fallback = await generateWithFallback(ai, {
    contents,
    config: systemInstruction ? { systemInstruction } : undefined,
  });
  return (fallback.text ?? '').trim();
}

function splitTextIntoBookSections(text: string, maxChunkChars = 36000): string[] {
  const clean = text.replace(/\r\n/g, '\n').trim();
  if (clean.length <= maxChunkChars) {
    return clean ? [clean] : [];
  }

  const paragraphs = clean.split(/\n{2,}/);
  const sections: string[] = [];
  let current = '';

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;

    if (trimmed.length > maxChunkChars) {
      if (current) {
        sections.push(current.trim());
        current = '';
      }
      for (let i = 0; i < trimmed.length; i += maxChunkChars) {
        sections.push(trimmed.slice(i, i + maxChunkChars));
      }
      continue;
    }

    if (current.length + trimmed.length + 2 > maxChunkChars) {
      sections.push(current.trim());
      current = trimmed;
    } else {
      current = current ? `${current}\n\n${trimmed}` : trimmed;
    }
  }

  if (current.trim()) {
    sections.push(current.trim());
  }

  return sections;
}

async function synthesizeUnlimitedDeepSummary(params: {
  ai: GoogleGenAI;
  title: string;
  subject: string;
  sourcesText: string;
  styleDirective?: string;
  extraInfo?: string;
}): Promise<string> {
  const { ai, title, subject, sourcesText, styleDirective, extraInfo } = params;
  const sections = splitTextIntoBookSections(sourcesText, 36000);

  const directiveBlock = styleDirective
    ? `\nEstilo estrutural desejado:\n${styleDirective}\n`
    : '';
  const extraBlock = extraInfo ? `\nFoco e orientações do estudante:\n${extraInfo}\n` : '';

  if (sections.length <= 1) {
    return generateTextWithContinuation(
      ai,
      `Você é um tutor especialista em criar resumos completos de estudo em português do Brasil para "${title}" (${subject}).
${directiveBlock}${extraBlock}
REGRAS INEGOCIÁVEIS:
1. NÃO imponha nenhum limite máximo de páginas ou palavras — se o material for extenso ou for um livro/apostila completo, gere um resumo longo, profundo e completo cobrindo TODOS os capítulos, seções, subtópicos, autores, experimentos, fórmulas, exemplos e detalhes presentes nas fontes.
2. Quando houver descrições de figuras, gráficos, esquemas ou imagens no material (como "[Figura/Imagem: ...]"), incorpore e explique esses elementos visuais no tópico correspondente.
3. Use Markdown limpo com QUEBRAS DE LINHA REAIS (\\n): seções principais com "## ", subtópicos com "### ", listas com "- ", passos numerados "1. ", e blocos "Memorização: ..." quando útil.
4. Encerre com "## Resumo Final para Memorização".
5. Retorne APENAS o Markdown puro (sem envolver em \`\`\`markdown).

Material completo:
${sourcesText || extraInfo || ''}`,
      undefined,
      8
    );
  }

  const partSummaries: string[] = new Array(sections.length).fill('');
  const batchSize = 3;
  for (let start = 0; start < sections.length; start += batchSize) {
    const batch = sections.slice(start, start + batchSize);
    await Promise.all(
      batch.map(async (chunkText, offset) => {
        const partIdx = start + offset;
        const partNum = partIdx + 1;
        const partMd = await generateTextWithContinuation(
          ai,
          `Você está resumindo a PARTE ${partNum} de ${sections.length} do material completo "${title}" (${subject}) em português do Brasil.
${directiveBlock}${extraBlock}
REGRAS:
- Extraia e organize TODOS os capítulos, tópicos, conceitos, autores, fórmulas, definições, exemplos, tabelas e descrições de imagens/figuras presentes NESTA PARTE sem omitir conteúdo relevante.
- Use títulos "## " para os capítulos/grandes temas desta parte e "### " para subtópicos, listas "- " e blocos "Memorização: ...".
- NÃO faça introdução genérica nem conclusão final de livro ainda; vá direto ao conteúdo organizado desta parte.
- Retorne APENAS o Markdown puro.

Conteúdo da Parte ${partNum}/${sections.length}:
${chunkText}`,
          undefined,
          4
        );
        partSummaries[partIdx] = partMd;
      })
    );
  }

  const mergedBody = partSummaries.filter(Boolean).join('\n\n');

  let overviewAndClosing = '';
  try {
    const digestInput = partSummaries
      .map((s, i) => `### Parte ${i + 1}\n${s.slice(0, 4000)}`)
      .join('\n\n');
    overviewAndClosing = await generateTextWithContinuation(
      ai,
      `Com base nos capítulos resumidos de "${title}" (${subject}), gere em português do Brasil uma seção curta de conclusão intitulada exatamente "## Resumo Final para Memorização" com os grandes eixos e conexões entre todas as partes para revisão rápida. Retorne apenas essa seção Markdown.

Síntese das partes:
${digestInput}`,
      undefined,
      2
    );
  } catch {
    overviewAndClosing = '';
  }

  return [mergedBody, overviewAndClosing].filter(Boolean).join('\n\n').trim();
}

function createCompactContextForStructuredJson(text: string, maxChars = 75000): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  const segments = splitTextIntoBookSections(clean, Math.ceil(clean.length / 5));
  const perSegmentBudget = Math.floor(maxChars / Math.max(1, segments.length));
  return segments
    .map((seg, idx) => `[Trecho representativo ${idx + 1}/${segments.length}]\n${seg.slice(0, perSegmentBudget)}`)
    .join('\n\n');
}

function ensureWavBuffer(rawBytes: Uint8Array, mimeType?: string): Uint8Array {
  const isRiff =
    rawBytes.length >= 12 &&
    rawBytes[0] === 0x52 &&
    rawBytes[1] === 0x49 &&
    rawBytes[2] === 0x46 &&
    rawBytes[3] === 0x46;
  if (isRiff) {
    return rawBytes;
  }
  const sampleRateMatch = mimeType?.match(/rate=(\d+)/i);
  const sampleRate = sampleRateMatch ? Number(sampleRateMatch[1]) || 24000 : 24000;
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + rawBytes.length, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, rawBytes.length, true);

  const combined = new Uint8Array(44 + rawBytes.length);
  combined.set(new Uint8Array(header), 0);
  combined.set(rawBytes, 44);
  return combined;
}

async function synthesizePodcastMp3(
  scriptLines: PodcastLine[],
  voicePresetId?: unknown
): Promise<{
  audioBase64: string;
  durationSeconds: number;
}> {
  const ai = getGeminiClient();
  const betaAi = getGeminiClient('v1beta');
  const preset = resolveVoicePreset(voicePresetId);
  const clippedLines = scriptLines.slice(0, 24);

  const multiSpeakerScript = [
    `Gere uma conversa natural de podcast em português do Brasil seguindo exatamente as falas abaixo.`,
    `Estilos — Ana: ${preset.anaStyle}. Lucas: ${preset.lucasStyle}.`,
    '',
    ...clippedLines.map((line) => `${line.speaker}: ${line.text}`),
  ].join('\n');

  const singleSpeakerScript = [
    `Narre em português do Brasil este episódio de podcast educacional em ritmo envolvente (${preset.anaStyle}):`,
    '',
    ...clippedLines.map((line) => `${line.speaker}: ${line.text}`),
  ].join('\n');

  const multiSpeakerConfig = {
    responseModalities: ['AUDIO'] as string[],
    speechConfig: {
      multiSpeakerVoiceConfig: {
        speakerVoiceConfigs: [
          {
            speaker: 'Ana',
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: preset.anaVoice },
            },
          },
          {
            speaker: 'Lucas',
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: preset.lucasVoice },
            },
          },
        ],
      },
    },
  };

  const singleSpeakerConfig = {
    responseModalities: ['AUDIO'] as string[],
    speechConfig: {
      voiceConfig: {
        prebuiltVoiceConfig: { voiceName: preset.anaVoice },
      },
    },
  };

  const attempts: Array<() => Promise<Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>>> = [
    () =>
      ai.models.generateContent({
        model: 'gemini-3.8-flash-tts',
        contents: [{ role: 'user', parts: [{ text: multiSpeakerScript }] }],
        config: multiSpeakerConfig,
      }),
    () =>
      betaAi.models.generateContent({
        model: 'gemini-3.8-flash-tts',
        contents: [{ role: 'user', parts: [{ text: multiSpeakerScript }] }],
        config: multiSpeakerConfig,
      }),
    () =>
      betaAi.models.generateContent({
        model: 'gemini-2.5-flash-preview-tts',
        contents: [{ role: 'user', parts: [{ text: multiSpeakerScript }] }],
        config: multiSpeakerConfig,
      }),
    () =>
      ai.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [{ role: 'user', parts: [{ text: singleSpeakerScript }] }],
        config: singleSpeakerConfig,
      }),
  ];

  let ttsResponse;
  let lastTtsErr: unknown;
  for (let i = 0; i < attempts.length; i += 1) {
    if (i > 0) {
      await sleepMs(450);
    }
    try {
      const candidateResp = await attempts[i]();
      const foundAudioPart = candidateResp.candidates?.[0]?.content?.parts?.find(
        (part) => Boolean(part?.inlineData?.data)
      );
      if (foundAudioPart?.inlineData?.data) {
        ttsResponse = candidateResp;
        break;
      }
      lastTtsErr = new Error('O modelo de voz retornou resposta sem faixa de áudio.');
    } catch (err) {
      lastTtsErr = err;
    }
  }

  if (!ttsResponse) {
    throw lastTtsErr instanceof Error
      ? lastTtsErr
      : new Error('Falha ao sintetizar áudio do episódio.');
  }

  const audioPart = ttsResponse.candidates?.[0]?.content?.parts?.find(
    (part) => Boolean(part?.inlineData?.data)
  )?.inlineData;
  const base64AudioRaw = audioPart?.data;
  if (!base64AudioRaw) {
    throw new Error('O modelo de voz não retornou áudio para o episódio.');
  }

  const rawBytes = new Uint8Array(Buffer.from(base64AudioRaw, 'base64'));
  const wavBuffer = ensureWavBuffer(rawBytes, audioPart?.mimeType);
  const durationSeconds = estimateWavDurationSeconds(wavBuffer);
  const mp3Bytes = encodeWavToMp3(wavBuffer, 128);
  const audioBase64 = Buffer.from(mp3Bytes).toString('base64');

  return { audioBase64, durationSeconds };
}

async function createApp() {
  const app = express();
  app.use(
    '/api/sources/extract-pdf',
    express.raw({
      type: (req) => !(req.headers['content-type'] ?? '').toLowerCase().includes('application/json'),
      limit: '110mb',
    })
  );
  app.use(
    '/api/sources/extract-lecture',
    express.raw({
      type: (req) => !(req.headers['content-type'] ?? '').toLowerCase().includes('application/json'),
      limit: '110mb',
    })
  );
  app.use(express.json({ limit: '55mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/sources/extract-pdf', async (req: Request, res: Response) => {
    let uploadedFileName: string | null = null;
    try {
      const headerName = req.header('x-file-name');
      const decodedHeaderName = headerName
        ? (() => {
            try {
              return decodeURIComponent(headerName);
            } catch {
              return headerName;
            }
          })()
        : '';
      const fileName =
        safeTrimText(decodedHeaderName || req.body?.fileName, 200) || 'documento.pdf';

      let pdfBuffer: Buffer | null = null;
      if (Buffer.isBuffer(req.body)) {
        pdfBuffer = req.body;
      } else if (typeof req.body?.base64Data === 'string' && req.body.base64Data) {
        pdfBuffer = Buffer.from(req.body.base64Data, 'base64');
      }

      if (!pdfBuffer || pdfBuffer.byteLength === 0 || pdfBuffer.byteLength > 100 * 1024 * 1024) {
        res.status(400).json({ error: 'Arquivo PDF inválido ou maior que o limite permitido (100 MB).' });
        return;
      }

      const ai = getGeminiClient();
      const promptText = `Extraia INTEGRALMENTE e com fidelidade absoluta todo o conteúdo deste documento PDF ("${fileName}") sem cortar capítulos, páginas ou seções finais.
Regras:
- Preserve títulos de capítulos e seções, listas, tabelas e fórmulas.
- Quando houver imagens, gráficos, diagramas, mapas ou esquemas visuais relevantes no PDF, descreva o que aparece neles usando o formato "[Figura/Imagem: descrição detalhada dos rótulos e relações]" no ponto correspondente do texto.
- NÃO resuma nem encurte o livro/apostila nesta etapa: devolva todo o conteúdo extraído organizado do início ao fim. Nunca invente informações.`;

      let extractedText = '';
      if (pdfBuffer.byteLength > 8 * 1024 * 1024) {
        const uploaded = await uploadBufferToGeminiFile(ai, pdfBuffer, 'application/pdf', fileName);
        uploadedFileName = uploaded.name;
        extractedText = await generateTextWithContinuation(
          ai,
          [createPartFromUri(uploaded.uri, uploaded.mimeType), promptText],
          undefined,
          8
        );
      } else {
        extractedText = await generateTextWithContinuation(
          ai,
          {
            parts: [
              {
                inlineData: {
                  mimeType: 'application/pdf',
                  data: pdfBuffer.toString('base64'),
                },
              },
              {
                text: promptText,
              },
            ],
          },
          undefined,
          8
        );
      }

      if (!extractedText.trim()) {
        res.status(422).json({ error: 'Não foi possível extrair texto legível deste PDF.' });
        return;
      }

      res.json({ text: extractedText.trim() });
    } catch (err) {
      res.status(500).json({ error: formatGeminiError(err, 'Erro ao processar PDF.') });
    } finally {
      if (uploadedFileName) {
        try {
          const ai = getGeminiClient();
          await ai.files.delete({ name: uploadedFileName });
        } catch {
          // ignore cleanup failure
        }
      }
    }
  });

  app.post('/api/sources/extract-pdf-pages', async (req: Request, res: Response) => {
    try {
      const fileName = safeTrimText(req.body?.fileName, 200) || 'documento.pdf';
      const rawPages = Array.isArray(req.body?.pages) ? req.body.pages : [];
      if (rawPages.length === 0) {
        res.status(400).json({ error: 'Nenhuma página enviada para leitura.' });
        return;
      }

      const validPages = rawPages
        .slice(0, 8)
        .map((p: Record<string, unknown>) => ({
          pageNumber: Math.max(1, Math.round(Number(p.pageNumber) || 1)),
          mimeType: safeTrimText(p.mimeType, 40) || 'image/jpeg',
          base64Data: typeof p.base64Data === 'string' ? p.base64Data : '',
        }))
        .filter((p: { base64Data: string }) => p.base64Data.length > 0);

      if (validPages.length === 0) {
        res.status(400).json({ error: 'Imagens das páginas do PDF inválidas.' });
        return;
      }

      const ai = getGeminiClient();
      const parts: Array<
        | { inlineData: { mimeType: string; data: string } }
        | { text: string }
      > = [];

      for (const p of validPages) {
        parts.push({ text: `Página ${p.pageNumber} de "${fileName}":` });
        parts.push({ inlineData: { mimeType: p.mimeType, data: p.base64Data } });
      }

      parts.push({
        text: `Para CADA página enviada acima do PDF "${fileName}", transcreva integralmente todo texto, título, legenda, tabela ou fórmula visível, e quando houver esquemas/lâminas/figuras descreva em "[Figura/Imagem: ...]".
Retorne JSON com "pages": lista contendo { "pageNumber": number, "text": string } para cada página enviada, preservando fielmente os números de página.`,
      });

      const ocrRes = await generateWithFallback(ai, {
        contents: { parts },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              pages: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    pageNumber: { type: Type.INTEGER },
                    text: { type: Type.STRING },
                  },
                  required: ['pageNumber', 'text'],
                },
              },
            },
            required: ['pages'],
          },
        },
      });

      const parsed = JSON.parse(extractJsonText(ocrRes.text, '{}'));
      const pagesOut = Array.isArray(parsed.pages)
        ? parsed.pages
            .map((p: Record<string, unknown>) => ({
              pageNumber: Math.max(1, Math.round(Number(p.pageNumber) || 1)),
              text: safeString(p.text),
            }))
            .filter((p: { text: string }) => Boolean(p.text))
        : [];

      res.json({ pages: pagesOut });
    } catch (err) {
      res.status(500).json({
        error: formatGeminiError(err, 'Erro ao ler lote de páginas escaneadas do PDF.'),
      });
    }
  });

  app.post('/api/sources/extract-lecture', async (req: Request, res: Response) => {
    let uploadedFileName: string | null = null;
    try {
      const headerName = req.header('x-file-name');
      const decodedHeaderName = headerName
        ? (() => {
            try {
              return decodeURIComponent(headerName);
            } catch {
              return headerName;
            }
          })()
        : '';

      const fileName =
        safeTrimText(decodedHeaderName || req.body?.fileName, 200) || 'aula-gravada.webm';
      const rawMime =
        safeTrimText(
          Buffer.isBuffer(req.body) ? req.header('content-type') : req.body?.mimeType,
          100
        ) || 'video/webm';
      const cleanMime = rawMime.split(';')[0].trim().toLowerCase();

      let mediaBuffer: Buffer | null = null;
      if (Buffer.isBuffer(req.body)) {
        mediaBuffer = req.body;
      } else if (typeof req.body?.base64Data === 'string' && req.body.base64Data) {
        mediaBuffer = Buffer.from(req.body.base64Data, 'base64');
      }

      const rawFrames = Array.isArray(req.body?.capturedFrames) ? req.body.capturedFrames : [];
      const frames = rawFrames
        .slice(0, 14)
        .filter(
          (f: Record<string, unknown>) =>
            typeof f?.base64Data === 'string' &&
            f.base64Data.length > 0 &&
            typeof f?.mimeType === 'string' &&
            f.mimeType.startsWith('image/')
        );

      if ((!mediaBuffer || mediaBuffer.byteLength === 0) && frames.length === 0) {
        res.status(400).json({ error: 'Gravação de aula vazia ou inválida.' });
        return;
      }

      if (mediaBuffer && mediaBuffer.byteLength > 100 * 1024 * 1024) {
        res.status(400).json({ error: 'O vídeo/gravação da aula excede o limite de 100 MB.' });
        return;
      }

      const ai = getGeminiClient();
      const parts: Array<Record<string, unknown> | ReturnType<typeof createPartFromUri> | string> = [];

      if (mediaBuffer && mediaBuffer.byteLength > 0) {
        const effectiveMime = cleanMime.startsWith('video/') || cleanMime.startsWith('audio/')
          ? cleanMime
          : 'video/webm';
        if (mediaBuffer.byteLength > 8 * 1024 * 1024) {
          const uploaded = await uploadBufferToGeminiFile(ai, mediaBuffer, effectiveMime, fileName);
          uploadedFileName = uploaded.name;
          parts.push(createPartFromUri(uploaded.uri, uploaded.mimeType));
        } else {
          parts.push({
            inlineData: {
              mimeType: effectiveMime,
              data: mediaBuffer.toString('base64'),
            },
          });
        }
      }

      for (const frame of frames) {
        parts.push({
          inlineData: {
            mimeType: String(frame.mimeType),
            data: String(frame.base64Data),
          },
        });
      }

      const frameNote =
        frames.length > 0
          ? ` Além do vídeo/áudio, o estudante capturou ${frames.length} foto(s) da lousa/slide em momentos-chave.`
          : '';

      parts.push(
        `Você está analisando uma gravação completa de aula ("${fileName}") com áudio e câmera.${frameNote}
Transcreva com fidelidade em português do Brasil TUDO o que foi explicado na fala do professor/estudante e integre em ordem cronológica o conteúdo visual que aparece na lousa, slides, fórmulas, esquemas ou caderno mostrado na câmera.
Regras:
- Organize por mudanças de assunto com títulos "## " e listas claras.
- Quando houver conteúdo visual da lousa/slide/câmera, destaque como "[Lousa / Slide: ...]" preservando fórmulas, diagramas e termos técnicos exatos.
- Nunca invente informações que não estejam no áudio ou nas imagens capturadas.
- Se não houver fala audível nem conteúdo visual legível, responda exatamente INAUDIVEL.`
      );

      const transcript = await generateTextWithContinuation(
        ai,
        parts as never,
        undefined,
        6
      );

      if (!transcript || transcript.toUpperCase() === 'INAUDIVEL' || transcript.length < 8) {
        res.status(422).json({
          error: 'Não foi possível identificar fala audível ou conteúdo visual legível nesta gravação de aula.',
        });
        return;
      }

      const cleanText = transcript.trim();
      const wordCount = cleanText.split(/\s+/).filter(Boolean).length;
      res.json({
        text: cleanText,
        wordCount,
        model: 'gemini-4-hydrogen',
      });
    } catch (err) {
      res.status(500).json({ error: formatGeminiError(err, 'Erro ao transcrever gravação da aula.') });
    } finally {
      if (uploadedFileName) {
        try {
          const ai = getGeminiClient();
          await ai.files.delete({ name: uploadedFileName });
        } catch {
          // ignore cleanup failure
        }
      }
    }
  });

  app.post('/api/sources/extract-media', async (req: Request, res: Response) => {
    try {
      const fileName = safeTrimText(req.body?.fileName, 200) || 'midia';
      const mimeType = safeTrimText(req.body?.mimeType, 80).toLowerCase();
      const mediaKind = req.body?.mediaKind === 'audio' ? 'audio' : 'image';
      const base64Data = typeof req.body?.base64Data === 'string' ? req.body.base64Data : '';

      const allowedImageMimes = [
        'image/png',
        'image/jpeg',
        'image/jpg',
        'image/webp',
        'image/heic',
        'image/heif',
      ];
      const normalizedAudioMime = mediaKind === 'audio' ? normalizeAudioMimeType(mimeType) : null;

      if (!base64Data || base64Data.length > 20_000_000) {
        res.status(400).json({ error: 'Arquivo de mídia inválido ou maior que 15 MB.' });
        return;
      }

      if (mediaKind === 'image' && !allowedImageMimes.includes(mimeType)) {
        res.status(400).json({ error: 'Formato de imagem não suportado. Use PNG, JPG, WEBP ou HEIC.' });
        return;
      }

      if (mediaKind === 'audio' && !normalizedAudioMime) {
        res.status(400).json({ error: 'Formato de áudio não suportado. Use MP3, WAV, M4A, OGG ou WEBM.' });
        return;
      }

      const ai = getGeminiClient();

      if (mediaKind === 'audio' && normalizedAudioMime) {
        const promptText = `Transcreva com fidelidade em português do Brasil esta gravação de aula ou estudo (${fileName}), organizando em tópicos claros quando houver mudança de assunto e preservando termos técnicos. Nunca invente conteúdo. Se o áudio estiver mudo, inaudível ou sem fala compreensível, responda exatamente INAUDIVEL.`;

        const transcribeRes = await ai.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: {
            parts: [
              { inlineData: { mimeType: normalizedAudioMime, data: base64Data } },
              { text: promptText },
            ],
          },
        });
        const transcript = (transcribeRes.text ?? '').trim();

        if (!transcript || transcript.toUpperCase() === 'INAUDIVEL' || transcript.length < 6) {
          res.status(422).json({
            error: 'Não há fala audível ou conteúdo suficiente nesta gravação de áudio para transcrever.',
          });
          return;
        }

        res.json({ text: transcript.slice(0, 180000), model: 'gemini-3.5-transcribe' });
        return;
      }

      const imageMime = mimeType === 'image/jpg' ? 'image/jpeg' : mimeType;
      const ocrRes = await generateWithFallback(ai, {
        contents: {
          parts: [
            { inlineData: { mimeType: imageMime, data: base64Data } },
            {
              text: `Analise esta imagem de estudo ("${fileName}") em português do Brasil:
1. Se houver texto, anotações, títulos, tabelas, rótulos ou fórmulas visíveis, transcreva-os integralmente (OCR) organizados por seções.
2. Se for fotografia científica, lâmina histológica, anatomia, animal, mapa, gráfico ou esquema visual (mesmo com pouco ou nenhum texto), descreva objetivamente o que está visível na imagem (estruturas identificáveis, características morfológicas, partes e relações visuais).
3. Nunca invente conteúdo que não esteja na imagem. Responda exatamente ILEGIVEL apenas se a imagem estiver completamente em branco, toda preta ou totalmente corrompida.`,
            },
          ],
        },
      });

      const ocrText = (ocrRes.text ?? '').trim();
      if (!ocrText || ocrText.toUpperCase() === 'ILEGIVEL' || ocrText.length < 10) {
        res.status(422).json({
          error: 'Não foi possível identificar conteúdo visual ou texto legível nesta imagem. Envie uma foto mais nítida.',
        });
        return;
      }

      res.json({ text: ocrText.slice(0, 180000) });
    } catch (err) {
      res.status(500).json({ error: formatGeminiError(err, 'Erro ao processar mídia enviada.') });
    }
  });

  app.post('/api/audio/transcribe', async (req: Request, res: Response) => {
    try {
      const fileName = safeTrimText(req.body?.fileName, 200) || 'gravacao-microfone.webm';
      const rawMime = safeTrimText(req.body?.mimeType, 120) || 'audio/webm';
      const base64Data = typeof req.body?.base64Data === 'string' ? req.body.base64Data : '';
      const mode =
        req.body?.mode === 'podcast_prompt' || req.body?.mode === 'note'
          ? req.body.mode
          : 'source';

      const normalizedMime = normalizeAudioMimeType(rawMime);
      if (!normalizedMime) {
        res.status(400).json({
          error: 'Formato de áudio do microfone não suportado. Use WEBM, WAV, MP3, OGG ou MP4.',
        });
        return;
      }

      if (!base64Data || base64Data.length > 20_000_000) {
        res.status(400).json({
          error: 'Áudio vazio ou acima do limite permitido (15 MB).',
        });
        return;
      }

      const instruction =
        mode === 'podcast_prompt'
          ? `Transcreva exatamente o que foi falado pelo estudante neste áudio (${fileName}) em português do Brasil, preservando instruções, termos da matéria e perguntas para orientar o episódio de podcast. Não invente palavras. Se estiver mudo ou sem fala audível, responda exatamente INAUDIVEL.`
          : `Transcreva com fidelidade em português do Brasil esta gravação de voz ou aula (${fileName}), pontuando com clareza e preservando todos os termos técnicos. Não invente conteúdo. Se estiver mudo, silencioso ou inaudível, responda exatamente INAUDIVEL.`;

      const ai = getGeminiClient();
      let transcribeRes;
      let lastErr: unknown;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        if (attempt > 0) await sleepMs(500);
        try {
          transcribeRes = await ai.models.generateContent({
            model: 'gemini-3.5-transcribe',
            contents: {
              parts: [
                { inlineData: { mimeType: normalizedMime, data: base64Data } },
                { text: instruction },
              ],
            },
          });
          break;
        } catch (err) {
          lastErr = err;
        }
      }

      if (!transcribeRes) {
        throw lastErr instanceof Error ? lastErr : new Error('Falha ao transcrever áudio.');
      }

      const transcript = (transcribeRes.text ?? '').trim();
      if (!transcript || transcript.toUpperCase() === 'INAUDIVEL' || transcript.length < 4) {
        res.status(422).json({
          error: 'Não foi possível identificar fala audível na gravação. Aproxime o microfone e tente novamente.',
        });
        return;
      }

      const cleanText = transcript.slice(0, 180000);
      const wordCount = cleanText.split(/\s+/).filter(Boolean).length;
      res.json({
        text: cleanText,
        wordCount,
        model: 'gemini-3.5-transcribe',
      });
    } catch (err) {
      res.status(500).json({
        error: formatGeminiError(err, 'Erro ao transcrever áudio do microfone.'),
      });
    }
  });

  app.post('/api/study/summarize', async (req: Request, res: Response) => {
    try {
      const title = safeTrimText(req.body?.title, 160);
      const subject = safeTrimText(req.body?.subject, 100) || 'Estudos Gerais';
      const sourcesText = safeString(req.body?.sourcesText);

      if (!title || !sourcesText) {
        res.status(400).json({ error: 'Título e conteúdo das fontes são obrigatórios.' });
        return;
      }

      const ai = getGeminiClient();
      const compactSourcesForJson = createCompactContextForStructuredJson(sourcesText, 75000);

      const [summaryMarkdown, structuredResponse] = await Promise.all([
        synthesizeUnlimitedDeepSummary({
          ai,
          title,
          subject,
          sourcesText,
        }),
        generateWithFallback(ai, {
          contents: `Você é um tutor especialista em aprendizado ativo.
Com base nos materiais de "${title}" (${subject}), gere em português do Brasil:
1. feynmanSummary: Explicação intuitiva e memorável usando o Método Feynman (analogia simples e direta).
2. keyTakeaways: Lista de 6 a 12 pontos-chave objetivos cobrindo o material.
3. flashcards: Lista de 6 a 12 flashcards atômicos de recuperação ativa (front = pergunta clara, back = resposta objetiva).

Materiais:
${compactSourcesForJson}`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                feynmanSummary: { type: Type.STRING },
                keyTakeaways: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                flashcards: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      front: { type: Type.STRING },
                      back: { type: Type.STRING },
                    },
                    required: ['front', 'back'],
                  },
                },
              },
              required: ['feynmanSummary', 'keyTakeaways', 'flashcards'],
            },
          },
        }),
      ]);

      const parsed = JSON.parse(extractJsonText(structuredResponse.text, '{}'));
      res.json({
        summaryMarkdown: safeString(summaryMarkdown),
        feynmanSummary: safeTrimText(parsed.feynmanSummary, 30000),
        keyTakeaways: Array.isArray(parsed.keyTakeaways)
          ? parsed.keyTakeaways.slice(0, 25).map((x: unknown) => safeTrimText(x, 400)).filter(Boolean)
          : [],
        flashcards: Array.isArray(parsed.flashcards)
          ? parsed.flashcards
              .slice(0, 15)
              .map((c: { front?: unknown; back?: unknown }) => ({
                front: safeTrimText(c?.front, 600),
                back: safeTrimText(c?.back, 2000),
              }))
              .filter((c: { front: string; back: string }) => c.front && c.back)
          : [],
      });
    } catch (err) {
      res.status(500).json({ error: formatGeminiError(err, 'Erro ao gerar resumo.') });
    }
  });

  app.post('/api/study/adjust-summary', async (req: Request, res: Response) => {
    try {
      const title = safeTrimText(req.body?.title, 160);
      const subject = safeTrimText(req.body?.subject, 100) || 'Estudos Gerais';
      const action = req.body?.action === 'condense' ? 'condense' : 'expand';
      const targetTopic = safeTrimText(req.body?.targetTopic, 180);
      const customInstruction = safeTrimText(req.body?.customInstruction, 800);
      const currentSummaryMarkdown = safeString(req.body?.currentSummaryMarkdown);
      const sourcesText = safeString(req.body?.sourcesText);

      if (!title || !currentSummaryMarkdown) {
        res.status(400).json({ error: 'Resumo atual é obrigatório para ajustar o tamanho.' });
        return;
      }

      if (action === 'expand' && (!sourcesText || sourcesText.trim().split(/\s+/).length < 15)) {
        res.json({
          insufficientInfo: true,
          warningMessage:
            'Não há informações suficientes nos materiais conectados para reescrever/ampliar este resumo sem inventar conteúdo. Adicione mais arquivos ou anotações na aba Materiais.',
        });
        return;
      }

      const ai = getGeminiClient();
      const customDirective = customInstruction
        ? `\nPedido específico do estudante:\n"${customInstruction}"\n`
        : '';
      const topicScopeDirective = targetTopic
        ? `\nESCOPO FOCADO: Trabalhe especificamente no tópico "## ${targetTopic}", mantendo todos os demais tópicos ("## ...") preservados na resposta final.\n`
        : '';

      const compactSources = sourcesText.length > 90000
        ? createCompactContextForStructuredJson(sourcesText, 85000)
        : sourcesText;

      const checkResp = await generateWithFallback(ai, {
        contents:
          action === 'expand'
            ? `Analise se existem detalhes, explicações didáticas, exemplos ou informações nos Materiais Originais que podem enriquecer e explicar melhor ${
                targetTopic ? `o tópico "${targetTopic}" do` : 'o'
              } Resumo Atual de "${title}" (${subject}), sem inventar fatos externos.
Responda JSON com:
- "insufficientInfo": true SOMENTE se 100% das informações dos materiais para esse escopo já estiverem totalmente esgotadas e explicadas no resumo atual.
- "warningMessage": explicação clara se insufficientInfo=true.

Resumo Atual (trecho):
${currentSummaryMarkdown.slice(0, 35000)}

Materiais Originais:
${compactSources}`
            : `Avalie se ${
                targetTopic ? `o tópico "${targetTopic}" do` : 'o'
              } Resumo Atual de "${title}" (${subject}) pode ser reescrito em poucas palavras de forma mais direta e enxuta sem destruir a compreensão mínima (só defina insufficientInfo=true se já estiver abaixo de ~35 palavras).`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              insufficientInfo: { type: Type.BOOLEAN },
              warningMessage: { type: Type.STRING },
            },
            required: ['insufficientInfo', 'warningMessage'],
          },
        },
      });

      const checkParsed = JSON.parse(extractJsonText(checkResp.text, '{}'));
      if (checkParsed.insufficientInfo) {
        res.json({
          insufficientInfo: true,
          warningMessage:
            safeTrimText(checkParsed.warningMessage, 600) ||
            'Não há informações extras suficientes nos materiais conectados para ampliar sem inventar conteúdo.',
        });
        return;
      }

      const rewritePrompt =
        action === 'expand'
          ? `Reescreva ${
              targetTopic ? `aprofundando especialmente o tópico "## ${targetTopic}"` : 'o resumo inteiro'
            } de "${title}" (${subject}) em português do Brasil de forma MAIS EXPLICATIVA E DIDÁTICA ("pensando em explicar melhor"), detalhando o porquê, mecanismos, definições, exemplos, imagens/esquemas e conexões sustentados pelos Materiais Originais.
${topicScopeDirective}${customDirective}
REGRAS:
- Não tenha limite máximo artificial de tamanho.
- Preserve todos os capítulos e tópicos importantes existentes no Resumo Atual e enriqueça com dados reais dos Materiais Originais.
- Nunca invente fatos externos aos materiais.
- Retorne APENAS o Markdown completo atualizado (sem envolver em \`\`\`markdown).

Resumo Atual:
${currentSummaryMarkdown}

Materiais Originais:
${compactSources}`
          : `Reescreva ${
              targetTopic ? `o tópico "## ${targetTopic}" (mantendo as demais seções intactas)` : 'CADA tópico ("## " e "### ")'
            } do resumo abaixo sobre "${title}" (${subject}) em português do Brasil RESUMINDO COM POUCAS PALAVRAS E CLAREZA.
${topicScopeDirective}${customDirective}
REGRAS:
- Mantenha TODOS os títulos principais "## " e a ordem lógica do livro/apostila para não haver corte seco de capítulos.
- Em cada tópico, sintetize em frases curtas, diretas e fáceis de revisar.
- Retorne APENAS o Markdown completo atualizado (sem envolver em \`\`\`markdown).

Resumo Atual:
${currentSummaryMarkdown}`;

      const nextMarkdown = await generateTextWithContinuation(ai, rewritePrompt, undefined, 8);
      if (!nextMarkdown.trim()) {
        res.json({
          insufficientInfo: true,
          warningMessage: 'Não foi possível reorganizar o resumo com os materiais atuais.',
        });
        return;
      }

      res.json({
        insufficientInfo: false,
        summaryMarkdown: nextMarkdown.trim(),
      });
    } catch (err) {
      res.status(500).json({ error: formatGeminiError(err, 'Erro ao ajustar tamanho do resumo.') });
    }
  });

  app.post('/api/study/quiz', async (req: Request, res: Response) => {
    try {
      const title = safeTrimText(req.body?.title, 160);
      const sourcesText = safeTrimText(req.body?.sourcesText, 120000);
      const difficultyInput = safeTrimText(req.body?.difficulty, 30) as QuizDifficulty;
      const difficulty: QuizDifficulty = ['basico', 'intermediario', 'avancado'].includes(difficultyInput)
        ? difficultyInput
        : 'intermediario';
      const questionCount = Math.min(10, Math.max(3, Number(req.body?.questionCount) || 5));

      if (!title || !sourcesText) {
        res.status(400).json({ error: 'Fontes insuficientes para gerar o questionário.' });
        return;
      }

      const ai = getGeminiClient();
      const response = await generateWithFallback(ai, {
        contents: `Crie um questionário de estudo ativo em português do Brasil com ${questionCount} questões de múltipla escolha (4 alternativas cada) no nível "${difficulty}" baseado exclusivamente no material de "${title}".
Inclua:
- explanation: explicação clara do porquê da resposta correta
- conceptTag: tag de conceito curto
- hint: uma dica orientadora sutil (sem entregar a alternativa) para ajudar o aluno caso ele tente pular a questão sem responder.

Material:
${sourcesText}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              quizTitle: { type: Type.STRING },
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    question: { type: Type.STRING },
                    options: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                    correctIndex: { type: Type.INTEGER },
                    explanation: { type: Type.STRING },
                    conceptTag: { type: Type.STRING },
                    hint: { type: Type.STRING },
                  },
                  required: ['question', 'options', 'correctIndex', 'explanation', 'conceptTag', 'hint'],
                },
              },
            },
            required: ['quizTitle', 'questions'],
          },
        },
      });

      const parsed = JSON.parse(extractJsonText(response.text, '{}'));
      const questions = Array.isArray(parsed.questions)
        ? parsed.questions.slice(0, 20).map((q: Record<string, unknown>, index: number) => {
            const opts = Array.isArray(q.options)
              ? q.options.slice(0, 4).map((o) => safeTrimText(o, 280)).filter(Boolean)
              : [];
            const rawIdx = typeof q.correctIndex === 'number' ? q.correctIndex : 0;
            const correctIndex = Math.max(0, Math.min(Math.max(0, opts.length - 1), rawIdx));
            return {
              id: `q-${Date.now()}-${index}`,
              question: safeTrimText(q.question, 500),
              options: opts,
              correctIndex,
              explanation: safeTrimText(q.explanation, 600),
              conceptTag: safeTrimText(q.conceptTag, 60) || 'Conceito',
              hint: safeTrimText(q.hint, 280),
            };
          }).filter((q: { question: string; options: string[] }) => q.question && q.options.length >= 2)
        : [];

      if (questions.length === 0) {
        res.status(422).json({ error: 'Não foi possível gerar questões válidas a partir do material.' });
        return;
      }

      res.json({
        title: safeTrimText(parsed.quizTitle, 160) || `Questionário: ${title}`,
        difficulty,
        questions,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao elaborar questionário.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/study/mindmap', async (req: Request, res: Response) => {
    try {
      const title = safeTrimText(req.body?.title, 160);
      const sourcesText = safeTrimText(req.body?.sourcesText, 120000);

      if (!title || !sourcesText) {
        res.status(400).json({ error: 'Fontes insuficientes para gerar o mapa mental.' });
        return;
      }

      const ai = getGeminiClient();
      const response = await generateWithFallback(ai, {
        contents: `Gere um mapa mental hierárquico inteligente em português do Brasil para "${title}" com 1 nó raiz (id: "root", parentId: null, depth: 0, category: "core"), 3 a 4 ramos principais (depth: 1, category: "concept") e 2 sub-ramos por ramo (depth: 2, category: "detail" ou "application"). Máximo 16 nós no total, com rótulos curtos e resumos explicativos claros.

Material:
${sourcesText}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              rootTitle: { type: Type.STRING },
              nodes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    parentId: { type: Type.STRING, nullable: true },
                    label: { type: Type.STRING },
                    summary: { type: Type.STRING },
                    depth: { type: Type.INTEGER },
                    category: { type: Type.STRING },
                  },
                  required: ['id', 'label', 'summary', 'depth', 'category'],
                },
              },
            },
            required: ['rootTitle', 'nodes'],
          },
        },
      });

      const parsed = JSON.parse(extractJsonText(response.text, '{}'));
      const rawNodes = Array.isArray(parsed.nodes) ? parsed.nodes.slice(0, 40) : [];
      const nodes = rawNodes.map((n: Record<string, unknown>, idx: number) => ({
        id: safeTrimText(n.id, 40) || `node-${idx}`,
        parentId: n.parentId ? safeTrimText(n.parentId, 40) : null,
        label: safeTrimText(n.label, 80) || 'Conceito',
        summary: safeTrimText(n.summary, 320) || '',
        depth: typeof n.depth === 'number' ? Math.max(0, Math.min(3, n.depth)) : idx === 0 ? 0 : 1,
        category: ['core', 'concept', 'detail', 'application'].includes(String(n.category))
          ? (String(n.category) as 'core' | 'concept' | 'detail' | 'application')
          : 'concept',
      }));

      if (nodes.length === 0) {
        res.status(422).json({ error: 'Não foi possível estruturar o mapa mental.' });
        return;
      }

      res.json({
        rootTitle: safeTrimText(parsed.rootTitle, 160) || title,
        nodes,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao gerar mapa mental.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/study/podcast', async (req: Request, res: Response) => {
    try {
      const title = safeTrimText(req.body?.title, 160);
      const rawSources = safeString(req.body?.sourcesText);
      const sourcesText = rawSources ? createCompactContextForStructuredJson(rawSources, 100000) : '';
      const focusPrompt = safeTrimText(req.body?.focusPrompt, 1200);
      const format: PodcastFormat = normalizePodcastFormat(req.body?.format);
      const voicePreset = resolveVoicePreset(req.body?.voicePreset).id;

      const effectiveMaterial = [sourcesText, focusPrompt ? `Foco / Gravação de voz do estudante:\n${focusPrompt}` : '']
        .filter(Boolean)
        .join('\n\n');

      if (!title || !effectiveMaterial) {
        res.status(400).json({ error: 'Fontes ou instruções de voz são necessárias para gerar o podcast.' });
        return;
      }

      const wordCount = effectiveMaterial.trim().split(/\s+/).length;
      if (wordCount < 20) {
        res.status(422).json({
          insufficientInfo: true,
          error:
            'Não há informações suficientes nos materiais ou na gravação para criar um podcast fundamentado sem inventar conteúdo. Adicione um material mais completo.',
        });
        return;
      }

      const directive = getPodcastFormatDirective(format);
      const ai = getGeminiClient();
      const scriptResp = await generateWithFallback(ai, {
        contents: `Crie um roteiro envolvente de podcast educacional em português do Brasil no estilo NotebookLM Audio Overview entre dois apresentadores: "Ana" e "Lucas".
${directive.toneInstruction}
O episódio deve abordar o conteúdo de "${title}"${focusPrompt ? ` com atenção especial a: ${focusPrompt}` : ''} em ${directive.lineRange} curtas e naturais (use marcadores sutis como "<breath>" ou "|sim|" quando natural para conversa falada, sem exageros).
REGRA ESTRITA: Não invente fatos fora do material. Se o material for insuficiente para sustentar o episódio, defina "insufficientInfo": true e preencha "warningMessage".

Material:
${effectiveMaterial}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              insufficientInfo: { type: Type.BOOLEAN },
              warningMessage: { type: Type.STRING },
              episodeTitle: { type: Type.STRING },
              scriptLines: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    speaker: { type: Type.STRING },
                    text: { type: Type.STRING },
                  },
                  required: ['speaker', 'text'],
                },
              },
            },
            required: ['insufficientInfo', 'episodeTitle', 'scriptLines'],
          },
        },
      });

      const parsed = JSON.parse(extractJsonText(scriptResp.text, '{}'));
      if (parsed.insufficientInfo) {
        res.status(422).json({
          insufficientInfo: true,
          error:
            safeTrimText(parsed.warningMessage, 400) ||
            'Os materiais enviados não contêm informações suficientes para este formato de podcast.',
        });
        return;
      }

      const scriptLines: PodcastLine[] = Array.isArray(parsed.scriptLines)
        ? parsed.scriptLines
            .slice(0, 20)
            .map((line: Record<string, unknown>, idx: number) => ({
              speaker: (line.speaker === 'Lucas' ? 'Lucas' : line.speaker === 'Ana' ? 'Ana' : idx % 2 === 0 ? 'Ana' : 'Lucas') as 'Ana' | 'Lucas',
              text: safeTrimText(line.text, 480),
            }))
            .filter((l: PodcastLine) => l.text.length > 0)
        : [];

      if (scriptLines.length < 2) {
        res.status(422).json({ error: 'Não foi possível criar o roteiro do podcast.' });
        return;
      }

      const audioResult = await synthesizePodcastMp3(scriptLines, voicePreset);

      res.json({
        title: safeTrimText(parsed.episodeTitle, 180) || `Podcast: ${title}`,
        format,
        voicePreset,
        scriptLines,
        audioBase64: audioResult.audioBase64,
        audioMimeType: 'audio/mpeg',
        durationSeconds: audioResult.durationSeconds,
      });
    } catch (err) {
      const message = formatGeminiError(err, 'Erro ao gerar podcast em MP3.');
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/study/podcast-audio', async (req: Request, res: Response) => {
    try {
      const rawLines = Array.isArray(req.body?.scriptLines) ? req.body.scriptLines : [];
      const voicePreset = resolveVoicePreset(req.body?.voicePreset).id;
      const scriptLines: PodcastLine[] = rawLines
        .slice(0, 20)
        .map((line: Record<string, unknown>, idx: number) => ({
          speaker: (line?.speaker === 'Lucas' ? 'Lucas' : idx % 2 === 0 ? 'Ana' : 'Lucas') as 'Ana' | 'Lucas',
          text: safeTrimText(line?.text, 480),
        }))
        .filter((l: PodcastLine) => l.text.length > 0);

      if (scriptLines.length === 0) {
        res.status(400).json({ error: 'Roteiro vazio para síntese de áudio.' });
        return;
      }

      const audioResult = await synthesizePodcastMp3(scriptLines, voicePreset);
      res.json({
        audioBase64: audioResult.audioBase64,
        audioMimeType: 'audio/mpeg',
        durationSeconds: audioResult.durationSeconds,
      });
    } catch (err) {
      const message = formatGeminiError(err, 'Erro ao sintetizar áudio MP3.');
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/study/rewrite-questions', async (req: Request, res: Response) => {
    try {
      const title = safeTrimText(req.body?.title, 160);
      const sourcesText = safeTrimText(req.body?.sourcesText, 120000);
      const rawWrong = Array.isArray(req.body?.wrongQuestions) ? req.body.wrongQuestions : [];

      if (!title || rawWrong.length === 0) {
        res.status(400).json({ error: 'Nenhuma questão errada informada para reescrita.' });
        return;
      }

      const wrongItems = rawWrong.slice(0, 10).map((w: Record<string, unknown>) => ({
        id: safeTrimText(w.id, 80),
        question: safeTrimText(w.question, 500),
        conceptTag: safeTrimText(w.conceptTag, 80),
        explanation: safeTrimText(w.explanation, 500),
      }));

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        res.status(200).json({ questions: [], unavailable: true });
        return;
      }

      const ai = getGeminiClient();
      const prompt = `Você é um especialista em avaliação formativa anti-decoreba.
O aluno errou as questões abaixo no assunto "${title}".
Reescreva CADA questão completamente (novo enunciado, nova situação/abordagem, novas 4 alternativas em ordem diferente) testando o MESMO conceito subjacente para garantir compreensão real e impedir memorização mecânica.
Inclua também uma dica orientadora sutil ("hint") sem entregar a resposta.

Questões erradas:
${JSON.stringify(wrongItems, null, 2)}

Material de referência:
${sourcesText || '(usar contexto das questões acima)'}`;

      const schemaConfig = {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            rewritten: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  originalId: { type: Type.STRING },
                  question: { type: Type.STRING },
                  options: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  correctIndex: { type: Type.INTEGER },
                  explanation: { type: Type.STRING },
                  conceptTag: { type: Type.STRING },
                  hint: { type: Type.STRING },
                },
                required: ['originalId', 'question', 'options', 'correctIndex', 'explanation', 'conceptTag', 'hint'],
              },
            },
          },
          required: ['rewritten'],
        },
      };

      let response;
      try {
        response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: schemaConfig,
        });
      } catch {
        try {
          response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: prompt,
            config: schemaConfig,
          });
        } catch {
          res.status(200).json({ questions: [], unavailable: true });
          return;
        }
      }

      const parsed = JSON.parse(extractJsonText(response.text, '{}'));
      const rewritten = Array.isArray(parsed.rewritten)
        ? parsed.rewritten.slice(0, 10).map((q: Record<string, unknown>, idx: number) => {
            const opts = Array.isArray(q.options)
              ? q.options.slice(0, 4).map((o) => safeTrimText(o, 280)).filter(Boolean)
              : [];
            const rawIdx = typeof q.correctIndex === 'number' ? q.correctIndex : 0;
            const correctIndex = Math.max(0, Math.min(Math.max(0, opts.length - 1), rawIdx));
            return {
              id: `q-rw-${Date.now()}-${idx}`,
              rewrittenFromId: safeTrimText(q.originalId, 80),
              question: safeTrimText(q.question, 500),
              options: opts,
              correctIndex,
              explanation: safeTrimText(q.explanation, 600),
              conceptTag: safeTrimText(q.conceptTag, 60) || 'Reforço',
              hint: safeTrimText(q.hint, 280),
            };
          }).filter((q: { question: string; options: string[] }) => q.question && q.options.length >= 2)
        : [];

      if (rewritten.length === 0) {
        res.status(200).json({ questions: [], unavailable: true });
        return;
      }

      res.json({ questions: rewritten });
    } catch {
      res.status(200).json({ questions: [], unavailable: true });
    }
  });

  app.post('/api/study/thea-kit', async (req: Request, res: Response) => {
    try {
      const subject = safeTrimText(req.body?.subject, 100);
      const title = safeTrimText(req.body?.title, 160) || `Guia de Estudo: ${subject}`;
      const extraInfo = safeString(req.body?.extraInfo);
      const sourcesText = safeString(req.body?.sourcesText);
      const summaryStyle = safeTrimText(req.body?.summaryStyle, 40) as TheaSummaryStyle;
      const difficulty = normalizeTheaDifficulty(safeTrimText(req.body?.difficulty, 30));
      const questionCount = clampTheaQuestionCount(Number(req.body?.questionCount) || 5);

      if (!subject || (!sourcesText && !extraInfo)) {
        res.status(400).json({
          error: 'Informe a matéria e envie um PDF ou informações de estudo para criar o kit Thea.',
        });
        return;
      }

      const styleDirective = getTheaSummaryPromptDirective(summaryStyle);
      const ai = getGeminiClient();
      const effectiveText = sourcesText || extraInfo;
      const compactForStructured = createCompactContextForStructuredJson(effectiveText, 75000);

      const [summaryMarkdown, structuredResponse] = await Promise.all([
        synthesizeUnlimitedDeepSummary({
          ai,
          title,
          subject,
          sourcesText: effectiveText,
          styleDirective,
          extraInfo,
        }),
        generateWithFallback(ai, {
          contents: `Você é o sistema pedagógico do Thea (thea.study), especialista em aprendizado ativo para "${title}" (${subject}) em português do Brasil.
Nível das perguntas: ${difficulty}
Quantidade exata de perguntas: ${questionCount}
Foco adicional do aluno: ${extraInfo || '(seguir integralmente os materiais anexados)'}

Gere com fidelidade absoluta ao conteúdo abaixo:
1. feynmanSummary: Explicação intuitiva e memorável no estilo Feynman para fixar os conceitos centrais.
2. keyTakeaways: Lista de 6 a 12 pontos-chave de retenção rápida cobrindo todo o material.
3. flashcards: Lista de 6 a 12 flashcards atômicos (front = pergunta objetiva, back = resposta concisa).
4. quizTitle: Título curto para o teste criado (ex: "Prática Thea: ${subject}").
5. questions: Exatamente ${questionCount} questões de múltipla escolha (4 alternativas distintas cada, "correctIndex" entre 0 e 3, "explanation" clara, "conceptTag" curto e "hint" sutil sem entregar a alternativa).

Material:
${compactForStructured}`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                feynmanSummary: { type: Type.STRING },
                keyTakeaways: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                flashcards: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      front: { type: Type.STRING },
                      back: { type: Type.STRING },
                    },
                    required: ['front', 'back'],
                  },
                },
                quizTitle: { type: Type.STRING },
                questions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      question: { type: Type.STRING },
                      options: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                      correctIndex: { type: Type.INTEGER },
                      explanation: { type: Type.STRING },
                      conceptTag: { type: Type.STRING },
                      hint: { type: Type.STRING },
                    },
                    required: ['question', 'options', 'correctIndex', 'explanation', 'conceptTag', 'hint'],
                  },
                },
              },
              required: [
                'feynmanSummary',
                'keyTakeaways',
                'flashcards',
                'quizTitle',
                'questions',
              ],
            },
          },
        }),
      ]);

      const parsed = JSON.parse(extractJsonText(structuredResponse.text, '{}'));
      const questions = Array.isArray(parsed.questions)
        ? parsed.questions
            .slice(0, 15)
            .map((q: Record<string, unknown>, index: number) => {
              const opts = Array.isArray(q.options)
                ? q.options.slice(0, 4).map((o) => safeTrimText(o, 280)).filter(Boolean)
                : [];
              const rawIdx = typeof q.correctIndex === 'number' ? q.correctIndex : 0;
              const correctIndex = Math.max(0, Math.min(Math.max(0, opts.length - 1), rawIdx));
              return {
                id: `q-thea-${Date.now()}-${index}`,
                question: safeTrimText(q.question, 500),
                options: opts,
                correctIndex,
                explanation: safeTrimText(q.explanation, 600),
                conceptTag: safeTrimText(q.conceptTag, 60) || subject.slice(0, 40),
                hint: safeTrimText(q.hint, 280),
              };
            })
            .filter((q: { question: string; options: string[] }) => q.question && q.options.length >= 2)
        : [];

      const finalSummary = safeString(summaryMarkdown);
      if (!finalSummary || questions.length === 0) {
        res.status(422).json({
          error: 'Não foi possível gerar o resumo e as perguntas a partir do conteúdo enviado.',
        });
        return;
      }

      res.json({
        summaryMarkdown: finalSummary,
        feynmanSummary: safeTrimText(parsed.feynmanSummary, 30000),
        keyTakeaways: Array.isArray(parsed.keyTakeaways)
          ? parsed.keyTakeaways.slice(0, 25).map((x: unknown) => safeTrimText(x, 400)).filter(Boolean)
          : [],
        flashcards: Array.isArray(parsed.flashcards)
          ? parsed.flashcards
              .slice(0, 15)
              .map((c: { front?: unknown; back?: unknown }) => ({
                front: safeTrimText(c?.front, 600),
                back: safeTrimText(c?.back, 2000),
              }))
              .filter((c: { front: string; back: string }) => c.front && c.back)
          : [],
        quizTitle: safeTrimText(parsed.quizTitle, 160) || `Prática Thea: ${subject}`,
        difficulty,
        questions,
      });
    } catch (err) {
      res.status(500).json({ error: formatGeminiError(err, 'Erro ao gerar Kit de Estudo Thea.') });
    }
  });

  app.post('/api/study/ask', async (req: Request, res: Response) => {
    try {
      const title = safeTrimText(req.body?.title, 160);
      const subject = safeTrimText(req.body?.subject, 100) || 'Estudos Gerais';
      const question = safeTrimText(req.body?.question, 800);
      const sourcesText = safeTrimText(req.body?.sourcesText, 120000);
      const rawChunks = Array.isArray(req.body?.retrievedChunks) ? req.body.retrievedChunks : [];

      if (!question || (!sourcesText && rawChunks.length === 0)) {
        res.status(400).json({ error: 'Digite uma pergunta e garanta que há materiais neste kit.' });
        return;
      }

      const chunks: Array<{ chunkId: string; sourceTitle: string; heading?: string; text: string }> =
        rawChunks
          .slice(0, 8)
          .map((c: Record<string, unknown>, idx: number) => ({
            chunkId: safeTrimText(c.chunkId, 60) || `chunk-${idx}`,
            sourceTitle: safeTrimText(c.sourceTitle, 200) || 'Material',
            heading: safeTrimText(c.heading, 120) || 'Trecho',
            text: safeTrimText(c.text, 1600),
          }))
          .filter((c: { text: string }) => Boolean(c.text));

      const ragContextBlock =
        chunks.length > 0
          ? chunks
              .map(
                (c) =>
                  `[ID: ${c.chunkId}] Fonte: "${c.sourceTitle}" (${c.heading})\n${c.text}`
              )
              .join('\n\n---\n\n')
          : sourcesText;

      const ai = getGeminiClient();
      const response = await generateWithFallback(ai, {
        contents: `Você é um tutor fundamentado em RAG (inspirado no NotebookLM) do kit "${title}" (${subject}).
Responda em português do Brasil à dúvida do aluno USANDO EXCLUSIVAMENTE os trechos recuperados abaixo.
Regras obrigatórias:
1. Se os trechos NÃO contiverem informação suficiente para responder com segurança à dúvida sem inventar fatos externos, defina "insufficientInfo": true, explique em "missingInfoReason" o que falta nos materiais enviados, dê uma resposta honesta em "answer" avisando que o material não aborda esse ponto, e retorne "citedChunkIds": [].
2. Se os trechos responderem à dúvida, defina "insufficientInfo": false, escreva a resposta didática em "answer" e liste em "citedChunkIds" os IDs exatos dos trechos que sustentam a explicação.

Pergunta do aluno:
${question}

Trechos recuperados (RAG):
${ragContextBlock}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              answer: { type: Type.STRING },
              insufficientInfo: { type: Type.BOOLEAN },
              missingInfoReason: { type: Type.STRING },
              citedChunkIds: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['answer', 'insufficientInfo', 'missingInfoReason', 'citedChunkIds'],
          },
        },
      });

      const parsed = JSON.parse(extractJsonText(response.text, '{}'));
      const answer = safeTrimText(parsed.answer, 6000);
      const insufficientInfo = Boolean(parsed.insufficientInfo);
      const missingInfoReason = safeTrimText(parsed.missingInfoReason, 500);
      const citedIds = Array.isArray(parsed.citedChunkIds)
        ? parsed.citedChunkIds.map((id: unknown) => safeTrimText(id, 60)).filter(Boolean)
        : [];

      const citations: RagCitation[] = insufficientInfo
        ? []
        : chunks
            .filter((c) => citedIds.includes(c.chunkId))
            .map((c) => ({
              chunkId: c.chunkId,
              sourceTitle: c.sourceTitle,
              heading: c.heading,
              excerpt: c.text.length > 220 ? `${c.text.slice(0, 217)}...` : c.text,
            }));

      if (!answer) {
        res.status(422).json({ error: 'Não foi possível gerar resposta com os materiais atuais.' });
        return;
      }

      res.json({
        answer,
        insufficientInfo,
        missingInfoReason: insufficientInfo
          ? missingInfoReason || 'Os materiais atuais não trazem informações suficientes para responder a essa pergunta sem suposições.'
          : '',
        citations,
      });
    } catch (err) {
      res.status(500).json({ error: formatGeminiError(err, 'Erro ao consultar o tutor do material.') });
    }
  });

  app.post('/api/study/exam-plan', async (req: Request, res: Response) => {
    try {
      const title = safeTrimText(req.body?.title, 160);
      const subject = safeTrimText(req.body?.subject, 100) || 'Estudos Gerais';
      const examDateIso = safeTrimText(req.body?.examDateIso, 20);
      const daysUntilExam = Math.max(0, Math.min(90, Number(req.body?.daysUntilExam) || 0));
      const dailyMinutes = Math.max(15, Math.min(180, Number(req.body?.dailyMinutes) || 45));
      const sourcesText = safeTrimText(req.body?.sourcesText, 120000);
      const summaryMarkdown = safeTrimText(req.body?.summaryMarkdown, 40000);

      if (!title || !examDateIso || (!sourcesText && !summaryMarkdown)) {
        res.status(400).json({ error: 'Informe a data da prova e garanta que o caderno possui materiais.' });
        return;
      }

      const today = new Date();
      const targetStepsCount = Math.max(2, Math.min(10, daysUntilExam + 1));
      const todayIso = today.toISOString().slice(0, 10);

      const ai = getGeminiClient();
      const response = await generateWithFallback(ai, {
        contents: `Você é um planejador de estudos orientado a prova (inspirado no Astra AI) em português do Brasil.
Crie um cronograma sequencial por temas para "${title}" (${subject}) de hoje (${todayIso}) até a data da prova (${examDateIso}), com sessões de cerca de ${dailyMinutes} min.
Gere entre ${targetStepsCount} etapas sequenciais cobrindo os tópicos REAIS presentes nos materiais/resumo abaixo, alternando foco ("estudo", "pratica", "revisao", "simulado" na véspera).
REGRA ESTRITA: Não invente matérias ou tópicos fora do material abaixo. Se os materiais não tiverem tópicos reais suficientes para organizar um plano de estudo, defina "insufficientInfo": true e explique em "warningMessage".

Resumo / Fontes do caderno:
${sourcesText || summaryMarkdown}
${sourcesText && summaryMarkdown ? `\n\nResumo Estruturado:\n${summaryMarkdown}` : ''}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              insufficientInfo: { type: Type.BOOLEAN },
              warningMessage: { type: Type.STRING },
              planTitle: { type: Type.STRING },
              steps: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    dayNumber: { type: Type.INTEGER },
                    dateIso: { type: Type.STRING },
                    topic: { type: Type.STRING },
                    focusType: { type: Type.STRING },
                    objective: { type: Type.STRING },
                    durationMinutes: { type: Type.INTEGER },
                  },
                  required: ['dayNumber', 'dateIso', 'topic', 'focusType', 'objective', 'durationMinutes'],
                },
              },
            },
            required: ['insufficientInfo', 'warningMessage', 'planTitle', 'steps'],
          },
        },
      });

      const parsed = JSON.parse(extractJsonText(response.text, '{}'));
      if (parsed.insufficientInfo) {
        res.json({
          insufficientInfo: true,
          warningMessage:
            safeTrimText(parsed.warningMessage, 500) ||
            'Não há tópicos suficientes nos materiais para gerar um plano até a prova.',
          planTitle: '',
          steps: [],
        });
        return;
      }

      const validFocus = new Set(['estudo', 'pratica', 'revisao', 'simulado']);
      const steps = Array.isArray(parsed.steps)
        ? parsed.steps.slice(0, 14).map((s: Record<string, unknown>, idx: number) => {
            const rawFocus = safeTrimText(s.focusType, 20).toLowerCase();
            const focusType = (validFocus.has(rawFocus) ? rawFocus : idx === parsed.steps.length - 1 ? 'simulado' : 'estudo') as
              | 'estudo'
              | 'pratica'
              | 'revisao'
              | 'simulado';
            const fallbackDate = new Date(today.getTime() + Math.min(daysUntilExam, idx) * 86_400_000)
              .toISOString()
              .slice(0, 10);
            const rawDate = safeTrimText(s.dateIso, 20);
            return {
              id: `plan-step-${Date.now()}-${idx}`,
              dayNumber: typeof s.dayNumber === 'number' ? Math.max(1, s.dayNumber) : idx + 1,
              dateIso: /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : fallbackDate,
              topic: safeTrimText(s.topic, 120) || `Tema ${idx + 1}`,
              focusType,
              objective: safeTrimText(s.objective, 280) || 'Estudo e prática ativa dos conceitos do material.',
              durationMinutes: typeof s.durationMinutes === 'number' ? Math.max(15, Math.min(180, s.durationMinutes)) : dailyMinutes,
              completed: false,
            };
          })
        : [];

      if (steps.length === 0) {
        res.json({
          insufficientInfo: true,
          warningMessage: 'Não foi possível estruturar etapas de estudo com o material atual.',
          planTitle: '',
          steps: [],
        });
        return;
      }

      res.json({
        insufficientInfo: false,
        warningMessage: '',
        planTitle: safeTrimText(parsed.planTitle, 160) || `Plano até a prova: ${title}`,
        steps,
      });
    } catch (err) {
      res.status(500).json({ error: formatGeminiError(err, 'Erro ao montar plano de prova.') });
    }
  });

  app.post('/api/study/image-repasso', async (req: Request, res: Response) => {
    try {
      const title = safeTrimText(req.body?.title, 160) || 'Lâmina / Imagem';
      const subject = safeTrimText(req.body?.subject, 100) || 'Ciências Biológicas';
      const imageDataUrl = safeString(req.body?.imageDataUrl);
      const sourcesText = safeTrimText(req.body?.sourcesText, 40000);
      const pageTextHint = safeTrimText(req.body?.pageTextHint, 8000);

      const match = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/i);
      if (!match) {
        res.status(400).json({ error: 'Envie uma imagem válida (PNG, JPG, WEBP) ou PDF para o repasso.' });
        return;
      }

      const rawMime = match[1].toLowerCase();
      const imageMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
      const base64Data = match[2];

      const ai = getGeminiClient();
      const response = await generateWithFallback(ai, {
        contents: {
          parts: [
            { inlineData: { mimeType: imageMime, data: base64Data } },
            {
              text: `Você é um monitor de laboratório prático (${subject}) preparando um repasso ativo por imagem/PDF para "${title}".

OBJETIVO PRINCIPAL:
1) APAGAR TUDO QUE ESTÁ ESCRITO NA IMAGEM/PÁGINA DO PDF, cobrindo 100% dos textos, rótulos, legendas, títulos de setas e anotações visíveis com blocos brancos opacos.
2) DEIXAR TUDO TRANSCRITO AO LADO em "transcribedText" e preparar cada bloco apagado como pergunta de QUIZ com 5 opções.

Instruções detalhadas:
- Se a imagem/página contiver textos escritos, palavras, nomes de estruturas, legendas ou rótulos, localize CADA bloco de texto/rótulo escrito visível (até 20 blocos; agrupe palavras da mesma linha/legenda em um único bloco para não fragmentar a mesma resposta).
- As coordenadas [ymin, xmin, ymax, xmax] (escala 0 a 1000) DEVEM cobrir desde ANTES da primeira letra até DEPOIS da última letra do texto completo (incluindo acentos e descendentes), adicionando ~12 a 20 unidades em cada borda, sem apagar linhas/setas apontando para a anatomia ou células.
- Se a imagem não tiver absolutamente nenhum texto escrito (apenas foto pura de lâmina ou animal), localize até 8 estruturas anatômicas/histológicas distintas na foto para cobrança visual.
- Em "transcribedText", faça uma transcrição completa, fiel e organizada de TODO o conteúdo escrito presente nesta imagem/página (títulos, explicações, setas/legendas e termos), em texto limpo em português/termos originais para ser lida ao lado da foto apagada.
- Para cada item em "spots":
  - "answer": o texto exato que estava escrito naquele bloco apagado (curto e objetivo; máx. 90 caracteres).
  - "contextExcerpt": uma frase curta ou contexto explicativo que descreve o papel/posição daquele item no conteúdo transcrito (sem entregar exatamente a resposta se possível).
  - "hint": uma dica breve para ajudar o aluno a escolher entre as opções sem entregar a resposta literal.
  - "distractors": exatamente 4 alternativas plausíveis porém incorretas, coerentes com "${subject}" e preferencialmente usando outros termos da própria imagem/página ou do material abaixo.
- REGRA DE HONESTIDADE: Se a imagem estiver completamente vazia, ilegível ou sem conteúdo de estudo identificável, defina "insufficientInfo": true e explique em "warningMessage".

${pageTextHint ? `Texto nativo extraído desta página do PDF (use para fidelidade da transcrição):\n${pageTextHint}\n\n` : ''}Conjunto de materiais do caderno (para alinhar vocabulário e criar distratores):
${sourcesText || 'Sem texto complementar; baseie-se no que está visível na imagem/página.'}`,
            },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              insufficientInfo: { type: Type.BOOLEAN },
              warningMessage: { type: Type.STRING },
              transcribedText: { type: Type.STRING },
              spots: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    answer: { type: Type.STRING },
                    contextExcerpt: { type: Type.STRING },
                    hint: { type: Type.STRING },
                    ymin: { type: Type.INTEGER },
                    xmin: { type: Type.INTEGER },
                    ymax: { type: Type.INTEGER },
                    xmax: { type: Type.INTEGER },
                    distractors: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                  },
                  required: ['answer', 'hint', 'ymin', 'xmin', 'ymax', 'xmax', 'distractors'],
                },
              },
            },
            required: ['insufficientInfo', 'warningMessage', 'transcribedText', 'spots'],
          },
        },
      });

      const parsed = JSON.parse(extractJsonText(response.text, '{}'));
      const transcribedText = safeTrimText(parsed.transcribedText, 12000) || pageTextHint;

      if (parsed.insufficientInfo) {
        res.json({
          insufficientInfo: true,
          warningMessage:
            safeTrimText(parsed.warningMessage, 400) ||
            'Não foi possível identificar rótulos ou textos nítidos nesta imagem. Você pode marcar as tarjas manualmente clicando ou arrastando sobre a imagem.',
          transcribedText,
          spots: [],
        });
        return;
      }

      const rawSpots = Array.isArray(parsed.spots) ? parsed.spots : [];
      const spots = rawSpots
        .slice(0, 20)
        .map((item: Record<string, unknown>, idx: number) => {
          const answer = safeTrimText(item.answer, 90);
          if (!answer) return null;
          const ymin = Number(item.ymin) || 0;
          const xmin = Number(item.xmin) || 0;
          const ymax = Number(item.ymax) || ymin + 70;
          const xmax = Number(item.xmax) || xmin + 180;
          const box = padEraseBox(boxFromGeminiNormalized(ymin, xmin, ymax, xmax));
          const distractors = Array.isArray(item.distractors)
            ? item.distractors
                .map((d) => safeTrimText(d, 90))
                .filter((d) => Boolean(d) && d.toLowerCase() !== answer.toLowerCase())
                .slice(0, 4)
            : [];
          return {
            id: `spot-ai-${Date.now()}-${idx}`,
            ...box,
            answer,
            contextExcerpt: safeTrimText(item.contextExcerpt, 220),
            hint: safeTrimText(item.hint, 160),
            distractors,
          };
        })
        .filter(Boolean);

      if (spots.length === 0) {
        res.json({
          insufficientInfo: true,
          warningMessage:
            'Nenhum rótulo automático encontrado. Arraste sobre a imagem para apagar áreas em branco manualmente.',
          transcribedText,
          spots: [],
        });
        return;
      }

      res.json({
        insufficientInfo: false,
        warningMessage: '',
        transcribedText:
          transcribedText ||
          spots.map((s: { answer: string }, i: number) => `${i + 1}. ${s.answer}`).join('\n'),
        spots,
      });
    } catch (err) {
      res.status(500).json({
        error: formatGeminiError(err, 'Erro ao detectar rótulos e transcrever textos da imagem/PDF.'),
      });
    }
  });

  app.get('/api/music/search', async (req: Request, res: Response) => {
    try {
      const rawQ = safeTrimText(req.query.q, 100) || 'lofi study';
      const encoded = encodeURIComponent(rawQ);

      const [audiusResult, itunesResult] = await Promise.allSettled([
        fetch(`https://api.audius.co/v1/tracks/search?query=${encoded}&app_name=cadernovivo`),
        fetch(`https://itunes.apple.com/search?term=${encoded}&media=music&entity=song&limit=10`),
      ]);

      const tracks: MusicTrack[] = [];

      if (audiusResult.status === 'fulfilled' && audiusResult.value.ok) {
        const json = (await audiusResult.value.json()) as {
          data?: Array<{
            id?: string;
            title?: string;
            duration?: number;
            user?: { name?: string };
            artwork?: Record<string, unknown>;
          }>;
        };
        for (const item of (json.data ?? []).slice(0, 8)) {
          if (!item.id || !item.title) continue;
          const art150 = typeof item.artwork?.['150x150'] === 'string' ? item.artwork['150x150'] : undefined;
          const art480 = typeof item.artwork?.['480x480'] === 'string' ? item.artwork['480x480'] : undefined;
          const artUrl = art480 || art150;
          tracks.push({
            id: `audius-${item.id}`,
            title: safeTrimText(item.title, 140),
            artist: safeTrimText(item.user?.name, 100) || 'Artista Independente',
            artworkUrl: artUrl && artUrl.startsWith('https://') ? artUrl : undefined,
            streamUrl: `https://api.audius.co/v1/tracks/${encodeURIComponent(item.id)}/stream?app_name=cadernovivo`,
            durationSeconds: typeof item.duration === 'number' ? Math.max(0, Math.round(item.duration)) : 120,
            source: 'audius',
            isPreview: false,
          });
        }
      }

      if (itunesResult.status === 'fulfilled' && itunesResult.value.ok) {
        const json = (await itunesResult.value.json()) as {
          results?: Array<{
            trackId?: number;
            trackName?: string;
            artistName?: string;
            artworkUrl100?: string;
            previewUrl?: string;
            trackTimeMillis?: number;
          }>;
        };
        for (const item of (json.results ?? []).slice(0, 8)) {
          if (!item.trackId || !item.trackName || !item.previewUrl?.startsWith('https://')) continue;
          tracks.push({
            id: `itunes-${item.trackId}`,
            title: safeTrimText(item.trackName, 140),
            artist: safeTrimText(item.artistName, 100) || 'Artista',
            artworkUrl: item.artworkUrl100?.startsWith('https://') ? item.artworkUrl100 : undefined,
            streamUrl: item.previewUrl,
            durationSeconds: 30,
            source: 'itunes',
            isPreview: true,
          });
        }
      }

      res.json({ tracks });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao pesquisar músicas.';
      res.status(500).json({ error: message });
    }
  });

  const shareDir = path.join(os.tmpdir(), 'caderno-vivo-shares');

  app.post('/api/share', async (req: Request, res: Response) => {
    try {
      const rawNb = req.body?.notebook;
      const title = safeTrimText(rawNb?.title, 180);
      const subject = safeTrimText(rawNb?.subject, 120);
      if (!title || !subject) {
        res.status(400).json({ error: 'Título e matéria do kit são obrigatórios para compartilhar.' });
        return;
      }

      const shareId = crypto.randomBytes(6).toString('base64url');
      await fs.promises.mkdir(shareDir, { recursive: true });

      const payload = {
        shareId,
        notebook: {
          title,
          subject,
          summaryMarkdown: safeString(rawNb?.summaryMarkdown),
          feynmanSummary: safeTrimText(rawNb?.feynmanSummary, 32000),
          keyTakeaways: Array.isArray(rawNb?.keyTakeaways)
            ? rawNb.keyTakeaways.slice(0, 25).map((x: unknown) => safeTrimText(x, 400)).filter(Boolean)
            : [],
        },
        sources: Array.isArray(req.body?.sources)
          ? req.body.sources.slice(0, 40).map((s: Record<string, unknown>) => ({
              title: safeTrimText(s?.title, 200) || 'Material',
              sourceType: ['pdf', 'slides', 'text', 'markdown', 'image', 'audio'].includes(String(s?.sourceType))
                ? String(s.sourceType)
                : 'text',
              content: safeString(s?.content),
              wordCount: typeof s?.wordCount === 'number' ? Math.max(0, Math.round(s.wordCount)) : 0,
            }))
          : [],
        flashcards: Array.isArray(req.body?.flashcards)
          ? req.body.flashcards
              .slice(0, 60)
              .map((c: Record<string, unknown>) => ({
                front: safeTrimText(c?.front, 600),
                back: safeTrimText(c?.back, 2000),
              }))
              .filter((c: { front: string; back: string }) => c.front && c.back)
          : [],
        quizzes: Array.isArray(req.body?.quizzes)
          ? req.body.quizzes.slice(0, 10).map((q: Record<string, unknown>) => ({
              title: safeTrimText(q?.title, 160) || `Teste: ${title}`,
              difficulty: ['basico', 'intermediario', 'avancado'].includes(String(q?.difficulty))
                ? String(q.difficulty)
                : 'intermediario',
              questions: Array.isArray(q?.questions) ? q.questions.slice(0, 20) : [],
            }))
          : [],
        createdAtIso: new Date().toISOString(),
      };

      const targetPath = path.join(shareDir, `${shareId}.json`);
      await fs.promises.writeFile(targetPath, JSON.stringify(payload), 'utf8');
      res.json({ shareId });
    } catch (err) {
      res.status(500).json({ error: formatGeminiError(err, 'Erro ao criar link de compartilhamento.') });
    }
  });

  app.get('/api/share/:shareId', async (req: Request, res: Response) => {
    try {
      const shareId = String(req.params.shareId || '').trim();
      if (!/^[a-zA-Z0-9_-]{4,32}$/.test(shareId)) {
        res.status(400).json({ error: 'Identificador de compartilhamento inválido.' });
        return;
      }

      const targetPath = path.join(shareDir, `${shareId}.json`);
      if (!fs.existsSync(targetPath)) {
        res.status(404).json({ error: 'Link compartilhado não encontrado ou expirado.' });
        return;
      }

      const raw = await fs.promises.readFile(targetPath, 'utf8');
      res.type('application/json').send(raw);
    } catch {
      res.status(500).json({ error: 'Não foi possível carregar o kit compartilhado.' });
    }
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Caderno Vivo server listening on http://0.0.0.0:${PORT}`);
  });
}

createApp();
