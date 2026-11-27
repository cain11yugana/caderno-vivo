import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Music2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  X,
} from 'lucide-react';
import type { MusicTrack } from '../types/study';

interface FloatingMusicPopupProps {
  track: MusicTrack;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  hasNext: boolean;
  hasPrev: boolean;
  onTogglePlayPause: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (time: number) => void;
  onVolumeChange: (vol: number) => void;
  onOpenMusicTab: () => void;
  onClosePopup: (stopAudio: boolean) => void;
}

function formatTime(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function FloatingMusicPopup({
  track,
  isPlaying,
  currentTime,
  duration,
  volume,
  hasNext,
  hasPrev,
  onTogglePlayPause,
  onNext,
  onPrev,
  onSeek,
  onVolumeChange,
  onOpenMusicTab,
  onClosePopup,
}: FloatingMusicPopupProps) {
  const [isMinimized, setIsMinimized] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const effectiveDuration = duration > 0 ? duration : track.durationSeconds || 30;

  return (
    <aside
      aria-label="Popup de música em segundo plano"
      className="fixed bottom-4 right-4 z-40 w-[min(calc(100vw-2rem),348px)] bg-gradient-to-b from-white to-slate-50 border border-slate-300/90 rounded-2xl shadow-[0_22px_46px_-12px_rgba(15,23,42,0.30),0_4px_0_rgba(203,213,225,0.75)] overflow-hidden"
    >
      <div className="px-3.5 py-2.5 bg-gradient-to-b from-slate-800 to-slate-900 border-b border-slate-950 text-white flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onOpenMusicTab}
          className="flex items-center gap-2 min-w-0 text-left hover:opacity-90"
        >
          <Music2 className="w-3.5 h-3.5 text-blue-400 shrink-0" aria-hidden="true" />
          <span className="text-xs font-semibold truncate">
            {isPlaying ? 'Tocando agora' : 'Player em Popup'}
          </span>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setIsMinimized((v) => !v)}
            aria-label={isMinimized ? 'Expandir player' : 'Minimizar player'}
            className="p-1 text-slate-300 hover:text-white rounded"
          >
            {isMinimized ? (
              <ChevronUp className="w-4 h-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onClosePopup(false)}
            title="Ocultar popup (continua tocando em segundo plano)"
            aria-label="Ocultar popup mantendo música em segundo plano"
            className="p-1 text-slate-300 hover:text-white rounded"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {isMinimized ? (
        <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 truncate">{track.title}</p>
            <p className="text-[11px] text-slate-500 truncate">{track.artist}</p>
          </div>
          <button
            type="button"
            onClick={onTogglePlayPause}
            aria-label={isPlaying ? 'Pausar música' : 'Reproduzir música'}
            className="btn-3d-primary w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
          >
            {isPlaying ? (
              <Pause className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Play className="w-3.5 h-3.5 ml-0.5" aria-hidden="true" />
            )}
          </button>
        </div>
      ) : (
        <div className="p-4 space-y-3">
          <div className="flex items-center gap-3 min-w-0">
            {track.artworkUrl && !imgFailed ? (
              <img
                src={track.artworkUrl}
                alt={`Capa de ${track.title}`}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-11 h-11 rounded-xl object-cover border border-white shadow-[0_4px_10px_rgba(15,23,42,0.18)] shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-xl bg-gradient-to-b from-slate-100 to-slate-200 border border-slate-300 flex items-center justify-center shrink-0">
                <Music2 className="w-5 h-5 text-slate-500" aria-hidden="true" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900 truncate">{track.title}</p>
              <p className="text-xs text-slate-600 truncate">{track.artist}</p>
            </div>
          </div>

          <div className="space-y-1">
            <input
              type="range"
              aria-label="Progresso da faixa"
              min={0}
              max={effectiveDuration}
              value={Math.min(currentTime, effectiveDuration)}
              onChange={(e) => onSeek(Number(e.target.value))}
              className="w-full accent-blue-600"
            />
            <div className="flex justify-between text-[11px] font-mono text-slate-500 tabular-nums">
              <span>{formatTime(currentTime)}</span>
              <span>{formatTime(effectiveDuration)}</span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onPrev}
                disabled={!hasPrev}
                aria-label="Faixa anterior"
                className="btn-3d-secondary p-1.5 rounded-xl disabled:opacity-40"
              >
                <SkipBack className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onTogglePlayPause}
                aria-label={isPlaying ? 'Pausar música' : 'Tocar música'}
                className="btn-3d-primary w-9 h-9 rounded-xl flex items-center justify-center"
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Play className="w-4 h-4 ml-0.5" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={onNext}
                disabled={!hasNext}
                aria-label="Próxima faixa"
                className="btn-3d-secondary p-1.5 rounded-xl disabled:opacity-40"
              >
                <SkipForward className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <Volume2 className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <input
                type="range"
                aria-label="Volume do popup"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                onChange={(e) => onVolumeChange(Number(e.target.value))}
                className="w-16 accent-blue-600"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between text-[11px]">
            <button
              type="button"
              onClick={onOpenMusicTab}
              className="font-semibold text-blue-700 hover:underline"
            >
              Buscar mais faixas
            </button>
            <button
              type="button"
              onClick={() => onClosePopup(true)}
              className="text-slate-500 hover:text-red-700"
            >
              Parar e fechar
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
