import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  FileText,
  Image as ImageIcon,
  MessageSquare,
  Mic,
  Play,
  Plus,
  Presentation,
  RefreshCw,
  ScanSearch,
  Send,
  Share2,
  Trash2,
  Upload,
} from 'lucide-react';
import type { RagCitation, SourceType, StudyNotebook, StudySource } from '../types/study';
import {
  countWords,
  formatFriendlySourceError,
  readSourceFileToContent,
  safeReadApiJson,
  sanitizeSourceText,
  SOURCE_FILE_ACCEPT,
} from '../utils/fileParser';
import { retrieveRelevantChunks } from '../utils/ragRetriever';
import { buildBoundedSourcesTextForRoute } from '../utils/pdfTextHelpers';
import { buildMicrophoneSourcePayload } from '../utils/podcastPlayer';
import { LectureRecorderButton } from './LectureRecorderButton';
import { MicrophoneRecorderButton } from './MicrophoneRecorderButton';

interface TheaMaterialsViewProps {
  notebook: StudyNotebook;
  sources: StudySource[];
  sourceImages?: Record<string, string>;
  onStartStudying: () => void;
  onOpenImageRepasso?: () => void;
  onShare?: () => void;
  onAddSource: (payload: {
    title: string;
    sourceType: SourceType;
    content: string;
    wordCount: number;
    previewDataUrl?: string;
  }) => Promise<void>;
  onDeleteSource: (sourceId: string) => void;
}

interface QaHistoryEntry {
  q: string;
  a: string;
  insufficientInfo?: boolean;
  missingInfoReason?: string;
  citations: RagCitation[];
}

