import type { StudyNotebook, ReviewSession } from '../types/study';

export type NotebookSheetTemplateId =
  | 'cornell'
  | 'ciencias'
  | 'matematica'
  | 'historia'
  | 'recall'
  | 'folha_dupla';

export interface NotebookColorCode {
  id: string;
  label: string;
  usage: string;
  swatchClass: string;
  textClass: string;
}

export interface NotebookSymbol {
  symbol: string;
  meaning: string;
}

export interface NotebookChecklistItem {
  id: string;
  label: string;
}

export interface NotebookTaskItem {
  id: string;
  text: string;
  done: boolean;
}

export interface NotebookSheetData {
  id?: string;
  templateId: NotebookSheetTemplateId;
  title: string;
  dateLabel: string;
  subjectLabel: string;
  sections: Record<string, string>;
  todos: NotebookTaskItem[];
  checklist: Record<string, boolean>;
  updatedAtIso: string;
}

export interface NotebookTemplateField {
  key: string;
  label: string;
  placeholder: string;
  accent: 'rose' | 'sky' | 'amber' | 'emerald' | 'slate';
  rows?: number;
}

export interface NotebookTemplateDefinition {
  id: NotebookSheetTemplateId;
  name: string;
  subtitle: string;
  referenceNote: string;
  fields: NotebookTemplateField[];
}

export const NOTEBOOK_COLOR_CODES: NotebookColorCode[] = [
  { id: 'pink', label: 'Rosa', usage: 'Títulos principais', swatchClass: 'bg-rose-300 border-rose-400', textClass: 'text-rose-900' },
  { id: 'amber', label: 'Amarelo', usage: 'Subtítulos e sumário', swatchClass: 'bg-amber-300 border-amber-400', textClass: 'text-amber-900' },
  { id: 'purple', label: 'Lilás', usage: 'Informações importantes', swatchClass: 'bg-indigo-300 border-indigo-400', textClass: 'text-indigo-900' },
  { id: 'emerald', label: 'Verde', usage: 'Exemplos e detalhes', swatchClass: 'bg-emerald-300 border-emerald-400', textClass: 'text-emerald-900' },
  { id: 'orange', label: 'Coral', usage: 'Fórmulas e definições', swatchClass: 'bg-orange-300 border-orange-400', textClass: 'text-orange-900' },
  { id: 'sky', label: 'Azul', usage: 'Dúvidas e revisões', swatchClass: 'bg-sky-300 border-sky-400', textClass: 'text-sky-900' },
];

export const NOTEBOOK_SYMBOLS: NotebookSymbol[] = [
  { symbol: '★', meaning: 'Importante' },
  { symbol: '♥', meaning: 'Muito importante' },
  { symbol: '→', meaning: 'Definição / Consequência' },
  { symbol: '•', meaning: 'Exemplo' },
  { symbol: '✓', meaning: 'Concluído' },
  { symbol: '?', meaning: 'Dúvida' },
  { symbol: '↻', meaning: 'Revisar depois' },
  { symbol: '✕', meaning: 'Erro / Atenção' },
];

export const NOTEBOOK_CHECKLIST_ITEMS: NotebookChecklistItem[] = [
  { id: 'clear-title', label: 'Título claro e destacado' },
  { id: 'topics', label: 'Conteúdo organizado por tópicos' },
  { id: 'colors', label: 'Destaques e cores com propósito' },
  { id: 'symbols', label: 'Símbolos consistentes aplicados' },
  { id: 'margins', label: 'Espaços e margens para revisões' },
  { id: 'indexed', label: 'Páginas numeradas / datadas' },
  { id: 'reviewed', label: 'Revisão feita regularmente' },
];

