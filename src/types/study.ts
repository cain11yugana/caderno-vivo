export type SourceType = 'pdf' | 'slides' | 'text' | 'markdown' | 'image' | 'audio';
export type QuizDifficulty = 'basico' | 'intermediario' | 'avancado';
export type ReviewStatus = 'planned' | 'synced' | 'completed';
export type PodcastFormat = 'deep_dive' | 'brief' | 'critique' | 'debate';

export const BLUEPRINT_LIMITS = {
  TITLE_MAX: 160,
  SUBJECT_MAX: 100,
  SUMMARY_MAX: 850000,
  FEYNMAN_MAX: 32000,
  TAKEAWAYS_MAX: 25,
  SOURCE_TITLE_MAX: 200,
  SOURCE_CONTENT_MAX: 850000,
  QUIZ_QUESTIONS_MAX: 20,
  FLASHCARD_FRONT_MAX: 600,
  FLASHCARD_BACK_MAX: 2000,
  MINDMAP_NODES_MAX: 40,
  PODCAST_LINES_MAX: 40,
  REVIEW_TITLE_MAX: 180,
} as const;

export interface StudySource {
  id: string;
  notebookId: string;
  title: string;
  sourceType: SourceType;
  content: string;
  wordCount: number;
  createdAtIso: string;
}

export interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  conceptTag: string;
  hint?: string;
  rewrittenFromId?: string;
}

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  artworkUrl?: string;
  streamUrl: string;
  durationSeconds: number;
  source: 'audius' | 'itunes';
  isPreview: boolean;
}

export interface QuizSet {
  id: string;
  notebookId: string;
  title: string;
  difficulty: QuizDifficulty;
  questions: QuizQuestion[];
  lastScore: number;
  totalQuestions: number;
  createdAtIso: string;
}

export interface Flashcard {
  id: string;
  notebookId: string;
  front: string;
  back: string;
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  nextReviewIso: string;
}

export interface MindMapNode {
  id: string;
  parentId: string | null;
  label: string;
  summary: string;
  depth: number;
  category: 'core' | 'concept' | 'detail' | 'application';
}

export interface MindMap {
  id: string;
  notebookId: string;
  rootTitle: string;
  nodes: MindMapNode[];
  updatedAtIso: string;
}

export interface PodcastLine {
  speaker: 'Ana' | 'Lucas';
  text: string;
}

export interface PodcastEpisode {
  id: string;
  notebookId: string;
  title: string;
  format?: PodcastFormat;
  voicePreset?: 'studio' | 'professor' | 'debate';
  durationSeconds: number;
  scriptLines: PodcastLine[];
  audioBase64?: string;
  audioMimeType?: 'audio/mpeg' | 'audio/wav';
  createdAtIso: string;
}

export interface RagCitation {
  chunkId: string;
  sourceTitle: string;
  heading?: string;
  excerpt: string;
}

export interface ExamPlanStep {
  id: string;
  dayNumber: number;
  dateIso: string;
  topic: string;
  focusType: 'estudo' | 'pratica' | 'revisao' | 'simulado';
  objective: string;
  durationMinutes: number;
  completed?: boolean;
}

export interface ExamStudyPlan {
  notebookId: string;
  examDateIso: string;
  dailyMinutes: number;
  planTitle: string;
  steps: ExamPlanStep[];
  createdAtIso: string;
}

export interface ReviewSession {
  id: string;
  notebookId: string;
  title: string;
  startIso: string;
  endIso: string;
  calendarEventId?: string;
  status: ReviewStatus;
}

export interface StudyNotebook {
  id: string;
  title: string;
  subject: string;
  summaryMarkdown: string;
  feynmanSummary: string;
  keyTakeaways: string[];
  notionExportedAt?: string;
  updatedAtIso: string;
}

export interface CalendarEventItem {
  id: string;
  summary: string;
  startIso: string;
  endIso: string;
  htmlLink?: string;
}
