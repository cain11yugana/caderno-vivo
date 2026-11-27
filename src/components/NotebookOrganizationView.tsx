import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpenCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FilePlus2,
  Palette,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { ReviewSession, StudyNotebook } from '../types/study';
import {
  createAdditionalSheet,
  createBlankSheet,
  duplicateNotebookSheet,
  formatAllNotebookSheetsTxt,
  formatNotebookSheetTxt,
  getNotebookTemplate,
  migrateLegacySheetsMap,
  NOTEBOOK_CHECKLIST_ITEMS,
  NOTEBOOK_COLOR_CODES,
  NOTEBOOK_SYMBOLS,
  NOTEBOOK_TEMPLATES,
  populateSheetFromNotebook,
  type NotebookSheetData,
  type NotebookSheetTemplateId,
} from '../utils/notebookTemplates';

interface NotebookOrganizationViewProps {
  notebook: StudyNotebook;
  reviews: ReviewSession[];
}

const LEGACY_SHEET_STORAGE_KEY = 'caderno_vivo_sheets_v1';
const MULTI_SHEET_STORAGE_KEY = 'caderno_vivo_sheets_v2';

function loadStoredMultiSheets(): Record<string, NotebookSheetData[]> {
  try {
    const rawV2 = localStorage.getItem(MULTI_SHEET_STORAGE_KEY);
    if (rawV2) {
      const parsedV2 = JSON.parse(rawV2) as Record<string, NotebookSheetData[]>;
      if (parsedV2 && typeof parsedV2 === 'object') {
        return parsedV2;
      }
    }
    const rawV1 = localStorage.getItem(LEGACY_SHEET_STORAGE_KEY);
    if (rawV1) {
      const parsedV1 = JSON.parse(rawV1) as Record<string, NotebookSheetData>;
      if (parsedV1 && typeof parsedV1 === 'object') {
        return migrateLegacySheetsMap(parsedV1);
      }
    }
    return {};
  } catch {
    return {};
  }
}

const ACCENT_BOX_STYLES: Record<'rose' | 'sky' | 'amber' | 'emerald' | 'slate', {
  border: string;
  headerBg: string;
  titleText: string;
}> = {
  rose: {
    border: 'border-rose-400/90',
    headerBg: 'bg-rose-50/90 border-b border-rose-200',
    titleText: 'text-rose-800',
  },
  sky: {
    border: 'border-sky-400/90',
    headerBg: 'bg-sky-50/90 border-b border-sky-200',
    titleText: 'text-sky-800',
  },
  amber: {
    border: 'border-amber-400/90',
    headerBg: 'bg-amber-50/90 border-b border-amber-200',
    titleText: 'text-amber-900',
  },
  emerald: {
    border: 'border-emerald-400/90',
    headerBg: 'bg-emerald-50/90 border-b border-emerald-200',
    titleText: 'text-emerald-900',
  },
  slate: {
    border: 'border-stone-300',
    headerBg: 'bg-stone-100/90 border-b border-stone-200',
    titleText: 'text-slate-800',
  },
};