export const NOTEBOOK_TEMPLATES: NotebookTemplateDefinition[] = [
  {
    id: 'cornell',
    name: 'Folha Cornell (Tópicos · Anotações · Sumário)',
    subtitle: 'Coluna vermelha de palavras-chave, área azul de anotações e sumário amarelo na base',
    referenceNote: 'Ideal para aulas expositivas, resumos de PDF e revisão rápida',
    fields: [
      {
        key: 'topics',
        label: 'Tópicos / Palavras-chave',
        placeholder: 'Coloque palavras-chave e questões alinhadas com a área de anotações...',
        accent: 'rose',
        rows: 10,
      },
      {
        key: 'notes',
        label: 'Anotações e Perguntas',
        placeholder: 'Faça suas anotações resumidas, do jeito que sua mente entendeu, e registre dúvidas...',
        accent: 'sky',
        rows: 10,
      },
      {
        key: 'summary',
        label: 'Sumário (Referência Final)',
        placeholder: 'Anote o assunto principal, pontos de prova e síntese em poucas linhas...',
        accent: 'amber',
        rows: 3,
      },
    ],
  },
  {
    id: 'ciencias',
    name: 'Modelo Ciências / Biologia',
    subtitle: 'Definição central, espaço de esquema/ilustração, anotações estruturadas e resumo',
    referenceNote: 'Estruturado para processos biológicos, anatomia e fisiologia',
    fields: [
      {
        key: 'definition',
        label: 'Definição Central',
        placeholder: 'Defina o fenômeno, estrutura ou conceito biológico com precisão...',
        accent: 'emerald',
        rows: 3,
      },
      {
        key: 'illustration',
        label: 'Esquema / Ilustração (Roteiro Visual)',
        placeholder: 'Descreva fluxos, setas (→), camadas ou pontos visuais para desenhar no caderno...',
        accent: 'amber',
        rows: 5,
      },
      {
        key: 'notes',
        label: 'Anotações Principais',
        placeholder: 'Mecanismos, etapas, exceções e relações fisiológicas...',
        accent: 'sky',
        rows: 7,
      },
      {
        key: 'summary',
        label: 'Resumo para Memorização',
        placeholder: 'Síntese rápida do que não pode esquecer...',
        accent: 'rose',
        rows: 3,
      },
    ],
  },
  {
    id: 'matematica',
    name: 'Modelo Matemática / Exatas',
    subtitle: 'Conceito, fórmulas, explicação, questão exemplo, dicas e questões para treinar',
    referenceNote: 'Perfeito para cálculo, física, química e raciocínio quantitativo',
    fields: [
      {
        key: 'concept',
        label: 'Conceito',
        placeholder: 'O que esta teoria/ferramenta matemática resolve?',
        accent: 'sky',
        rows: 3,
      },
      {
        key: 'formulas',
        label: 'Fórmulas',
        placeholder: 'Liste as equações principais e o significado de cada variável...',
        accent: 'rose',
        rows: 4,
      },
      {
        key: 'explanation',
        label: 'Explicação & Dicas',
        placeholder: 'Quando aplicar cada fórmula e armadilhas de sinal/unidade...',
        accent: 'amber',
        rows: 4,
      },
      {
        key: 'example',
        label: 'Questão Exemplo Resolvida',
        placeholder: 'Passo a passo de um exercício modelo...',
        accent: 'emerald',
        rows: 5,
      },
      {
        key: 'practice',
        label: 'Questões para Treinar',
        placeholder: 'Anote enunciados ou páginas de exercícios pendentes...',
        accent: 'slate',
        rows: 4,
      },
    ],
  },
  {
    id: 'historia',
    name: 'Modelo História / Humanas',
    subtitle: 'Eventos importantes, pessoas importantes, linha do tempo, consequências e resumo',
    referenceNote: 'Organiza períodos históricos, psicologia, sociologia e direito',
    fields: [
      {
        key: 'events',
        label: 'Eventos Importantes',
        placeholder: 'Marcos principais, tratados, revoluções ou experimentos...',
        accent: 'rose',
        rows: 5,
      },
      {
        key: 'people',
        label: 'Pessoas / Autores Importantes',
        placeholder: 'Pensadores, líderes ou autores e suas ideias centrais...',
        accent: 'amber',
        rows: 5,
      },
      {
        key: 'timeline',
        label: 'Linha do Tempo',
        placeholder: 'Ordem cronológica (→) da evolução dos acontecimentos...',
        accent: 'sky',
        rows: 5,
      },
      {
        key: 'consequences',
        label: 'Consequências e Resultados',
        placeholder: 'Impactos de curto e longo prazo na sociedade/disciplina...',
        accent: 'emerald',
        rows: 4,
      },
      {
        key: 'summary',
        label: 'Resumo do Período',
        placeholder: 'Ideia central para lembrar na prova...',
        accent: 'slate',
        rows: 3,
      },
    ],
  },
  {
    id: 'recall',
    name: 'Folha de Recall Ativo (Sem Consultar)',
    subtitle: 'Tudo o que você lembra, o que faltou após conferir e perguntas mais relevantes',
    referenceNote: 'Baseado no método ativo de fechamento de lacunas',
    fields: [
      {
        key: 'remembered',
        label: 'Tudo o que você lembra (sem olhar o material)',
        placeholder: 'Escreva livremente tudo o que consegue recordar agora sobre o tema...',
        accent: 'sky',
        rows: 8,
      },
      {
        key: 'missed',
        label: 'O que faltou (após conferir as fontes)',
        placeholder: 'Anote em destaque (★ / ✕) os conceitos que você esqueceu ou confundiu...',
        accent: 'rose',
        rows: 5,
      },
      {
        key: 'questions',
        label: 'Perguntas + Relevantes para Revisão',
        placeholder: 'Perguntas que testam os pontos onde você travou...',
        accent: 'amber',
        rows: 5,
      },
    ],
  },
  {
    id: 'folha_dupla',
    name: 'Folha Dupla (Estudo + Agenda do Dia)',
    subtitle: 'Página esquerda de estudo estruturado e página direita com tarefas, provas e To-Do',
    referenceNote: 'Inspirada em bullet journal acadêmico de página dupla',
    fields: [
      {
        key: 'vocabulary',
        label: 'Vocabulário & Definições-Chave',
        placeholder: '• Termo — definição curta e clara...',
        accent: 'amber',
        rows: 4,
      },
      {
        key: 'flow',
        label: 'Fluxo / Sequência Principal (→)',
        placeholder: 'Etapa 1 → Etapa 2 → Etapa 3...',
        accent: 'sky',
        rows: 6,
      },
      {
        key: 'warnings',
        label: 'Caixa de Atenção / Provas',
        placeholder: 'Datas importantes, fórmulas críticas ou erros comuns...',
        accent: 'rose',
        rows: 4,
      },
    ],
  },
];

