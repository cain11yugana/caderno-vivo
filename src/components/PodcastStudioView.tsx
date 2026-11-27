import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FileText,
  Headphones,
  Mic,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { PodcastEpisode, PodcastFormat, SourceType, StudySource } from '../types/study';
import {
  assessPodcastFeasibility,
  getPodcastFormatLabel,
  PODCAST_FORMAT_OPTIONS,
} from '../utils/podcastFormats';
import {
  buildDeterministicWaveform,
  buildMicrophoneSourcePayload,
  buildPodcastDownloadFilename,
  cleanSpokenCueTags,
  decodeBase64ToUint8Array,
  estimateLineTimings,
  findActiveScriptLineIndex,
  formatPodcastTime,
  formatPodcastTranscriptTxt,
  PODCAST_VOICE_PRESETS,
  type PodcastVoicePresetId,
} from '../utils/podcastPlayer';
import { MicrophoneRecorderButton } from './MicrophoneRecorderButton';

interface PodcastStudioViewProps {
  hasSources: boolean;
  sources?: StudySource[];
  episodes: PodcastEpisode[];
  onGeneratePodcast: (
    focusPrompt: string,
    format: PodcastFormat,
    voicePreset: PodcastVoicePresetId
  ) => Promise<void>;
  onSynthesizeAudioForEpisode: (
    episodeId: string,
    voicePreset?: PodcastVoicePresetId
  ) => Promise<void>;
  onDeleteEpisode?: (episodeId: string) => Promise<void> | void;
  onSaveMicrophoneSource?: (payload: {
    title: string;
    sourceType: SourceType;
    content: string;
    wordCount: number;
  }) => Promise<void>;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2] as const;

