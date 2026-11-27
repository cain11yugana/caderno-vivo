import type { StudyNotebook } from '../types/study';

export type NotionBlockType =
  | 'paragraph'
  | 'heading1'
  | 'heading2'
  | 'bullet'
  | 'numbered'
  | 'todo'
  | 'toggle'
  | 'callout'
  | 'quote'
  | 'columns'
  | 'image'
  | 'divider'
  | 'pageLink';

export type NotionFontStyle = 'sans' | 'serif' | 'mono';
export type NotionPermissionLevel = 'owner' | 'editor' | 'commenter' | 'viewer';
export type NotionDbViewType = 'table' | 'board' | 'calendar' | 'gallery' | 'list' | 'timeline';
export type NotionTaskStatus = 'A fazer' | 'Em progresso' | 'Revisando' | 'Concluído';
export type NotionTaskPriority = 'Baixa' | 'Média' | 'Alta';

export interface NotionBlock {
  id: string;
  type: NotionBlockType;
  text: string;
  checked?: boolean;
  isOpen?: boolean;
  details?: string;
  col2Text?: string;
  imageUrl?: string;
  linkedPageId?: string;
  calloutTone?: 'amber' | 'teal' | 'rose' | 'sky';
}

export interface NotionPageComment {
  id: string;
  author: string;
  text: string;
  createdAtIso: string;
}

export interface NotionCustomButton {
  id: string;
  label: string;
  requireConfirmation: boolean;
  actionType: 'append_review_block' | 'add_db_task' | 'insert_cornell_blocks';
}

export interface NotionPage {
  id: string;
  parentId: string | null;
  title: string;
  icon: string;
  coverTone: 'amber' | 'teal' | 'rose' | 'sky' | 'slate';
  fontStyle: NotionFontStyle;
  smallText: boolean;
  fullWidth: boolean;
  isFavorite: boolean;
  expanded: boolean;
  permissionLevel: NotionPermissionLevel;
  shareToken: string;
  blocks: NotionBlock[];
  comments: NotionPageComment[];
  customButtons: NotionCustomButton[];
  updatedAtIso: string;
}

export interface NotionDbRow {
  id: string;
  title: string;
  subject: string;
  notebookId?: string;
  status: NotionTaskStatus;
  priority: NotionTaskPriority;
  startDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  estimatedMinutes: number;
  completedTopics: number;
  totalTopics: number;
  tags: string[];
  notes: string;
}

export interface NotionWorkspaceState {
  pages: NotionPage[];
  activePageId: string;
  dbRows: NotionDbRow[];
  activeDbView: NotionDbViewType;
  dbSearch: string;
  dbStatusFilter: NotionTaskStatus | 'all';
  dbPriorityFilter: NotionTaskPriority | 'all';
  dbSortBy: 'dueDate' | 'priority' | 'title';
}

export const SLASH_COMMAND_ITEMS: Array<{
  command: string;
  type: NotionBlockType;
  label: string;
  description: string;
}> = [
  { command: '/texto', type: 'paragraph', label: 'Parágrafo', description: 'Texto livre com atalhos de formatação' },
  { command: '/h1', type: 'heading1', label: 'Título H1', description: 'Seção principal grande' },
  { command: '/h2', type: 'heading2', label: 'Subtítulo H2', description: 'Divisão de tópico intermediária' },
  { command: '/lista', type: 'bullet', label: 'Lista com marcadores', description: 'Tópicos em bullet points' },
  { command: '/num', type: 'numbered', label: 'Lista numerada', description: 'Passo a passo em ordem' },
  { command: '/todo', type: 'todo', label: 'Lista de tarefas', description: 'Checkbox clicável' },
  { command: '/toggle', type: 'toggle', label: 'Lista recolhível (Toggle)', description: 'Bloco abre e fecha para revisão ativa' },
  { command: '/callout', type: 'callout', label: 'Destaque (Callout)', description: 'Caixa colorida para regra ou alerta' },
  { command: '/colunas', type: 'columns', label: '2 Colunas lado a lado', description: 'Comparar conceitos ou prós/contras' },
  { command: '/imagem', type: 'image', label: 'Imagem / Diagrama', description: 'Inserir imagem via URL ou legenda' },
  { command: '/divisor', type: 'divider', label: 'Divisor horizontal', description: 'Separador visual entre seções' },
  { command: '/pagina', type: 'pageLink', label: 'Link para subpágina', description: 'Navegação interna rápida' },
];