export function TheaMaterialsView({
  notebook,
  sources,
  sourceImages = {},
  onStartStudying,
  onOpenImageRepasso,
  onShare,
  onAddSource,
  onDeleteSource,
}: TheaMaterialsViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [subTab, setSubTab] = useState<'materials' | 'ask'>('materials');
  const [showRecordMenu, setShowRecordMenu] = useState(false);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteContent, setPasteContent] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const [importProgressMsg, setImportProgressMsg] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [question, setQuestion] = useState('');
  const [isAsking, setIsAsking] = useState(false);
  const [qaHistory, setQaHistory] = useState<QaHistoryEntry[]>([]);

  const showSuccessNotice = (msg: string) => {
    setNoticeMsg(msg);
    window.setTimeout(() => setNoticeMsg(null), 4000);
  };

  const importFilesList = async (fileList: FileList | File[]) => {
    const pickedFiles = Array.from(fileList);
    if (pickedFiles.length === 0) return;

    setErrorMsg(null);
    setNoticeMsg(null);
    setIsImporting(true);
    setImportProgressMsg(null);
    let addedCount = 0;
    const failures: string[] = [];

    try {
      for (const file of pickedFiles) {
        try {
          const parsed = await readSourceFileToContent(file, {
            onProgress: (msg) => setImportProgressMsg(msg),
          });
          await onAddSource(parsed);
          addedCount += 1;
        } catch (err) {
          failures.push(`${file.name}: ${formatFriendlySourceError(err)}`);
        }
      }
      if (addedCount > 0) {
        showSuccessNotice(
          addedCount === 1
            ? '1 material adicionado ao caderno.'
            : `${addedCount} materiais adicionados ao caderno.`
        );
      }
      if (failures.length > 0) {
        setErrorMsg(failures.join(' · '));
      }
    } finally {
      setIsImporting(false);
      setImportProgressMsg(null);
    }
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const picked = Array.from(e.target.files);
    e.target.value = '';
    await importFilesList(picked);
  };

  const handleDropFiles = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await importFilesList(e.dataTransfer.files);
    }
  };

  const handlePasteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = sanitizeSourceText(pasteContent);
    if (!clean) {
      setErrorMsg('Cole o texto do material antes de adicionar.');
      return;
    }
    setErrorMsg(null);
    setNoticeMsg(null);
    setIsImporting(true);
    try {
      await onAddSource({
        title: pasteTitle.trim() || `Anotação ${sources.length + 1}`,
        sourceType: 'text',
        content: clean,
        wordCount: countWords(clean),
      });
      setPasteTitle('');
      setPasteContent('');
      setShowPasteBox(false);
      showSuccessNotice('Anotação adicionada aos materiais do caderno.');
    } catch (err) {
      setErrorMsg(formatFriendlySourceError(err, 'Erro ao salvar material.'));
    } finally {
      setIsImporting(false);
    }
  };

  const handleAskSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanQ = question.trim();
    if (!cleanQ) return;
    setErrorMsg(null);
    setIsAsking(true);
    try {
      const retrieved = retrieveRelevantChunks(cleanQ, sources, 5);
      const combined = sources
        .map((s) => `--- ${s.title} ---\n${s.content}`)
        .join('\n\n');

      const res = await fetch('/api/study/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: notebook.title,
          subject: notebook.subject,
          question: cleanQ,
          sourcesText: buildBoundedSourcesTextForRoute(combined, 110000),
          retrievedChunks: retrieved.results.map((r) => ({
            chunkId: r.chunk.chunkId,
            sourceTitle: r.chunk.sourceTitle,
            heading: r.chunk.heading,
            text: r.chunk.text,
          })),
        }),
      });
      const data = await safeReadApiJson<{
        answer?: string;
        insufficientInfo?: boolean;
        missingInfoReason?: string;
        citations?: RagCitation[];
        error?: string;
      }>(res, 'Não foi possível responder à pergunta.');
      if (!res.ok || !data.answer) {
        throw new Error(data.error || 'Não foi possível responder à pergunta.');
      }

      const finalCitations =
        data.insufficientInfo
          ? []
          : data.citations && data.citations.length > 0
          ? data.citations
          : retrieved.hasStrongMatch
          ? retrieved.citations.slice(0, 3)
          : [];

      setQaHistory((prev) => [
        {
          q: cleanQ,
          a: data.answer!,
          insufficientInfo: Boolean(data.insufficientInfo),
          missingInfoReason: data.missingInfoReason,
          citations: finalCitations,
        },
        ...prev,
      ]);
      setQuestion('');
    } catch (err) {
      setErrorMsg(formatFriendlySourceError(err, 'Erro ao consultar o material.'));
    } finally {
      setIsAsking(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Warm Teal & Amber Materials Header */}
      <section className="card-3d rounded-2xl p-6 bg-gradient-to-r from-teal-50/75 via-[#fffdf8] to-amber-50/70 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-orange-500 to-rose-600 text-white flex items-center justify-center shadow-[0_4px_0_#9a3412,0_8px_16px_rgba(234,88,12,0.28)] shrink-0">
              <BookOpen className="w-7 h-7" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
                {notebook.title}
              </h1>
              <p className="text-xs font-semibold text-teal-800">
                Matéria: {notebook.subject} · {sources.length}{' '}
                {sources.length === 1 ? 'material anexado' : 'materiais anexados'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {onOpenImageRepasso && (
              <button
                type="button"
                onClick={onOpenImageRepasso}
                className="btn-3d-secondary inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-semibold rounded-xl whitespace-nowrap shrink-0"
              >
                <ScanSearch className="w-4 h-4 text-teal-700" aria-hidden="true" />
                Repasso por Imagem
              </button>
            )}
            {onShare && (
              <button
                type="button"
                onClick={onShare}
                className="btn-3d-secondary inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-semibold rounded-xl whitespace-nowrap shrink-0"
              >
                <Share2 className="w-4 h-4 text-orange-600" aria-hidden="true" />
                Compartilhar
              </button>
            )}
            <button
              type="button"
              onClick={onStartStudying}
              className="btn-3d-emerald inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-xl whitespace-nowrap shrink-0"
            >
              <Play className="w-4 h-4 fill-current" aria-hidden="true" />
              Comece a estudar
            </button>
          </div>
        </div>

        {/* Sub-tabs: N materiais | Perguntar */}
        <div className="flex items-center gap-6 border-b border-amber-200/70 pt-1">
          <button
            type="button"
            onClick={() => setSubTab('materials')}
            className={`pb-2.5 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${
              subTab === 'materials'
                ? 'border-teal-600 text-teal-800'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            {sources.length} {sources.length === 1 ? 'material' : 'materiais'}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('ask')}
            className={`pb-2.5 text-sm font-semibold border-b-2 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
              subTab === 'ask'
                ? 'border-orange-600 text-orange-700'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <MessageSquare className="w-4 h-4" aria-hidden="true" />
            Perguntar (RAG)
          </button>
        </div>
      </section>

      {errorMsg && (
        <p role="alert" className="p-3 text-sm text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
          {errorMsg}
        </p>
      )}

      {noticeMsg && (
        <p role="status" className="p-3 text-sm text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-xl font-medium">
          {noticeMsg}
        </p>
      )}

      {subTab === 'materials' ? (
        <section
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDropFiles}
          className={`card-3d rounded-2xl p-6 space-y-4 transition-colors ${
            isDragging ? 'ring-2 ring-teal-500 bg-teal-50/40' : ''
          }`}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={isImporting}
              onClick={() => fileInputRef.current?.click()}
              className="btn-3d-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl disabled:opacity-50 whitespace-nowrap"
            >
              {isImporting ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {isImporting
                ? importProgressMsg || 'Processando material...'
                : 'Enviar arquivo (PDF / Word / Foto / Slide)'}
            </button>

            <button
              type="button"
              onClick={() => setShowPasteBox((v) => !v)}
              className="btn-3d-secondary px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap"
            >
              Colar texto / anotação
            </button>

            <button
              type="button"
              onClick={() => setShowRecordMenu((v) => !v)}
              className="btn-3d-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
              Gravar voz / aula
            </button>

            {showRecordMenu && (
              <div className="flex flex-wrap items-center gap-2">
                <MicrophoneRecorderButton
                  mode="source"
                  idleLabel="Gravar áudio (Microfone)"
                  disabled={isImporting}
                  onError={(msg) => setErrorMsg(msg)}
                  onTranscribed={async ({ text }) => {
                    setErrorMsg(null);
                    setIsImporting(true);
                    try {
                      await onAddSource(
                        buildMicrophoneSourcePayload(text, `Áudio Microfone ${sources.length + 1}`)
                      );
                      setShowRecordMenu(false);
                      showSuccessNotice('Áudio transcrito e adicionado ao caderno.');
                    } catch (err) {
                      setErrorMsg(formatFriendlySourceError(err));
                    } finally {
                      setIsImporting(false);
                    }
                  }}
                />
                <LectureRecorderButton
                  idleLabel="Gravar aula (Áudio + Câmera)"
                  disabled={isImporting}
                  onError={(msg) => setErrorMsg(msg)}
                  onLectureCaptured={async ({ title: lectureTitle, text, wordCount, snapshots }) => {
                    setErrorMsg(null);
                    setIsImporting(true);
                    try {
                      await onAddSource({
                        title: lectureTitle,
                        sourceType: 'audio',
                        content: text,
                        wordCount,
                      });
                      for (const snap of snapshots) {
                        await onAddSource({
                          title: snap.title,
                          sourceType: 'image',
                          content: `Quadro/slide fotografado durante "${lectureTitle}": ${snap.title}`,
                          wordCount: 8,
                          previewDataUrl: snap.dataUrl,
                        });
                      }
                      setShowRecordMenu(false);
                      showSuccessNotice('Gravação da aula adicionada aos materiais.');
                    } catch (err) {
                      setErrorMsg(formatFriendlySourceError(err));
                    } finally {
                      setIsImporting(false);
                    }
                  }}
                />
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={SOURCE_FILE_ACCEPT}
              onChange={handleFilePick}
              aria-label="Enviar PDF, Word DOCX, slides PPTX, foto/lâmina, áudio/vídeo de aula ou texto para este kit"
              className="hidden"
            />
          </div>

          <p className="text-xs text-slate-600">
            Arraste arquivos aqui ou clique acima. Aceita PDF, Word (.docx), PowerPoint (.pptx), fotos/lâminas (PNG/JPG/WEBP/HEIC), gravações (.mp3/.wav/.mp4/.webm) e texto.
          </p>

          {showPasteBox && (
            <form onSubmit={handlePasteSubmit} className="well-3d rounded-2xl p-4 space-y-3 max-w-2xl">
              <input
                type="text"
                value={pasteTitle}
                onChange={(e) => setPasteTitle(e.target.value)}
                placeholder="Título do material (ex: Resumo Aula 04)"
                className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-xl"
              />
              <textarea
                value={pasteContent}
                onChange={(e) => setPasteContent(e.target.value)}
                rows={4}
                required
                placeholder="Cole o conteúdo de slides, anotações ou trechos do PDF..."
                className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-xl resize-y"
              />
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={isImporting}
                  className="btn-3d-primary px-4 py-2 text-xs font-semibold rounded-xl"
                >
                  Salvar material
                </button>
                <button
                  type="button"
                  onClick={() => setShowPasteBox(false)}
                  className="px-3 py-2 text-xs font-medium text-slate-600"
                >
                  Cancelar
                </button>
              </div>
            </form>
          )}

          {sources.length === 0 ? (
            <p className="text-sm text-slate-600 py-6 text-center">
              Nenhum arquivo conectado neste kit ainda. Clique em “Enviar arquivo” ou “Colar texto” acima.
            </p>
          ) : (
            <div className="space-y-2.5 max-w-2xl">
              {sources.map((src) => {
                const isExpanded = expandedId === src.id;
                const badgeLabel =
                  src.sourceType === 'slides'
                    ? 'PPT'
                    : src.sourceType === 'pdf'
                    ? 'PDF'
                    : src.sourceType === 'image'
                    ? 'IMG'
                    : src.sourceType === 'audio'
                    ? 'AUD'
                    : 'TXT';
                const badgeTone =
                  src.sourceType === 'slides'
                    ? 'bg-amber-100 border-amber-300 text-amber-900'
                    : src.sourceType === 'pdf'
                    ? 'bg-rose-100 border-rose-300 text-rose-900'
                    : src.sourceType === 'image'
                    ? 'bg-sky-100 border-sky-300 text-sky-900'
                    : src.sourceType === 'audio'
                    ? 'bg-orange-100 border-orange-300 text-orange-900'
                    : 'bg-teal-100 border-teal-300 text-teal-900';

                return (
                  <div
                    key={src.id}
                    className="well-3d rounded-xl px-4 py-3 transition-all"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : src.id)}
                        className="flex items-center gap-3 text-left min-w-0 flex-1"
                      >
                        {sourceImages[src.id] ? (
                          <img
                            src={sourceImages[src.id]}
                            alt={src.title}
                            referrerPolicy="no-referrer"
                            className="w-11 h-11 rounded-lg object-cover border border-stone-300 shrink-0"
                          />
                        ) : (
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[10px] font-mono font-bold shrink-0 ${badgeTone}`}
                          >
                            {src.sourceType === 'slides' ? (
                              <Presentation className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : src.sourceType === 'image' ? (
                              <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : src.sourceType === 'audio' ? (
                              <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : (
                              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                            {badgeLabel}
                          </span>
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {src.title}
                          </p>
                          <p className="text-[11px] text-slate-600 tabular-nums">
                            {src.wordCount} palavras extraídas · clique para visualizar
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => onDeleteSource(src.id)}
                        aria-label={`Remover ${src.title}`}
                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg transition-colors shrink-0"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="mt-3 pt-3 border-t border-stone-300/70 space-y-2.5">
                        {sourceImages[src.id] && (
                          <img
                            src={sourceImages[src.id]}
                            alt={src.title}
                            referrerPolicy="no-referrer"
                            className="max-h-64 w-auto rounded-xl border border-stone-300 object-contain bg-white"
                          />
                        )}
                        <p className="text-xs text-slate-700 leading-relaxed max-h-48 overflow-y-auto whitespace-pre-wrap">
                          {src.content}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        <section className="card-3d rounded-2xl p-6 space-y-5">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Pergunte sobre os materiais deste kit (RAG com citações)
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Buscamos os trechos relevantes nas fontes de {notebook.subject} e avisamos quando não houver informação nos arquivos.
            </p>
          </div>

          <form onSubmit={handleAskSubmit} className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              aria-label="Pergunta sobre os materiais"
              placeholder="Ex: Qual a diferença entre as estruturas descritas no PDF?"
              className="well-3d flex-1 px-4 py-2.5 text-sm text-slate-900 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
            <button
              type="submit"
              disabled={isAsking || sources.length === 0 || !question.trim()}
              className="btn-3d-coral inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {isAsking ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {isAsking ? 'Buscando trechos...' : 'Perguntar'}
            </button>
          </form>

          {sources.length === 0 && (
            <p role="alert" className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs font-medium text-amber-900">
              Não há materiais anexados neste kit para responder perguntas. Adicione um arquivo primeiro na aba Materiais.
            </p>
          )}

          {qaHistory.length > 0 && (
            <div className="space-y-4 pt-2">
              {qaHistory.map((item, idx) => (
                <article
                  key={idx}
                  className="well-3d rounded-xl p-4 space-y-3"
                >
                  <p className="text-xs font-bold text-orange-800">{item.q}</p>

                  {item.insufficientInfo && (
                    <div
                      role="status"
                      className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-start gap-2"
                    >
                      <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                      <div>
                        <p className="font-bold">Informação não encontrada nos materiais</p>
                        <p className="mt-0.5 leading-relaxed">
                          {item.missingInfoReason ||
                            'As fontes atuais não contêm dados suficientes para responder com precisão sem inventar conteúdo.'}
                        </p>
                      </div>
                    </div>
                  )}

                  <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
                    {item.a}
                  </p>

                  {item.citations.length > 0 && (
                    <div className="pt-2.5 border-t border-stone-300/70 space-y-2">
                      <p className="text-[11px] font-bold text-teal-800">
                        Fontes citadas ({item.citations.length})
                      </p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {item.citations.map((cit) => (
                          <div
                            key={cit.chunkId}
                            className="p-2.5 rounded-lg bg-white border border-stone-200 text-xs space-y-1"
                          >
                            <p className="font-semibold text-slate-900 truncate">
                              {cit.sourceTitle}
                              {cit.heading ? ` · ${cit.heading}` : ''}
                            </p>
                            <p className="text-[11px] text-slate-600 leading-snug line-clamp-3">
                              “{cit.excerpt}”
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
