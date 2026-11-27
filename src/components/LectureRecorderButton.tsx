import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Pause,
  Play,
  RefreshCw,
  Square,
  SwitchCamera,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { formatPodcastTime } from '../utils/podcastPlayer';

export interface CapturedBoardSnapshot {
  id: string;
  title: string;
  timestampSeconds: number;
  mimeType: string;
  base64Data: string;
  dataUrl: string;
}

export interface LectureCaptureResult {
  title: string;
  text: string;
  wordCount: number;
  durationSeconds: number;
  snapshots: Array<{ title: string; dataUrl: string }>;
}

interface LectureRecorderButtonProps {
  idleLabel?: string;
  disabled?: boolean;
  className?: string;
  onLectureCaptured: (result: LectureCaptureResult) => void | Promise<void>;
  onError?: (message: string) => void;
}

function pickSupportedVideoMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  const candidates = [
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9,opus',
    'video/webm',
    'video/mp4',
    'audio/webm;codecs=opus',
    'audio/webm',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return undefined;
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function LectureRecorderButton({
  idleLabel = 'Gravar aula (Áudio + Câmera)',
  disabled = false,
  className = '',
  onLectureCaptured,
  onError,
}: LectureRecorderButtonProps) {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [status, setStatus] = useState<'starting' | 'recording' | 'paused' | 'transcribing'>(
    'starting'
  );
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [hasVideoTrack, setHasVideoTrack] = useState(true);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>([0.25, 0.45, 0.6, 0.4, 0.25]);
  const [snapshots, setSnapshots] = useState<CapturedBoardSnapshot[]>([]);
  const [modalNotice, setModalNotice] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const startedAtRef = useRef<number>(0);
  const accumulatedMsRef = useRef<number>(0);
  const snapshotsRef = useRef<CapturedBoardSnapshot[]>([]);
  const cancelRequestedRef = useRef<boolean>(false);

  snapshotsRef.current = snapshots;

  const stopStreamsAndTimers = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  useEffect(() => {
    return () => {
      cancelRequestedRef.current = true;
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore unmount stop
        }
      }
      stopStreamsAndTimers();
    };
  }, []);

  useEffect(() => {
    if (!isModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && status !== 'transcribing') {
        handleCancelModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isModalOpen, status]);

  const attachAnalyser = (stream: MediaStream) => {
    if (typeof AudioContext === 'undefined' || stream.getAudioTracks().length === 0) return;
    try {
      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;
      const src = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 32;
      src.connect(analyser);
      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      const updateLevels = () => {
        analyser.getByteFrequencyData(dataArray);
        const buckets = [0, 1, 2, 3, 4].map((idx) => {
          const val = dataArray[idx] ?? 0;
          return Math.max(0.2, Math.min(1, val / 180));
        });
        setLevels(buckets);
        rafRef.current = window.requestAnimationFrame(updateLevels);
      };
      rafRef.current = window.requestAnimationFrame(updateLevels);
    } catch {
      // ignore non-fatal AudioContext restriction
    }
  };

  const startCapture = async (requestedFacing: 'environment' | 'user') => {
    setModalError(null);
    setModalNotice(null);
    setStatus('starting');
    cancelRequestedRef.current = false;

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      const msg =
        'Seu navegador não suporta gravação de câmera e áudio integrada. Use o botão de envio para importar um vídeo (.mp4/.webm) ou foto.';
      setModalError(msg);
      onError?.(msg);
      return;
    }

    stopStreamsAndTimers();

    let stream: MediaStream;
    let videoEnabled = true;

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: {
          facingMode: { ideal: requestedFacing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
    } catch {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        videoEnabled = false;
        setModalNotice(
          'Câmera não detectada ou sem permissão; gravando o áudio completo da aula.'
        );
      } catch (audioErr) {
        const raw = audioErr instanceof Error ? audioErr.message : '';
        const errMsg =
          raw.toLowerCase().includes('denied') || raw.toLowerCase().includes('notallowed')
            ? 'Permissão de câmera e microfone negada. Libere o acesso no navegador para gravar a aula.'
            : 'Não foi possível iniciar a câmera ou o microfone neste dispositivo.';
        setModalError(errMsg);
        onError?.(errMsg);
        return;
      }
    }

    streamRef.current = stream;
    setHasVideoTrack(videoEnabled && stream.getVideoTracks().length > 0);

    if (videoRef.current && stream.getVideoTracks().length > 0) {
      videoRef.current.srcObject = stream;
      void videoRef.current.play().catch(() => {});
    }

    attachAnalyser(stream);

    const mimeType = pickSupportedVideoMimeType();
    const recorder = mimeType
      ? new MediaRecorder(stream, { mimeType })
      : new MediaRecorder(stream);

    chunksRef.current = [];
    recorderRef.current = recorder;
    accumulatedMsRef.current = 0;
    startedAtRef.current = Date.now();
    setElapsedSeconds(0);

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunksRef.current.push(ev.data);
      }
    };

    recorder.onstop = async () => {
      const recordedDuration = Math.max(
        1,
        Math.round(
          (accumulatedMsRef.current + (startedAtRef.current > 0 ? Date.now() - startedAtRef.current : 0)) /
            1000
        )
      );
      const finalType = recorder.mimeType || mimeType || (videoEnabled ? 'video/webm' : 'audio/webm');
      const blob = new Blob(chunksRef.current, { type: finalType });
      const capturedList = [...snapshotsRef.current];
      stopStreamsAndTimers();

      if (cancelRequestedRef.current) {
        setIsModalOpen(false);
        return;
      }

      setStatus('transcribing');
      try {
        let res: Response;
        const lectureTitle = `Aula Gravada ${new Date().toLocaleDateString('pt-BR')} ${new Date().toLocaleTimeString('pt-BR', {
          hour: '2-digit',
          minute: '2-digit',
        })}`;

        if (blob.size > 32 * 1024 * 1024) {
          res = await fetch('/api/sources/extract-lecture', {
            method: 'POST',
            headers: {
              'Content-Type': finalType.split(';')[0] || 'video/webm',
              'X-File-Name': encodeURIComponent(`${lectureTitle}.webm`),
            },
            body: blob,
          });
        } else {
          const base64Data = blob.size > 0 ? await blobToBase64(blob) : '';
          res = await fetch('/api/sources/extract-lecture', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fileName: `${lectureTitle}.webm`,
              mimeType: finalType,
              base64Data,
              capturedFrames: capturedList.map((f) => ({
                timestampSeconds: f.timestampSeconds,
                label: f.title,
                mimeType: f.mimeType,
                base64Data: f.base64Data,
              })),
            }),
          });
        }

        const data = (await res.json()) as {
          text?: string;
          wordCount?: number;
          error?: string;
        };

        if (!res.ok || !data.text) {
          throw new Error(
            data.error || 'Não foi possível transcrever a gravação de áudio e câmera.'
          );
        }

        await onLectureCaptured({
          title: lectureTitle,
          text: data.text,
          wordCount: data.wordCount ?? data.text.split(/\s+/).filter(Boolean).length,
          durationSeconds: recordedDuration,
          snapshots: capturedList.map((s) => ({ title: s.title, dataUrl: s.dataUrl })),
        });

        setSnapshots([]);
        setIsModalOpen(false);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Erro ao processar a gravação da aula.';
        setModalError(msg);
        onError?.(msg);
        setStatus('paused');
      }
    };

    recorder.start(400);
    setStatus('recording');
    timerRef.current = window.setInterval(() => {
      const totalMs =
        accumulatedMsRef.current +
        (startedAtRef.current > 0 ? Date.now() - startedAtRef.current : 0);
      setElapsedSeconds(Math.floor(totalMs / 1000));
    }, 250);
  };

  const handleOpenModal = () => {
    setSnapshots([]);
    setModalError(null);
    setModalNotice(null);
    setIsModalOpen(true);
    void startCapture(facingMode);
  };

  const handleTogglePause = () => {
    const rec = recorderRef.current;
    if (!rec) return;
    if (status === 'recording' && rec.state === 'recording') {
      rec.pause();
      accumulatedMsRef.current += Date.now() - startedAtRef.current;
      startedAtRef.current = 0;
      setStatus('paused');
    } else if (status === 'paused' && rec.state === 'paused') {
      startedAtRef.current = Date.now();
      rec.resume();
      setStatus('recording');
    }
  };

  const handleSwitchCamera = () => {
    const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextFacing);
    if (status !== 'transcribing') {
      cancelRequestedRef.current = true;
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      setTimeout(() => {
        void startCapture(nextFacing);
      }, 150);
    }
  };

  const handleCaptureBoardSnapshot = () => {
    const video = videoRef.current;
    if (!video || !hasVideoTrack) return;
    const vw = video.videoWidth || 1280;
    const vh = video.videoHeight || 720;
    const canvas = document.createElement('canvas');
    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(vw, vh));
    canvas.width = Math.max(1, Math.round(vw * scale));
    canvas.height = Math.max(1, Math.round(vh * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    const base64Data = dataUrl.split(',')[1] ?? '';
    if (!base64Data) return;

    const index = snapshots.length + 1;
    const timeLabel = formatPodcastTime(elapsedSeconds);
    setSnapshots((prev) => [
      ...prev,
      {
        id: `snap-${Date.now()}-${index}`,
        title: `Lousa/Slide #${index} (${timeLabel})`,
        timestampSeconds: elapsedSeconds,
        mimeType: 'image/jpeg',
        base64Data,
        dataUrl,
      },
    ]);
  };

  const handleFinishRecording = () => {
    cancelRequestedRef.current = false;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    } else {
      stopStreamsAndTimers();
      setIsModalOpen(false);
    }
  };

  const handleCancelModal = () => {
    cancelRequestedRef.current = true;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        stopStreamsAndTimers();
        setIsModalOpen(false);
      }
    } else {
      stopStreamsAndTimers();
      setIsModalOpen(false);
    }
  };

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={handleOpenModal}
        aria-label={idleLabel}
        className={`btn-3d-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 disabled:opacity-50 ${className}`}
      >
        <Video className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
        <span>{idleLabel}</span>
      </button>

      {isModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Gravador de aula com áudio e câmera"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs"
        >
          <div className="card-3d w-full max-w-2xl max-h-[90dvh] overflow-y-auto rounded-2xl bg-[#fffdf8] border border-amber-200 shadow-2xl">
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-amber-200/70 bg-gradient-to-r from-teal-50/80 via-[#fffdf8] to-amber-50/80 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-teal-600 to-emerald-700 text-white flex items-center justify-center shadow-[0_2px_0_#065f46] shrink-0">
                  <Video className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-sm sm:text-base font-bold text-slate-900 truncate">
                    Gravar Aula (Áudio + Câmera)
                  </h2>
                  <p className="text-[11px] text-slate-600">
                    Grave a explicação e fotografe a lousa ou slides em tempo real para transcrever tudo junto.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={status === 'transcribing'}
                onClick={handleCancelModal}
                aria-label="Fechar gravador de aula"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg disabled:opacity-40 shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              {modalError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{modalError}</span>
                </div>
              )}

              {modalNotice && (
                <div
                  role="status"
                  className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs font-medium"
                >
                  {modalNotice}
                </div>
              )}

              <div className="relative rounded-2xl overflow-hidden bg-slate-900 border border-slate-800 aspect-video flex items-center justify-center">
                {hasVideoTrack ? (
                  <video
                    ref={videoRef}
                    autoPlay
                    muted
                    playsInline
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="text-center p-6 text-slate-300 space-y-2">
                    <Video className="w-10 h-10 mx-auto text-teal-400" aria-hidden="true" />
                    <p className="text-sm font-semibold">Capturando áudio da aula</p>
                  </div>
                )}

                <div className="absolute top-2.5 left-2.5 sm:top-3 sm:left-3 flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-xl bg-slate-950/80 text-white text-[11px] sm:text-xs font-mono font-semibold tabular-nums">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      status === 'recording'
                        ? 'bg-rose-500'
                        : status === 'paused'
                        ? 'bg-amber-400'
                        : 'bg-sky-400'
                    }`}
                    aria-hidden="true"
                  />
                  <span>
                    {status === 'paused'
                      ? 'PAUSADO'
                      : status === 'transcribing'
                      ? 'ANALISANDO'
                      : 'GRAVANDO'}
                  </span>
                  <span>{formatPodcastTime(elapsedSeconds)}</span>
                  <span className="inline-flex items-end gap-0.5 h-3 ml-1" aria-hidden="true">
                    {levels.map((lv, i) => (
                      <span
                        key={i}
                        className="w-0.5 bg-emerald-400 rounded-full"
                        style={{ height: `${Math.round(lv * 12)}px` }}
                      />
                    ))}
                  </span>
                </div>

                {hasVideoTrack && status !== 'transcribing' && (
                  <button
                    type="button"
                    onClick={handleSwitchCamera}
                    aria-label="Alternar câmera frontal ou traseira"
                    className="absolute top-2.5 right-2.5 sm:top-3 sm:right-3 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-950/75 hover:bg-slate-900 text-white text-[11px] font-semibold"
                  >
                    <SwitchCamera className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Trocar câmera</span>
                  </button>
                )}
              </div>

              {snapshots.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-bold text-slate-700">
                    Quadros / slides capturados ({snapshots.length})
                  </p>
                  <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
                    {snapshots.map((snap) => (
                      <div
                        key={snap.id}
                        className="relative shrink-0 w-28 rounded-xl overflow-hidden border border-stone-300 bg-white"
                      >
                        <img
                          src={snap.dataUrl}
                          alt={snap.title}
                          referrerPolicy="no-referrer"
                          className="w-28 h-16 object-cover"
                        />
                        <p className="px-1.5 py-1 text-[10px] font-medium text-slate-700 truncate">
                          {snap.title}
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            setSnapshots((prev) => prev.filter((item) => item.id !== snap.id))
                          }
                          aria-label={`Remover ${snap.title}`}
                          className="absolute top-1 right-1 p-1 rounded-md bg-slate-950/70 text-white hover:bg-rose-600"
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-stone-200">
                <div className="flex flex-wrap items-center gap-2">
                  {hasVideoTrack && (
                    <button
                      type="button"
                      disabled={status !== 'recording' && status !== 'paused'}
                      onClick={handleCaptureBoardSnapshot}
                      className="btn-3d-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <Camera className="w-3.5 h-3.5 text-orange-600" aria-hidden="true" />
                      Capturar Lousa / Slide
                    </button>
                  )}

                  {(status === 'recording' || status === 'paused') && (
                    <button
                      type="button"
                      onClick={handleTogglePause}
                      className="btn-3d-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
                    >
                      {status === 'paused' ? (
                        <>
                          <Play className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                          Retomar
                        </>
                      ) : (
                        <>
                          <Pause className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                          Pausar
                        </>
                      )}
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    disabled={status === 'transcribing'}
                    onClick={handleCancelModal}
                    className="px-3.5 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0 disabled:opacity-40"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={status === 'starting' || status === 'transcribing'}
                    onClick={handleFinishRecording}
                    className="btn-3d-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 disabled:opacity-55"
                  >
                    {status === 'transcribing' ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        Transcrevendo aula...
                      </>
                    ) : (
                      <>
                        <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                        Finalizar e Transcrever Aula
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