export const NOTION_DB_STATUSES: NotionTaskStatus[] = [
  'A fazer',
  'Em progresso',
  'Revisando',
  'Concluído',
];

export function createBlock(
  type: NotionBlockType,
  overrides: Partial<NotionBlock> = {}
): NotionBlock {
  return {
    id: `blk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type,
    text: '',
    checked: false,
    isOpen: type === 'toggle' ? true : undefined,
    details: type === 'toggle' ? '' : undefined,
    col2Text: type === 'columns' ? '' : undefined,
    calloutTone: type === 'callout' ? 'amber' : undefined,
    ...overrides,
  };
}

export function createInitialWorkspace(notebook?: StudyNotebook | null): NotionWorkspaceState {
  const nowIso = new Date().toISOString();
  const todayIso = nowIso.slice(0, 10);
  const plus2 = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
  const plus5 = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);

  const rootTitle = notebook?.title || 'Caderno Central de Estudos';
  const subject = notebook?.subject || 'Disciplina Principal';

  const rootPageId = 'page-root';
  const subPageId = 'page-sub-revisao';

  const headings = (notebook?.summaryMarkdown || '')
    .split('\n')
    .filter((l) => /^#{2,3}\s+/.test(l.trim()))
    .slice(0, 4)
    .map((l) => l.replace(/^#{2,3}\s+/, '').trim());

  const pages: NotionPage[] = [
    {
      id: rootPageId,
      parentId: null,
      title: rootTitle,
      icon: '📘',
      coverTone: 'amber',
      fontStyle: 'sans',
      smallText: false,
      fullWidth: false,
      isFavorite: true,
      expanded: true,
      permissionLevel: 'owner',
      shareToken: 'caderno-share-root',
      updatedAtIso: nowIso,
      comments: [
        {
          id: 'cmt-1',
          author: 'Você',
          text: 'Revisar os pontos principais antes da próxima prova.',
          createdAtIso: nowIso,
        },
      ],
      customButtons: [
        {
          id: 'btn-review-check',
          label: '+ Inserir Checklist de Revisão',
          requireConfirmation: false,
          actionType: 'append_review_block',
        },
        {
          id: 'btn-new-task',
          label: '+ Nova Tarefa no Banco',
          requireConfirmation: true,
          actionType: 'add_db_task',
        },
      ],
      blocks: [
        createBlock('heading1', { text: rootTitle }),
        createBlock('callout', {
          text: `Matéria: ${subject} — Digite "/" em qualquer bloco para inserir títulos, toggles, colunas ou tarefas.`,
          calloutTone: 'teal',
        }),
        createBlock('toggle', {
          text: 'Síntese rápida para testar memória (clique para abrir/fechar)',
          details:
            notebook?.feynmanSummary ||
            'Explique o tema com suas próprias palavras sem olhar as anotações.',
          isOpen: true,
        }),
        ...(headings.length > 0
          ? headings.map((h) => createBlock('todo', { text: `Dominar tópico: ${h}`, checked: false }))
          : [createBlock('todo', { text: 'Estruturar principais tópicos da aula', checked: false })]),
        createBlock('columns', {
          text: 'Conceitos essenciais & definições',
          col2Text: 'Exemplos aplicados & dúvidas para tirar',
        }),
        createBlock('pageLink', {
          text: 'Subpágina: Banco de Erros & Questões',
          linkedPageId: subPageId,
        }),
      ],
    },
    {
      id: subPageId,
      parentId: rootPageId,
      title: 'Banco de Erros & Questões',
      icon: '🧩',
      coverTone: 'teal',
      fontStyle: 'sans',
      smallText: false,
      fullWidth: false,
      isFavorite: false,
      expanded: true,
      permissionLevel: 'editor',
      shareToken: 'caderno-share-sub',
      updatedAtIso: nowIso,
      comments: [],
      customButtons: [
        {
          id: 'btn-cornell',
          label: '+ Modelo Bloco Cornell',
          requireConfirmation: false,
          actionType: 'insert_cornell_blocks',
        },
      ],
      blocks: [
        createBlock('heading2', { text: 'Registro de lacunas e exercícios difíceis' }),
        createBlock('bullet', { text: 'Anote o que você errou no teste e por que confundiu as alternativas.' }),
        createBlock('paragraph', { text: 'Use Ctrl+Shift+M para comentar ou arraste pelo ícone ⋮⋮ para reorganizar.' }),
      ],
    },
  ];

  const dbRows: NotionDbRow[] = [
    {
      id: 'row-1',
      title: `Revisão ativa: ${headings[0] || rootTitle}`,
      subject,
      notebookId: notebook?.id,
      status: 'Em progresso',
      priority: 'Alta',
      startDate: todayIso,
      dueDate: plus2,
      estimatedMinutes: 45,
      completedTopics: 2,
      totalTopics: 4,
      tags: ['Prova', 'Prioridade'],
      notes: 'Responder flashcards + conferir lacunas.',
    },
    {
      id: 'row-2',
      title: `Simulado cronometrado — ${subject}`,
      subject,
      notebookId: notebook?.id,
      status: 'A fazer',
      priority: 'Média',
      startDate: plus2,
      dueDate: plus5,
      estimatedMinutes: 60,
      completedTopics: 0,
      totalTopics: 5,
      tags: ['Prática'],
      notes: 'Resolver sem consultar o guia.',
    },
    {
      id: 'row-3',
      title: 'Organizar anotações de aula no caderno',
      subject,
      notebookId: notebook?.id,
      status: 'Concluído',
      priority: 'Baixa',
      startDate: todayIso,
      dueDate: todayIso,
      estimatedMinutes: 25,
      completedTopics: 3,
      totalTopics: 3,
      tags: ['Resumo'],
      notes: 'Feito e revisado.',
    },
  ];

  return {
    pages,
    activePageId: rootPageId,
    dbRows,
    activeDbView: 'table',
    dbSearch: '',
    dbStatusFilter: 'all',
    dbPriorityFilter: 'all',
    dbSortBy: 'dueDate',
  };
}

export function buildPageBreadcrumbs(pages: NotionPage[], pageId: string): NotionPage[] {
  const byId = new Map(pages.map((p) => [p.id, p]));
  const chain: NotionPage[] = [];
  const visited = new Set<string>();
  let current = byId.get(pageId);
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    chain.unshift(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return chain;
}

export function searchWorkspacePages(pages: NotionPage[], query: string): NotionPage[] {
  const q = query.trim().toLowerCase();
  if (!q) return pages;
  return pages.filter(
    (p) =>
      p.title.toLowerCase().includes(q) ||
      p.blocks.some((b) => b.text.toLowerCase().includes(q) || (b.details ?? '').toLowerCase().includes(q))
  );
}

export function createSubpage(
  pages: NotionPage[],
  parentId: string | null,
  title = 'Nova Página'
): { pages: NotionPage[]; newPage: NotionPage } {
  const nowIso = new Date().toISOString();
  const newPage: NotionPage = {
    id: `page-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    parentId,
    title: title.trim() || 'Nova Página',
    icon: '📄',
    coverTone: 'sky',
    fontStyle: 'sans',
    smallText: false,
    fullWidth: false,
    isFavorite: false,
    expanded: true,
    permissionLevel: 'owner',
    shareToken: `share-${Date.now()}`,
    updatedAtIso: nowIso,
    comments: [],
    customButtons: [],
    blocks: [createBlock('paragraph', { text: '' })],
  };

  const nextPages = pages.map((p) =>
    p.id === parentId ? { ...p, expanded: true } : p
  );
  return { pages: [...nextPages, newPage], newPage };
}

