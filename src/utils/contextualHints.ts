import type { QuizQuestion, StudySource } from '../types/study';

export interface RelevantSourceParagraph {
  sourceId: string;
  sourceTitle: string;
  paragraph: string;
  score: number;
  matchedTerms: string[];
}

export interface ContextualHintResult {
  clue: string;
  excerpt: RelevantSourceParagraph | null;
  triggerLabel: string;
}

const PT_STOPWORDS = new Set([
  'a', 'o', 'as', 'os', 'um', 'uma', 'uns', 'umas', 'de', 'do', 'da', 'dos', 'das',
  'em', 'no', 'na', 'nos', 'nas', 'por', 'para', 'com', 'sem', 'sob', 'sobre', 'entre',
  'e', 'ou', 'mas', 'que', 'qual', 'quais', 'como', 'quando', 'onde', 'porque', 'porquê',
  'se', 'ao', 'aos', 'à', 'às', 'pelo', 'pela', 'pelos', 'pelas', 'este', 'esta', 'isso',
  'isto', 'aquele', 'aquela', 'seu', 'sua', 'seus', 'suas', 'mais', 'menos', 'muito',
  'muita', 'pouco', 'ser', 'estar', 'ter', 'haver', 'fazer', 'pode', 'podem', 'sao', 'são',
  'foi', 'eram', 'sera', 'será', 'segundo', 'durante', 'apos', 'após', 'antes', 'ate', 'até',
  'apenas', 'forma', 'modo', 'tipo', 'sobre', 'cada', 'todo', 'toda', 'todos', 'todas',
]);

export function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractKeywords(text: string): string[] {
  const normalized = normalizeForMatch(text);
  if (!normalized) return [];
  const words = normalized.split(' ');
  const unique = new Set<string>();
  for (const w of words) {
    if (w.length < 3 || PT_STOPWORDS.has(w)) continue;
    unique.add(w);
  }
  return Array.from(unique);
}

/**
 * Splits study sources into coherent paragraph/sentence chunks for contextual retrieval.
 */
export function splitSourceIntoParagraphs(sources: StudySource[]): Array<{
  sourceId: string;
  sourceTitle: string;
  paragraph: string;
}> {
  const chunks: Array<{ sourceId: string; sourceTitle: string; paragraph: string }> = [];

  for (const src of sources) {
    const rawContent = src.content.trim();
    if (!rawContent) continue;

    // First split by blank lines or explicit line breaks
    const blocks = rawContent
      .split(/\n{2,}|\r?\n/)
      .map((b) => b.trim())
      .filter((b) => b.length >= 25);

    const candidateBlocks = blocks.length > 0 ? blocks : [rawContent];

    for (const block of candidateBlocks) {
      if (block.length <= 360) {
        chunks.push({
          sourceId: src.id,
          sourceTitle: src.title,
          paragraph: block,
        });
        continue;
      }

      // Break long single-paragraph PDF/slide extractions into 2-sentence study windows
      const sentences = block
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter(Boolean);

      if (sentences.length <= 2) {
        const text = sentences.join(' ').trim();
        if (text.length >= 20) {
          chunks.push({ sourceId: src.id, sourceTitle: src.title, paragraph: text });
        }
      } else {
        for (let i = 0; i < sentences.length - 1; i += 1) {
          const windowText = sentences.slice(i, i + 2).join(' ').trim();
          if (windowText.length >= 20) {
            chunks.push({
              sourceId: src.id,
              sourceTitle: src.title,
              paragraph: windowText,
            });
          }
        }
      }
    }
  }

  return chunks;
}

/**
 * Finds the paragraph from original study materials most relevant to a quiz question.
 */
export function findRelevantSourceParagraph(
  question: Pick<QuizQuestion, 'question' | 'conceptTag' | 'options' | 'hint'>,
  sources: StudySource[]
): RelevantSourceParagraph | null {
  const chunks = splitSourceIntoParagraphs(sources);
  if (chunks.length === 0) return null;

  const tagKeywords = extractKeywords(question.conceptTag);
  const questionKeywords = extractKeywords(`${question.question} ${question.hint ?? ''}`);
  const optionKeywords = extractKeywords(question.options.join(' '));

  let best: RelevantSourceParagraph | null = null;

  for (const chunk of chunks) {
    const normChunk = normalizeForMatch(chunk.paragraph);
    const chunkWords = new Set(normChunk.split(' '));
    const matchedTerms = new Set<string>();
    let score = 0;

    for (const kw of tagKeywords) {
      if (normChunk.includes(kw)) {
        score += 5;
        matchedTerms.add(kw);
      }
    }

    for (const kw of questionKeywords) {
      const stem = kw.length > 5 ? kw.slice(0, 5) : kw;
      if (chunkWords.has(kw)) {
        score += 3;
        matchedTerms.add(kw);
      } else if (stem.length >= 4 && normChunk.includes(stem)) {
        score += 2;
        matchedTerms.add(kw);
      }
    }

    for (const kw of optionKeywords) {
      if (chunkWords.has(kw)) {
        score += 1;
        matchedTerms.add(kw);
      }
    }

    if (!best || score > best.score) {
      best = {
        sourceId: chunk.sourceId,
        sourceTitle: chunk.sourceTitle,
        paragraph: chunk.paragraph,
        score,
        matchedTerms: Array.from(matchedTerms).slice(0, 5),
      };
    }
  }

  if (best && best.score > 0) {
    return best;
  }

  // Fallback to first substantive chunk if no lexical overlap was found
  const first = chunks[0];
  return first
    ? {
        sourceId: first.sourceId,
        sourceTitle: first.sourceTitle,
        paragraph: first.paragraph,
        score: 0,
        matchedTerms: [],
      }
    : null;
}

/**
 * Produces a pedagogical contextual hint grounded in the relevant paragraph of the original study material.
 */
export function buildContextualHint(
  question: QuizQuestion,
  sources: StudySource[],
  trigger: 'skip' | 'wrong'
): ContextualHintResult {
  const tag = question.conceptTag ? `Foque no conceito "${question.conceptTag}". ` : '';
  const correctOption = question.options[question.correctIndex] ?? '';
  const explicitHint = question.hint?.trim();

  let clue = '';
  if (explicitHint) {
    clue = explicitHint;
  } else {
    const firstClause = (question.explanation ?? '').split(/[.;]/)[0]?.trim();
    if (
      firstClause &&
      firstClause.length > 15 &&
      !firstClause.toLowerCase().includes(correctOption.toLowerCase().slice(0, 12))
    ) {
      clue = `${tag}Raciocínio: ${firstClause}.`;
    } else {
      clue = `${tag}Compare as alternativas com os mecanismos descritos no trecho do material abaixo.`;
    }
  }

  const excerpt = findRelevantSourceParagraph(question, sources);
  const triggerLabel =
    trigger === 'wrong'
      ? 'Resposta incorreta — consulte o trecho do material e corrija agora'
      : 'Dica contextual antes de pular — releia o trecho do material e tente responder';

  return {
    clue,
    excerpt,
    triggerLabel,
  };
}