export function NotebookOrganizationView({
  notebook,
  reviews,
}: NotebookOrganizationViewProps) {
  const [sheetsByNotebook, setSheetsByNotebook] = useState<
    Record<string, NotebookSheetData[]>
  >(loadStoredMultiSheets);
  const [activeSheetIndexByNb, setActiveSheetIndexByNb] = useState<Record<string, number>>({});
  const [activeFieldKey, setActiveFieldKey] = useState<string>('notes');
  const [newTodoText, setNewTodoText] = useState('');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const fieldRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});

  useEffect(() => {
    try {
      localStorage.setItem(MULTI_SHEET_STORAGE_KEY, JSON.stringify(sheetsByNotebook));
    } catch {
      // ignore storage quota errors
    }
  }, [sheetsByNotebook]);

  const notebookSheets: NotebookSheetData[] = useMemo(() => {
    const existing = sheetsByNotebook[notebook.id];
    if (existing && existing.length > 0) return existing;
    return [createBlankSheet('cornell', notebook, 1)];
  }, [sheetsByNotebook, notebook]);

  const activeSheetIndex = useMemo(() => {
    const rawIdx = activeSheetIndexByNb[notebook.id] ?? 0;
    return Math.max(0, Math.min(notebookSheets.length - 1, rawIdx));
  }, [activeSheetIndexByNb, notebook.id, notebookSheets.length]);

  const currentSheet: NotebookSheetData =
    notebookSheets[activeSheetIndex] ?? notebookSheets[0];

  const selectedTemplateId: NotebookSheetTemplateId = currentSheet.templateId;

  const templateDef = useMemo(
    () => getNotebookTemplate(selectedTemplateId),
    [selectedTemplateId]
  );

  useEffect(() => {
    setActiveFieldKey(templateDef.fields[0]?.key ?? 'notes');
  }, [selectedTemplateId, templateDef, activeSheetIndex]);

  const showNotice = (msg: string) => {
    setStatusNotice(msg);
    window.setTimeout(() => setStatusNotice(null), 2600);
  };

  const setActiveSheetIndex = (nextIdx: number) => {
    setActiveSheetIndexByNb((prev) => ({
      ...prev,
      [notebook.id]: Math.max(0, nextIdx),
    }));
  };

  const saveSheetUpdate = (updater: (prev: NotebookSheetData) => NotebookSheetData) => {
    setSheetsByNotebook((prev) => {
      const currentList =
        prev[notebook.id] && prev[notebook.id].length > 0
          ? [...prev[notebook.id]]
          : [createBlankSheet('cornell', notebook, 1)];
      const safeIdx = Math.max(0, Math.min(currentList.length - 1, activeSheetIndex));
      const base = currentList[safeIdx];
      const next = updater(base);
      currentList[safeIdx] = {
        ...next,
        id: next.id || base.id || `sheet-${Date.now()}`,
        updatedAtIso: new Date().toISOString(),
      };
      return {
        ...prev,
        [notebook.id]: currentList,
      };
    });
  };

  const handleAddNewSheet = (templateOverride?: NotebookSheetTemplateId) => {
    const nextTpl = templateOverride ?? selectedTemplateId;
    const currentList =
      sheetsByNotebook[notebook.id] && sheetsByNotebook[notebook.id].length > 0
        ? [...sheetsByNotebook[notebook.id]]
        : [...notebookSheets];
    const newSheet = createAdditionalSheet(nextTpl, notebook, currentList.length);
    const updated = [...currentList, newSheet];
    setSheetsByNotebook((prev) => ({
      ...prev,
      [notebook.id]: updated,
    }));
    setActiveSheetIndex(updated.length - 1);
    showNotice('Nova folha criada! Você pode escolher o modelo e anotar livremente.');
  };

  const handleDuplicateCurrentSheet = () => {
    const currentList =
      sheetsByNotebook[notebook.id] && sheetsByNotebook[notebook.id].length > 0
        ? [...sheetsByNotebook[notebook.id]]
        : [...notebookSheets];
    const safeIdx = Math.max(0, Math.min(currentList.length - 1, activeSheetIndex));
    const copy = duplicateNotebookSheet(currentList[safeIdx], currentList.length);
    const updated = [...currentList, copy];
    setSheetsByNotebook((prev) => ({
      ...prev,
      [notebook.id]: updated,
    }));
    setActiveSheetIndex(updated.length - 1);
    showNotice('Folha duplicada no seu caderno.');
  };

  const handleDeleteSheet = (idxToDelete: number) => {
    const currentList =
      sheetsByNotebook[notebook.id] && sheetsByNotebook[notebook.id].length > 0
        ? [...sheetsByNotebook[notebook.id]]
        : [...notebookSheets];
    if (currentList.length <= 1) return;
    currentList.splice(idxToDelete, 1);
    const nextIdx = Math.max(
      0,
      Math.min(
        currentList.length - 1,
        activeSheetIndex > idxToDelete ? activeSheetIndex - 1 : activeSheetIndex
      )
    );
    setSheetsByNotebook((prev) => ({
      ...prev,
      [notebook.id]: currentList,
    }));
    setActiveSheetIndex(nextIdx);
    showNotice('Folha removida.');
  };

  const handleSwitchTemplateForCurrentSheet = (tplId: NotebookSheetTemplateId) => {
    saveSheetUpdate((prev) => ({
      ...prev,
      templateId: tplId,
    }));
  };

  const handlePopulateFromNotebook = () => {
    const filled = populateSheetFromNotebook(selectedTemplateId, notebook, reviews);
    saveSheetUpdate((prev) => ({
      ...filled,
      id: prev.id,
      title:
        notebookSheets.length > 1 && prev.title.includes('Folha')
          ? prev.title
          : filled.title,
    }));
    showNotice('Folha preenchida com os tópicos e revisões do seu caderno.');
  };

  const handleResetSheet = () => {
    const blank = createBlankSheet(selectedTemplateId, notebook, activeSheetIndex + 1);
    saveSheetUpdate((prev) => ({
      ...blank,
      id: prev.id,
    }));
    showNotice('Folha limpa para anotações manuais.');
  };

  const handleInsertSymbol = (symbol: string) => {
    const targetKey = activeFieldKey || templateDef.fields[0]?.key;
    if (!targetKey) return;
    const textarea = fieldRefs.current[targetKey];
    const currentValue = currentSheet.sections[targetKey] ?? '';

    if (textarea) {
      const start = textarea.selectionStart ?? currentValue.length;
      const end = textarea.selectionEnd ?? currentValue.length;
      const prefix =
        start > 0 && currentValue[start - 1] !== '\n' && currentValue[start - 1] !== ' '
          ? ' '
          : '';
      const inserted = `${prefix}${symbol} `;
      const nextValue = currentValue.slice(0, start) + inserted + currentValue.slice(end);
      saveSheetUpdate((prev) => ({
        ...prev,
        sections: { ...prev.sections, [targetKey]: nextValue },
      }));
      window.requestAnimationFrame(() => {
        textarea.focus();
        const cursorPos = start + inserted.length;
        textarea.setSelectionRange(cursorPos, cursorPos);
      });
    } else {
      const nextValue = currentValue ? `${currentValue}\n${symbol} ` : `${symbol} `;
      saveSheetUpdate((prev) => ({
        ...prev,
        sections: { ...prev.sections, [targetKey]: nextValue },
      }));
    }
  };

  const handleAddTodo = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTodoText.trim();
    if (!trimmed) return;
    saveSheetUpdate((prev) => ({
      ...prev,
      todos: [...prev.todos, { id: `todo-${Date.now()}`, text: trimmed, done: false }],
    }));
    setNewTodoText('');
  };

  const handleToggleTodo = (todoId: string) => {
    saveSheetUpdate((prev) => ({
      ...prev,
      todos: prev.todos.map((t) => (t.id === todoId ? { ...t, done: !t.done } : t)),
    }));
  };

  const handleRemoveTodo = (todoId: string) => {
    saveSheetUpdate((prev) => ({
      ...prev,
      todos: prev.todos.filter((t) => t.id !== todoId),
    }));
  };

  const handleToggleChecklist = (itemId: string) => {
    saveSheetUpdate((prev) => ({
      ...prev,
      checklist: {
        ...prev.checklist,
        [itemId]: !prev.checklist[itemId],
      },
    }));
  };

  const handleDownloadTxt = () => {
    const text = formatNotebookSheetTxt(currentSheet);
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `folha-${activeSheetIndex + 1}-${selectedTemplateId}-${notebook.subject
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleDownloadAllTxt = () => {
    const text = formatAllNotebookSheetsTxt(notebookSheets, notebook.title);
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `caderno-completo-${notebookSheets.length}-folhas-${notebook.subject
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const checklistCompletedCount = NOTEBOOK_CHECKLIST_ITEMS.filter(
    (item) => currentSheet.checklist[item.id]
  ).length;

  const renderRuledField = (fieldKey: string) => {
    const field = templateDef.fields.find((f) => f.key === fieldKey);
    if (!field) return null;
    const style = ACCENT_BOX_STYLES[field.accent];
    const isFocusedField = activeFieldKey === field.key;
    return (
      <div
        key={field.key}
        className={`rounded-xl border-2 bg-white/95 overflow-hidden transition-shadow ${style.border} ${
          isFocusedField ? 'ring-2 ring-amber-400/70' : ''
        }`}
      >
        <div className={`px-3.5 py-2 flex items-center justify-between gap-2 ${style.headerBg}`}>
          <label
            htmlFor={`sheet-field-${field.key}`}
            className={`font-display text-sm font-bold ${style.titleText}`}
          >
            {field.label}
          </label>
          {isFocusedField && (
            <span className="text-[10px] font-semibold text-slate-600">
              Campo ativo (símbolos)
            </span>
          )}
        </div>
        <textarea
          id={`sheet-field-${field.key}`}
          ref={(el) => {
            fieldRefs.current[field.key] = el;
          }}
          rows={field.rows ?? 5}
          value={currentSheet.sections[field.key] ?? ''}
          onFocus={() => setActiveFieldKey(field.key)}
          onChange={(e) => {
            const val = e.target.value;
            saveSheetUpdate((prev) => ({
              ...prev,
              sections: { ...prev.sections, [field.key]: val },
            }));
          }}
          placeholder={field.placeholder}
          className="w-full px-3.5 py-2.5 text-sm text-slate-800 leading-[28px] focus:outline-none resize-y bg-[repeating-linear-gradient(to_bottom,transparent_0,transparent_27px,#e2e8f0_27px,#e2e8f0_28px)]"
        />
      </div>
    );
  };

  const renderTemplateSheetGrid = () => {
    if (selectedTemplateId === 'cornell') {
      return (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-4">{renderRuledField('topics')}</div>
            <div className="md:col-span-8">{renderRuledField('notes')}</div>
          </div>
          <div>{renderRuledField('summary')}</div>
        </div>
      );
    }

    if (selectedTemplateId === 'ciencias') {
      return (
        <div className="space-y-4">
          {renderRuledField('definition')}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-7">{renderRuledField('notes')}</div>
            <div className="md:col-span-5">{renderRuledField('illustration')}</div>
          </div>
          {renderRuledField('summary')}
        </div>
      );
    }

    if (selectedTemplateId === 'matematica') {
      return (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-6 space-y-4">
            {renderRuledField('concept')}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {renderRuledField('formulas')}
              {renderRuledField('explanation')}
            </div>
            {renderRuledField('example')}
          </div>
          <div className="md:col-span-6 space-y-4">
            {renderRuledField('practice')}
          </div>
        </div>
      );
    }

    if (selectedTemplateId === 'historia') {
      return (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-4">
              {renderRuledField('events')}
              {renderRuledField('people')}
            </div>
            <div className="space-y-4">
              {renderRuledField('timeline')}
              {renderRuledField('consequences')}
            </div>
          </div>
          {renderRuledField('summary')}
        </div>
      );
    }

    if (selectedTemplateId === 'recall') {
      return (
        <div className="space-y-4">
          {renderRuledField('remembered')}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {renderRuledField('missed')}
            {renderRuledField('questions')}
          </div>
        </div>
      );
    }

    // folha_dupla (study page left + daily tasks/schedule page right)
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 space-y-4">
          {renderRuledField('vocabulary')}
          {renderRuledField('flow')}
          {renderRuledField('warnings')}
        </div>
        <div className="lg:col-span-5 rounded-xl border-2 border-teal-400/90 bg-white/95 p-4 space-y-4">
          <div className="border-b border-teal-200 pb-2">
            <h3 className="font-display text-sm font-bold text-teal-900">
              Agenda do Dia & To-Do (Folha Direita)
            </h3>
            <p className="text-[11px] text-slate-600">
              Combine metas de leitura, provas e revisões da matéria.
            </p>
          </div>
          <form onSubmit={handleAddTodo} className="flex gap-2">
            <input
              type="text"
              value={newTodoText}
              onChange={(e) => setNewTodoText(e.target.value)}
              placeholder="Nova tarefa ou prova..."
              aria-label="Adicionar tarefa na folha dupla"
              className="well-3d flex-1 px-3 py-1.5 text-xs text-slate-900 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <button
              type="submit"
              className="btn-3d-primary px-3 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Incluir
            </button>
          </form>
          <ul className="space-y-2">
            {currentSheet.todos.map((todo) => (
              <li
                key={todo.id}
                className="flex items-center justify-between gap-2 p-2 rounded-lg border border-stone-200 bg-amber-50/40"
              >
                <button
                  type="button"
                  onClick={() => handleToggleTodo(todo.id)}
                  className="flex items-center gap-2 text-left flex-1 min-w-0 text-xs"
                >
                  <span
                    className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                      todo.done
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'bg-white border-stone-400'
                    }`}
                  >
                    {todo.done && <Check className="w-3 h-3" aria-hidden="true" />}
                  </span>
                  <span
                    className={`truncate ${
                      todo.done ? 'line-through text-slate-500' : 'text-slate-800'
                    }`}
                  >
                    {todo.text}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleRemoveTodo(todo.id)}
                  aria-label={`Remover tarefa ${todo.text}`}
                  className="p-1 text-slate-400 hover:text-rose-600"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header + Multi-Sheet Manager + Template Switcher */}
      <section className="card-3d rounded-2xl p-4 sm:p-5 bg-gradient-to-r from-amber-50/85 via-[#fffdf8] to-rose-50/70 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-orange-700 flex items-center gap-1.5">
              <BookOpenCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              Organização em Caderno · Folha {activeSheetIndex + 1} de {notebookSheets.length}
            </p>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 mt-0.5">
              {templateDef.name}
            </h1>
            <p className="text-xs text-slate-600 mt-0.5">{templateDef.subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleAddNewSheet()}
              className="btn-3d-emerald inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap"
            >
              <FilePlus2 className="w-3.5 h-3.5" aria-hidden="true" />
              Nova Folha
            </button>
            <button
              type="button"
              onClick={handleDuplicateCurrentSheet}
              className="btn-3d-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
              Duplicar Folha
            </button>
            <button
              type="button"
              onClick={handlePopulateFromNotebook}
              className="btn-3d-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              Preencher com dados do caderno
            </button>
            <button
              type="button"
              onClick={handleResetSheet}
              className="btn-3d-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Limpar folha
            </button>
            <button
              type="button"
              onClick={handleDownloadTxt}
              className="btn-3d-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
              Baixar folha (.txt)
            </button>
            {notebookSheets.length > 1 && (
              <button
                type="button"
                onClick={handleDownloadAllTxt}
                className="btn-3d-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-orange-700" aria-hidden="true" />
                Baixar todas ({notebookSheets.length})
              </button>
            )}
          </div>
        </div>

        {/* Multi-sheet switcher bar */}
        <div className="pt-3 border-t border-amber-200/70 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold text-slate-800">
              Folhas do Caderno ({notebookSheets.length}) — clique para alternar ou crie quantas precisar:
            </p>
            {notebookSheets.length > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={activeSheetIndex === 0}
                  onClick={() => setActiveSheetIndex(activeSheetIndex - 1)}
                  aria-label="Folha anterior"
                  className="btn-3d-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  Anterior
                </button>
                <button
                  type="button"
                  disabled={activeSheetIndex >= notebookSheets.length - 1}
                  onClick={() => setActiveSheetIndex(activeSheetIndex + 1)}
                  aria-label="Próxima folha"
                  className="btn-3d-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg disabled:opacity-40"
                >
                  Próxima
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {notebookSheets.map((sheet, idx) => {
              const isActive = idx === activeSheetIndex;
              const tplShort = getNotebookTemplate(sheet.templateId).name.split('(')[0].trim();
              return (
                <div
                  key={sheet.id ?? `${idx}-${sheet.templateId}`}
                  className={`inline-flex items-center rounded-xl border transition-colors duration-75 max-w-full ${
                    isActive
                      ? 'bg-orange-700 text-white border-orange-800 shadow-xs'
                      : 'bg-white text-slate-800 border-stone-300 hover:border-orange-400'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveSheetIndex(idx)}
                    className="px-3 py-1.5 text-xs font-semibold text-left flex items-center gap-1.5 min-w-0"
                  >
                    <span className="font-mono font-bold shrink-0">#{idx + 1}</span>
                    <span className="truncate max-w-[160px]">{sheet.title}</span>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded-md shrink-0 ${
                        isActive ? 'bg-white/20 text-white' : 'bg-stone-100 text-slate-600'
                      }`}
                    >
                      {tplShort}
                    </span>
                  </button>
                  {notebookSheets.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDeleteSheet(idx)}
                      aria-label={`Remover folha ${idx + 1}`}
                      className={`pr-2.5 pl-1 py-1.5 rounded-r-xl transition-colors ${
                        isActive
                          ? 'text-orange-100 hover:text-white'
                          : 'text-slate-400 hover:text-rose-600'
                      }`}
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Per-sheet Template Switcher */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-amber-200/70">
          <span className="text-[11px] font-bold text-slate-600 mr-1">
            Modelo desta folha (#{activeSheetIndex + 1}):
          </span>
          {NOTEBOOK_TEMPLATES.map((tpl) => {
            const active = tpl.id === selectedTemplateId;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => handleSwitchTemplateForCurrentSheet(tpl.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-xl border transition-all whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                    : 'bg-white text-slate-700 border-stone-300 hover:border-amber-500'
                }`}
              >
                {tpl.name.split('(')[0].trim()}
              </button>
            );
          })}
        </div>

        {statusNotice && (
          <div
            role="status"
            aria-live="polite"
            className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-semibold"
          >
            {statusNotice}
          </div>
        )}
      </section>

      {/* Quick Symbol Insert Bar */}
      <section className="card-3d rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-bold text-slate-700 mr-1">
            Inserir símbolo rápido:
          </span>
          {NOTEBOOK_SYMBOLS.map((item) => (
            <button
              key={item.symbol}
              type="button"
              title={item.meaning}
              aria-label={`Inserir símbolo ${item.symbol} (${item.meaning})`}
              onClick={() => handleInsertSymbol(item.symbol)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border border-stone-300 bg-white hover:bg-amber-50 hover:border-amber-400 text-slate-800 transition-colors"
            >
              <span className="font-bold text-orange-700">{item.symbol}</span>
              <span className="hidden sm:inline text-[11px] text-slate-600">{item.meaning}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Spiral Ruled Sheet Surface */}
        <section className="xl:col-span-9 relative rounded-2xl border-2 border-stone-300 bg-[#fffef9] shadow-[0_10px_28px_-14px_rgba(28,25,23,0.22)] overflow-hidden">
          <div className="flex">
            {/* Spiral Holes + Red Margin Strip */}
            <div
              aria-hidden="true"
              className="w-10 sm:w-12 shrink-0 bg-stone-50 border-r-2 border-rose-300/80 py-6 flex flex-col items-center justify-between gap-4 select-none"
            >
              {Array.from({ length: 14 }).map((_, i) => (
                <span
                  key={i}
                  className="w-4 h-4 rounded-full bg-stone-300/90 border border-stone-400 shadow-inner"
                />
              ))}
            </div>

            {/* Paper Body */}
            <div className="flex-1 p-4 sm:p-6 space-y-5">
              {/* Sheet Title & Date Header */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 pb-3 border-b-2 border-amber-300/80">
                <div className="sm:col-span-6 min-w-0">
                  <label
                    htmlFor="sheet-header-title"
                    className="block text-[11px] font-bold text-orange-700 uppercase tracking-wide"
                  >
                    Título da Folha
                  </label>
                  <input
                    id="sheet-header-title"
                    type="text"
                    value={currentSheet.title}
                    onChange={(e) => {
                      const val = e.target.value;
                      saveSheetUpdate((prev) => ({ ...prev, title: val }));
                    }}
                    className="w-full font-display text-base sm:text-lg font-bold text-slate-900 bg-transparent border-b border-stone-300 focus:border-orange-500 focus:outline-none py-1 pr-2 text-ellipsis"
                  />
                </div>

                <div className="sm:col-span-3 min-w-0">
                  <label
                    htmlFor="sheet-header-subject"
                    className="block text-[11px] font-bold text-teal-800 uppercase tracking-wide"
                  >
                    Matéria
                  </label>
                  <input
                    id="sheet-header-subject"
                    type="text"
                    value={currentSheet.subjectLabel}
                    onChange={(e) => {
                      const val = e.target.value;
                      saveSheetUpdate((prev) => ({ ...prev, subjectLabel: val }));
                    }}
                    className="w-full text-sm font-semibold text-slate-800 bg-transparent border-b border-stone-300 focus:border-teal-600 focus:outline-none py-1"
                  />
                </div>

                <div className="sm:col-span-3 min-w-0">
                  <label
                    htmlFor="sheet-header-date"
                    className="block text-[11px] font-bold text-rose-700 uppercase tracking-wide"
                  >
                    Data
                  </label>
                  <input
                    id="sheet-header-date"
                    type="text"
                    value={currentSheet.dateLabel}
                    onChange={(e) => {
                      const val = e.target.value;
                      saveSheetUpdate((prev) => ({ ...prev, dateLabel: val }));
                    }}
                    className="w-full text-sm font-mono font-semibold text-slate-800 bg-transparent border-b border-stone-300 focus:border-rose-500 focus:outline-none py-1"
                  />
                </div>
              </div>

              {renderTemplateSheetGrid()}
            </div>
          </div>
        </section>

        {/* Right Side: Color Guide + Quick Checklist + To-Do */}
        <aside className="xl:col-span-3 space-y-5">
          <section className="card-3d rounded-2xl p-4 space-y-3">
            <h2 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
              <Palette className="w-4 h-4 text-rose-600" aria-hidden="true" />
              Sugestão de Cores
            </h2>
            <ul className="space-y-2">
              {NOTEBOOK_COLOR_CODES.map((code) => (
                <li key={code.id} className="flex items-center gap-2.5 text-xs">
                  <span
                    className={`w-4 h-4 rounded-full border shrink-0 ${code.swatchClass}`}
                    aria-hidden="true"
                  />
                  <span className={`font-bold ${code.textClass}`}>{code.label}:</span>
                  <span className="text-slate-700">{code.usage}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="card-3d rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-bold text-slate-900">
                Checklist Rápido
              </h2>
              <span className="text-[11px] font-mono font-bold text-emerald-700 tabular-nums">
                {checklistCompletedCount}/{NOTEBOOK_CHECKLIST_ITEMS.length}
              </span>
            </div>
            <ul className="space-y-1.5">
              {NOTEBOOK_CHECKLIST_ITEMS.map((item) => {
                const checked = Boolean(currentSheet.checklist[item.id]);
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => handleToggleChecklist(item.id)}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg border text-xs flex items-center gap-2 transition-colors ${
                        checked
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
                          : 'bg-white border-stone-200 text-slate-700 hover:border-amber-400'
                      }`}
                    >
                      <span
                        className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                          checked
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'bg-white border-stone-400'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3" aria-hidden="true" />}
                      </span>
                      <span className={checked ? 'line-through opacity-80' : ''}>
                        {item.label}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          {selectedTemplateId !== 'folha_dupla' && (
            <section className="card-3d rounded-2xl p-4 space-y-3">
              <h2 className="font-display text-sm font-bold text-slate-900">
                Metas & To-Do da Folha
              </h2>
              <form onSubmit={handleAddTodo} className="flex gap-1.5">
                <input
                  type="text"
                  value={newTodoText}
                  onChange={(e) => setNewTodoText(e.target.value)}
                  placeholder="Adicionar meta..."
                  aria-label="Adicionar meta de estudo na folha"
                  className="well-3d flex-1 px-2.5 py-1.5 text-xs text-slate-900 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
                <button
                  type="submit"
                  aria-label="Confirmar meta"
                  className="btn-3d-primary px-2.5 py-1.5 text-xs font-semibold rounded-lg"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </form>
              <ul className="space-y-1.5">
                {currentSheet.todos.map((todo) => (
                  <li key={todo.id} className="flex items-center justify-between gap-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => handleToggleTodo(todo.id)}
                      className="flex items-center gap-2 text-left flex-1 min-w-0 py-1"
                    >
                      <span
                        className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                          todo.done
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'bg-white border-stone-400'
                        }`}
                      >
                        {todo.done && <Check className="w-3 h-3" aria-hidden="true" />}
                      </span>
                      <span
                        className={`truncate ${
                          todo.done ? 'line-through text-slate-500' : 'text-slate-700'
                        }`}
                      >
                        {todo.text}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveTodo(todo.id)}
                      aria-label={`Excluir meta ${todo.text}`}
                      className="p-1 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
