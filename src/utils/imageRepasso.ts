import type { Flashcard, StudyNotebook, StudySource } from '../types/study';

export type ImageRepassoPracticeMode = 'write' | 'mc5';

export interface ImageOcclusionSpot {
  id: string;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  answer: string;
  hint?: string;
  contextExcerpt?: string;
  distractors: string[];
}

export interface ImageRepassoSlide {
  id: string;
  notebookId: string;
  sourceId?: string;
  title: string;
  spots: ImageOcclusionSpot[];
  transcribedText?: string;
  pageTextHint?: string;
  transcribedAtIso?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface RepassoSpotOutcome {
  spotId: string;
  isCorrect: boolean;
  userAnswer: string;
}

const STORAGE_PREFIX = 'caderno_vivo_repasso_v1_';

function clampPct(value: number, min = 0, max = 100): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function normalizeDragBox(
  startXPct: number,
  startYPct: number,
  endXPct: number,
  endYPct: number
): Pick<ImageOcclusionSpot, 'xPct' | 'yPct' | 'wPct' | 'hPct'> {
  const x1 = clampPct(Math.min(startXPct, endXPct));
  const y1 = clampPct(Math.min(startYPct, endYPct));
  const x2 = clampPct(Math.max(startXPct, endXPct));
  const y2 = clampPct(Math.max(startYPct, endYPct));

  const rawW = x2 - x1;
  const rawH = y2 - y1;

  // Treat tiny click/tap (< 2.5%) as placing a default readable mask centered around the click
  if (rawW < 2.5 && rawH < 2.5) {
    const defaultW = 18;
    const defaultH = 7;
    const xPct = clampPct(x1 - defaultW / 2, 0, 100 - defaultW);
    const yPct = clampPct(y1 - defaultH / 2, 0, 100 - defaultH);
    return {
      xPct: Number(xPct.toFixed(2)),
      yPct: Number(yPct.toFixed(2)),
      wPct: defaultW,
      hPct: defaultH,
    };
  }

  const wPct = Math.max(5, Math.min(100 - x1, rawW));
  const hPct = Math.max(4, Math.min(100 - y1, rawH));

  return {
    xPct: Number(x1.toFixed(2)),
    yPct: Number(y1.toFixed(2)),
    wPct: Number(wPct.toFixed(2)),
    hPct: Number(hPct.toFixed(2)),
  };
}

export function boxFromGeminiNormalized(
  ymin: number,
  xmin: number,
  ymax: number,
  xmax: number
): Pick<ImageOcclusionSpot, 'xPct' | 'yPct' | 'wPct' | 'hPct'> {
  const x1 = clampPct(xmin / 10, 0, 95);
  const y1 = clampPct(ymin / 10, 0, 95);
  const w = Math.max(6, Math.min(100 - x1, (xmax - xmin) / 10));
  const h = Math.max(4.5, Math.min(100 - y1, (ymax - ymin) / 10));
  return {
    xPct: Number(x1.toFixed(2)),
    yPct: Number(y1.toFixed(2)),
    wPct: Number(w.toFixed(2)),
    hPct: Number(h.toFixed(2)),
  };
}

export function padEraseBox(
  box: Pick<ImageOcclusionSpot, 'xPct' | 'yPct' | 'wPct' | 'hPct'>,
  padXPct = 3.5,
  padYPct = 1.8
): Pick<ImageOcclusionSpot, 'xPct' | 'yPct' | 'wPct' | 'hPct'> {
  const x1 = clampPct(box.xPct - padXPct, 0, 96);
  const y1 = clampPct(box.yPct - padYPct, 0, 96);
  const right = clampPct(box.xPct + box.wPct + padXPct * 1.15, x1 + 6, 100);
  const bottom = clampPct(box.yPct + box.hPct + padYPct * 1.15, y1 + 5.5, 100);
  return {
    xPct: Number(x1.toFixed(2)),
    yPct: Number(y1.toFixed(2)),
    wPct: Number((right - x1).toFixed(2)),
    hPct: Number((bottom - y1).toFixed(2)),
  };
}

export function normalizeRepassoAnswer(text: string): string {
  return (text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = i - 1;
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev;
      } else {
        dp[j] = Math.min(prev, dp[j - 1], dp[j]) + 1;
      }
      prev = temp;
    }
  }
  return dp[n];
}

