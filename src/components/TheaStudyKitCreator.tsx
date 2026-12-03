import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  BookPlus,
  CheckCircle2,
  FileText,
  GraduationCap,
  Layers,
  ListChecks,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import type { QuizDifficulty } from '../types/study';
import {
  formatFriendlySourceError,
  readSourceFileToContent,
  SOURCE_FILE_ACCEPT,
} from '../utils/fileParser';
import {
  THEA_SUMMARY_STYLES,
  type TheaFileDraft,
  type TheaSummaryStyle,
  validateTheaKitInput,
} from '../utils/theaStudyKit';
import { LectureRecorderButton } from './LectureRecorderButton';
import { MicrophoneRecorderButton } from './MicrophoneRecorderButton';

export interface CreateTheaStudyKitPayload {
  subject: string;
  title: string;
  extraInfo: string;
  files: TheaFileDraft[];
  summaryStyle: TheaSummaryStyle;
  difficulty: QuizDifficulty;
  questionCount: number;
}

interface TheaStudyKitCreatorProps {
  hasExistingNotebooks: boolean;
  onCancel?: () => void;
  onCreateKit: (payload: CreateTheaStudyKitPayload) => Promise<void>;
}

const DIFFICULTY_OPTIONS: Array<{
  id: QuizDifficulty;
  label: string;
  subtitle: string;
  activeClass: string;
}> = [
  {
    id: 'basico',
    label: 'Básico',
    subtitle: 'Conceitos essenciais e definições',
    activeClass:
      'bg-gradient-to-b from-emerald-50 to-emerald-100/85 border-emerald-500 text-emerald-950 shadow-[0_2px_0_rgba(16,185,129,0.3)]',
  },
  {
    id: 'intermediario',
    label: 'Intermediário',
    subtitle: 'Aplicação prática e conexões',
    activeClass:
      'bg-gradient-to-b from-sky-50 to-blue-100/85 border-blue-500 text-blue-950 shadow-[0_2px_0_rgba(37,99,235,0.3)]',
  },
  {
    id: 'avancado',
    label: 'Avançado',
    subtitle: 'Casos clínicos/prova e análise crítica',
    activeClass:
      'bg-gradient-to-b from-amber-50 to-orange-100/85 border-orange-500 text-orange-950 shadow-[0_2px_0_rgba(234,88,12,0.3)]',
  },
];

const QUESTION_COUNTS = [5, 8, 10] as const;

