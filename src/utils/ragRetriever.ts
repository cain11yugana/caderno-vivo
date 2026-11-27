import type { RagCitation, StudySource } from '../types/study';

export interface StructuredChunk {
  chunkId: string;
  sourceId: string;
  sourceTitle: string;
  sourceType: StudySource['sourceType'];
  heading: string;
  text: string;
  tokenCount: number;
}

export interface RetrievedChunkResult {
  chunk: StructuredChunk;
  score: number;
  matchedTerms: string[];
}

const PT_STOPWORDS = new Set([
  'a', 'o', 'as', 'os', 'um', 'uma', 'uns', 'umas', 'de', 'do', 'da', 'dos', 'das',
  'em', 'no', 'na', 'nos', 'nas', 'por', 'para', 'com', 'sem', 'sob', 'sobre',
  'e', 'ou', 'mas', 'que', 'qual', 'quais', 'como', 'onde', 'quando', 'quem',
  'porque', 'se', 'nao', 'sim', 'mais', 'menos', 'muito', 'muita', 'entre',
  'ate', 'apos', 'ser', 'estar', 'ter', 'haver', 'fazer', 'pode', 'podem',
  'ocorre', 'ocorrem', 'acontece', 'funciona', 'serve', 'descreva', 'explique',
  'isso', 'isto', 'aquilo', 'esse', 'essa', 'este', 'esta', 'sao', 'foi', 'era',
  'ele', 'ela', 'eles', 'elas', 'seu', 'sua', 'seus', 'suas', 'ao', 'aos', 'pela',
  'pelo', 'pelas', 'pelos', 'numa', 'num', 'the', 'and', 'for', 'with', 'that',
]);

export function normalizeForSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeSignificant(text: string): string[] {
  const normalized = normalizeForSearch(text);
  if (!normalized) return [];
  const rawTokens = normalized.split(' ');
  const tokens: string[] = [];
  for (const token of rawTokens) {
    if (token.length < 2) continue;
    if (PT_STOPWORDS.has(token)) continue;
    tokens.push(token);
  }
  return tokens;
}