export function evaluateWrittenRepassoAnswer(
  typed: string,
  expected: string
): {
  isCorrect: boolean;
  isCloseMatch: boolean;
  normalizedTyped: string;
  normalizedExpected: string;
} {
  const normTyped = normalizeRepassoAnswer(typed);
  const normExpected = normalizeRepassoAnswer(expected);

  if (!normTyped || !normExpected) {
    return {
      isCorrect: false,
      isCloseMatch: false,
      normalizedTyped: normTyped,
      normalizedExpected: normExpected,
    };
  }

  if (normTyped === normExpected) {
    return {
      isCorrect: true,
      isCloseMatch: false,
      normalizedTyped: normTyped,
      normalizedExpected: normExpected,
    };
  }

  // Allow 1-character typo on longer anatomical/histological names (>= 6 chars)
  if (normExpected.length >= 6 && levenshtein(normTyped, normExpected) <= 1) {
    return {
      isCorrect: true,
      isCloseMatch: true,
      normalizedTyped: normTyped,
      normalizedExpected: normExpected,
    };
  }

  return {
    isCorrect: false,
    isCloseMatch: false,
    normalizedTyped: normTyped,
    normalizedExpected: normExpected,
  };
}

export function extractMaterialCandidateTerms(params: {
  notebook: Pick<StudyNotebook, 'summaryMarkdown' | 'keyTakeaways' | 'subject'>;
  sources: Array<Pick<StudySource, 'title' | 'content'>>;
  flashcards: Array<Pick<Flashcard, 'front' | 'back'>>;
  slides: Array<Pick<ImageRepassoSlide, 'spots'>>;
}): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];

  const pushTerm = (raw: string) => {
    const clean = raw
      .replace(/^[-*•\d.)\s]+/, '')
      .replace(/[*_`#]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (clean.length < 3 || clean.length > 72) return;
    const norm = normalizeRepassoAnswer(clean);
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    ordered.push(clean);
  };

  // 1. Existing occlusion answers & distractors across this notebook's slides
  for (const slide of params.slides) {
    for (const spot of slide.spots) {
      pushTerm(spot.answer);
      for (const d of spot.distractors || []) {
        pushTerm(d);
      }
    }
  }

  // 2. Concise flashcard answers/fronts from the notebook
  for (const card of params.flashcards) {
    if (card.back && card.back.length <= 68) {
      pushTerm(card.back.split(/[.;\n]/)[0]);
    }
  }

  // 3. Markdown headings & bold terms in the summary
  const summaryLines = (params.notebook.summaryMarkdown || '').split('\n');
  for (const line of summaryLines) {
    const headingMatch = line.match(/^#{1,3}\s+(.+)$/);
    if (headingMatch?.[1]) {
      pushTerm(headingMatch[1]);
    }
    const boldMatches = line.matchAll(/\*\*([^*]{3,60})\*\*/g);
    for (const m of boldMatches) {
      if (m[1]) pushTerm(m[1]);
    }
  }

  // 4. Key takeaways
  for (const tk of params.notebook.keyTakeaways || []) {
    if (tk.length <= 68) pushTerm(tk);
  }

  // 5. Labeled lines or colon terms in text sources
  for (const src of params.sources) {
    const lines = (src.content || '').split('\n').slice(0, 80);
    for (const line of lines) {
      const colonIdx = line.indexOf(':');
      if (colonIdx > 2 && colonIdx < 48) {
        pushTerm(line.slice(0, colonIdx));
      }
    }
  }

  return ordered;
}

function deterministicHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function buildFiveOptionsForSpot(params: {
  spot: ImageOcclusionSpot;
  slides: ImageRepassoSlide[];
  notebook: Pick<StudyNotebook, 'summaryMarkdown' | 'keyTakeaways' | 'subject'>;
  sources: Array<Pick<StudySource, 'title' | 'content'>>;
  flashcards: Array<Pick<Flashcard, 'front' | 'back'>>;
  shuffleKey?: string;
}): { options: string[]; correctIndex: number } {
  const answer = params.spot.answer.trim() || 'Estrutura oculta';
  const answerNorm = normalizeRepassoAnswer(answer);

  const distractorPool: string[] = [];
  const usedNorm = new Set<string>([answerNorm]);

  const tryAddDistractor = (candidate: string) => {
    const clean = candidate.trim();
    if (!clean) return;
    const norm = normalizeRepassoAnswer(clean);
    if (!norm || usedNorm.has(norm)) return;
    usedNorm.add(norm);
    distractorPool.push(clean);
  };

  // Collect spots from the current slide first so transcribed labels erased on the same photo/PDF compete directly
  const currentSlide = params.slides.find((sl) =>
    sl.spots.some((s) => s.id === params.spot.id)
  );
  const sameSlideOthers = (currentSlide?.spots ?? [])
    .filter((other) => other.id !== params.spot.id)
    .map((other) => other.answer);

  // Priority 1: Interleave up to 2 same-slide erased terms + up to 2 spot-specific distractors
  for (const label of sameSlideOthers.slice(0, 2)) {
    tryAddDistractor(label);
  }
  for (const d of (params.spot.distractors || []).slice(0, 2)) {
    tryAddDistractor(d);
  }

  // Priority 2: Remaining spot-specific distractors & remaining same-slide erased terms
  for (const d of params.spot.distractors || []) {
    tryAddDistractor(d);
  }
  for (const label of sameSlideOthers) {
    tryAddDistractor(label);
  }

  // Priority 3: Other hidden spots across other slides/pages in this notebook
  for (const slide of params.slides) {
    if (slide.id === currentSlide?.id) continue;
    for (const other of slide.spots) {
      if (other.id !== params.spot.id) {
        tryAddDistractor(other.answer);
      }
    }
  }

  // Priority 4: Terms extracted from the notebook's own materials
  if (distractorPool.length < 4) {
    const materialTerms = extractMaterialCandidateTerms({
      notebook: params.notebook,
      sources: params.sources,
      flashcards: params.flashcards,
      slides: params.slides,
    });
    for (const term of materialTerms) {
      tryAddDistractor(term);
      if (distractorPool.length >= 8) break;
    }
  }

  // Priority 5: Fallback neutral choices if the notebook currently has fewer than 5 unique terms
  const fallbackOptions = [
    'Nenhuma das estruturas anteriores',
    'Camada de transição adjacente',
    'Região intersticial de suporte',
    'Estrutura não identificada neste corte',
  ];
  for (const fb of fallbackOptions) {
    if (distractorPool.length >= 4) break;
    tryAddDistractor(fb);
  }

  const chosenDistractors = distractorPool.slice(0, 4);
  const combined = [answer, ...chosenDistractors];

  // Deterministic seeded Fisher-Yates shuffle based on spot id + shuffleKey
  let seed = deterministicHash(`${params.spot.id}:${params.shuffleKey ?? 'default'}`);
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = combined.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    [combined[i], combined[j]] = [combined[j], combined[i]];
  }

  const correctIndex = combined.findIndex(
    (opt) => normalizeRepassoAnswer(opt) === answerNorm
  );

  return {
    options: combined,
    correctIndex: correctIndex >= 0 ? correctIndex : 0,
  };
}

export function buildShuffledTranscribedBank(
  spots: ImageOcclusionSpot[],
  shuffleKey = 'default'
): Array<{ spotId: string; answer: string }> {
  const seen = new Set<string>();
  const items: Array<{ spotId: string; answer: string }> = [];

  for (const sp of spots) {
    const clean = sp.answer.trim();
    const norm = normalizeRepassoAnswer(clean);
    if (!clean || !norm || seen.has(norm)) continue;
    seen.add(norm);
    items.push({ spotId: sp.id, answer: clean });
  }

  let seed = deterministicHash(`bank:${items.map((i) => i.spotId).join(',')}:${shuffleKey}`);
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }

  return items;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function maskAnswersInTranscription(
  transcribedText: string,
  spots: ImageOcclusionSpot[],
  outcomes: Record<string, RepassoSpotOutcome>,
  revealAll: boolean
): string {
  const clean = (transcribedText || '').trim();
  if (!clean || revealAll || spots.length === 0) return clean;

  let masked = clean;
  // Mask longer phrases first so shorter substrings don't fracture longer phrases
  const indexed = spots
    .map((spot, idx) => ({ spot, num: idx + 1 }))
    .filter(({ spot }) => !outcomes[spot.id] && spot.answer.trim().length >= 2)
    .sort((a, b) => b.spot.answer.length - a.spot.answer.length);

  for (const { spot, num } of indexed) {
    const escaped = escapeRegExp(spot.answer.trim());
    const regex = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'giu');
    masked = masked.replace(regex, `[ _____ #${num} ]`);
  }

  return masked;
}

export function computeRepassoSessionScore(
  spots: ImageOcclusionSpot[],
  outcomes: Record<string, RepassoSpotOutcome>
): {
  total: number;
  answered: number;
  correct: number;
  accuracyPct: number;
  missedSpotIds: string[];
} {
  const total = spots.length;
  let answered = 0;
  let correct = 0;
  const missedSpotIds: string[] = [];

  for (const spot of spots) {
    const out = outcomes[spot.id];
    if (!out) continue;
    answered += 1;
    if (out.isCorrect) {
      correct += 1;
    } else {
      missedSpotIds.push(spot.id);
    }
  }

  return {
    total,
    answered,
    correct,
    accuracyPct: answered > 0 ? Math.round((correct / answered) * 100) : 0,
    missedSpotIds,
  };
}

export interface PracticeQueueEntry {
  slideId: string;
  slideTitle: string;
  spot: ImageOcclusionSpot;
  spotNumberInSlide: number;
  slideSpotCount: number;
  selectedSlideOrder: number;
  selectedSlideTotal: number;
}

export function buildMultiSlidePracticeQueue(
  slides: ImageRepassoSlide[],
  selectedSlideIds: string[],
  onlySpotIds?: string[] | null
): PracticeQueueEntry[] {
  const targetSlides =
    selectedSlideIds.length > 0
      ? slides.filter((sl) => selectedSlideIds.includes(sl.id) && sl.spots.length > 0)
      : slides.filter((sl) => sl.spots.length > 0);

  const filterSpotSet =
    onlySpotIds && onlySpotIds.length > 0 ? new Set(onlySpotIds) : null;

  const queue: PracticeQueueEntry[] = [];
  const totalSelectedWithSpots = targetSlides.length;

  targetSlides.forEach((slide, sIdx) => {
    slide.spots.forEach((spot, spotIdx) => {
      if (filterSpotSet && !filterSpotSet.has(spot.id)) return;
      queue.push({
        slideId: slide.id,
        slideTitle: slide.title,
        spot,
        spotNumberInSlide: spotIdx + 1,
        slideSpotCount: slide.spots.length,
        selectedSlideOrder: sIdx + 1,
        selectedSlideTotal: totalSelectedWithSpots,
      });
    });
  });

  return queue;
}

export function loadStoredRepassoSlides(notebookId: string): ImageRepassoSlide[] {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${notebookId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ImageRepassoSlide[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveStoredRepassoSlides(
  notebookId: string,
  slides: ImageRepassoSlide[]
): void {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${notebookId}`, JSON.stringify(slides));
  } catch {
    // ignore storage quota errors; image binaries live in IndexedDB
  }
}