export function duplicatePage(pages: NotionPage[], pageId: string): { pages: NotionPage[]; copy: NotionPage | null } {
  const target = pages.find((p) => p.id === pageId);
  if (!target) return { pages, copy: null };
  const copy: NotionPage = {
    ...target,
    id: `page-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: `${target.title} (Cópia)`,
    isFavorite: false,
    blocks: target.blocks.map((b) => ({
      ...b,
      id: `blk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    })),
    comments: [],
    updatedAtIso: new Date().toISOString(),
  };
  return { pages: [...pages, copy], copy };
}

export function deletePageAndDescendants(pages: NotionPage[], pageId: string): NotionPage[] {
  if (pages.length <= 1) return pages;
  const toDelete = new Set<string>([pageId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const p of pages) {
      if (p.parentId && toDelete.has(p.parentId) && !toDelete.has(p.id)) {
        toDelete.add(p.id);
        changed = true;
      }
    }
  }
  const remaining = pages.filter((p) => !toDelete.has(p.id));
  return remaining.length > 0 ? remaining : pages;
}

export function movePageParent(
  pages: NotionPage[],
  pageId: string,
  newParentId: string | null
): NotionPage[] {
  if (pageId === newParentId) return pages;
  // Prevent cycles (newParentId cannot be a descendant of pageId)
  const chain = newParentId ? buildPageBreadcrumbs(pages, newParentId) : [];
  if (chain.some((p) => p.id === pageId)) return pages;

  return pages.map((p) =>
    p.id === pageId
      ? { ...p, parentId: newParentId, updatedAtIso: new Date().toISOString() }
      : p.id === newParentId
      ? { ...p, expanded: true }
      : p
  );
}