export function PodcastStudioView({
  hasSources,
  sources,
  episodes,
  onGeneratePodcast,
  onSynthesizeAudioForEpisode,
  onDeleteEpisode,
  onSaveMicrophoneSource,
}: PodcastStudioViewProps) {
  const [focusPrompt, setFocusPrompt] = useState('');
  const [selectedFormat, setSelectedFormat] = useState<PodcastFormat>('deep_dive');
  const [selectedVoicePreset, setSelectedVoicePreset] = useState<PodcastVoicePresetId>('studio');
  const [saveMicAsSource, setSaveMicAsSource] = useState(true);
  const [micTranscribedNotice, setMicTranscribedNotice] = useState<string | null>(null);
  const [hasMicText, setHasMicText] = useState(false);

  const [isGenerating, setIsGenerating] = useState(false);
  const [isSynthesizingId, setIsSynthesizingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedEpisodeId, setSelectedEpisodeId] = useState<string>(episodes[0]?.id ?? '');

  const activeEpisode =
    episodes.find((ep) => ep.id === selectedEpisodeId) ?? episodes[0] ?? null;

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [volume, setVolume] = useState<number>(1);
  const [isMuted, setIsMuted] = useState(false);

  const audioObjectUrl = useMemo(() => {
    if (!activeEpisode?.audioBase64) return null;
    try {
      const bytes = decodeBase64ToUint8Array(activeEpisode.audioBase64);
      const blob = new Blob([bytes.buffer as ArrayBuffer], {
        type: activeEpisode.audioMimeType ?? 'audio/mpeg',
      });
      return URL.createObjectURL(blob);
    } catch {
      return null;
    }
  }, [activeEpisode?.audioBase64, activeEpisode?.audioMimeType]);

  useEffect(() => {
    return () => {
      if (audioObjectUrl) URL.revokeObjectURL(audioObjectUrl);
    };
  }, [audioObjectUrl]);

  useEffect(() => {
    if (episodes.length > 0 && !episodes.some((ep) => ep.id === selectedEpisodeId)) {
      setSelectedEpisodeId(episodes[0].id);
    }
  }, [episodes, selectedEpisodeId]);

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(activeEpisode?.durationSeconds ?? 0);
  }, [activeEpisode?.id]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = playbackRate;
  }, [playbackRate, audioObjectUrl]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = isMuted ? 0 : volume;
  }, [volume, isMuted, audioObjectUrl]);

  const effectiveDuration = duration || activeEpisode?.durationSeconds || 0;

  const lineTimings = useMemo(
    () => (activeEpisode ? estimateLineTimings(activeEpisode.scriptLines, effectiveDuration) : []),
    [activeEpisode, effectiveDuration]
  );

  const activeLineIndex = useMemo(() => {
    if (!activeEpisode || (!isPlaying && currentTime === 0)) return -1;
    return findActiveScriptLineIndex(lineTimings, currentTime);
  }, [activeEpisode, isPlaying, currentTime, lineTimings]);

  const waveformBars = useMemo(
    () => buildDeterministicWaveform(activeEpisode?.id ?? 'caderno-vivo-podcast', 44),
    [activeEpisode?.id]
  );

  const canCreateEpisode =
    hasSources || focusPrompt.trim().split(/\s+/).filter(Boolean).length >= 20;

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const promptClean = focusPrompt.trim();
    const promptWords = promptClean ? promptClean.split(/\s+/).length : 0;

    if ((!sources || sources.length === 0) && promptWords < 20) {
      setErrorMsg(
        'Envie materiais ao caderno ou grave/digite pelo menos 20 palavras no campo de foco para produzir o podcast em MP3.'
      );
      return;
    }

    if (sources && sources.length > 0 && promptWords < 20) {
      const check = assessPodcastFeasibility(sources);
      if (!check.canGenerate) {
        setErrorMsg(check.reason ?? 'Materiais insuficientes para produzir este episódio.');
        return;
      }
    }

    setIsGenerating(true);
    try {
      if (hasMicText && saveMicAsSource && onSaveMicrophoneSource && promptWords >= 12) {
        await onSaveMicrophoneSource(
          buildMicrophoneSourcePayload(promptClean, 'Nota de Voz para Podcast')
        );
      }
      await onGeneratePodcast(promptClean, selectedFormat, selectedVoicePreset);
      setFocusPrompt('');
      setHasMicText(false);
      setMicTranscribedNotice(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao gerar podcast em MP3.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSynthesizeExisting = async (episodeId: string) => {
    setErrorMsg(null);
    setIsSynthesizingId(episodeId);
    try {
      await onSynthesizeAudioForEpisode(episodeId, selectedVoicePreset);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao sintetizar áudio MP3.');
    } finally {
      setIsSynthesizingId(null);
    }
  };

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      audio.pause();
    } else {
      audio.playbackRate = playbackRate;
      void audio.play().catch(() => {
        setIsPlaying(false);
        setErrorMsg('Não foi possível iniciar a reprodução do MP3 neste navegador.');
      });
    }
  };

  const handleSeek = (nextSec: number) => {
    const clamped = Math.max(0, Math.min(effectiveDuration || 100, nextSec));
    setCurrentTime(clamped);
    if (audioRef.current) {
      audioRef.current.currentTime = clamped;
    }
  };

  const handleJumpToLine = (lineIdx: number) => {
    if (!audioObjectUrl || !lineTimings[lineIdx]) return;
    const targetSec = lineTimings[lineIdx].startSec;
    handleSeek(targetSec);
    if (audioRef.current && !isPlaying) {
      audioRef.current.playbackRate = playbackRate;
      void audioRef.current.play().catch(() => {});
    }
  };

  const handleDownloadMp3 = () => {
    if (!audioObjectUrl || !activeEpisode) return;
    const a = document.createElement('a');
    a.href = audioObjectUrl;
    a.download = buildPodcastDownloadFilename(activeEpisode.title, 'mp3');
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleDownloadTranscript = () => {
    if (!activeEpisode) return;
    const content = formatPodcastTranscriptTxt(activeEpisode);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = buildPodcastDownloadFilename(activeEpisode.title, 'txt');
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const progressRatio = effectiveDuration > 0 ? Math.min(1, currentTime / effectiveDuration) : 0;

  return (
    <div className="space-y-6">
      <div className="card-3d rounded-2xl p-5 bg-gradient-to-r from-white via-orange-50/60 to-amber-50/70">
        <p className="text-xs font-semibold text-orange-700">
          Áudio conversacional em 4 formatos · Microfone transcrito e download direto em MP3
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 mt-1">
          Estúdio de Podcast MP3
        </h1>
      </div>

      <form onSubmit={handleGenerate} className="card-3d p-5 rounded-2xl space-y-5">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 space-y-2">
            <p className="text-xs font-bold text-slate-800">1. Formato do episódio</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {PODCAST_FORMAT_OPTIONS.map((opt) => {
                const active = selectedFormat === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSelectedFormat(opt.id)}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      active
                        ? 'bg-gradient-to-b from-orange-50 to-amber-100/80 border-orange-500 text-orange-950 shadow-[0_2px_0_rgba(234,88,12,0.28)]'
                        : 'bg-white border-stone-200 text-slate-700 hover:border-orange-300'
                    }`}
                  >
                    <p className="text-xs font-bold">{opt.label}</p>
                    <p className="text-[11px] opacity-85 mt-0.5 leading-snug">{opt.subtitle}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-bold text-slate-800">2. Vozes dos apresentadores</p>
            <div className="space-y-2">
              {PODCAST_VOICE_PRESETS.map((preset) => {
                const active = selectedVoicePreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setSelectedVoicePreset(preset.id)}
                    className={`w-full px-3 py-2 rounded-xl border text-left transition-all ${
                      active
                        ? 'bg-teal-50/90 border-teal-500 text-teal-950 shadow-[0_2px_0_rgba(13,148,136,0.22)]'
                        : 'bg-white border-stone-200 text-slate-700 hover:border-teal-300'
                    }`}
                  >
                    <p className="text-xs font-bold">{preset.label}</p>
                    <p className="text-[11px] opacity-80 leading-tight">{preset.description}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="space-y-2.5 pt-1 border-t border-stone-200/80">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="podcast-focus" className="text-xs font-bold text-slate-800">
              3. Foco do episódio ou gravação de voz pelo microfone
            </label>
            <MicrophoneRecorderButton
              mode="podcast_prompt"
              idleLabel="Gravar com Microfone"
              disabled={isGenerating}
              onError={(msg) => setErrorMsg(msg)}
              onTranscribed={({ text, wordCount }) => {
                setErrorMsg(null);
                setHasMicText(true);
                setFocusPrompt((prev) => (prev.trim() ? `${prev.trim()}\n${text}` : text));
                setMicTranscribedNotice(
                  `Áudio transcrito (${wordCount} palavras) — pronto para gerar o episódio em MP3.`
                );
              }}
            />
          </div>

          <div className="flex flex-col md:flex-row items-stretch md:items-end gap-3">
            <div className="flex-1 space-y-1.5">
              <textarea
                id="podcast-focus"
                rows={2}
                value={focusPrompt}
                onChange={(e) => setFocusPrompt(e.target.value)}
                placeholder="Digite o foco desejado ou clique em Gravar com Microfone para ditar suas anotações e dúvidas..."
                maxLength={1200}
                className="well-3d w-full px-3.5 py-2.5 text-sm text-slate-900 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500 resize-y"
              />
              {micTranscribedNotice && (
                <p className="text-[11px] font-medium text-teal-800">
                  {micTranscribedNotice}
                </p>
              )}
              {hasMicText && onSaveMicrophoneSource && (
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={saveMicAsSource}
                    onChange={(e) => setSaveMicAsSource(e.target.checked)}
                    className="rounded border-stone-300 text-teal-600 focus:ring-teal-500"
                  />
                  <span>Salvar transcrição do microfone também nos materiais do caderno</span>
                </label>
              )}
            </div>

            <button
              type="submit"
              disabled={isGenerating || !canCreateEpisode}
              className="btn-3d-primary inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {isGenerating ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Mic className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {isGenerating ? 'Produzindo MP3...' : 'Criar Podcast em MP3'}
            </button>
          </div>
        </div>
      </form>

      {errorMsg && (
        <p role="alert" className="p-3 text-sm text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
          {errorMsg}
        </p>
      )}

      {episodes.length > 0 && activeEpisode ? (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <div className="xl:col-span-2 space-y-4">
            <section className="card-3d p-6 rounded-2xl space-y-5">
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <div>
                  <p className="text-xs text-slate-600 tabular-nums">
                    Ana & Lucas · {getPodcastFormatLabel(activeEpisode.format)} ·{' '}
                    {formatPodcastTime(effectiveDuration)}
                  </p>
                  <h2 className="font-display text-xl font-semibold text-slate-900 mt-0.5">
                    {activeEpisode.title}
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleDownloadTranscript}
                    className="btn-3d-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
                  >
                    <FileText className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                    Baixar Roteiro
                  </button>

                  {audioObjectUrl ? (
                    <>
                      <button
                        type="button"
                        disabled={isSynthesizingId === activeEpisode.id}
                        onClick={() => void handleSynthesizeExisting(activeEpisode.id)}
                        className="btn-3d-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 text-orange-600 ${
                            isSynthesizingId === activeEpisode.id ? 'animate-spin' : ''
                          }`}
                          aria-hidden="true"
                        />
                        {isSynthesizingId === activeEpisode.id ? 'Atualizando...' : 'Nova Voz MP3'}
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadMp3}
                        className="btn-3d-dark inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        Baixar MP3
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={isSynthesizingId === activeEpisode.id}
                      onClick={() => void handleSynthesizeExisting(activeEpisode.id)}
                      className="btn-3d-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                      {isSynthesizingId === activeEpisode.id
                        ? 'Gerando áudio MP3...'
                        : 'Sintetizar Áudio MP3'}
                    </button>
                  )}
                </div>
              </div>

              {audioObjectUrl ? (
                <div className="well-3d p-4 rounded-xl space-y-4">
                  <audio
                    ref={audioRef}
                    src={audioObjectUrl}
                    preload="metadata"
                    onPlay={() => setIsPlaying(true)}
                    onPause={() => setIsPlaying(false)}
                    onEnded={() => setIsPlaying(false)}
                    onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                    onLoadedMetadata={(e) => {
                      const mediaDuration = e.currentTarget.duration;
                      if (Number.isFinite(mediaDuration) && mediaDuration > 0) {
                        setDuration(mediaDuration);
                      }
                    }}
                  />

                  {/* Visual Waveform Progress Bar */}
                  <div
                    className="flex items-end gap-1 h-10 px-1 select-none"
                    aria-hidden="true"
                  >
                    {waveformBars.map((heightRatio, idx) => {
                      const barThreshold = (idx + 1) / waveformBars.length;
                      const played = progressRatio >= barThreshold;
                      return (
                        <button
                          key={idx}
                          type="button"
                          tabIndex={-1}
                          onClick={() =>
                            handleSeek((idx / waveformBars.length) * (effectiveDuration || 60))
                          }
                          className={`flex-1 rounded-full transition-colors ${
                            played
                              ? 'bg-orange-600'
                              : 'bg-stone-300 hover:bg-orange-300'
                          }`}
                          style={{ height: `${Math.max(20, Math.round(heightRatio * 100))}%` }}
                        />
                      );
                    })}
                  </div>

                  {/* Scrubbing Range & Timestamps */}
                  <div className="space-y-1">
                    <input
                      type="range"
                      aria-label="Posição do áudio"
                      min={0}
                      max={effectiveDuration || 100}
                      step={0.5}
                      value={currentTime}
                      onChange={(e) => handleSeek(Number(e.target.value))}
                      className="w-full accent-orange-600 cursor-pointer"
                    />
                    <div className="flex justify-between text-[11px] font-mono text-slate-600 tabular-nums">
                      <span>{formatPodcastTime(currentTime)}</span>
                      <span>{formatPodcastTime(effectiveDuration)}</span>
                    </div>
                  </div>

                  {/* Transport + Speed + Volume Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSeek(currentTime - 15)}
                        aria-label="Voltar 15 segundos"
                        className="btn-3d-secondary inline-flex items-center gap-1 px-2.5 py-2 text-xs font-mono font-semibold rounded-xl tabular-nums whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        -15s
                      </button>

                      <button
                        type="button"
                        onClick={togglePlay}
                        aria-label={isPlaying ? 'Pausar podcast' : 'Reproduzir podcast'}
                        className="btn-3d-primary w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
                      >
                        {isPlaying ? (
                          <Pause className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Play className="w-4 h-4 ml-0.5" aria-hidden="true" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSeek(currentTime + 15)}
                        aria-label="Avançar 15 segundos"
                        className="btn-3d-secondary inline-flex items-center gap-1 px-2.5 py-2 text-xs font-mono font-semibold rounded-xl tabular-nums whitespace-nowrap shrink-0"
                      >
                        +15s
                        <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <div className="flex items-center gap-1" role="group" aria-label="Velocidade de reprodução">
                        {SPEED_OPTIONS.map((rate) => (
                          <button
                            key={rate}
                            type="button"
                            onClick={() => setPlaybackRate(rate)}
                            className={`px-2 py-1 text-xs font-mono rounded-lg tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                              playbackRate === rate
                                ? 'bg-slate-900 text-white'
                                : 'bg-white text-slate-700 border border-stone-200 hover:border-slate-400'
                            }`}
                          >
                            {rate}x
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setIsMuted((m) => !m)}
                          aria-label={isMuted ? 'Ativar som' : 'Silenciar podcast'}
                          className="p-1.5 text-slate-600 hover:text-slate-900 rounded-lg"
                        >
                          {isMuted || volume === 0 ? (
                            <VolumeX className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Volume2 className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                        <input
                          type="range"
                          aria-label="Volume do podcast"
                          min={0}
                          max={1}
                          step={0.05}
                          value={isMuted ? 0 : volume}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setVolume(val);
                            setIsMuted(val === 0);
                          }}
                          className="w-20 accent-teal-600 cursor-pointer"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="well-3d p-4 rounded-xl text-xs text-slate-700 leading-relaxed">
                  O roteiro deste episódio já está salvo. Clique em “Sintetizar Áudio MP3” acima para gerar o arquivo MP3 com as vozes selecionadas e liberar o player completo.
                </div>
              )}

              <div className="space-y-2.5 pt-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-slate-700">
                    Roteiro sincronizado ({activeEpisode.scriptLines.length} falas)
                  </h3>
                  {audioObjectUrl && (
                    <span className="text-[11px] text-slate-500">
                      Clique em qualquer fala para ir direto ao trecho
                    </span>
                  )}
                </div>

                <div className="divide-y divide-stone-100 max-h-96 overflow-y-auto pr-1">
                  {activeEpisode.scriptLines.map((line, i) => {
                    const isCurrent = i === activeLineIndex;
                    const timing = lineTimings[i];
                    return (
                      <button
                        key={i}
                        type="button"
                        disabled={!audioObjectUrl}
                        onClick={() => handleJumpToLine(i)}
                        className={`w-full text-left py-3 px-3 rounded-xl transition-colors flex items-start gap-3 ${
                          isCurrent
                            ? 'bg-orange-50/90 text-slate-950'
                            : audioObjectUrl
                            ? 'hover:bg-stone-50 text-slate-800'
                            : 'text-slate-800'
                        }`}
                      >
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums mt-0.5 shrink-0">
                          {timing ? formatPodcastTime(timing.startSec) : '--:--'}
                        </span>
                        <span className="text-sm leading-relaxed flex-1">
                          <span
                            className={`font-bold mr-2 ${
                              line.speaker === 'Ana' ? 'text-teal-700' : 'text-orange-700'
                            }`}
                          >
                            {line.speaker}:
                          </span>
                          <span>{cleanSpokenCueTags(line.text)}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          </div>

          <aside className="space-y-3">
            <h3 className="text-xs font-bold text-slate-700">
              Episódios salvos ({episodes.length})
            </h3>
            {episodes.map((ep) => {
              const active = ep.id === activeEpisode.id;
              return (
                <div
                  key={ep.id}
                  className={`card-3d p-4 rounded-2xl transition-colors flex items-start justify-between gap-2 ${
                    active ? 'ring-2 ring-orange-500 bg-orange-50/35' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedEpisodeId(ep.id)}
                    className="flex-1 text-left min-w-0"
                  >
                    <p className="text-sm font-semibold text-slate-900 leading-snug">
                      {ep.title}
                    </p>
                    <p className="text-xs text-slate-600 mt-1 tabular-nums">
                      {getPodcastFormatLabel(ep.format)} · {ep.scriptLines.length} falas ·{' '}
                      {ep.audioBase64 ? 'MP3 pronto' : 'Roteiro pronto'}
                    </p>
                  </button>

                  {onDeleteEpisode && (
                    <button
                      type="button"
                      onClick={() => void onDeleteEpisode(ep.id)}
                      aria-label={`Remover episódio ${ep.title}`}
                      className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg transition-colors shrink-0"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              );
            })}
          </aside>
        </div>
      ) : (
        <div className="card-3d p-10 text-center rounded-2xl space-y-1.5">
          <Headphones className="w-7 h-7 text-orange-500 mx-auto" aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-800">
            Nenhum episódio gerado neste caderno
          </p>
          <p className="text-xs text-slate-600 max-w-md mx-auto">
            Escolha o formato, as vozes acima ou grave pelo microfone e clique em “Criar Podcast em MP3”.
          </p>
        </div>
      )}
    </div>
  );
}
