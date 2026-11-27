import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar as CalendarIcon,
  Check,
  ChevronDown,
  ChevronRight,
  Columns,
  Copy,
  Download,
  FileText,
  FolderInput,
  GanttChart,
  GripVertical,
  Kanban,
  Keyboard,
  LayoutGrid,
  Link2,
  List as ListIcon,
  MessageSquare,
  MoreHorizontal,
  MoreVertical,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Redo2,
  Search,
  Share2,
  Star,
  Table2,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type { StudyNotebook } from '../types/study';
import {
  buildPageBreadcrumbs,
  computeRowFormulaUrgency,
  computeSubjectRollup,
  createBlock,
  createInitialWorkspace,
  createSubpage,
  deletePageAndDescendants,
  duplicatePage,
  exportPageToMarkdown,
  filterAndSortDbRows,
  insertBlockAfter,
  movePageParent,
  NOTION_DB_STATUSES,
  reorderBlock,
  searchWorkspacePages,
  SLASH_COMMAND_ITEMS,
  type NotionBlock,
  type NotionBlockType,
  type NotionDbRow,
  type NotionDbViewType,
  type NotionFontStyle,
  type NotionPage,
  type NotionPermissionLevel,
  type NotionTaskPriority,
  type NotionTaskStatus,
  type NotionWorkspaceState,
} from '../utils/notionWorkspace';

interface NotionBlockEditorViewProps {
  notebook: StudyNotebook;
}

const ICON_OPTIONS = ['📘', '📝', '🧠', '🧪', '📐', '🏛️', '🎯', '✅', '⚡', '📄'];

const COVER_TONES: Record<NotionPage['coverTone'], string> = {
  amber: 'from-amber-200/85 via-orange-100/80 to-amber-50',
  teal: 'from-teal-200/80 via-emerald-100/75 to-sky-50',
  rose: 'from-rose-200/80 via-orange-100/70 to-amber-50',
  sky: 'from-sky-200/80 via-blue-100/75 to-teal-50',
  slate: 'from-stone-200/90 via-stone-100 to-white',
};

const CALLOUT_TONES: Record<NonNullable<NotionBlock['calloutTone']>, string> = {
  amber: 'bg-amber-50 border-amber-300 text-amber-950',
  teal: 'bg-teal-50 border-teal-300 text-teal-950',
  rose: 'bg-rose-50 border-rose-300 text-rose-950',
  sky: 'bg-sky-50 border-sky-300 text-sky-950',
};

const PERMISSION_LABELS: Record<NotionPermissionLevel, string> = {
  owner: 'Proprietário (Controle total)',
  editor: 'Editor (Edita blocos e banco)',
  commenter: 'Comentador (Lê e comenta)',
  viewer: 'Visualizador (Somente leitura)',
};

function getWorkspaceStorageKey(notebookId: string): string {
  return `caderno_vivo_notion_v1_${notebookId}`;
}

function loadWorkspace(notebook: StudyNotebook): NotionWorkspaceState {
  try {
    const raw = localStorage.getItem(getWorkspaceStorageKey(notebook.id));
    if (raw) {
      const parsed = JSON.parse(raw) as NotionWorkspaceState;
      if (parsed && Array.isArray(parsed.pages) && parsed.pages.length > 0) {
        return parsed;
      }
    }
  } catch {
    // ignore invalid cache
  }
  return createInitialWorkspace(notebook);
}