export function insertBlockAfter(
  blocks: NotionBlock[],
  afterBlockId: string | null,
  newBlock: NotionBlock
): NotionBlock[] {
  if (!afterBlockId) return [...blocks, newBlock];
  const idx = blocks.findIndex((b) => b.id === afterBlockId);
  if (idx < 0) return [...blocks, newBlock];
  return [...blocks.slice(0, idx + 1), newBlock, ...blocks.slice(idx + 1)];
}

export function reorderBlock(
  blocks: NotionBlock[],
  sourceId: string,
  targetId: string
): NotionBlock[] {
  if (sourceId === targetId) return blocks;
  const srcIdx = blocks.findIndex((b) => b.id === sourceId);
  const dstIdx = blocks.findIndex((b) => b.id === targetId);
  if (srcIdx < 0 || dstIdx < 0) return blocks;
  const copy = [...blocks];
  const [moved] = copy.splice(srcIdx, 1);
  copy.splice(dstIdx, 0, moved);
  return copy;
}

export function computeRowFormulaUrgency(
  row: NotionDbRow,
  todayIso = new Date().toISOString().slice(0, 10)
): {
  label: string;
  tone: 'emerald' | 'rose' | 'amber' | 'sky';
  progressPercent: number;
} {
  const progressPercent =
    row.totalTopics > 0
      ? Math.min(100, Math.round((row.completedTopics / row.totalTopics) * 100))
      : row.status === 'Concluído'
      ? 100
      : 0;

  if (row.status === 'Concluído') {
    return { label: 'Concluído', tone: 'emerald', progressPercent: 100 };
  }

  const dueMs = new Date(`${row.dueDate}T00:00:00`).getTime();
  const todayMs = new Date(`${todayIso}T00:00:00`).getTime();
  const diffDays = Math.round((dueMs - todayMs) / 86_400_000);

  if (Number.isNaN(diffDays)) {
    return { label: 'Sem prazo', tone: 'sky', progressPercent };
  }
  if (diffDays < 0) {
    return { label: `Atrasado (${Math.abs(diffDays)}d)`, tone: 'rose', progressPercent };
  }
  if (diffDays === 0) {
    return { label: 'Entrega Hoje', tone: 'amber', progressPercent };
  }
  if (diffDays <= 2) {
    return { label: `Em ${diffDays}d`, tone: 'amber', progressPercent };
  }
  return { label: `Em ${diffDays}d`, tone: 'sky', progressPercent };
}

