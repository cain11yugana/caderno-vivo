import React, { useEffect, useRef, useState } from 'react';
import { Mic, RefreshCw, Square } from 'lucide-react';
import {
  isMicrophoneSupported,
  pickSupportedRecorderMimeType,
  transcribeRecordedAudioBlob,
} from '../utils/audioRecorder';
import { formatPodcastTime } from '../utils/podcastPlayer';

interface MicrophoneRecorderButtonProps {
  mode?: 'source' | 'podcast_prompt' | 'note';
  idleLabel?: string;
  disabled?: boolean;
  className?: string;
  onTranscribed: (result: { text: string; wordCount: number; durationSeconds: number }) => void | Promise<void>;
  onError?: (message: string) => void;
}

export function MicrophoneRecorderButton({
  mode = 'source',
  idleLabel = 'Gravar voz',
  disabled = false,
  className = '',
  onTranscribed,
  onError,
}: MicrophoneRecorderButtonProps) {
  const [status, setStatus] = useState<'idle' | 'recording' | 'transcribing'>('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [localError, setLocalError] = useState<string | null>(null);
  const [levels, setLevels] = useState<number[]>([0.25, 0.4, 0.55, 0.35, 0.25]);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const startedAtRef = useRef<number>(0);

  const reportError = (msg: string) => {
    if (onError) {
      onError(msg);
    } else {
      setLocalError(msg);
    }
  };

  const cleanupStreams = () => {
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
  };

  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore unmount stop errors
        }
      }
      cleanupStreams();
    };
  }, []);

  const startRecording = async () => {
    setLocalError(null);
    if (!isMicrophoneSupported()) {
      reportError('Seu navegador não suporta gravação de microfone. Envie um arquivo de áudio (.mp3/.wav) em vez disso.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const mimeType = pickSupportedRecorderMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      mediaRecorderRef.current = recorder;
      startedAtRef.current = Date.now();
      setElapsedSeconds(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const recordedDuration = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
        const finalType = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: finalType });
        cleanupStreams();

        setStatus('transcribing');
        try {
          const result = await transcribeRecordedAudioBlob(blob, {
            mode,
            fileName: `microfone-${Date.now()}.webm`,
          });
          await onTranscribed({
            text: result.text,
            wordCount: result.wordCount,
            durationSeconds: recordedDuration,
          });
        } catch (err) {
          reportError(
            err instanceof Error ? err.message : 'Não foi possível transcrever sua gravação.'
          );
        } finally {
          setStatus('idle');
          setElapsedSeconds(0);
        }
      };

      // Optional live meter using Web Audio AnalyserNode
      if (typeof AudioContext !== 'undefined') {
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
          // Non-fatal if AudioContext cannot start
        }
      }

      recorder.start(250);
      setStatus('recording');
      timerRef.current = window.setInterval(() => {
        setElapsedSeconds(Math.floor((Date.now() - startedAtRef.current) / 1000));
      }, 250);
    } catch (err) {
      cleanupStreams();
      setStatus('idle');
      const raw = err instanceof Error ? err.message : '';
      if (raw.toLowerCase().includes('denied') || raw.toLowerCase().includes('notallowed')) {
        reportError('Permissão de microfone negada. Libere o acesso ao microfone no navegador e tente novamente.');
      } else {
        reportError('Não foi possível acessar o microfone. Verifique se há um dispositivo conectado.');
      }
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupStreams();
      setStatus('idle');
    }
  };

  return (
    <div className={`inline-flex flex-col gap-1.5 ${className}`}>
      {status === 'recording' ? (
        <button
          type="button"
          onClick={stopRecording}
          aria-label="Parar gravação e transcrever áudio"
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-xl bg-rose-600 hover:bg-rose-700 text-white border border-rose-700 shadow-[0_3px_0_#9f1239] active:translate-y-0.5 transition-all whitespace-nowrap shrink-0"
        >
          <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
          <span>Parar e transcrever</span>
          <span className="font-mono text-[11px] tabular-nums bg-rose-800/70 px-1.5 py-0.5 rounded">
            {formatPodcastTime(elapsedSeconds)}
          </span>
          <span className="inline-flex items-end gap-0.5 h-3" aria-hidden="true">
            {levels.map((lv, i) => (
              <span
                key={i}
                className="w-0.5 bg-white rounded-full transition-transform duration-75"
                style={{ height: `${Math.round(lv * 12)}px` }}
              />
            ))}
          </span>
        </button>
      ) : status === 'transcribing' ? (
        <button
          type="button"
          disabled
          aria-label="Transcrevendo áudio do microfone"
          className="btn-3d-secondary inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-xl opacity-80 whitespace-nowrap shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5 animate-spin text-orange-600" aria-hidden="true" />
          <span>Transcrevendo áudio...</span>
        </button>
      ) : (
        <button
          type="button"
          disabled={disabled}
          onClick={() => void startRecording()}
          aria-label={idleLabel}
          className="btn-3d-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <Mic className="w-3.5 h-3.5 text-rose-600" aria-hidden="true" />
          <span>{idleLabel}</span>
        </button>
      )}

      {localError && !onError && (
        <p role="alert" className="text-[11px] font-medium text-rose-700">
          {localError}
        </p>
      )}
    </div>
  );
}