export function getNotebookTemplate(id: NotebookSheetTemplateId): NotebookTemplateDefinition {
  return NOTEBOOK_TEMPLATES.find((t) => t.id === id) ?? NOTEBOOK_TEMPLATES[0];
}

export function generateSheetId(): string {
  return `sheet-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createBlankSheet(
  templateId: NotebookSheetTemplateId,
  notebook?: StudyNotebook | null,
  sheetNumber?: number
): NotebookSheetData {
  const today = new Date().toLocaleDateString('pt-BR');
  const baseTitle = notebook?.title ?? 'Folha de Estudo';
  const title =
    sheetNumber && sheetNumber > 1 ? `${baseTitle} — Folha ${sheetNumber}` : baseTitle;
  return {
    id: generateSheetId(),
    templateId,
    title,
    dateLabel: today,
    subjectLabel: notebook?.subject ?? 'Disciplina',
    sections: {},
    todos: [
      { id: 'todo-1', text: 'Revisar tópicos principais da folha', done: false },
      { id: 'todo-2', text: 'Resolver questões do caderno', done: false },
    ],
    checklist: {},
    updatedAtIso: new Date().toISOString(),
  };
}

export function createAdditionalSheet(
  templateId: NotebookSheetTemplateId,
  notebook: StudyNotebook | null | undefined,
  existingCount: number
): NotebookSheetData {
  return createBlankSheet(templateId, notebook, Math.max(1, existingCount + 1));
}

export function duplicateNotebookSheet(
  source: NotebookSheetData,
  existingCount: number
): NotebookSheetData {
  const baseTitle = source.title.replace(/\s*\(Cópia(?:\s+\d+)?\)$/i, '').trim() || 'Folha';
  return {
    ...source,
    id: generateSheetId(),
    title: `${baseTitle} (Cópia ${existingCount + 1})`,
    sections: { ...source.sections },
    todos: source.todos.map((t, idx) => ({
      ...t,
      id: `todo-${Date.now()}-${idx}`,
    })),
    checklist: { ...source.checklist },
    updatedAtIso: new Date().toISOString(),
  };
}

export function migrateLegacySheetsMap(
  legacySheets: Record<string, NotebookSheetData>
): Record<string, NotebookSheetData[]> {
  const result: Record<string, NotebookSheetData[]> = {};
  for (const [compoundKey, sheet] of Object.entries(legacySheets)) {
    if (!sheet || typeof sheet !== 'object') continue;
    const sepIdx = compoundKey.lastIndexOf('::');
    const notebookId = sepIdx > 0 ? compoundKey.slice(0, sepIdx) : compoundKey;
    if (!notebookId) continue;
    if (!result[notebookId]) {
      result[notebookId] = [];
    }
    result[notebookId].push({
      ...sheet,
      id: sheet.id || `${notebookId}-${sheet.templateId}-${result[notebookId].length + 1}`,
      sections: sheet.sections && typeof sheet.sections === 'object' ? sheet.sections : {},
      todos: Array.isArray(sheet.todos) ? sheet.todos : [],
      checklist: sheet.checklist && typeof sheet.checklist === 'object' ? sheet.checklist : {},
    });
  }
  return result;
}

export function populateSheetFromNotebook(
  templateId: NotebookSheetTemplateId,
  notebook: StudyNotebook,
  reviews: ReviewSession[] = []
): NotebookSheetData {
  const headings = notebook.summaryMarkdown
    .split('\n')
    .filter((line) => /^#{2,3}\s+/.test(line.trim()))
    .map((line) => line.replace(/^#{2,3}\s+/, '').trim());

  const bulletLines = notebook.summaryMarkdown
    .split('\n')
    .filter((line) => /^([-*]|\d+\.)\s+/.test(line.trim()))
    .map((line) => line.replace(/^([-*]|\d+\.)\s+/, '• ').replace(/\*\*/g, '').trim());

  const cleanBody = notebook.summaryMarkdown
    .replace(/\*\*/g, '')
    .replace(/^#{1,3}\s+/gm, '★ ')
    .trim();

  const takeawaysText = notebook.keyTakeaways.map((t, i) => `${i + 1}. ${t}`).join('\n');
  const today = new Date().toLocaleDateString('pt-BR');

  const todos: NotebookTaskItem[] =
    reviews.length > 0
      ? reviews.slice(0, 5).map((r, idx) => ({
          id: `rev-todo-${idx}-${r.id}`,
          text: `${r.title} (${new Date(r.startIso).toLocaleDateString('pt-BR')})`,
          done: r.status === 'completed',
        }))
      : [
          { id: 'todo-1', text: `Revisar pontos-chave de ${notebook.subject}`, done: false },
          { id: 'todo-2', text: 'Praticar questões sem consultar o resumo', done: false },
        ];

  let sections: Record<string, string> = {};
  switch (templateId) {
    case 'cornell':
      sections = {
        topics: headings.map((h) => `★ ${h}`).join('\n') || `★ ${notebook.subject}`,
        notes: cleanBody,
        summary: [notebook.feynmanSummary, takeawaysText].filter(Boolean).join('\n\n'),
      };
      break;
    case 'ciencias':
      sections = {
        definition: notebook.feynmanSummary || headings[0] || notebook.title,
        illustration: headings.map((h, i) => `${i + 1}. ${h} → conectar processo`).join('\n'),
        notes: cleanBody,
        summary: takeawaysText,
      };
      break;
    case 'matematica':
      sections = {
        concept: notebook.feynmanSummary || cleanBody.slice(0, 500),
        formulas: bulletLines.slice(0, 8).join('\n') || '→ Registrar fórmulas e unidades aqui',
        explanation: cleanBody,
        example: bulletLines.slice(0, 3).join('\n'),
        practice: takeawaysText,
      };
      break;
    case 'historia':
      sections = {
        events: bulletLines.slice(0, 6).join('\n') || cleanBody.slice(0, 500),
        people: headings.map((h) => `• ${h}`).join('\n'),
        timeline: headings.map((h, i) => `${i + 1}. ${h}`).join('\n→ '),
        consequences: takeawaysText,
        summary: notebook.feynmanSummary || notebook.title,
      };
      break;
    case 'recall':
      sections = {
        remembered: '',
        missed: takeawaysText,
        questions: headings.map((h) => `? Como explicar "${h}" com exemplos?`).join('\n'),
      };
      break;
    case 'folha_dupla':
      sections = {
        vocabulary: bulletLines.slice(0, 6).join('\n'),
        flow: headings.map((h, i) => `${i + 1}. ${h}`).join('\n→ '),
        warnings: takeawaysText || notebook.feynmanSummary,
      };
      break;
  }

  return {
    id: generateSheetId(),
    templateId,
    title: notebook.title,
    dateLabel: today,
    subjectLabel: notebook.subject,
    sections,
    todos,
    checklist: {},
    updatedAtIso: new Date().toISOString(),
  };
}

export function formatNotebookSheetTxt(sheet: NotebookSheetData): string {
  const def = getNotebookTemplate(sheet.templateId);
  const lines: string[] = [
    `CADERNO: ${sheet.title}`,
    `Matéria: ${sheet.subjectLabel} | Data: ${sheet.dateLabel} | Modelo: ${def.name}`,
    '='.repeat(64),
    '',
  ];

  for (const field of def.fields) {
    lines.push(`[ ${field.label.toUpperCase()} ]`);
    lines.push(sheet.sections[field.key]?.trim() || '(em branco)');
    lines.push('');
  }

  if (sheet.todos.length > 0) {
    lines.push('[ TAREFAS E REVISÕES ]');
    for (const todo of sheet.todos) {
      lines.push(`${todo.done ? '[x]' : '[ ]'} ${todo.text}`);
    }
    lines.push('');
  }

  return lines.join('\n').trim() + '\n';
}

export function formatAllNotebookSheetsTxt(
  sheets: NotebookSheetData[],
  notebookTitle: string
): string {
  if (sheets.length === 0) return '';
  const blocks = sheets.map((sheet, index) => {
    return [
      `>>> FOLHA ${index + 1} DE ${sheets.length} (${notebookTitle})`,
      formatNotebookSheetTxt(sheet).trim(),
    ].join('\n');
  });
  return blocks.join('\n\n' + '#'.repeat(64) + '\n\n') + '\n';
}
