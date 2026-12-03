import React, { useRef, useState } from 'react';
import {
  BookOpen,
  FileText,
  FolderPlus,
  Plus,
  Presentation,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { SourceType, StudyNotebook, StudySource } from '../types/study';
import {
  countWords,
  readSourceFileToContent,
  sanitizeSourceText,
} from '../utils/fileParser';

interface SourcesSidebarProps {
  notebooks: StudyNotebook[];
  activeNotebookId: string | null;
  sources: StudySource[];
  isOpenMobile: boolean;
  onCloseMobile: () => void;
  onSelectNotebook: (id: string) => void;
  onOpenTheaCreator: () => void;
  onCreateNotebook: (title: string, subject: string) => void;
  onAddSource: (payload: {
    title: string;
    sourceType: SourceType;
    content: string;
    wordCount: number;
  }) => Promise<void>;
  onDeleteSource: (sourceId: string) => void;
}

export function SourcesSidebar({
  notebooks,
  activeNotebookId,
  sources,
  isOpenMobile,
  onCloseMobile,
  onSelectNotebook,
  onOpenTheaCreator,
  onCreateNotebook,
  onAddSource,
  onDeleteSource,
}: SourcesSidebarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showNewNotebook, setShowNewNotebook] = useState(false);
  const [newNbTitle, setNewNbTitle] = useState('');
  const [newNbSubject, setNewNbSubject] = useState('');

  const [showPasteForm, setShowPasteForm] = useState(false);
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteType, setPasteType] = useState<SourceType>('text');
  const [pasteContent, setPasteContent] = useState('');

  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [expandedSourceId, setExpandedSourceId] = useState<string | null>(null);

  const handleCreateNotebookSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newNbTitle.trim();
    const subject = newNbSubject.trim() || 'Estudos Gerais';
    if (!title) return;
    onCreateNotebook(title, subject);
    setNewNbTitle('');
    setNewNbSubject('');
    setShowNewNotebook(false);
  };

  const handlePasteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeNotebookId) {
      setImportError('Crie um kit ou caderno antes de adicionar fontes.');
      return;
    }
    const cleanContent = sanitizeSourceText(pasteContent);
    if (!cleanContent) {
      setImportError('Cole o conteúdo do material antes de salvar.');
      return;
    }
    const title = pasteTitle.trim() || `Anotação ${sources.length + 1}`;
    setImportError(null);
    setIsImporting(true);
    try {
      await onAddSource({
        title,
        sourceType: pasteType,
        content: cleanContent,
        wordCount: countWords(cleanContent),
      });
      setPasteTitle('');
      setPasteContent('');
      setShowPasteForm(false);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Erro ao salvar fonte.');
    } finally {
      setIsImporting(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    if (!activeNotebookId) {
      setImportError('Use "+ Novo Kit Thea" acima para enviar seu PDF junto da matéria.');
      return;
    }
    setImportError(null);
    setIsImporting(true);
    setImportProgress(null);

    try {
      const parsed = await readSourceFileToContent(file, {
        onProgress: (msg) => setImportProgress(msg),
      });
      await onAddSource(parsed);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Não foi possível ler este arquivo.');
    } finally {
      setIsImporting(false);
      setImportProgress(null);
    }
  };

  const sidebarBody = (
    <div className="flex flex-col h-full bg-white/95 backdrop-blur-sm border-r border-slate-200/90 shadow-[6px_0_24px_-12px_rgba(15,23,42,0.08)]">
      <div className="p-4 border-b border-slate-200/80 space-y-3">
        <button
          type="button"
          onClick={() => {
            onOpenTheaCreator();
            onCloseMobile();
          }}
          className="btn-3d-violet w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 text-xs font-semibold rounded-xl whitespace-nowrap"
        >
          <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          + Novo Kit Thea (PDF + Matéria)
        </button>

        <div>
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <label
              htmlFor="notebook-selector"
              className="text-xs font-semibold text-slate-600"
            >
              Caderno ativo
            </label>
            <button
              type="button"
              onClick={() => setShowNewNotebook((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0"
            >
              <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
              Caderno vazio
            </button>
          </div>

          {notebooks.length > 0 ? (
            <select
              id="notebook-selector"
              value={activeNotebookId ?? ''}
              onChange={(e) => onSelectNotebook(e.target.value)}
              className="well-3d w-full px-3 py-2 text-sm font-medium text-slate-900 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {notebooks.map((nb) => (
                <option key={nb.id} value={nb.id}>
                  {nb.title}
                </option>
              ))}
            </select>
          ) : (
            <p className="well-3d px-3 py-2 text-xs text-slate-500 rounded-xl">
              Nenhum caderno criado ainda — envie um PDF acima.
            </p>
          )}
        </div>

        {showNewNotebook && (
          <form onSubmit={handleCreateNotebookSubmit} className="pt-2 border-t border-slate-100 space-y-2">
            <input
              type="text"
              value={newNbTitle}
              onChange={(e) => setNewNbTitle(e.target.value)}
              placeholder="Título do caderno"
              required
              maxLength={160}
              className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <input
              type="text"
              value={newNbSubject}
              onChange={(e) => setNewNbSubject(e.target.value)}
              placeholder="Matéria / Disciplina"
              maxLength={100}
              className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="flex-1 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors"
              >
                Criar caderno
              </button>
              <button
                type="button"
                onClick={() => setShowNewNotebook(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Cancelar
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="p-4 border-b border-slate-200 space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="font-sans text-sm font-semibold text-slate-900">
            Fontes ({sources.length})
          </h2>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={isImporting || !activeNotebookId}
            onClick={() => fileInputRef.current?.click()}
            className="btn-3d-secondary inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            {isImporting ? 'Lendo...' : 'PDF / Slides'}
          </button>
          <button
            type="button"
            disabled={!activeNotebookId}
            onClick={() => setShowPasteForm((v) => !v)}
            className="btn-3d-primary inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Colar texto
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.pptx,.txt,.md,.csv"
          onChange={handleFileChange}
          aria-label="Enviar arquivo PDF, PPTX ou texto"
          className="hidden"
        />

        {importProgress && (
          <p className="text-[11px] text-teal-800 bg-teal-50 border border-teal-200 rounded-lg p-2">
            {importProgress}
          </p>
        )}

        {importError && (
          <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2">
            {importError}
          </p>
        )}

        {showPasteForm && (
          <form onSubmit={handlePasteSubmit} className="pt-2 space-y-2">
            <input
              type="text"
              value={pasteTitle}
              onChange={(e) => setPasteTitle(e.target.value)}
              placeholder="Título da fonte (ex: Slides Aula 05)"
              maxLength={200}
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <select
              aria-label="Tipo de material colado"
              value={pasteType}
              onChange={(e) => setPasteType(e.target.value as SourceType)}
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="text">Texto / Anotações</option>
              <option value="slides">Conteúdo de Slides</option>
              <option value="pdf">Trecho de PDF</option>
              <option value="markdown">Markdown</option>
            </select>
            <textarea
              value={pasteContent}
              onChange={(e) => setPasteContent(e.target.value)}
              placeholder="Cole aqui textos de PDFs, slides, transcrições ou notas de aula..."
              rows={5}
              required
              className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 resize-y"
            />
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={isImporting}
                className="flex-1 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50"
              >
                Salvar fonte
              </button>
              <button
                type="button"
                onClick={() => setShowPasteForm(false)}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Fechar
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {sources.length === 0 ? (
          <div className="p-4 text-center border border-dashed border-slate-200 rounded-lg">
            <BookOpen className="w-5 h-5 text-slate-400 mx-auto mb-2" aria-hidden="true" />
            <p className="text-xs font-medium text-slate-700">Nenhuma fonte adicionada</p>
            <p className="text-xs text-slate-500 mt-1">
              Envie PDFs, slides (.pptx) ou cole seus apontamentos para começar.
            </p>
          </div>
        ) : (
          sources.map((src) => {
            const isExpanded = expandedSourceId === src.id;
            return (
              <div
                key={src.id}
                className="card-3d p-3 rounded-xl transition-transform"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setExpandedSourceId(isExpanded ? null : src.id)}
                    className="flex items-start gap-2 text-left min-w-0 flex-1"
                  >
                    {src.sourceType === 'slides' ? (
                      <Presentation className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" aria-hidden="true" />
                    ) : (
                      <FileText className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        {src.title}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                        {src.sourceType.toUpperCase()} · {src.wordCount} palavras
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteSource(src.id)}
                    aria-label={`Remover fonte ${src.title}`}
                    className="p-1 text-slate-400 hover:text-red-600 rounded transition-colors shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
                {isExpanded && (
                  <p className="mt-2 pt-2 border-t border-slate-200 text-xs text-slate-600 leading-relaxed max-h-40 overflow-y-auto whitespace-pre-wrap">
                    {src.content}
                  </p>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-72 shrink-0 h-[calc(100vh-61px)] sticky top-[61px]">
        {sidebarBody}
      </aside>

      {isOpenMobile && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-80 max-w-[85vw] h-full z-50 flex flex-col">
            <div className="flex items-center justify-between px-4 py-3 bg-white border-b border-slate-200">
              <span className="text-sm font-semibold text-slate-900">Cadernos e Fontes</span>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Fechar painel de fontes"
                className="p-1.5 text-slate-600 hover:text-slate-900 rounded-lg"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 overflow-hidden">{sidebarBody}</div>
          </aside>
        </div>
      )}
    </>
  );
}