function splitIntoChunksByStructure(content: string, maxChunkChars = 650): Array<{ heading: string; text: string }> {
  const clean = content.replace(/\r\n/g, '\n').trim();
  if (!clean) return [];

  const blocks = clean
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  const chunks: Array<{ heading: string; text: string }> = [];
  let currentHeading = 'Trecho principal';
  let buffer = '';

  const flush = () => {
    const trimmed = buffer.trim();
    if (trimmed) {
      chunks.push({ heading: currentHeading, text: trimmed });
      buffer = '';
    }
  };

  for (const block of blocks) {
    const headingMatch = block.match(/^(?:#{1,3}\s+(.+)|Slide\s+\d+:[^.\n]*|Se[cç][aã]o\s+\d+[^.\n]*)/i);
    if (headingMatch && block.length <= 120) {
      flush();
      currentHeading = headingMatch[1]?.trim() || headingMatch[0].replace(/^#+\s*/, '').trim();
      continue;
    }

    if (buffer && buffer.length + block.length + 2 > maxChunkChars) {
      flush();
    }

    if (block.length > maxChunkChars) {
      flush();
      const sentences = block.split(/(?<=[.!?])\s+/);
      let sentenceBuf = '';
      for (const sentence of sentences) {
        if (sentenceBuf && sentenceBuf.length + sentence.length + 1 > maxChunkChars) {
          chunks.push({ heading: currentHeading, text: sentenceBuf.trim() });
          sentenceBuf = sentence;
        } else {
          sentenceBuf = sentenceBuf ? `${sentenceBuf} ${sentence}` : sentence;
        }
      }
      if (sentenceBuf.trim()) {
        chunks.push({ heading: currentHeading, text: sentenceBuf.trim() });
      }
    } else {
      buffer = buffer ? `${buffer}\n\n${block}` : block;
    }
  }

  flush();
  return chunks;
}

export function buildStructuredChunks(sources: StudySource[]): StructuredChunk[] {
  const result: StructuredChunk[] = [];
  for (const src of sources) {
    const parts = splitIntoChunksByStructure(src.content);
    if (parts.length === 0 && src.content.trim()) {
      result.push({
        chunkId: `${src.id}-c0`,
        sourceId: src.id,
        sourceTitle: src.title,
        sourceType: src.sourceType,
        heading: 'Trecho principal',
        text: src.content.trim().slice(0, 800),
        tokenCount: tokenizeSignificant(src.content).length,
      });
      continue;
    }
    parts.forEach((part, idx) => {
      result.push({
        chunkId: `${src.id}-c${idx}`,
        sourceId: src.id,
        sourceTitle: src.title,
        sourceType: src.sourceType,
        heading: part.heading,
        text: part.text,
        tokenCount: tokenizeSignificant(part.text).length,
      });
    });
  }
  return result;
}

export function retrieveRelevantChunks(
  question: string,
  sources: StudySource[],
  topK = 5
): {
  results: RetrievedChunkResult[];
  hasStrongMatch: boolean;
  citations: RagCitation[];
} {
  const chunks = buildStructuredChunks(sources);
  if (chunks.length === 0) {
    return { results: [], hasStrongMatch: false, citations: [] };
  }

  const queryTokens = Array.from(new Set(tokenizeSignificant(question)));
  const normalizedQuery = normalizeForSearch(question);

  if (queryTokens.length === 0) {
    const fallback = chunks.slice(0, topK).map((chunk) => ({
      chunk,
      score: 0.25,
      matchedTerms: [],
    }));
    return {
      results: fallback,
      hasStrongMatch: false,
      citations: fallback.map((r) => ({
        chunkId: r.chunk.chunkId,
        sourceTitle: r.chunk.sourceTitle,
        heading: r.chunk.heading,
        excerpt: r.chunk.text.slice(0, 220),
      })),
    };
  }

  const scored: RetrievedChunkResult[] = chunks.map((chunk) => {
    const haystack = normalizeForSearch(`${chunk.sourceTitle} ${chunk.heading} ${chunk.text}`);
    const chunkTokenSet = new Set(tokenizeSignificant(`${chunk.sourceTitle} ${chunk.heading} ${chunk.text}`));
    const matchedTerms: string[] = [];

    let score = 0;
    for (const qTok of queryTokens) {
      if (chunkTokenSet.has(qTok)) {
        matchedTerms.push(qTok);
        score += 2.0;
      } else if (qTok.length >= 4) {
        const prefix = qTok.slice(0, Math.min(qTok.length, 5));
        if (haystack.includes(prefix)) {
          matchedTerms.push(qTok);
          score += 1.0;
        }
      }
    }

    if (normalizedQuery.length >= 8 && haystack.includes(normalizedQuery)) {
      score += 3.0;
    }

    const coverage = matchedTerms.length / queryTokens.length;
    const finalScore = score + coverage * 2.5;

    return { chunk, score: Number(finalScore.toFixed(2)), matchedTerms };
  });

  scored.sort((a, b) => b.score - a.score);
  const nonZero = scored.filter((item) => item.score > 0);
  const results = (nonZero.length > 0 ? nonZero : scored).slice(0, topK);

  const best = nonZero[0];
  const hasStrongMatch = Boolean(
    best && (best.matchedTerms.length >= 2 || (queryTokens.length === 1 && best.matchedTerms.length === 1))
  );

  const citations: RagCitation[] = nonZero.slice(0, topK).map((r) => ({
    chunkId: r.chunk.chunkId,
    sourceTitle: r.chunk.sourceTitle,
    heading: r.chunk.heading,
    excerpt: r.chunk.text.length > 220 ? `${r.chunk.text.slice(0, 217)}...` : r.chunk.text,
  }));

  return { results, hasStrongMatch, citations };
}