export function TheaStudyKitCreator({
  hasExistingNotebooks,
  onCancel,
  onCreateKit,
}: TheaStudyKitCreatorProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [subject, setSubject] = useState('');
  const [title, setTitle] = useState('');
  const [extraInfo, setExtraInfo] = useState('');
  const [files, setFiles] = useState<TheaFileDraft[]>([]);
  const [summaryStyle, setSummaryStyle] = useState<TheaSummaryStyle>('guia_completo');
  const [difficulty, setDifficulty] = useState<QuizDifficulty>('intermediario');
  const [questionCount, setQuestionCount] = useState<number>(5);

  const [isReadingFiles, setIsReadingFiles] = useState(false);
  const [readingProgressMsg, setReadingProgressMsg] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const processSelectedFiles = async (selectedList: FileList | File[]) => {
    const fileArray = Array.from(selectedList);
    if (fileArray.length === 0) return;

    setErrorMsg(null);
    setIsReadingFiles(true);
    setReadingProgressMsg(null);
    try {
      const parsedDrafts: TheaFileDraft[] = [];
      const failures: string[] = [];
      for (const file of fileArray) {
        try {
          const parsed = await readSourceFileToContent(file, {
            onProgress: (msg) => setReadingProgressMsg(msg),
          });
          parsedDrafts.push({
            id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            fileName: parsed.title,
            sourceType: parsed.sourceType,
            content: parsed.content,
            wordCount: parsed.wordCount,
            previewDataUrl: parsed.previewDataUrl,
          });
        } catch (err) {
          failures.push(`${file.name}: ${formatFriendlySourceError(err)}`);
        }
      }
      if (parsedDrafts.length > 0) {
        setFiles((prev) => [...prev, ...parsedDrafts]);
      }
      if (failures.length > 0) {
        setErrorMsg(failures.join(' · '));
      }
    } catch (err) {
      setErrorMsg(
        formatFriendlySourceError(err, 'Não foi possível ler o PDF/arquivo enviado.')
      );
    } finally {
      setIsReadingFiles(false);
      setReadingProgressMsg(null);
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const picked = Array.from(e.target.files);
      e.target.value = '';
      await processSelectedFiles(picked);
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await processSelectedFiles(e.dataTransfer.files);
    }
  };

  const handleRemoveFile = (id: string) => {
    setFiles((prev) => prev.filter((f) => f.id !== id));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateTheaKitInput({
      subject,
      title,
      extraInfo,
      files,
    });

    if (!validation.valid) {
      setErrorMsg(validation.error);
      return;
    }

    setErrorMsg(null);
    setIsGenerating(true);
    try {
      await onCreateKit({
        subject: validation.resolvedSubject,
        title: validation.resolvedTitle,
        extraInfo: extraInfo.trim(),
        files,
        summaryStyle,
        difficulty,
        questionCount,
      });
    } catch (err) {
      setErrorMsg(
        formatFriendlySourceError(err, 'Não foi possível gerar seu Kit de Estudo.')
      );
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Warm Sunlit Hero Banner */}
      <section className="card-3d rounded-2xl p-6 bg-gradient-to-br from-amber-50/85 via-[#fffdf8] to-teal-50/75 border-amber-200/90">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-xs font-bold text-orange-700 flex items-center gap-1.5">
              <GraduationCap className="w-4 h-4 shrink-0" aria-hidden="true" />
              Novo Kit de Estudos · Montado a partir do seu material
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
              Envie seu PDF, Foto, Áudio e Informações
            </h1>
            <p className="text-sm text-slate-600 max-w-2xl leading-relaxed">
              Nenhuma pergunta pré-criada fica salva aqui. Envie PDFs, slides, fotos de anotações (OCR) ou áudios de aula (transcrição), informe a matéria e o foco do estudo para montar na hora seu Guia de Estudo, Questionário e Cartões SM-2.
            </p>
          </div>
          {hasExistingNotebooks && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="btn-3d-secondary px-4 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 self-start sm:self-center"
            >
              Voltar ao caderno
            </button>
          )}
        </div>

        {/* Visual 3-Part Output Preview */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-5 pt-4 border-t border-amber-200/70">
          <div className="rounded-xl p-3.5 bg-teal-50/80 border border-teal-200 flex items-start gap-2.5">
            <BookOpen className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="text-xs font-bold text-teal-950">1. Guia Estruturado</p>
              <p className="text-[11px] text-teal-800">
                Resumo organizado + método Feynman + pontos de retenção.
              </p>
            </div>
          </div>
          <div className="rounded-xl p-3.5 bg-orange-50/80 border border-orange-200 flex items-start gap-2.5">
            <ListChecks className="w-4 h-4 text-orange-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="text-xs font-bold text-orange-950">2. Perguntas do seu PDF</p>
              <p className="text-[11px] text-orange-800">
                Questões criadas do zero com dicas dos trechos originais.
              </p>
            </div>
          </div>
          <div className="rounded-xl p-3.5 bg-emerald-50/80 border border-emerald-200 flex items-start gap-2.5">
            <Layers className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="text-xs font-bold text-emerald-950">3. Progresso & Cartões</p>
              <p className="text-[11px] text-emerald-800">
                Nível circular na matéria + cartões SM-2 prontos para revisão.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Creation Form */}
      <form onSubmit={handleSubmit} className="card-3d rounded-2xl p-6 space-y-6">
        {errorMsg && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Step 1: Matéria + Título */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="thea-subject" className="block text-xs font-bold text-slate-800">
              1. Matéria / Disciplina <span className="text-rose-600">*</span>
            </label>
            <input
              id="thea-subject"
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Ex: Fisiologia Humana, Direito Civil, Biologia Celular..."
              maxLength={100}
              className="well-3d w-full px-3.5 py-2.5 text-sm text-slate-900 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="thea-title" className="block text-xs font-bold text-slate-800">
              Título do Resumo / Prova (opcional)
            </label>
            <input
              id="thea-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Se vazio, usamos a matéria e o nome do PDF"
              maxLength={160}
              className="well-3d w-full px-3.5 py-2.5 text-sm text-slate-900 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
        </div>

        {/* Step 2: PDF / Slides Upload Dropzone */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-800">
              2. Envie PDF, Slides (.pptx), Foto (OCR), Áudio (.mp3/.wav) ou Texto
            </span>
            {files.length > 0 && (
              <span className="text-[11px] font-mono font-semibold text-emerald-700 tabular-nums">
                {files.length} {files.length === 1 ? 'arquivo pronto' : 'arquivos prontos'}
              </span>
            )}
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`rounded-2xl border-2 border-dashed p-5 text-center transition-all ${
              isDragging
                ? 'border-teal-500 bg-teal-50/70'
                : 'border-amber-300/90 bg-gradient-to-b from-amber-50/50 to-white hover:border-teal-500'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={SOURCE_FILE_ACCEPT}
              onChange={handleFileInputChange}
              aria-label="Selecionar arquivo PDF, slides, foto de caderno ou gravação de áudio"
              className="hidden"
            />
            <Upload className="w-6 h-6 text-teal-700 mx-auto mb-2" aria-hidden="true" />
            <p className="text-sm font-semibold text-slate-800">
              {isReadingFiles
                ? readingProgressMsg || 'Processando material (PDF / OCR / Transcrição)...'
                : 'Arraste seu material aqui ou clique no botão abaixo'}
            </p>
            <p className="text-xs text-slate-600 mt-1">
              Suporta livros e apostilas em PDF, Word (.docx), PowerPoint (.pptx), Fotos/Lâminas (.png, .jpg, .webp, .heic), Áudio e Vídeos de aula (.mp3, .wav, .mp4, .webm).
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                disabled={isReadingFiles || isGenerating}
                onClick={() => fileInputRef.current?.click()}
                className="btn-3d-secondary inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl disabled:opacity-50"
              >
                {isReadingFiles ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <FileText className="w-3.5 h-3.5 text-orange-600" aria-hidden="true" />
                )}
                {isReadingFiles ? 'Processando mídia...' : 'Escolher Arquivo / Livro / Foto'}
              </button>

              <MicrophoneRecorderButton
                mode="source"
                idleLabel="Gravar voz (Microfone)"
                disabled={isReadingFiles || isGenerating}
                onError={(msg) => setErrorMsg(msg)}
                onTranscribed={({ text, wordCount }) => {
                  setErrorMsg(null);
                  setFiles((prev) => [
                    ...prev,
                    {
                      id: `draft-mic-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                      fileName: `Gravação de Voz ${prev.length + 1}`,
                      sourceType: 'audio',
                      content: text,
                      wordCount,
                    },
                  ]);
                }}
              />

              <LectureRecorderButton
                idleLabel="Gravar aula (Áudio + Câmera)"
                disabled={isReadingFiles || isGenerating}
                onError={(msg) => setErrorMsg(msg)}
                onLectureCaptured={({ title: lectureTitle, text, wordCount, snapshots }) => {
                  setErrorMsg(null);
                  const baseId = Date.now();
                  const nextDrafts: TheaFileDraft[] = [
                    {
                      id: `draft-lecture-${baseId}`,
                      fileName: lectureTitle,
                      sourceType: 'audio',
                      content: text,
                      wordCount,
                    },
                  ];
                  snapshots.forEach((snap, idx) => {
                    nextDrafts.push({
                      id: `draft-snap-${baseId}-${idx}`,
                      fileName: snap.title,
                      sourceType: 'image',
                      content: `Quadro/slide fotografado durante "${lectureTitle}": ${snap.title}`,
                      wordCount: 8,
                      previewDataUrl: snap.dataUrl,
                    });
                  });
                  setFiles((prev) => [...prev, ...nextDrafts]);
                }}
              />
            </div>
          </div>

          {files.length > 0 && (
            <ul className="space-y-2 pt-1">
              {files.map((f) => (
                <li
                  key={f.id}
                  className="well-3d rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {f.previewDataUrl ? (
                      <img
                        src={f.previewDataUrl}
                        alt={f.fileName}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-lg object-cover border border-stone-300 shrink-0"
                      />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">{f.fileName}</p>
                      <p className="text-[11px] text-slate-600 tabular-nums">
                        {f.sourceType.toUpperCase()} · {f.wordCount} palavras extraídas
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveFile(f.id)}
                    aria-label={`Remover arquivo ${f.fileName}`}
                    className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg transition-colors shrink-0"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Step 3: Informações Extras / Foco */}
        <div className="space-y-1.5">
          <label htmlFor="thea-extra-info" className="block text-xs font-bold text-slate-800">
            3. Informações Adicionais, Tópicos da Prova ou Conteúdo Colado
          </label>
          <textarea
            id="thea-extra-info"
            value={extraInfo}
            onChange={(e) => setExtraInfo(e.target.value)}
            rows={4}
            placeholder="Ex: Foco para a P1 — o professor destacou ciclo de Krebs, fosforilação oxidativa e diferenças entre fermentação lática e alcoólica. Você também pode colar trechos de aula aqui."
            className="well-3d w-full px-3.5 py-2.5 text-sm text-slate-900 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-600 resize-y"
          />
        </div>

        {/* Step 4: Interactive Configuration Choices */}
        <div className="pt-2 border-t border-amber-200/70 space-y-5">
          <div className="space-y-2">
            <p className="text-xs font-bold text-slate-800">
              4. Estilo do Resumo:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {THEA_SUMMARY_STYLES.map((style) => {
                const active = summaryStyle === style.id;
                return (
                  <button
                    key={style.id}
                    type="button"
                    onClick={() => setSummaryStyle(style.id)}
                    className={`text-left p-3 rounded-xl border transition-all ${
                      active
                        ? 'bg-gradient-to-b from-teal-50 to-emerald-100/80 border-teal-500 text-teal-950 shadow-[0_2px_0_rgba(13,148,136,0.28)]'
                        : 'bg-white border-stone-300 text-slate-700 hover:border-teal-400'
                    }`}
                  >
                    <p className="text-xs font-bold">{style.label}</p>
                    <p className="text-[11px] opacity-85 mt-0.5 leading-snug">{style.subtitle}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-800">Nível das Perguntas:</p>
              <div className="grid grid-cols-3 gap-2">
                {DIFFICULTY_OPTIONS.map((opt) => {
                  const active = difficulty === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDifficulty(opt.id)}
                      className={`text-left p-2.5 rounded-xl border transition-all ${
                        active
                          ? opt.activeClass
                          : 'bg-white border-stone-300 text-slate-700 hover:border-stone-400'
                      }`}
                    >
                      <p className="text-xs font-bold">{opt.label}</p>
                      <p className="text-[10px] opacity-85 mt-0.5 leading-tight">
                        {opt.subtitle}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-800">Quantidade de Perguntas Criadas:</p>
              <div className="grid grid-cols-3 gap-2">
                {QUESTION_COUNTS.map((count) => {
                  const active = questionCount === count;
                  return (
                    <button
                      key={count}
                      type="button"
                      onClick={() => setQuestionCount(count)}
                      className={`p-2.5 rounded-xl border text-center transition-all ${
                        active
                          ? 'bg-gradient-to-b from-amber-50 to-orange-100/80 border-orange-500 text-orange-950 font-bold shadow-[0_2px_0_rgba(234,88,12,0.28)]'
                          : 'bg-white border-stone-300 text-slate-700 hover:border-orange-300'
                      }`}
                    >
                      <span className="block text-xs tabular-nums">{count} questões</span>
                      <span className="block text-[10px] text-slate-600">
                        {count === 5 ? 'Essencial' : count === 8 ? 'Completo' : 'Simulado'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Submit */}
        <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-slate-600">
            Todas as perguntas e cartões serão criados agora exclusivamente com o conteúdo enviado.
          </p>
          <button
            type="submit"
            disabled={isGenerating || isReadingFiles}
            className="btn-3d-coral inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold rounded-xl whitespace-nowrap shrink-0 disabled:opacity-55"
          >
            {isGenerating ? (
              <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <BookPlus className="w-4 h-4" aria-hidden="true" />
            )}
            {isGenerating
              ? 'Montando Resumo & Perguntas...'
              : 'Criar Resumo & Perguntas'}
          </button>
        </div>
      </form>
    </div>
  );
}