export function NotionBlockEditorView({ notebook }: NotionBlockEditorViewProps) {
  const [workspace, setWorkspace] = useState<NotionWorkspaceState>(() =>
    loadWorkspace(notebook)
  );
  const [undoStack, setUndoStack] = useState<NotionWorkspaceState[]>([]);
  const [redoStack, setRedoStack] = useState<NotionWorkspaceState[]>([]);

  const [isTreeOpen, setIsTreeOpen] = useState(true);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isCommentsOpen, setIsCommentsOpen] = useState(false);
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [isAppearanceOpen, setIsAppearanceOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);

  const [pageMenuId, setPageMenuId] = useState<string | null>(null);
  const [movingPageId, setMovingPageId] = useState<string | null>(null);
  const [renamingPageId, setRenamingPageId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const [blockMenuId, setBlockMenuId] = useState<string | null>(null);
  const [slashTargetBlockId, setSlashTargetBlockId] = useState<string | null>(null);
  const [slashFilter, setSlashFilter] = useState('');
  const [draggedBlockId, setDraggedBlockId] = useState<string | null>(null);
  const [draggedRowId, setDraggedRowId] = useState<string | null>(null);

  const [pendingConfirmButtonId, setPendingConfirmButtonId] = useState<string | null>(null);
  const [commentInput, setCommentInput] = useState('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Database Intake Form state
  const [showIntakeForm, setShowIntakeForm] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<NotionTaskPriority>('Média');
  const [newTaskDueDate, setNewTaskDueDate] = useState(() =>
    new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10)
  );
  const [newTaskMinutes, setNewTaskMinutes] = useState(40);
  const [newTaskNotes, setNewTaskNotes] = useState('');

  const blockRefs = useRef<Record<string, HTMLInputElement | HTMLTextAreaElement | null>>({});

  useEffect(() => {
    setWorkspace(loadWorkspace(notebook));
    setUndoStack([]);
    setRedoStack([]);
  }, [notebook.id]);

  useEffect(() => {
    try {
      localStorage.setItem(getWorkspaceStorageKey(notebook.id), JSON.stringify(workspace));
    } catch {
      // ignore storage quota
    }
  }, [workspace, notebook.id]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(null), 2400);
  };

  const commitWorkspace = (
    updater: (prev: NotionWorkspaceState) => NotionWorkspaceState,
    recordHistory = true
  ) => {
    setWorkspace((prev) => {
      const next = updater(prev);
      if (recordHistory) {
        setUndoStack((stack) => [...stack.slice(-24), prev]);
        setRedoStack([]);
      }
      return next;
    });
  };

  const handleUndo = () => {
    setUndoStack((stack) => {
      if (stack.length === 0) return stack;
      const previous = stack[stack.length - 1];
      setRedoStack((r) => [...r, workspace]);
      setWorkspace(previous);
      return stack.slice(0, -1);
    });
  };

  const handleRedo = () => {
    setRedoStack((stack) => {
      if (stack.length === 0) return stack;
      const next = stack[stack.length - 1];
      setUndoStack((u) => [...u, workspace]);
      setWorkspace(next);
      return stack.slice(0, -1);
    });
  };

  // Global keyboard shortcuts inside workspace
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const isMod = e.ctrlKey || e.metaKey;
      if (!isMod) return;

      const key = e.key.toLowerCase();
      if (key === 'p') {
        e.preventDefault();
        setIsSearchOpen((v) => !v);
      } else if (e.key === '\\') {
        e.preventDefault();
        setIsTreeOpen((v) => !v);
      } else if (key === '/') {
        e.preventDefault();
        setIsShortcutsOpen((v) => !v);
      } else if (e.shiftKey && key === 'm') {
        e.preventDefault();
        setIsCommentsOpen((v) => !v);
      } else if (key === 'z' && e.shiftKey) {
        e.preventDefault();
        handleRedo();
      } else if (key === 'z' && !e.shiftKey) {
        const activeTag = document.activeElement?.tagName;
        if (activeTag !== 'INPUT' && activeTag !== 'TEXTAREA') {
          e.preventDefault();
          handleUndo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const activePage = useMemo(
    () => workspace.pages.find((p) => p.id === workspace.activePageId) ?? workspace.pages[0],
    [workspace.pages, workspace.activePageId]
  );

  const canEditPage =
    activePage.permissionLevel === 'owner' || activePage.permissionLevel === 'editor';
  const canCommentPage =
    canEditPage || activePage.permissionLevel === 'commenter';

  const breadcrumbs = useMemo(
    () => buildPageBreadcrumbs(workspace.pages, activePage.id),
    [workspace.pages, activePage.id]
  );

  const searchMatches = useMemo(
    () => searchWorkspacePages(workspace.pages, searchQuery),
    [workspace.pages, searchQuery]
  );

  const filteredRows = useMemo(
    () =>
      filterAndSortDbRows(workspace.dbRows, {
        search: workspace.dbSearch,
        statusFilter: workspace.dbStatusFilter,
        priorityFilter: workspace.dbPriorityFilter,
        sortBy: workspace.dbSortBy,
      }),
    [
      workspace.dbRows,
      workspace.dbSearch,
      workspace.dbStatusFilter,
      workspace.dbPriorityFilter,
      workspace.dbSortBy,
    ]
  );

  const rollups = useMemo(
    () => computeSubjectRollup(workspace.dbRows),
    [workspace.dbRows]
  );

  const calendarDays = useMemo(() => {
    const start = new Date();
    return Array.from({ length: 7 }).map((_, idx) => {
      const d = new Date(start.getTime() + idx * 86_400_000);
      return {
        iso: d.toISOString().slice(0, 10),
        label: d.toLocaleDateString('pt-BR', {
          weekday: 'short',
          day: '2-digit',
          month: '2-digit',
        }),
      };
    });
  }, []);

  const updateActivePage = (
    updater: (page: NotionPage) => NotionPage,
    recordHistory = true
  ) => {
    commitWorkspace(
      (prev) => ({
        ...prev,
        pages: prev.pages.map((p) =>
          p.id === activePage.id
            ? { ...updater(p), updatedAtIso: new Date().toISOString() }
            : p
        ),
      }),
      recordHistory
    );
  };

  const handleCreatePage = (parentId: string | null) => {
    commitWorkspace((prev) => {
      const { pages, newPage } = createSubpage(prev.pages, parentId, 'Nova Página');
      return { ...prev, pages, activePageId: newPage.id };
    });
    setPageMenuId(null);
  };

  const handleDuplicatePage = (pageId: string) => {
    commitWorkspace((prev) => {
      const { pages, copy } = duplicatePage(prev.pages, pageId);
      return {
        ...prev,
        pages,
        activePageId: copy ? copy.id : prev.activePageId,
      };
    });
    setPageMenuId(null);
    showToast('Página duplicada com sucesso.');
  };

  const handleDeletePage = (pageId: string) => {
    commitWorkspace((prev) => {
      const nextPages = deletePageAndDescendants(prev.pages, pageId);
      const nextActive = nextPages.some((p) => p.id === prev.activePageId)
        ? prev.activePageId
        : nextPages[0].id;
      return { ...prev, pages: nextPages, activePageId: nextActive };
    });
    setPageMenuId(null);
  };

  const handleBlockChange = (blockId: string, patch: Partial<NotionBlock>) => {
    if (!canEditPage) return;
    updateActivePage(
      (page) => ({
        ...page,
        blocks: page.blocks.map((b) => (b.id === blockId ? { ...b, ...patch } : b)),
      }),
      false
    );
  };

  const handleSlashSelect = (blockId: string, targetType: NotionBlockType) => {
    if (!canEditPage) return;
    updateActivePage((page) => ({
      ...page,
      blocks: page.blocks.map((b) => {
        if (b.id !== blockId) return b;
        const cleanText = b.text.startsWith('/') ? '' : b.text;
        return {
          ...b,
          type: targetType,
          text: targetType === 'pageLink' ? page.title : cleanText,
          isOpen: targetType === 'toggle' ? true : b.isOpen,
          details: targetType === 'toggle' ? b.details ?? '' : b.details,
          col2Text: targetType === 'columns' ? b.col2Text ?? '' : b.col2Text,
          calloutTone: targetType === 'callout' ? b.calloutTone ?? 'amber' : b.calloutTone,
          linkedPageId:
            targetType === 'pageLink'
              ? workspace.pages.find((p) => p.id !== page.id)?.id ?? page.id
              : b.linkedPageId,
        };
      }),
    }));
    setSlashTargetBlockId(null);
    setSlashFilter('');
    window.requestAnimationFrame(() => {
      blockRefs.current[blockId]?.focus();
    });
  };

  const handleBlockKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>,
    block: NotionBlock
  ) => {
    if (!canEditPage) return;

    // Formatting shortcuts inside text input
    if ((e.ctrlKey || e.metaKey) && ['b', 'i', 'u'].includes(e.key.toLowerCase())) {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart ?? 0;
      const end = target.selectionEnd ?? 0;
      const selected = block.text.slice(start, end) || 'texto';
      const wrapper =
        e.key.toLowerCase() === 'b' ? '**' : e.key.toLowerCase() === 'i' ? '*' : '__';
      const nextText =
        block.text.slice(0, start) +
        wrapper +
        selected +
        wrapper +
        block.text.slice(end);
      handleBlockChange(block.id, { text: nextText });
      return;
    }

    // Enter creates new block below unless Shift+Enter is held
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (slashTargetBlockId === block.id) {
        const filtered = SLASH_COMMAND_ITEMS.filter(
          (item) =>
            item.command.includes(slashFilter.toLowerCase()) ||
            item.label.toLowerCase().includes(slashFilter.toLowerCase())
        );
        if (filtered[0]) {
          handleSlashSelect(block.id, filtered[0].type);
          return;
        }
      }
      const nextType: NotionBlockType =
        block.type === 'bullet' || block.type === 'numbered' || block.type === 'todo'
          ? block.type
          : 'paragraph';
      const created = createBlock(nextType);
      updateActivePage((page) => ({
        ...page,
        blocks: insertBlockAfter(page.blocks, block.id, created),
      }));
      window.requestAnimationFrame(() => {
        blockRefs.current[created.id]?.focus();
      });
    } else if (e.key === 'Escape' && slashTargetBlockId) {
      setSlashTargetBlockId(null);
      setSlashFilter('');
    }
  };

  const handleExecuteCustomButton = (buttonId: string) => {
    const btn = activePage.customButtons.find((b) => b.id === buttonId);
    if (!btn) return;
    if (btn.requireConfirmation && pendingConfirmButtonId !== buttonId) {
      setPendingConfirmButtonId(buttonId);
      return;
    }
    setPendingConfirmButtonId(null);

    if (btn.actionType === 'append_review_block') {
      updateActivePage((page) => ({
        ...page,
        blocks: [
          ...page.blocks,
          createBlock('todo', { text: 'Revisar flashcards atrasados de hoje', checked: false }),
          createBlock('todo', { text: 'Fazer resumo em voz alta (Recall Ativo)', checked: false }),
        ],
      }));
      showToast('Blocos de checklist inseridos.');
    } else if (btn.actionType === 'insert_cornell_blocks') {
      updateActivePage((page) => ({
        ...page,
        blocks: [
          ...page.blocks,
          createBlock('heading2', { text: 'Síntese Cornell Rápida' }),
          createBlock('columns', {
            text: 'Palavras-chave / Perguntas',
            col2Text: 'Anotações e respostas claras',
          }),
          createBlock('callout', { text: 'Sumário da página:', calloutTone: 'amber' }),
        ],
      }));
      showToast('Bloco Cornell adicionado à página.');
    } else if (btn.actionType === 'add_db_task') {
      const todayIso = new Date().toISOString().slice(0, 10);
      const newRow: NotionDbRow = {
        id: `row-${Date.now()}`,
        title: `Meta rápida: ${activePage.title}`,
        subject: notebook.subject,
        notebookId: notebook.id,
        status: 'A fazer',
        priority: 'Média',
        startDate: todayIso,
        dueDate: todayIso,
        estimatedMinutes: 30,
        completedTopics: 0,
        totalTopics: 3,
        tags: ['Botão Rápido'],
        notes: 'Criado via botão de automação da página.',
      };
      commitWorkspace((prev) => ({
        ...prev,
        dbRows: [newRow, ...prev.dbRows],
      }));
      showToast('Nova tarefa adicionada ao banco de dados.');
    }
  };

  const handleAddIntakeTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    const todayIso = new Date().toISOString().slice(0, 10);
    const row: NotionDbRow = {
      id: `row-${Date.now()}`,
      title: newTaskTitle.trim(),
      subject: notebook.subject,
      notebookId: notebook.id,
      status: 'A fazer',
      priority: newTaskPriority,
      startDate: todayIso,
      dueDate: newTaskDueDate || todayIso,
      estimatedMinutes: Math.max(10, Number(newTaskMinutes) || 30),
      completedTopics: 0,
      totalTopics: 4,
      tags: ['Formulário'],
      notes: newTaskNotes.trim(),
    };
    commitWorkspace((prev) => ({
      ...prev,
      dbRows: [row, ...prev.dbRows],
    }));
    setNewTaskTitle('');
    setNewTaskNotes('');
    setShowIntakeForm(false);
    showToast('Item adicionado ao banco de dados sincronizado.');
  };

  const handleUpdateDbRow = (rowId: string, patch: Partial<NotionDbRow>) => {
    commitWorkspace((prev) => ({
      ...prev,
      dbRows: prev.dbRows.map((r) => (r.id === rowId ? { ...r, ...patch } : r)),
    }));
  };

  const handleDeleteDbRow = (rowId: string) => {
    commitWorkspace((prev) => ({
      ...prev,
      dbRows: prev.dbRows.filter((r) => r.id !== rowId),
    }));
  };

  const handleExportMarkdown = () => {
    const md = exportPageToMarkdown(activePage);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activePage.title.toLowerCase().replace(/[^a-z0-9]+/gi, '-')}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const renderPageTreeNodes = (parentId: string | null, depth = 0): React.ReactNode => {
    const children = workspace.pages.filter((p) => p.parentId === parentId);
    if (children.length === 0) return null;

    return (
      <ul className="space-y-0.5">
        {children.map((page) => {
          const hasChildren = workspace.pages.some((p) => p.parentId === page.id);
          const isActive = page.id === activePage.id;
          return (
            <li key={page.id}>
              <div
                style={{ paddingLeft: `${depth * 14 + 6}px` }}
                className={`group relative flex items-center justify-between gap-1 py-1.5 pr-1.5 rounded-lg text-xs transition-colors ${
                  isActive
                    ? 'bg-amber-100/90 text-slate-950 font-semibold'
                    : 'text-slate-700 hover:bg-stone-100'
                }`}
              >
                <div className="flex items-center gap-1 min-w-0 flex-1">
                  <button
                    type="button"
                    aria-label={page.expanded ? `Recolher ${page.title}` : `Expandir ${page.title}`}
                    onClick={() =>
                      commitWorkspace(
                        (prev) => ({
                          ...prev,
                          pages: prev.pages.map((p) =>
                            p.id === page.id ? { ...p, expanded: !p.expanded } : p
                          ),
                        }),
                        false
                      )
                    }
                    className={`p-0.5 rounded hover:bg-stone-200/70 ${
                      hasChildren ? 'opacity-100' : 'opacity-30'
                    }`}
                  >
                    {page.expanded ? (
                      <ChevronDown className="w-3 h-3" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="w-3 h-3" aria-hidden="true" />
                    )}
                  </button>

                  {renamingPageId === page.id ? (
                    <input
                      type="text"
                      autoFocus
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onBlur={() => {
                        if (renameDraft.trim()) {
                          commitWorkspace((prev) => ({
                            ...prev,
                            pages: prev.pages.map((p) =>
                              p.id === page.id ? { ...p, title: renameDraft.trim() } : p
                            ),
                          }));
                        }
                        setRenamingPageId(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur();
                        if (e.key === 'Escape') setRenamingPageId(null);
                      }}
                      className="flex-1 min-w-0 px-1.5 py-0.5 text-xs bg-white border border-teal-500 rounded"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        commitWorkspace((prev) => ({ ...prev, activePageId: page.id }), false)
                      }
                      className="flex items-center gap-1.5 min-w-0 flex-1 text-left"
                    >
                      <span aria-hidden="true">{page.icon}</span>
                      <span className="truncate">{page.title}</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    title="Criar subpágina"
                    aria-label={`Criar subpágina em ${page.title}`}
                    onClick={() => handleCreatePage(page.id)}
                    className="p-1 text-slate-400 hover:text-slate-800 rounded opacity-70 group-hover:opacity-100"
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    title="Ações da página"
                    aria-label={`Ações de ${page.title}`}
                    onClick={() => setPageMenuId(pageMenuId === page.id ? null : page.id)}
                    className="p-1 text-slate-400 hover:text-slate-800 rounded opacity-70 group-hover:opacity-100"
                  >
                    <MoreHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

                {pageMenuId === page.id && (
                  <div className="absolute right-0 top-full mt-1 z-30 w-48 rounded-xl border border-stone-200 bg-white shadow-lg p-1.5 space-y-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingPageId(page.id);
                        setRenameDraft(page.title);
                        setPageMenuId(null);
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-stone-100 text-slate-800"
                    >
                      Renomear
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicatePage(page.id)}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-stone-100 text-slate-800 flex items-center gap-2"
                    >
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      Duplicar página
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        commitWorkspace((prev) => ({
                          ...prev,
                          pages: prev.pages.map((p) =>
                            p.id === page.id ? { ...p, isFavorite: !p.isFavorite } : p
                          ),
                        }));
                        setPageMenuId(null);
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-stone-100 text-slate-800 flex items-center gap-2"
                    >
                      <Star className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
                      {page.isFavorite ? 'Remover dos favoritos' : 'Favoritar página'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const url = `${window.location.origin}/#bloco/${page.shareToken}`;
                        void navigator.clipboard?.writeText(url);
                        showToast('Link da página copiado!');
                        setPageMenuId(null);
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-stone-100 text-slate-800 flex items-center gap-2"
                    >
                      <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Copiar link interno
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMovingPageId(page.id);
                        setPageMenuId(null);
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-stone-100 text-slate-800 flex items-center gap-2"
                    >
                      <FolderInput className="w-3.5 h-3.5" aria-hidden="true" />
                      Mover para...
                    </button>
                    {workspace.pages.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleDeletePage(page.id)}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-rose-50 text-rose-700 flex items-center gap-2"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Excluir página
                      </button>
                    )}
                  </div>
                )}
              </div>

              {page.expanded && renderPageTreeNodes(page.id, depth + 1)}
            </li>
          );
        })}
      </ul>
    );
  };

  const fontClass =
    activePage.fontStyle === 'serif'
      ? 'font-serif'
      : activePage.fontStyle === 'mono'
      ? 'font-mono'
      : 'font-sans';

  const textSizeClass = activePage.smallText ? 'text-xs' : 'text-sm';

  const favoritePages = workspace.pages.filter((p) => p.isFavorite);

  const filteredSlashItems = SLASH_COMMAND_ITEMS.filter(
    (item) =>
      !slashFilter ||
      item.command.toLowerCase().includes(slashFilter.toLowerCase()) ||
      item.label.toLowerCase().includes(slashFilter.toLowerCase())
  );

  return (
    <div className="space-y-5">
      {/* Top Notion Utility Strip */}
      <section className="card-3d rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3 bg-[#fffdf9]">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setIsTreeOpen((v) => !v)}
            title="Alternar árvore de páginas (Ctrl+\)"
            aria-label={isTreeOpen ? 'Ocultar árvore de páginas' : 'Mostrar árvore de páginas'}
            className="btn-3d-secondary p-2 rounded-xl shrink-0"
          >
            {isTreeOpen ? (
              <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
            ) : (
              <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          {/* Breadcrumbs */}
          <nav aria-label="Caminho da página" className="flex items-center gap-1 text-xs overflow-x-auto">
            {breadcrumbs.map((crumb, idx) => (
              <React.Fragment key={crumb.id}>
                {idx > 0 && <span className="text-slate-400">/</span>}
                <button
                  type="button"
                  onClick={() =>
                    commitWorkspace((prev) => ({ ...prev, activePageId: crumb.id }), false)
                  }
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg whitespace-nowrap ${
                    crumb.id === activePage.id
                      ? 'font-bold text-slate-900 bg-amber-100/70'
                      : 'text-slate-600 hover:bg-stone-100'
                  }`}
                >
                  <span aria-hidden="true">{crumb.icon}</span>
                  <span>{crumb.title}</span>
                </button>
              </React.Fragment>
            ))}
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setIsSearchOpen(true)}
            title="Pesquisa rápida (Ctrl+P)"
            className="btn-3d-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-xl"
          >
            <Search className="w-3.5 h-3.5" aria-hidden="true" />
            Buscar (Ctrl+P)
          </button>

          <button
            type="button"
            disabled={undoStack.length === 0}
            onClick={handleUndo}
            title="Desfazer (Ctrl+Z)"
            aria-label="Desfazer última alteração"
            className="btn-3d-secondary p-1.5 rounded-xl disabled:opacity-40"
          >
            <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={redoStack.length === 0}
            onClick={handleRedo}
            title="Refazer (Ctrl+Shift+Z)"
            aria-label="Refazer alteração"
            className="btn-3d-secondary p-1.5 rounded-xl disabled:opacity-40"
          >
            <Redo2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setIsCommentsOpen((v) => !v)}
            title="Comentários (Ctrl+Shift+M)"
            className="btn-3d-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-xl"
          >
            <MessageSquare className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
            <span>{activePage.comments.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsShareOpen((v) => !v)}
            className="btn-3d-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-xl"
          >
            <Share2 className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
            Compartilhar
          </button>

          <button
            type="button"
            onClick={() => setIsShortcutsOpen((v) => !v)}
            title="Atalhos (Ctrl+/)"
            aria-label="Ver atalhos de teclado"
            className="btn-3d-secondary p-1.5 rounded-xl"
          >
            <Keyboard className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setIsAppearanceOpen((v) => !v)}
            aria-label="Configurações de aparência e exportação da página"
            className="btn-3d-secondary p-1.5 rounded-xl"
          >
            <MoreVertical className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </section>

      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs font-semibold"
        >
          {toastMsg}
        </div>
      )}

      {/* Popovers: Appearance / Share / Shortcuts */}
      {isAppearanceOpen && (
        <div className="card-3d rounded-2xl p-4 bg-white flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-slate-700">Fonte:</span>
              {(['sans', 'serif', 'mono'] as NotionFontStyle[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => updateActivePage((p) => ({ ...p, fontStyle: f }))}
                  className={`px-2.5 py-1 rounded-lg border font-semibold ${
                    activePage.fontStyle === f
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-stone-300'
                  }`}
                >
                  {f === 'sans' ? 'Padrão' : f === 'serif' ? 'Serifada' : 'Mono'}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => updateActivePage((p) => ({ ...p, smallText: !p.smallText }))}
              className={`px-2.5 py-1 rounded-lg border font-semibold ${
                activePage.smallText
                  ? 'bg-teal-600 text-white border-teal-700'
                  : 'bg-white text-slate-700 border-stone-300'
              }`}
            >
              Texto pequeno: {activePage.smallText ? 'Sim' : 'Não'}
            </button>

            <button
              type="button"
              onClick={() => updateActivePage((p) => ({ ...p, fullWidth: !p.fullWidth }))}
              className={`px-2.5 py-1 rounded-lg border font-semibold ${
                activePage.fullWidth
                  ? 'bg-teal-600 text-white border-teal-700'
                  : 'bg-white text-slate-700 border-stone-300'
              }`}
            >
              Largura ampla: {activePage.fullWidth ? 'Sim' : 'Não'}
            </button>

            <div className="flex items-center gap-1">
              <span className="font-bold text-slate-700 mr-1">Capa:</span>
              {(['amber', 'teal', 'rose', 'sky', 'slate'] as NotionPage['coverTone'][]).map((tone) => (
                <button
                  key={tone}
                  type="button"
                  aria-label={`Cor de capa ${tone}`}
                  onClick={() => updateActivePage((p) => ({ ...p, coverTone: tone }))}
                  className={`w-5 h-5 rounded-full border-2 bg-gradient-to-br ${COVER_TONES[tone]} ${
                    activePage.coverTone === tone ? 'border-slate-900 scale-110' : 'border-stone-300'
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportMarkdown}
              className="btn-3d-emerald inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Exportar .md
            </button>
            <button
              type="button"
              onClick={() => setIsAppearanceOpen(false)}
              className="p-1.5 text-slate-500 hover:text-slate-900"
              aria-label="Fechar configurações"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {isShareOpen && (
        <div className="card-3d rounded-2xl p-4 bg-white flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="space-y-1">
            <p className="font-bold text-slate-900">Nível de permissão da página</p>
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(PERMISSION_LABELS) as NotionPermissionLevel[]).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => updateActivePage((p) => ({ ...p, permissionLevel: lvl }))}
                  className={`px-2.5 py-1 rounded-lg border font-semibold ${
                    activePage.permissionLevel === lvl
                      ? 'bg-blue-600 text-white border-blue-700'
                      : 'bg-white text-slate-700 border-stone-300'
                  }`}
                >
                  {PERMISSION_LABELS[lvl]}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              const link = `${window.location.origin}/#bloco/${activePage.shareToken}`;
              void navigator.clipboard?.writeText(link);
              showToast('Link de compartilhamento copiado!');
            }}
            className="btn-3d-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold"
          >
            <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
            Copiar link
          </button>
        </div>
      )}

      {isShortcutsOpen && (
        <div className="card-3d rounded-2xl p-4 bg-amber-50/70 border-amber-300 text-xs grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div><strong>/</strong> — Inserir ou converter bloco</div>
          <div><strong>Enter / Shift+Enter</strong> — Novo bloco / Quebra interna</div>
          <div><strong>Ctrl+B / I / U</strong> — Negrito, Itálico, Sublinhado</div>
          <div><strong>Ctrl+Z / Shift+Z</strong> — Desfazer / Refazer</div>
          <div><strong>Ctrl+P</strong> — Pesquisa rápida de páginas</div>
          <div><strong>Ctrl+\</strong> — Mostrar / ocultar árvore lateral</div>
          <div><strong>Ctrl+Shift+M</strong> — Comentários da página</div>
          <div><strong>⋮⋮</strong> — Arrastar ou transformar bloco</div>
        </div>
      )}

      {/* Main Split Workspace: Page Tree + Block Canvas & Database */}
      <div className="flex flex-col lg:flex-row gap-5 items-start">
        {isTreeOpen && (
          <aside className="w-full lg:w-64 shrink-0 card-3d rounded-2xl p-3.5 space-y-4 bg-[#fffdf9]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900">Páginas do Bloco</span>
              <button
                type="button"
                onClick={() => handleCreatePage(null)}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-lg bg-orange-50 text-orange-800 border border-orange-200 hover:bg-orange-100"
              >
                <Plus className="w-3 h-3" aria-hidden="true" />
                Nova Página
              </button>
            </div>

            {favoritePages.length > 0 && (
              <div className="space-y-1">
                <p className="text-[11px] font-bold text-amber-700 px-1.5">Favoritas</p>
                <ul className="space-y-0.5">
                  {favoritePages.map((fav) => (
                    <li key={fav.id}>
                      <button
                        type="button"
                        onClick={() =>
                          commitWorkspace((prev) => ({ ...prev, activePageId: fav.id }), false)
                        }
                        className={`w-full flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs text-left ${
                          fav.id === activePage.id
                            ? 'bg-amber-100 font-semibold text-slate-950'
                            : 'text-slate-700 hover:bg-stone-100'
                        }`}
                      >
                        <span>{fav.icon}</span>
                        <span className="truncate">{fav.title}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="space-y-1">
              <p className="text-[11px] font-bold text-slate-500 px-1.5">Hierarquia</p>
              {renderPageTreeNodes(null, 0)}
            </div>

            {movingPageId && (
              <div className="p-2.5 rounded-xl bg-sky-50 border border-sky-200 space-y-2 text-xs">
                <p className="font-bold text-sky-900">Mover página para:</p>
                <button
                  type="button"
                  onClick={() => {
                    commitWorkspace((prev) => ({
                      ...prev,
                      pages: movePageParent(prev.pages, movingPageId, null),
                    }));
                    setMovingPageId(null);
                  }}
                  className="w-full text-left px-2 py-1 rounded bg-white border border-sky-200 hover:bg-sky-100"
                >
                  Raiz principal
                </button>
                {workspace.pages
                  .filter((p) => p.id !== movingPageId)
                  .map((dest) => (
                    <button
                      key={dest.id}
                      type="button"
                      onClick={() => {
                        commitWorkspace((prev) => ({
                          ...prev,
                          pages: movePageParent(prev.pages, movingPageId, dest.id),
                        }));
                        setMovingPageId(null);
                      }}
                      className="w-full text-left px-2 py-1 rounded bg-white border border-sky-200 hover:bg-sky-100 truncate"
                    >
                      {dest.icon} {dest.title}
                    </button>
                  ))}
                <button
                  type="button"
                  onClick={() => setMovingPageId(null)}
                  className="text-[11px] text-slate-600 underline"
                >
                  Cancelar
                </button>
              </div>
            )}
          </aside>
        )}

        {/* Active Page Canvas + Linked Database */}
        <div className="flex-1 min-w-0 space-y-6 w-full">
          <section className="card-3d rounded-2xl overflow-hidden bg-white">
            {/* Page Cover Banner */}
            <div
              className={`h-20 bg-gradient-to-r ${COVER_TONES[activePage.coverTone]} px-6 flex items-end justify-between pb-2.5 border-b border-stone-200/80`}
            >
              <div className="flex items-center gap-1.5 flex-wrap">
                {ICON_OPTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    disabled={!canEditPage}
                    onClick={() => updateActivePage((p) => ({ ...p, icon: emoji }))}
                    aria-label={`Escolher ícone ${emoji}`}
                    className={`w-7 h-7 rounded-lg text-base flex items-center justify-center transition-transform ${
                      activePage.icon === emoji
                        ? 'bg-white shadow-xs scale-110 ring-1 ring-amber-400'
                        : 'hover:bg-white/60 opacity-75'
                    }`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
              <span className="text-[11px] font-semibold text-slate-700 bg-white/80 px-2.5 py-0.5 rounded-full border border-stone-200">
                {PERMISSION_LABELS[activePage.permissionLevel].split('(')[0].trim()}
              </span>
            </div>

            {/* Page Title + Custom Quick-Action Buttons */}
            <div
              className={`p-5 sm:p-8 mx-auto space-y-5 ${
                activePage.fullWidth ? 'max-w-none' : 'max-w-4xl'
              } ${fontClass}`}
            >
              <textarea
                rows={Math.max(1, Math.min(3, Math.ceil(activePage.title.length / 42)))}
                readOnly={!canEditPage}
                value={activePage.title}
                onChange={(e) => {
                  const val = e.target.value.replace(/\r?\n/g, ' ');
                  updateActivePage((p) => ({ ...p, title: val }), false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                  }
                }}
                aria-label="Título da página do bloco de notas"
                className="w-full resize-none overflow-hidden leading-tight font-display text-2xl sm:text-3xl font-bold text-slate-900 focus:outline-none bg-transparent border-b border-transparent focus:border-amber-300 pb-1"
              />

              {/* Custom Automation Buttons */}
              {activePage.customButtons.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {activePage.customButtons.map((btn) => (
                    <button
                      key={btn.id}
                      type="button"
                      disabled={!canEditPage}
                      onClick={() => handleExecuteCustomButton(btn.id)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-xl border transition-all disabled:opacity-50 ${
                        pendingConfirmButtonId === btn.id
                          ? 'bg-orange-600 text-white border-orange-700'
                          : 'bg-amber-50 text-amber-950 border-amber-300 hover:bg-amber-100'
                      }`}
                    >
                      {pendingConfirmButtonId === btn.id
                        ? `Confirmar: ${btn.label}?`
                        : btn.label}
                    </button>
                  ))}
                  {pendingConfirmButtonId && (
                    <button
                      type="button"
                      onClick={() => setPendingConfirmButtonId(null)}
                      className="text-xs text-slate-600 underline"
                    >
                      Cancelar
                    </button>
                  )}
                </div>
              )}

              {/* Modular Block List */}
              <div className={`space-y-2.5 ${textSizeClass}`}>
                {activePage.blocks.map((block, bIdx) => (
                  <div
                    key={block.id}
                    draggable={canEditPage}
                    onDragStart={() => setDraggedBlockId(block.id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (!draggedBlockId || draggedBlockId === block.id || !canEditPage) return;
                      updateActivePage((page) => ({
                        ...page,
                        blocks: reorderBlock(page.blocks, draggedBlockId, block.id),
                      }));
                      setDraggedBlockId(null);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setBlockMenuId(blockMenuId === block.id ? null : block.id);
                    }}
                    className="group relative flex items-start gap-1.5 rounded-xl px-1.5 py-1 hover:bg-stone-50/90 transition-colors"
                  >
                    {/* 6-Dot Drag / Action Handle */}
                    <div className="relative flex items-center pt-1.5 shrink-0">
                      <button
                        type="button"
                        aria-label={`Menu do bloco ${bIdx + 1}`}
                        onClick={() => setBlockMenuId(blockMenuId === block.id ? null : block.id)}
                        className="p-0.5 text-slate-400 hover:text-slate-800 rounded cursor-grab active:cursor-grabbing"
                      >
                        <GripVertical className="w-4 h-4" aria-hidden="true" />
                      </button>

                      {blockMenuId === block.id && (
                        <div className="absolute left-0 top-full mt-1 z-30 w-52 rounded-xl border border-stone-200 bg-white shadow-lg p-1.5 space-y-0.5 text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              setSlashTargetBlockId(block.id);
                              setBlockMenuId(null);
                            }}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-stone-100 font-semibold"
                          >
                            Transformar tipo (/)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const copy: NotionBlock = {
                                ...block,
                                id: `blk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                              };
                              updateActivePage((page) => ({
                                ...page,
                                blocks: insertBlockAfter(page.blocks, block.id, copy),
                              }));
                              setBlockMenuId(null);
                            }}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-stone-100"
                          >
                            Duplicar bloco
                          </button>
                          {bIdx > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                updateActivePage((page) => ({
                                  ...page,
                                  blocks: reorderBlock(
                                    page.blocks,
                                    block.id,
                                    page.blocks[bIdx - 1].id
                                  ),
                                }));
                                setBlockMenuId(null);
                              }}
                              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-stone-100"
                            >
                              Mover para cima
                            </button>
                          )}
                          {bIdx < activePage.blocks.length - 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                updateActivePage((page) => ({
                                  ...page,
                                  blocks: reorderBlock(
                                    page.blocks,
                                    block.id,
                                    page.blocks[bIdx + 1].id
                                  ),
                                }));
                                setBlockMenuId(null);
                              }}
                              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-stone-100"
                            >
                              Mover para baixo
                            </button>
                          )}
                          {activePage.blocks.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                updateActivePage((page) => ({
                                  ...page,
                                  blocks: page.blocks.filter((b) => b.id !== block.id),
                                }));
                                setBlockMenuId(null);
                              }}
                              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-rose-50 text-rose-700"
                            >
                              Excluir bloco
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Block Content Renderer */}
                    <div className="flex-1 min-w-0">
                      {block.type === 'divider' ? (
                        <hr className="my-3 border-stone-300" />
                      ) : block.type === 'pageLink' ? (
                        <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-stone-200 bg-stone-50">
                          <button
                            type="button"
                            onClick={() => {
                              if (block.linkedPageId) {
                                commitWorkspace(
                                  (prev) => ({
                                    ...prev,
                                    activePageId: block.linkedPageId!,
                                  }),
                                  false
                                );
                              }
                            }}
                            className="flex items-center gap-2 text-xs font-bold text-teal-800 hover:underline"
                          >
                            <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>{block.text || 'Ir para subpágina'}</span>
                          </button>
                          {canEditPage && (
                            <select
                              aria-label="Selecionar página vinculada"
                              value={block.linkedPageId ?? ''}
                              onChange={(e) => {
                                const target = workspace.pages.find(
                                  (p) => p.id === e.target.value
                                );
                                handleBlockChange(block.id, {
                                  linkedPageId: e.target.value,
                                  text: target?.title ?? block.text,
                                });
                              }}
                              className="text-xs border border-stone-300 rounded-lg px-2 py-1 bg-white"
                            >
                              {workspace.pages.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.icon} {p.title}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      ) : block.type === 'columns' ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-2.5 rounded-xl border border-stone-200 bg-stone-50/70">
                          <textarea
                            rows={2}
                            readOnly={!canEditPage}
                            value={block.text}
                            onChange={(e) =>
                              handleBlockChange(block.id, { text: e.target.value })
                            }
                            placeholder="Coluna 1..."
                            className="w-full p-2 rounded-lg bg-white border border-stone-200 text-slate-800 focus:outline-none focus:ring-1 focus:ring-teal-500 resize-y"
                          />
                          <textarea
                            rows={2}
                            readOnly={!canEditPage}
                            value={block.col2Text ?? ''}
                            onChange={(e) =>
                              handleBlockChange(block.id, { col2Text: e.target.value })
                            }
                            placeholder="Coluna 2..."
                            className="w-full p-2 rounded-lg bg-white border border-stone-200 text-slate-800 focus:outline-none focus:ring-1 focus:ring-teal-500 resize-y"
                          />
                        </div>
                      ) : block.type === 'image' ? (
                        <div className="p-3 rounded-xl border border-stone-200 bg-stone-50 space-y-2">
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="url"
                              readOnly={!canEditPage}
                              value={block.imageUrl ?? ''}
                              onChange={(e) =>
                                handleBlockChange(block.id, { imageUrl: e.target.value })
                              }
                              placeholder="Cole a URL da imagem ou esquema..."
                              className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg"
                            />
                            <input
                              type="text"
                              readOnly={!canEditPage}
                              value={block.text}
                              onChange={(e) =>
                                handleBlockChange(block.id, { text: e.target.value })
                              }
                              placeholder="Legenda da imagem..."
                              className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg"
                            />
                          </div>
                          {block.imageUrl && (
                            <img
                              src={block.imageUrl}
                              alt={block.text || 'Imagem do bloco'}
                              className="max-h-56 rounded-lg border border-stone-200 object-contain"
                            />
                          )}
                        </div>
                      ) : block.type === 'toggle' ? (
                        <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-2.5 space-y-2">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              aria-label={block.isOpen ? 'Recolher toggle' : 'Abrir toggle'}
                              onClick={() =>
                                handleBlockChange(block.id, { isOpen: !block.isOpen })
                              }
                              className="p-1 rounded hover:bg-stone-200 text-slate-700"
                            >
                              {block.isOpen ? (
                                <ChevronDown className="w-4 h-4" aria-hidden="true" />
                              ) : (
                                <ChevronRight className="w-4 h-4" aria-hidden="true" />
                              )}
                            </button>
                            <input
                              ref={(el) => {
                                blockRefs.current[block.id] = el;
                              }}
                              type="text"
                              readOnly={!canEditPage}
                              value={block.text}
                              onKeyDown={(e) => handleBlockKeyDown(e, block)}
                              onChange={(e) =>
                                handleBlockChange(block.id, { text: e.target.value })
                              }
                              placeholder="Título do bloco recolhível..."
                              className="flex-1 font-semibold text-slate-900 bg-transparent focus:outline-none"
                            />
                          </div>
                          {block.isOpen && (
                            <textarea
                              rows={2}
                              readOnly={!canEditPage}
                              value={block.details ?? ''}
                              onChange={(e) =>
                                handleBlockChange(block.id, { details: e.target.value })
                              }
                              placeholder="Conteúdo oculto para revisão ativa..."
                              className="w-full ml-6 max-w-[calc(100%-1.5rem)] p-2 rounded-lg bg-white border border-stone-200 text-slate-700 focus:outline-none resize-y"
                            />
                          )}
                        </div>
                      ) : (
                        <div
                          className={`flex items-start gap-2 ${
                            block.type === 'callout'
                              ? `p-3 rounded-xl border ${
                                  CALLOUT_TONES[block.calloutTone ?? 'amber']
                                }`
                              : block.type === 'quote'
                              ? 'border-l-4 border-orange-400 pl-3 italic text-slate-700'
                              : ''
                          }`}
                        >
                          {block.type === 'todo' && (
                            <button
                              type="button"
                              disabled={!canEditPage}
                              aria-label={`Marcar tarefa ${block.text || 'vazia'}`}
                              onClick={() =>
                                handleBlockChange(block.id, { checked: !block.checked })
                              }
                              className={`mt-1 w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                                block.checked
                                  ? 'bg-emerald-600 border-emerald-600 text-white'
                                  : 'bg-white border-stone-400'
                              }`}
                            >
                              {block.checked && <Check className="w-3 h-3" aria-hidden="true" />}
                            </button>
                          )}
                          {block.type === 'bullet' && (
                            <span className="mt-0.5 font-bold text-orange-600" aria-hidden="true">
                              •
                            </span>
                          )}
                          {block.type === 'numbered' && (
                            <span className="mt-0.5 font-mono text-xs font-bold text-teal-700 tabular-nums">
                              {bIdx + 1}.
                            </span>
                          )}

                          <textarea
                            ref={(el) => {
                              blockRefs.current[block.id] = el;
                            }}
                            rows={block.type === 'heading1' || block.type === 'heading2' ? 1 : 2}
                            readOnly={!canEditPage}
                            value={block.text}
                            onKeyDown={(e) => handleBlockKeyDown(e, block)}
                            onChange={(e) => {
                              const val = e.target.value;
                              handleBlockChange(block.id, { text: val });
                              if (val.startsWith('/')) {
                                setSlashTargetBlockId(block.id);
                                setSlashFilter(val);
                              } else if (slashTargetBlockId === block.id) {
                                setSlashTargetBlockId(null);
                                setSlashFilter('');
                              }
                            }}
                            placeholder='Digite "/" para comandos de bloco, ou Enter para próximo bloco...'
                            className={`w-full bg-transparent focus:outline-none resize-none ${
                              block.type === 'heading1'
                                ? 'font-display text-xl font-bold text-slate-900'
                                : block.type === 'heading2'
                                ? 'font-display text-lg font-bold text-teal-900'
                                : block.type === 'todo' && block.checked
                                ? 'line-through text-slate-400'
                                : 'text-slate-800'
                            }`}
                          />
                        </div>
                      )}

                      {/* Slash Command Popup */}
                      {slashTargetBlockId === block.id && (
                        <div className="mt-1.5 w-full max-w-sm rounded-xl border border-stone-300 bg-white shadow-xl p-2 space-y-1 z-30">
                          <p className="text-[11px] font-bold text-slate-500 px-2 pb-1">
                            Inserir / Converter Bloco (Slash /)
                          </p>
                          <div className="max-h-60 overflow-y-auto space-y-0.5">
                            {filteredSlashItems.map((item) => (
                              <button
                                key={item.command}
                                type="button"
                                onClick={() => handleSlashSelect(block.id, item.type)}
                                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-amber-50 flex items-center justify-between gap-2 text-xs"
                              >
                                <div>
                                  <span className="font-bold text-slate-900">{item.label}</span>
                                  <span className="block text-[11px] text-slate-500">
                                    {item.description}
                                  </span>
                                </div>
                                <span className="font-mono text-[11px] text-orange-700 font-semibold">
                                  {item.command}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {canEditPage && (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-200/80">
                  <button
                    type="button"
                    onClick={() => {
                      const blk = createBlock('paragraph');
                      updateActivePage((p) => ({ ...p, blocks: [...p.blocks, blk] }));
                      window.requestAnimationFrame(() => blockRefs.current[blk.id]?.focus());
                    }}
                    className="btn-3d-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Novo Bloco
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const blk = createBlock('toggle', {
                        text: 'Novo tópico recolhível',
                        details: '',
                      });
                      updateActivePage((p) => ({ ...p, blocks: [...p.blocks, blk] }));
                    }}
                    className="btn-3d-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl"
                  >
                    + Toggle
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const blk = createBlock('columns', {
                        text: 'Coluna esquerda',
                        col2Text: 'Coluna direita',
                      });
                      updateActivePage((p) => ({ ...p, blocks: [...p.blocks, blk] }));
                    }}
                    className="btn-3d-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl"
                  >
                    <Columns className="w-3.5 h-3.5" aria-hidden="true" />
                    2 Colunas
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* Linked Relational Database with 6 Synchronized Views + Formula + Rollup + Intake Form */}
          <section className="card-3d rounded-2xl p-5 bg-[#fffdf9] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Banco de Estudos Relacional (6 Visualizações Sincronizadas)
                </h2>
                <p className="text-xs text-slate-600">
                  Mesmos registros sincronizados entre Tabela, Kanban, Calendário, Galeria, Lista e Linha do Tempo.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowIntakeForm((v) => !v)}
                className="btn-3d-coral inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                {showIntakeForm ? 'Fechar Formulário' : 'Formulário de Entrada'}
              </button>
            </div>

            {/* Subject Rollups Strip */}
            <div className="flex flex-wrap gap-2">
              {rollups.map((r) => (
                <div
                  key={r.subject}
                  className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs flex items-center gap-2"
                >
                  <span className="font-bold text-emerald-950">Rollup {r.subject}:</span>
                  <span className="font-mono text-emerald-800 tabular-nums">
                    {r.completedRows}/{r.totalRows} ({r.completionPercent}%) · {r.totalMinutes} min
                  </span>
                </div>
              ))}
            </div>

            {/* Intake Form */}
            {showIntakeForm && (
              <form
                onSubmit={handleAddIntakeTask}
                className="p-4 rounded-2xl bg-amber-50/70 border border-amber-300 grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs"
              >
                <input
                  type="text"
                  required
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  placeholder="Nome da tarefa, revisão ou entrega..."
                  aria-label="Título da tarefa no formulário do banco"
                  className="sm:col-span-5 well-3d px-3 py-2 rounded-xl text-slate-900"
                />
                <select
                  aria-label="Prioridade da tarefa"
                  value={newTaskPriority}
                  onChange={(e) => setNewTaskPriority(e.target.value as NotionTaskPriority)}
                  className="sm:col-span-2 well-3d px-2.5 py-2 rounded-xl text-slate-900"
                >
                  <option value="Alta">Alta</option>
                  <option value="Média">Média</option>
                  <option value="Baixa">Baixa</option>
                </select>
                <input
                  type="date"
                  aria-label="Data limite"
                  value={newTaskDueDate}
                  onChange={(e) => setNewTaskDueDate(e.target.value)}
                  className="sm:col-span-3 well-3d px-2.5 py-2 rounded-xl text-slate-900"
                />
                <input
                  type="number"
                  min={10}
                  max={240}
                  aria-label="Minutos estimados"
                  value={newTaskMinutes}
                  onChange={(e) => setNewTaskMinutes(Number(e.target.value))}
                  className="sm:col-span-2 well-3d px-2.5 py-2 rounded-xl text-slate-900"
                />
                <input
                  type="text"
                  value={newTaskNotes}
                  onChange={(e) => setNewTaskNotes(e.target.value)}
                  placeholder="Observações / vínculo com tópico..."
                  className="sm:col-span-9 well-3d px-3 py-2 rounded-xl text-slate-900"
                />
                <button
                  type="submit"
                  className="sm:col-span-3 btn-3d-primary px-3 py-2 rounded-xl font-semibold"
                >
                  Salvar no Banco
                </button>
              </form>
            )}

            {/* View Tabs + Filter/Sort Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-stone-200">
              <div className="segmented-3d inline-flex flex-wrap items-center p-1 rounded-xl gap-1">
                {(
                  [
                    { id: 'table', label: 'Tabela', icon: Table2 },
                    { id: 'board', label: 'Quadro Kanban', icon: Kanban },
                    { id: 'calendar', label: 'Calendário', icon: CalendarIcon },
                    { id: 'gallery', label: 'Galeria', icon: LayoutGrid },
                    { id: 'list', label: 'Lista', icon: ListIcon },
                    { id: 'timeline', label: 'Linha do Tempo', icon: GanttChart },
                  ] as Array<{
                    id: NotionDbViewType;
                    label: string;
                    icon: React.ComponentType<{ className?: string }>;
                  }>
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = workspace.activeDbView === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() =>
                        commitWorkspace((prev) => ({ ...prev, activeDbView: tab.id }), false)
                      }
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                        active
                          ? 'bg-white text-slate-950 shadow-xs'
                          : 'text-slate-700 hover:text-slate-950'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <input
                  type="search"
                  value={workspace.dbSearch}
                  onChange={(e) =>
                    commitWorkspace((prev) => ({ ...prev, dbSearch: e.target.value }), false)
                  }
                  placeholder="Filtrar banco..."
                  aria-label="Filtrar registros do banco"
                  className="well-3d px-2.5 py-1.5 rounded-lg w-36 text-slate-900"
                />
                <select
                  aria-label="Filtrar por status"
                  value={workspace.dbStatusFilter}
                  onChange={(e) =>
                    commitWorkspace(
                      (prev) => ({
                        ...prev,
                        dbStatusFilter: e.target.value as NotionTaskStatus | 'all',
                      }),
                      false
                    )
                  }
                  className="well-3d px-2 py-1.5 rounded-lg text-slate-900"
                >
                  <option value="all">Todos Status</option>
                  {NOTION_DB_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Ordenar registros"
                  value={workspace.dbSortBy}
                  onChange={(e) =>
                    commitWorkspace(
                      (prev) => ({
                        ...prev,
                        dbSortBy: e.target.value as 'dueDate' | 'priority' | 'title',
                      }),
                      false
                    )
                  }
                  className="well-3d px-2 py-1.5 rounded-lg text-slate-900"
                >
                  <option value="dueDate">Ordenar: Data</option>
                  <option value="priority">Ordenar: Prioridade</option>
                  <option value="title">Ordenar: Título</option>
                </select>
              </div>
            </div>

            {/* 1. TABLE VIEW */}
            {workspace.activeDbView === 'table' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-stone-200 text-slate-600">
                      <th className="py-2 pr-3 font-bold">Tarefa / Estudo</th>
                      <th className="py-2 px-2 font-bold">Status</th>
                      <th className="py-2 px-2 font-bold">Prioridade</th>
                      <th className="py-2 px-2 font-bold">Prazo</th>
                      <th className="py-2 px-2 font-bold">Fórmula (Urgência)</th>
                      <th className="py-2 pl-2 font-bold">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {filteredRows.map((row) => {
                      const formula = computeRowFormulaUrgency(row);
                      return (
                        <tr key={row.id} className="hover:bg-amber-50/40">
                          <td className="py-2.5 pr-3 font-semibold text-slate-900">
                            {row.title}
                            <span className="block text-[11px] font-normal text-slate-500">
                              {row.subject} · {row.estimatedMinutes} min
                            </span>
                          </td>
                          <td className="py-2 px-2">
                            <select
                              aria-label={`Status de ${row.title}`}
                              value={row.status}
                              onChange={(e) =>
                                handleUpdateDbRow(row.id, {
                                  status: e.target.value as NotionTaskStatus,
                                })
                              }
                              className="px-2 py-1 rounded-lg border border-stone-300 bg-white text-slate-800"
                            >
                              {NOTION_DB_STATUSES.map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2 px-2">
                            <select
                              aria-label={`Prioridade de ${row.title}`}
                              value={row.priority}
                              onChange={(e) =>
                                handleUpdateDbRow(row.id, {
                                  priority: e.target.value as NotionTaskPriority,
                                })
                              }
                              className="px-2 py-1 rounded-lg border border-stone-300 bg-white text-slate-800"
                            >
                              <option value="Alta">Alta</option>
                              <option value="Média">Média</option>
                              <option value="Baixa">Baixa</option>
                            </select>
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="date"
                              aria-label={`Data de ${row.title}`}
                              value={row.dueDate}
                              onChange={(e) =>
                                handleUpdateDbRow(row.id, { dueDate: e.target.value })
                              }
                              className="px-2 py-1 rounded-lg border border-stone-300 bg-white"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-full font-semibold ${
                                formula.tone === 'emerald'
                                  ? 'bg-emerald-100 text-emerald-900'
                                  : formula.tone === 'rose'
                                  ? 'bg-rose-100 text-rose-900'
                                  : formula.tone === 'amber'
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-sky-100 text-sky-900'
                              }`}
                            >
                              {formula.label}
                            </span>
                          </td>
                          <td className="py-2 pl-2">
                            <button
                              type="button"
                              onClick={() => handleDeleteDbRow(row.id)}
                              aria-label={`Excluir ${row.title}`}
                              className="p-1 text-slate-400 hover:text-rose-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* 2. KANBAN BOARD VIEW (Drag & Drop between status columns) */}
            {workspace.activeDbView === 'board' && (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
                {NOTION_DB_STATUSES.map((statusCol) => {
                  const colRows = filteredRows.filter((r) => r.status === statusCol);
                  return (
                    <div
                      key={statusCol}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (!draggedRowId) return;
                        handleUpdateDbRow(draggedRowId, { status: statusCol });
                        setDraggedRowId(null);
                      }}
                      className="rounded-xl border border-stone-200 bg-stone-50/80 p-3 space-y-2.5 min-h-[180px]"
                    >
                      <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                        <span>{statusCol}</span>
                        <span className="font-mono text-[11px] text-slate-500">{colRows.length}</span>
                      </div>
                      <div className="space-y-2">
                        {colRows.map((row) => (
                          <div
                            key={row.id}
                            draggable
                            onDragStart={() => setDraggedRowId(row.id)}
                            className="p-3 rounded-xl bg-white border border-stone-200 shadow-xs space-y-2 text-xs cursor-grab"
                          >
                            <p className="font-bold text-slate-900">{row.title}</p>
                            <div className="flex items-center justify-between text-[11px] text-slate-600">
                              <span>{row.priority}</span>
                              <span className="font-mono">{row.dueDate}</span>
                            </div>
                            <select
                              aria-label={`Mover status de ${row.title}`}
                              value={row.status}
                              onChange={(e) =>
                                handleUpdateDbRow(row.id, {
                                  status: e.target.value as NotionTaskStatus,
                                })
                              }
                              className="w-full text-[11px] px-2 py-1 rounded-lg border border-stone-200 bg-stone-50"
                            >
                              {NOTION_DB_STATUSES.map((s) => (
                                <option key={s} value={s}>
                                  Mover: {s}
                                </option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 3. CALENDAR VIEW (Drag between days updates dueDate) */}
            {workspace.activeDbView === 'calendar' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
                {calendarDays.map((day) => {
                  const dayRows = filteredRows.filter((r) => r.dueDate === day.iso);
                  return (
                    <div
                      key={day.iso}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (!draggedRowId) return;
                        handleUpdateDbRow(draggedRowId, { dueDate: day.iso });
                        setDraggedRowId(null);
                      }}
                      className="rounded-xl border border-stone-200 bg-stone-50/70 p-2.5 space-y-2 min-h-[150px]"
                    >
                      <p className="text-[11px] font-bold text-slate-700 capitalize border-b border-stone-200 pb-1">
                        {day.label}
                      </p>
                      <div className="space-y-1.5">
                        {dayRows.map((row) => (
                          <div
                            key={row.id}
                            draggable
                            onDragStart={() => setDraggedRowId(row.id)}
                            className="p-2 rounded-lg bg-white border border-amber-300 text-[11px] space-y-1 cursor-grab"
                          >
                            <p className="font-bold text-slate-900 line-clamp-2">{row.title}</p>
                            <span className="inline-block text-[10px] font-semibold text-teal-800">
                              {row.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 4. GALLERY VIEW */}
            {workspace.activeDbView === 'gallery' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {filteredRows.map((row) => {
                  const formula = computeRowFormulaUrgency(row);
                  return (
                    <div
                      key={row.id}
                      className="rounded-xl border border-stone-200 bg-white overflow-hidden flex flex-col justify-between"
                    >
                      <div className="h-2 bg-gradient-to-r from-orange-400 via-amber-400 to-teal-500" />
                      <div className="p-3.5 space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-teal-800">{row.subject}</span>
                          <span className="font-mono text-[11px] text-slate-500">{row.dueDate}</span>
                        </div>
                        <p className="font-bold text-sm text-slate-900">{row.title}</p>
                        <p className="text-slate-600">{row.notes || 'Sem observações adicionais.'}</p>
                        <div className="pt-1 flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-slate-700">{row.status}</span>
                          <span className="font-mono text-amber-800">{formula.label}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 5. LIST VIEW */}
            {workspace.activeDbView === 'list' && (
              <ul className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white">
                {filteredRows.map((row) => (
                  <li
                    key={row.id}
                    className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        aria-label={`Alternar conclusão de ${row.title}`}
                        onClick={() =>
                          handleUpdateDbRow(row.id, {
                            status: row.status === 'Concluído' ? 'A fazer' : 'Concluído',
                          })
                        }
                        className={`w-4 h-4 rounded border flex items-center justify-center ${
                          row.status === 'Concluído'
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'bg-white border-stone-400'
                        }`}
                      >
                        {row.status === 'Concluído' && (
                          <Check className="w-3 h-3" aria-hidden="true" />
                        )}
                      </button>
                      <span
                        className={`font-semibold ${
                          row.status === 'Concluído'
                            ? 'line-through text-slate-500'
                            : 'text-slate-900'
                        }`}
                      >
                        {row.title}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] text-slate-600">
                      <span>{row.priority}</span>
                      <span className="font-mono">{row.dueDate}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {/* 6. TIMELINE VIEW */}
            {workspace.activeDbView === 'timeline' && (
              <div className="space-y-2.5">
                {filteredRows.map((row) => {
                  const formula = computeRowFormulaUrgency(row);
                  const barWidth = Math.max(20, Math.min(100, formula.progressPercent || 45));
                  return (
                    <div
                      key={row.id}
                      className="p-3 rounded-xl border border-stone-200 bg-white space-y-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">{row.title}</span>
                        <span className="font-mono text-[11px] text-slate-600">
                          {row.startDate} → {row.dueDate}
                        </span>
                      </div>
                      <div className="h-5 w-full bg-stone-100 rounded-lg overflow-hidden p-0.5">
                        <div
                          style={{ width: `${barWidth}%` }}
                          className={`h-full rounded-md px-2 text-[10px] font-bold text-white flex items-center justify-between ${
                            row.status === 'Concluído'
                              ? 'bg-emerald-600'
                              : row.priority === 'Alta'
                              ? 'bg-orange-600'
                              : 'bg-teal-600'
                          }`}
                        >
                          <span className="truncate">{row.status}</span>
                          <span>{row.estimatedMinutes}m</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Comments Side Drawer */}
        {isCommentsOpen && (
          <aside className="w-full lg:w-72 shrink-0 card-3d rounded-2xl p-4 bg-white space-y-3">
            <div className="flex items-center justify-between border-b border-stone-200 pb-2">
              <h3 className="font-display text-sm font-bold text-slate-900">
                Comentários da Página
              </h3>
              <button
                type="button"
                onClick={() => setIsCommentsOpen(false)}
                aria-label="Fechar comentários"
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <ul className="space-y-2 max-h-64 overflow-y-auto">
              {activePage.comments.map((cmt) => (
                <li
                  key={cmt.id}
                  className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
                    <span>{cmt.author}</span>
                    <span className="text-slate-500">
                      {new Date(cmt.createdAtIso).toLocaleDateString('pt-BR')}
                    </span>
                  </div>
                  <p className="text-slate-800">{cmt.text}</p>
                </li>
              ))}
            </ul>
            {canCommentPage && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!commentInput.trim()) return;
                  updateActivePage((p) => ({
                    ...p,
                    comments: [
                      ...p.comments,
                      {
                        id: `cmt-${Date.now()}`,
                        author: 'Você',
                        text: commentInput.trim(),
                        createdAtIso: new Date().toISOString(),
                      },
                    ],
                  }));
                  setCommentInput('');
                }}
                className="space-y-2"
              >
                <textarea
                  rows={2}
                  value={commentInput}
                  onChange={(e) => setCommentInput(e.target.value)}
                  placeholder="Escreva um comentário ou lembrete..."
                  className="well-3d w-full px-2.5 py-1.5 text-xs rounded-xl"
                />
                <button
                  type="submit"
                  className="btn-3d-primary w-full py-1.5 text-xs font-semibold rounded-xl"
                >
                  Publicar Comentário
                </button>
              </form>
            )}
          </aside>
        )}
      </div>

      {/* Quick Search Modal (Ctrl+P) */}
      {isSearchOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 flex items-start justify-center pt-20 px-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Pesquisa rápida no Bloco de Notas"
            className="card-3d rounded-2xl bg-white w-full max-w-lg p-4 space-y-3 shadow-2xl"
          >
            <div className="flex items-center gap-2 border-b border-stone-200 pb-2">
              <Search className="w-4 h-4 text-slate-500" aria-hidden="true" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Pesquisar páginas e blocos (Ctrl+P)..."
                className="flex-1 text-sm focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setIsSearchOpen(false)}
                aria-label="Fechar busca"
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <ul className="max-h-72 overflow-y-auto space-y-1">
              {searchMatches.map((page) => (
                <li key={page.id}>
                  <button
                    type="button"
                    onClick={() => {
                      commitWorkspace((prev) => ({ ...prev, activePageId: page.id }), false);
                      setIsSearchOpen(false);
                      setSearchQuery('');
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-amber-50 flex items-center justify-between text-xs"
                  >
                    <span className="font-semibold text-slate-900">
                      {page.icon} {page.title}
                    </span>
                    <span className="text-slate-500">{page.blocks.length} blocos</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
