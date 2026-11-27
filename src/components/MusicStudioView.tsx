import React, { useEffect, useState } from 'react';
import {
  Disc3,
  ExternalLink,
  Music2,
  Pause,
  PictureInPicture2,
  Play,
  Search,
  Volume2,
} from 'lucide-react';
import type { MusicTrack } from '../types/study';

interface MusicStudioViewProps {
  currentTrack: MusicTrack | null;
  isPlaying: boolean;
  isPopupOpen: boolean;
  volume: number;
  onPlayTrack: (track: MusicTrack, queue: MusicTrack[]) => void;
  onTogglePlayPause: () => void;
  onVolumeChange: (vol: number) => void;
  onOpenPopup: () => void;
}

const PRESET_QUERIES = [
  'Lo-fi Study',
  'Piano Clássico',
  'Jazz Instrumental',
  'Ambient Focus',
];

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function TrackArtwork({ artworkUrl, title }: { artworkUrl?: string; title: string }) {
  const [failed, setFailed] = useState(false);

  if (!artworkUrl || failed) {
    return (
      <div className="w-12 h-12 rounded-xl bg-gradient-to-b from-slate-100 to-slate-200 border border-slate-300/80 shadow-[inset_0_1px_0_#ffffff,0_3px_8px_rgba(15,23,42,0.12)] flex items-center justify-center shrink-0">
        <Music2 className="w-5 h-5 text-slate-600" aria-hidden="true" />
      </div>
    );
  }

  return (
    <img
      src={artworkUrl}
      alt={`Capa de ${title}`}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-12 h-12 rounded-xl object-cover border border-white/80 shadow-[0_4px_10px_rgba(15,23,42,0.18)] shrink-0 bg-slate-100"
    />
  );
}

export function MusicStudioView({
  currentTrack,
  isPlaying,
  isPopupOpen,
  volume,
  onPlayTrack,
  onTogglePlayPause,
  onVolumeChange,
  onOpenPopup,
}: MusicStudioViewProps) {
  const [query, setQuery] = useState('Lo-fi Study');
  const [tracks, setTracks] = useState<MusicTrack[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hasSearchedOnce, setHasSearchedOnce] = useState(false);

  const runSearch = async (searchTerm: string) => {
    const clean = searchTerm.trim();
    if (!clean) return;
    setIsSearching(true);
    setErrorMsg(null);
    setHasSearchedOnce(true);
    try {
      const res = await fetch(`/api/music/search?q=${encodeURIComponent(clean)}`);
      const data = (await res.json()) as { tracks?: MusicTrack[]; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Erro ao buscar músicas online.');
      }
      setTracks(data.tracks ?? []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha na busca de músicas.');
    } finally {
      setIsSearching(false);
    }
  };

  useEffect(() => {
    void runSearch('Lo-fi Study');
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runSearch(query);
  };

  return (
    <div className="space-y-6">
      <div className="card-3d rounded-2xl p-5 bg-gradient-to-r from-white via-rose-50/60 to-pink-50/60 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-rose-700">
            Busca online para foco e concentração · Continua tocando em todas as abas
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 mt-1">
            Música para Estudar
          </h1>
        </div>

        <button
          type="button"
          onClick={onOpenPopup}
          disabled={!currentTrack && tracks.length === 0}
          className="btn-3d-secondary inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <PictureInPicture2 className="w-3.5 h-3.5 text-rose-600" aria-hidden="true" />
          {isPopupOpen ? 'Popup Flutuante Ativo' : 'Abrir Player em Popup'}
        </button>
      </div>

      <section className="card-3d p-5 rounded-2xl space-y-4">
        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Pesquise artista, faixa ou estilo (ex: lo-fi, piano, jazz, chuva)..."
              aria-label="Pesquisar música online"
              className="well-3d w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <button
            type="submit"
            disabled={isSearching || !query.trim()}
            className="btn-3d-primary inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Search className="w-3.5 h-3.5" aria-hidden="true" />
            {isSearching ? 'Buscando...' : 'Buscar Música'}
          </button>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500">Sugestões:</span>
            {PRESET_QUERIES.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  setQuery(preset);
                  void runSearch(preset);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-all ${
                  query.toLowerCase() === preset.toLowerCase()
                    ? 'btn-3d-dark'
                    : 'btn-3d-secondary'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-600">
            <Volume2 className="w-4 h-4 text-slate-500" aria-hidden="true" />
            <label htmlFor="music-studio-volume" className="sr-only">
              Volume da música
            </label>
            <input
              id="music-studio-volume"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              className="w-24 accent-blue-600"
            />
          </div>
        </div>
      </section>

      {currentTrack && (
        <section className="card-3d p-4 rounded-2xl ring-1 ring-blue-300/70 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <TrackArtwork artworkUrl={currentTrack.artworkUrl} title={currentTrack.title} />
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-blue-700">
                {isPlaying ? 'Tocando em segundo plano' : 'Pausado'}
                {currentTrack.isPreview ? ' · Prévia 30s' : ' · Faixa completa'}
              </p>
              <p className="text-sm font-semibold text-slate-900 truncate">
                {currentTrack.title}
              </p>
              <p className="text-xs text-slate-600 truncate">{currentTrack.artist}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onTogglePlayPause}
              className="btn-3d-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl whitespace-nowrap"
            >
              {isPlaying ? (
                <>
                  <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                  Pausar
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  Continuar
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onOpenPopup}
              className="btn-3d-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              Modo Popup
            </button>
          </div>
        </section>
      )}

      {errorMsg && (
        <p className="p-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl">
          {errorMsg}
        </p>
      )}

      {tracks.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {tracks.map((track) => {
            const isSelected = currentTrack?.id === track.id;
            const isThisPlaying = isSelected && isPlaying;
            return (
              <div
                key={track.id}
                className={`card-3d p-3.5 rounded-2xl flex items-center justify-between gap-3 transition-all ${
                  isSelected ? 'ring-2 ring-blue-600' : ''
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <TrackArtwork artworkUrl={track.artworkUrl} title={track.title} />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      {track.title}
                    </p>
                    <p className="text-xs text-slate-600 truncate">{track.artist}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                      {track.source === 'audius' ? 'Audius · Faixa completa' : 'iTunes · Prévia 30s'} ·{' '}
                      {formatDuration(track.durationSeconds)}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (isSelected) {
                      onTogglePlayPause();
                    } else {
                      onPlayTrack(track, tracks);
                    }
                  }}
                  aria-label={isThisPlaying ? `Pausar ${track.title}` : `Tocar ${track.title}`}
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    isThisPlaying ? 'btn-3d-dark' : 'btn-3d-primary'
                  }`}
                >
                  {isThisPlaying ? (
                    <Pause className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Play className="w-4 h-4 ml-0.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        !isSearching &&
        hasSearchedOnce && (
          <div className="p-8 text-center bg-white border border-slate-200 rounded-xl">
            <Disc3 className="w-6 h-6 text-slate-400 mx-auto mb-2" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-800">
              Nenhuma faixa encontrada para “{query}”
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Tente outro nome de artista, gênero instrumental ou termo de busca.
            </p>
          </div>
        )
      )}
    </div>
  );
}