export function computeSubjectRollup(rows: NotionDbRow[]): Array<{
  subject: string;
  totalRows: number;
  completedRows: number;
  completionPercent: number;
  totalMinutes: number;
}> {
  const map = new Map<string, NotionDbRow[]>();
  for (const row of rows) {
    const key = row.subject.trim() || 'Geral';
    const list = map.get(key) ?? [];
    list.push(row);
    map.set(key, list);
  }

  return Array.from(map.entries()).map(([subject, items]) => {
    const completedRows = items.filter((r) => r.status === 'Concluído').length;
    const totalMinutes = items.reduce((sum, r) => sum + (Number(r.estimatedMinutes) || 0), 0);
    return {
      subject,
      totalRows: items.length,
      completedRows,
      completionPercent: items.length > 0 ? Math.round((completedRows / items.length) * 100) : 0,
      totalMinutes,
    };
  });
}

const PRIORITY_RANK: Record<NotionTaskPriority, number> = {
  Alta: 3,
  Média: 2,
  Baixa: 1,
};

export function filterAndSortDbRows(
  rows: NotionDbRow[],
  options: {
    search: string;
    statusFilter: NotionTaskStatus | 'all';
    priorityFilter: NotionTaskPriority | 'all';
    sortBy: 'dueDate' | 'priority' | 'title';
  }
): NotionDbRow[] {
  const q = options.search.trim().toLowerCase();
  const filtered = rows.filter((r) => {
    if (options.statusFilter !== 'all' && r.status !== options.statusFilter) return false;
    if (options.priorityFilter !== 'all' && r.priority !== options.priorityFilter) return false;
    if (!q) return true;
    return (
      r.title.toLowerCase().includes(q) ||
      r.subject.toLowerCase().includes(q) ||
      r.tags.some((t) => t.toLowerCase().includes(q))
    );
  });

  return [...filtered].sort((a, b) => {
    if (options.sortBy === 'priority') {
      return PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority];
    }
    if (options.sortBy === 'title') {
      return a.title.localeCompare(b.title, 'pt-BR');
    }
    return a.dueDate.localeCompare(b.dueDate);
  });
}

export function exportPageToMarkdown(page: NotionPage): string {
  const lines: string[] = [`# ${page.icon} ${page.title}`, ''];
  let numberedCounter = 1;
  for (const b of page.blocks) {
    if (b.type !== 'numbered') numberedCounter = 1;
    switch (b.type) {
      case 'heading1':
        lines.push(`# ${b.text}`);
        break;
      case 'heading2':
        lines.push(`## ${b.text}`);
        break;
      case 'bullet':
        lines.push(`- ${b.text}`);
        break;
      case 'numbered':
        lines.push(`${numberedCounter}. ${b.text}`);
        numberedCounter += 1;
        break;
      case 'todo':
        lines.push(`- [${b.checked ? 'x' : ' '}] ${b.text}`);
        break;
      case 'toggle':
        lines.push(`▸ **${b.text}**`);
        if (b.details) lines.push(`  ${b.details}`);
        break;
      case 'callout':
        lines.push(`> 💡 ${b.text}`);
        break;
      case 'quote':
        lines.push(`> ${b.text}`);
        break;
      case 'columns':
        lines.push(`| ${b.text} | ${b.col2Text ?? ''} |`);
        break;
      case 'image':
        lines.push(`![${b.text || 'Imagem'}](${b.imageUrl || ''})`);
        break;
      case 'divider':
        lines.push('---');
        break;
      case 'pageLink':
        lines.push(`[[${b.text}]]`);
        break;
      default:
        lines.push(b.text);
        break;
    }
  }
  return lines.join('\n').trim() + '\n';
}
