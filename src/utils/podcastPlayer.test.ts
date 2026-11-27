import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDeterministicWaveform,
  buildMicrophoneSourcePayload,
  buildPodcastDownloadFilename,
  cleanSpokenCueTags,
  estimateLineTimings,
  findActiveScriptLineIndex,
  formatPodcastTime,
  formatPodcastTranscriptTxt,
  normalizeAudioMimeType,
  resolveVoicePreset,
} from './podcastPlayer';

test('normalizeAudioMimeType limpa parametros de codec do MediaRecorder', () => {
  assert.equal(normalizeAudioMimeType('audio/webm;codecs=opus'), 'audio/webm');
  assert.equal(normalizeAudioMimeType('audio/ogg; codecs=opus'), 'audio/ogg');
  assert.equal(normalizeAudioMimeType('audio/mpeg'), 'audio/mp3');
  assert.equal(normalizeAudioMimeType('audio/x-m4a'), 'audio/mp4');
  assert.equal(normalizeAudioMimeType('audio/wav'), 'audio/wav');
  assert.equal(normalizeAudioMimeType('application/pdf'), null);
});

test('formatPodcastTime formata minutos, segundos e trata invalidos', () => {
  assert.equal(formatPodcastTime(0), '00:00');
  assert.equal(formatPodcastTime(75), '01:15');
  assert.equal(formatPodcastTime(3665), '1:01:05');
  assert.equal(formatPodcastTime(-5), '00:00');
  assert.equal(formatPodcastTime(Number.NaN), '00:00');
});

test('estimateLineTimings e findActiveScriptLineIndex acompanham progresso proporcionalmente', () => {
  const lines = [
    { speaker: 'Ana' as const, text: 'Frase curta inicial.' },
    {
      speaker: 'Lucas' as const,
      text: 'Explicacao bem mais longa detalhando os mecanismos centrais da materia com exemplos praticos.',
    },
    { speaker: 'Ana' as const, text: 'Fechamento rapido.' },
  ];
  const timings = estimateLineTimings(lines, 100);
  assert.equal(timings.length, 3);
  assert.equal(timings[0].startSec, 0);
  assert.equal(Math.round(timings[2].endSec), 100);
  assert.equal(findActiveScriptLineIndex(timings, 1), 0);
  assert.equal(findActiveScriptLineIndex(timings, 50), 1);
  assert.equal(findActiveScriptLineIndex(timings, 99), 2);
});

test('buildPodcastDownloadFilename normaliza acentos para .mp3 e .txt', () => {
  assert.equal(
    buildPodcastDownloadFilename('Revisão: Consolidação Sináptica!', 'mp3'),
    'podcast-revisao-consolidacao-sinaptica.mp3'
  );
  assert.equal(
    buildPodcastDownloadFilename('Debate de Anatomia', 'txt'),
    'roteiro-podcast-debate-de-anatomia.txt'
  );
});

test('formatPodcastTranscriptTxt e cleanSpokenCueTags removem marcadores de fala TTS', () => {
  assert.equal(cleanSpokenCueTags('Olá <breath> tudo |sim| bem?'), 'Olá tudo bem?');
  const txt = formatPodcastTranscriptTxt({
    title: 'Memória Ativa',
    format: 'brief',
    durationSeconds: 65,
    scriptLines: [
      { speaker: 'Ana', text: 'Bem-vindos <breath> ao resumo!' },
      { speaker: 'Lucas', text: '|sim| Vamos aos pontos principais.' },
    ],
  });
  assert.match(txt, /Memória Ativa/);
  assert.match(txt, /Resumo curto/);
  assert.match(txt, /Ana: Bem-vindos ao resumo!/);
  assert.match(txt, /Lucas: Vamos aos pontos principais\./);
});

test('buildMicrophoneSourcePayload e resolveVoicePreset funcionam com seguranca', () => {
  const source = buildMicrophoneSourcePayload(
    'A mitose possui prófase, metáfase, anáfase e telófase.',
    'Resumo falado de Biologia'
  );
  assert.equal(source.sourceType, 'audio');
  assert.equal(source.title, 'Resumo falado de Biologia');
  assert.equal(source.wordCount, 8);

  assert.equal(resolveVoicePreset('debate').lucasVoice, 'Fenrir');
  assert.equal(resolveVoicePreset('unknown').id, 'studio');
  assert.equal(buildDeterministicWaveform('teste', 32).length, 32);
});
