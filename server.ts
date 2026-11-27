import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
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
  const preset = resolveVoicePreset(voicePresetId);

  const parts = scriptLines.slice(0, 24).map((line) => ({
    text: `${line.speaker}: ${line.text}`,
    speechMetadata: {
      speaker: line.speaker,
      style: line.speaker === 'Ana' ? preset.anaStyle : preset.lucasStyle,
    },
  }));

  let ttsResponse;
  let lastTtsErr: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (attempt > 0) {
      await sleepMs(700);
    }
    try {
      ttsResponse = await ai.models.generateContent({
        model: 'gemini-3.8-flash-tts',
        contents: [
          {
            role: 'user',
            parts,
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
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
        },
      });
      break;
    } catch (err) {
      lastTtsErr = err;
    }
  }

  if (!ttsResponse) {
    throw lastTtsErr instanceof Error
      ? lastTtsErr
      : new Error('Falha ao sintetizar áudio do episódio.');
  }

  const audioPart = ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData;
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
  app.use(express.json({ limit: '22mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/sources/extract-pdf', async (req: Request, res: Response) => {
    try {
      const fileName = safeTrimText(req.body?.fileName, 200) || 'documento.pdf';
      const base64Data = typeof req.body?.base64Data === 'string' ? req.body.base64Data : '';

      if (!base64Data || base64Data.length > 20_000_000) {
        res.status(400).json({ error: 'Arquivo PDF inválido ou maior que o limite permitido (15 MB).' });
        return;
      }

      const ai = getGeminiClient();
      const response = await generateWithFallback(ai, {
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: 'application/pdf',
                data: base64Data,
              },
            },
            {
              text: `Extraia fielmente todo o conteúdo textual, títulos de seções, fórmulas e pontos-chave deste documento (${fileName}) em texto limpo e organizado para estudo. Não invente informações.`,
            },
          ],
        },
      });

      const extractedText = (response.text ?? '').trim();
      if (!extractedText) {
        res.status(422).json({ error: 'Não foi possível extrair texto legível deste PDF.' });
        return;
      }

      res.json({ text: extractedText.slice(0, 180000) });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao processar PDF.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/sources/extract-media', async (req: Request, res: Response) => {
    try {
      const fileName = safeTrimText(req.body?.fileName, 200) || 'midia';
      const mimeType = safeTrimText(req.body?.mimeType, 80).toLowerCase();
      const mediaKind = req.body?.mediaKind === 'audio' ? 'audio' : 'image';
      const base64Data = typeof req.body?.base64Data === 'string' ? req.body.base64Data : '';

      const allowedImageMimes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
      const normalizedAudioMime = mediaKind === 'audio' ? normalizeAudioMimeType(mimeType) : null;

      if (!base64Data || base64Data.length > 20_000_000) {
        res.status(400).json({ error: 'Arquivo de mídia inválido ou maior que 15 MB.' });
        return;
      }

      if (mediaKind === 'image' && !allowedImageMimes.includes(mimeType)) {
        res.status(400).json({ error: 'Formato de imagem não suportado. Use PNG, JPG ou WEBP.' });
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
              text: `Extraia integralmente o texto (OCR), títulos, listas, tabelas e fórmulas visíveis nesta imagem de estudo (${fileName}) em português organizado por seções. Se houver diagramas/esquemas rotulados, descreva apenas o que está explicitamente visível. Nunca invente informações. Se a imagem estiver borrada, vazia ou sem conteúdo de estudo legível, responda exatamente ILEGIVEL.`,
            },
          ],
        },
      });

      const ocrText = (ocrRes.text ?? '').trim();
      if (!ocrText || ocrText.toUpperCase() === 'ILEGIVEL' || ocrText.length < 12) {
        res.status(422).json({
          error: 'Não foi possível extrair texto ou esquema legível desta imagem. Envie uma foto mais nítida.',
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
      const sourcesText = safeTrimText(req.body?.sourcesText, 120000);

      if (!title || !sourcesText) {
        res.status(400).json({ error: 'Título e conteúdo das fontes são obrigatórios.' });
        return;
      }

      const ai = getGeminiClient();
      const response = await generateWithFallback(ai, {
        contents: `Você é um tutor especialista em aprendizado ativo (inspirado no NotebookLM e no método Thea/Feynman).
Analise os materiais abaixo sobre "${title}" (${subject}) e gere em português do Brasil:
1. summaryMarkdown: Um resumo estruturado em Markdown com seções claras (## Visão Geral, ### Conceitos Fundamentais, ### Síntese Cornell) fiel às fontes.
2. feynmanSummary: Uma explicação intuitiva e memorável usando o Método Feynman (analogia simples e direta).
3. keyTakeaways: Lista de 4 a 6 pontos-chave objetivos.
4. flashcards: Lista de 4 a 6 flashcards atômicos de recuperação ativa (front = pergunta clara, back = resposta objetiva).

Materiais:
${sourcesText}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summaryMarkdown: { type: Type.STRING },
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
            required: ['summaryMarkdown', 'feynmanSummary', 'keyTakeaways', 'flashcards'],
          },
        },
      });

      const parsed = JSON.parse(extractJsonText(response.text, '{}'));
      res.json({
        summaryMarkdown: safeTrimText(parsed.summaryMarkdown, 60000),
        feynmanSummary: safeTrimText(parsed.feynmanSummary, 12000),
        keyTakeaways: Array.isArray(parsed.keyTakeaways)
          ? parsed.keyTakeaways.slice(0, 15).map((x: unknown) => safeTrimText(x, 300)).filter(Boolean)
          : [],
        flashcards: Array.isArray(parsed.flashcards)
          ? parsed.flashcards
              .slice(0, 12)
              .map((c: { front?: unknown; back?: unknown }) => ({
                front: safeTrimText(c?.front, 600),
                back: safeTrimText(c?.back, 2000),
              }))
              .filter((c: { front: string; back: string }) => c.front && c.back)
          : [],
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao gerar resumo.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/study/adjust-summary', async (req: Request, res: Response) => {
    try {
      const title = safeTrimText(req.body?.title, 160);
      const subject = safeTrimText(req.body?.subject, 100) || 'Estudos Gerais';
      const action = req.body?.action === 'condense' ? 'condense' : 'expand';
      const currentSummaryMarkdown = safeTrimText(req.body?.currentSummaryMarkdown, 60000);
      const sourcesText = safeTrimText(req.body?.sourcesText, 120000);

      if (!title || !currentSummaryMarkdown) {
        res.status(400).json({ error: 'Resumo atual é obrigatório para ajustar o tamanho.' });
        return;
      }

      if (action === 'expand' && (!sourcesText || sourcesText.trim().split(/\s+/).length < 40)) {
        res.json({
          insufficientInfo: true,
          warningMessage:
            'Não há informações suficientes nos materiais conectados para aumentar o resumo com novos tópicos sem inventar conteúdo. Adicione mais arquivos ou anotações na aba Materiais.',
        });
        return;
      }

      const ai = getGeminiClient();
      const prompt =
        action === 'expand'
          ? `Você vai AUMENTAR e aprofundar um resumo de estudo já existente sobre "${title}" (${subject}) em português do Brasil.

REGRA CRÍTICA ANTI-ALUCINAÇÃO:
- Você SÓ pode acrescentar novos tópicos (##), subtópicos (###), detalhes técnicos, etapas ou exemplos que estejam EXPLICITAMENTE sustentados pelos Materiais Originais abaixo e que ainda estejam resumidos demais ou ausentes no Resumo Atual.
- NUNCA invente conceitos externos para encher linguiça.
- Se os Materiais Originais NÃO tiverem informações extras suficientes para expandir o resumo com novos tópicos reais, defina "insufficientInfo": true e escreva em "warningMessage" exatamente o que está faltando nos materiais (mantendo "summaryMarkdown" vazio).
- Caso contrário ("insufficientInfo": false), gere uma versão mais completa, com mais seções (##), subtópicos (###), conexões e lista expandida de "keyTakeaways" (6 a 10 itens).

Resumo Atual:
${currentSummaryMarkdown}

Materiais Originais:
${sourcesText}`
          : `Você vai DIMINUIR e enxugar o resumo de estudo abaixo sobre "${title}" (${subject}) em português do Brasil, transformando-o em um guia curto de revisão rápida mantendo apenas os conceitos centrais, definições essenciais e relações indispensáveis com clareza.
Se o resumo atual já estiver curto demais e reduzi-lo mais perderia o sentido básico, defina "insufficientInfo": true e explique em "warningMessage". Caso contrário, defina "insufficientInfo": false e retorne o resumo enxugado ("summaryMarkdown"), "feynmanSummary" curto e 3 a 4 "keyTakeaways" principais.

Resumo Atual:
${currentSummaryMarkdown}

Materiais de Referência:
${sourcesText || '(usar apenas o resumo atual)'}`;

      const response = await generateWithFallback(ai, {
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              insufficientInfo: { type: Type.BOOLEAN },
              warningMessage: { type: Type.STRING },
              summaryMarkdown: { type: Type.STRING },
              feynmanSummary: { type: Type.STRING },
              keyTakeaways: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['insufficientInfo', 'warningMessage', 'summaryMarkdown', 'feynmanSummary', 'keyTakeaways'],
          },
        },
      });

      const parsed = JSON.parse(extractJsonText(response.text, '{}'));
      const insufficientInfo = Boolean(parsed.insufficientInfo);
      if (insufficientInfo) {
        res.json({
          insufficientInfo: true,
          warningMessage:
            safeTrimText(parsed.warningMessage, 600) ||
            'Não há informações extras suficientes nos materiais conectados para ampliar este resumo sem inventar conteúdo.',
        });
        return;
      }

      const nextMarkdown = safeTrimText(parsed.summaryMarkdown, 60000);
      if (!nextMarkdown) {
        res.json({
          insufficientInfo: true,
          warningMessage: 'Não foi possível reorganizar o resumo com os materiais atuais.',
        });
        return;
      }

      res.json({
        insufficientInfo: false,
        summaryMarkdown: nextMarkdown,
        feynmanSummary: safeTrimText(parsed.feynmanSummary, 12000),
        keyTakeaways: Array.isArray(parsed.keyTakeaways)
          ? parsed.keyTakeaways.slice(0, 15).map((x: unknown) => safeTrimText(x, 300)).filter(Boolean)
          : [],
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
      const sourcesText = safeTrimText(req.body?.sourcesText, 120000);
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
      const extraInfo = safeTrimText(req.body?.extraInfo, 12000);
      const sourcesText = safeTrimText(req.body?.sourcesText, 120000);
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

      const response = await generateWithFallback(ai, {
        contents: `Você é o sistema pedagógico do Thea (thea.study), especialista em transformar PDFs, matérias e informações de prova do aluno em um Kit de Estudo completo em português do Brasil.

Matéria / Disciplina: "${subject}"
Título do Kit: "${title}"
Informações e foco do aluno: ${extraInfo || '(seguir integralmente os tópicos dos materiais anexados)'}
Nível das perguntas: ${difficulty}
Quantidade exata de perguntas: ${questionCount}

Instrução de estrutura do resumo:
${styleDirective}

Gere com fidelidade absoluta ao conteúdo fornecido abaixo:
1. summaryMarkdown: Guia de Estudo rico em Markdown com QUEBRAS DE LINHA REAIS (\n) após cada título ## e ### e antes de cada item de lista (- ou 1.), integrando a matéria, o foco informado pelo aluno e os conceitos do PDF.
2. feynmanSummary: Explicação intuitiva e memorável no estilo Feynman para fixar o conceito central.
3. keyTakeaways: Lista de 4 a 6 pontos-chave de retenção rápida.
4. flashcards: Lista de 5 a 8 flashcards atômicos de Memorização Ativa (front = pergunta objetiva, back = resposta concisa).
5. quizTitle: Título curto para o teste criado (ex: "Prática Thea: ${subject}").
6. questions: Exatamente ${questionCount} questões de múltipla escolha (4 alternativas distintas cada, "correctIndex" entre 0 e 3, "explanation" clara, "conceptTag" curto e "hint" sutil sem entregar a alternativa, baseada no material).

Material completo (PDFs/arquivos + informações):
${sourcesText || extraInfo}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summaryMarkdown: { type: Type.STRING },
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
              'summaryMarkdown',
              'feynmanSummary',
              'keyTakeaways',
              'flashcards',
              'quizTitle',
              'questions',
            ],
          },
        },
      });

      const parsed = JSON.parse(extractJsonText(response.text, '{}'));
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

      const summaryMarkdown = safeTrimText(parsed.summaryMarkdown, 60000);
      if (!summaryMarkdown || questions.length === 0) {
        res.status(422).json({
          error: 'Não foi possível gerar o resumo e as perguntas a partir do conteúdo enviado.',
        });
        return;
      }

      res.json({
        summaryMarkdown,
        feynmanSummary: safeTrimText(parsed.feynmanSummary, 12000),
        keyTakeaways: Array.isArray(parsed.keyTakeaways)
          ? parsed.keyTakeaways.slice(0, 15).map((x: unknown) => safeTrimText(x, 300)).filter(Boolean)
          : [],
        flashcards: Array.isArray(parsed.flashcards)
          ? parsed.flashcards
              .slice(0, 12)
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

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Caderno Vivo server listening on http://0.0.0.0:${PORT}`);
  });
}

createApp();
