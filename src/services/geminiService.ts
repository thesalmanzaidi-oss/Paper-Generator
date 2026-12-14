import {
  calculateMarksBreakdown,
  roundScore,
  suggestLineLimitForMarks,
  syncLegacyCountsFromSections,
  type ChapterPortionCell,
  type FillBlankQuestion,
  type GeneratedQuestionBlock,
  type GeneratedSection,
  type McqQuestion,
  type PaperConfig,
  type PaperData,
  type PaperLanguage,
  type PaperSectionConfig,
  type PaperValidationIssue,
  type QuestionBlockConfig,
  type QuestionBlockType,
  type QuestionCategory,
  type SheetPageImage,
  type SubjectCategory,
  type SubjectDetectionResult,
  type SubjectiveGradeEntry,
  type SubjectiveQuestion,
  type TrueFalseQuestion,
} from '../types/paper';

interface RawObjectivePayload {
  mcqs?: Array<{
    question: string;
    options: { A: string; B: string; C: string; D: string };
    correctOption: string;
  }>;
  fillInTheBlanks?: Array<{ question: string; answer: string }>;
  trueFalse?: Array<{ statement: string; answer: string }>;
}

interface RawSubjectivePayload {
  shortQuestions?: Array<{ question: string; answer: string }>;
  longQuestions?: Array<{ question: string; answer: string }>;
}

interface RawFullPaperPayload {
  objective?: RawObjectivePayload;
  subjective?: RawSubjectivePayload;
}

interface RawSubjectiveGradeItem {
  questionKey: string;
  attempted: boolean;
  extractedAnswer: string;
  marksObtained: number;
  reason: string;
  confidence: string;
  pageIndex: number;
}

export interface ObjectiveVisionResult {
  studentName: string;
  rollNo: string;
  mcqAnswers: Array<{
    questionNumber: number;
    selectedOption: string;
    confidence: 'high' | 'low';
  }>;
  tfAnswers: Array<{
    questionNumber: number;
    selectedAnswer: string;
  }>;
  fibAnswers: Array<{
    questionNumber: number;
    writtenAnswer: string;
  }>;
}

function normalizeCorrectOption(val: string | undefined): 'A' | 'B' | 'C' | 'D' {
  const upper = (val ?? '').trim().toUpperCase();
  if (upper === 'A' || upper === 'B' || upper === 'C' || upper === 'D') {
    return upper;
  }
  return 'A';
}

export class ApiRequestError extends Error {
  status: number;
  retryAfterSeconds?: number;

  constructor(message: string, status: number, retryAfterSeconds?: number) {
    super(message);
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

async function postApiJson<T>(url: string, payload: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch (networkErr) {
    console.error(`[Auto Paper Generator] Network error calling ${url}:`, networkErr);
    throw new ApiRequestError(
      'Unable to reach the server. Please check your connection and click "Try again".',
      0
    );
  }

  const rawText = await response.text();
  let parsed: unknown = null;

  try {
    parsed = rawText ? JSON.parse(rawText) : {};
  } catch {
    console.error(`[Auto Paper Generator] Non-JSON response from ${url}:`, rawText);
    if (!response.ok) {
      throw new ApiRequestError(
        'The server returned an unexpected response. Please click "Try again".',
        response.status
      );
    }
    throw new ApiRequestError(
      'The AI response could not be formatted cleanly. Please click "Try again".',
      502
    );
  }

  if (!response.ok) {
    const serverObj =
      parsed && typeof parsed === 'object'
        ? (parsed as { error?: unknown; retryAfterSeconds?: unknown })
        : {};
    const serverMessage = serverObj.error ? String(serverObj.error).trim() : '';
    const retryAfterSeconds =
      typeof serverObj.retryAfterSeconds === 'number'
        ? serverObj.retryAfterSeconds
        : undefined;
    throw new ApiRequestError(
      serverMessage ||
        'Could not complete the request right now. Please click "Try again".',
      response.status,
      retryAfterSeconds
    );
  }

  return parsed as T;
}

async function generateMcqBatch(
  sourceText: string,
  config: PaperConfig,
  count: number,
  avoidQuestions: string[]
): Promise<McqQuestion[]> {
  const data = await postApiJson<{ mcqs?: RawObjectivePayload['mcqs'] }>(
    '/api/gemini/paper-mcqs',
    {
      sourceText,
      config,
      count,
      avoidQuestions,
    }
  );

  return (data.mcqs || []).slice(0, count).map((q, idx) => ({
    id: `mcq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${idx}`,
    question: q.question || '',
    options: q.options || { A: '', B: '', C: '', D: '' },
    correctOption: normalizeCorrectOption(q.correctOption),
    marks: Number(config.mcqMarks),
  }));
}

async function generateFibAndTfSection(
  sourceText: string,
  config: PaperConfig,
  fibCount: number,
  tfCount: number
): Promise<{
  fillInTheBlanks: FillBlankQuestion[];
  trueFalse: TrueFalseQuestion[];
}> {
  const data = await postApiJson<RawObjectivePayload>('/api/gemini/paper-fib-tf', {
    sourceText,
    config,
    fibCount,
    tfCount,
  });

  return {
    fillInTheBlanks: (data.fillInTheBlanks || []).slice(0, fibCount).map((q, idx) => ({
      id: `fib-${Date.now()}-${idx}`,
      question: q.question || '',
      answer: q.answer || '',
      marks: Number(config.fibMarks),
    })),
    trueFalse: (data.trueFalse || []).slice(0, tfCount).map((q, idx) => ({
      id: `tf-${Date.now()}-${idx}`,
      statement: q.statement || '',
      answer: q.answer || '',
      marks: Number(config.tfMarks),
    })),
  };
}

async function generateSubjectiveSection(
  sourceText: string,
  config: PaperConfig,
  kind: 'short' | 'long',
  count: number
): Promise<SubjectiveQuestion[]> {
  const data = await postApiJson<RawSubjectivePayload>('/api/gemini/paper-subjective', {
    sourceText,
    config,
    kind,
    count,
  });

  const marks = kind === 'short' ? Number(config.shortMarks) : Number(config.longMarks);
  const list = (kind === 'short' ? data.shortQuestions : data.longQuestions) || [];
  return list.slice(0, count).map((q, idx) => ({
    id: `${kind}-${Date.now()}-${idx}`,
    question: q.question || '',
    answer: q.answer || '',
    marks,
  }));
}

async function generateSingleCallPaper(
  sourceText: string,
  config: PaperConfig,
  counts: {
    mcqCount: number;
    fibCount: number;
    tfCount: number;
    shortTotal: number;
    longTotal: number;
  }
): Promise<PaperData> {
  const { mcqCount, fibCount, tfCount, shortTotal, longTotal } = counts;
  const parsed = await postApiJson<RawFullPaperPayload>('/api/gemini/paper-single', {
    sourceText,
    config,
    counts,
  });

  return {
    meta: { ...config },
    objective: {
      mcqs: (parsed.objective?.mcqs || []).slice(0, mcqCount).map((q, idx) => ({
        id: `mcq-${Date.now()}-${idx}`,
        question: q.question || '',
        options: q.options || { A: '', B: '', C: '', D: '' },
        correctOption: normalizeCorrectOption(q.correctOption),
        marks: Number(config.mcqMarks),
      })),
      fillInTheBlanks: (parsed.objective?.fillInTheBlanks || [])
        .slice(0, fibCount)
        .map((q, idx) => ({
          id: `fib-${Date.now()}-${idx}`,
          question: q.question || '',
          answer: q.answer || '',
          marks: Number(config.fibMarks),
        })),
      trueFalse: (parsed.objective?.trueFalse || []).slice(0, tfCount).map((q, idx) => ({
        id: `tf-${Date.now()}-${idx}`,
        statement: q.statement || '',
        answer: q.answer || '',
        marks: Number(config.tfMarks),
      })),
    },
    subjective: {
      shortQuestions: (parsed.subjective?.shortQuestions || [])
        .slice(0, shortTotal)
        .map((q, idx) => ({
          id: `short-${Date.now()}-${idx}`,
          question: q.question || '',
          answer: q.answer || '',
          marks: Number(config.shortMarks),
        })),
      longQuestions: (parsed.subjective?.longQuestions || [])
        .slice(0, longTotal)
        .map((q, idx) => ({
          id: `long-${Date.now()}-${idx}`,
          question: q.question || '',
          answer: q.answer || '',
          marks: Number(config.longMarks),
        })),
    },
  };
}

const MAX_CLIENT_SEND_CHARS = 160_000;

function prepareClientSourceText(sourceText: string): string {
  const trimmed = sourceText.trim();
  if (trimmed.length <= MAX_CLIENT_SEND_CHARS) {
    return trimmed;
  }
  const headLen = Math.floor(MAX_CLIENT_SEND_CHARS * 0.45);
  const midLen = Math.floor(MAX_CLIENT_SEND_CHARS * 0.30);
  const tailLen = MAX_CLIENT_SEND_CHARS - headLen - midLen;

  const head = trimmed.slice(0, headLen);
  const midStart = Math.max(headLen, Math.floor((trimmed.length - midLen) / 2));
  const mid = trimmed.slice(midStart, midStart + midLen);
  const tail = trimmed.slice(Math.max(midStart + midLen, trimmed.length - tailLen));

  return [
    head,
    '\n\n[... middle excerpt from uploaded chapters ...]\n\n',
    mid,
    '\n\n[... closing excerpt from uploaded chapters ...]\n\n',
    tail,
  ].join('');
}

interface RawGeneratedBlock {
  blockId: string;
  headingPrompt: string;
  passage?: string;
  subItems?: Array<{
    prompt: string;
    answer: string;
    orPrompt?: string;
    orAnswer?: string;
    options?: { A: string; B: string; C: string; D: string };
    correctOption?: string;
  }>;
  modelAnswer?: string;
}

const DETECT_CACHE_KEY = 'apg_detect_cache_v1';
const memoryDetectCache = new Map<string, SubjectDetectionResult>();

function computeDetectFingerprint(
  files: Array<{ fileName: string; snippet: string }>
): string {
  const raw = files
    .map((f) => `${f.fileName}::${f.snippet.slice(0, 3000)}`)
    .join('\n---\n');
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fp_${(hash >>> 0).toString(36)}_${raw.length}`;
}

function readLocalDetectCache(fp: string): SubjectDetectionResult | null {
  if (memoryDetectCache.has(fp)) {
    return memoryDetectCache.get(fp) || null;
  }
  try {
    const raw = localStorage.getItem(DETECT_CACHE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, SubjectDetectionResult>;
    if (map && map[fp]) {
      memoryDetectCache.set(fp, map[fp]);
      return map[fp];
    }
  } catch {
    // ignore cache read error
  }
  return null;
}

function writeLocalDetectCache(fp: string, result: SubjectDetectionResult): void {
  memoryDetectCache.set(fp, result);
  try {
    const raw = localStorage.getItem(DETECT_CACHE_KEY);
    const map: Record<string, SubjectDetectionResult> = raw ? JSON.parse(raw) : {};
    const keys = Object.keys(map);
    if (keys.length >= 20) {
      delete map[keys[0]];
    }
    map[fp] = result;
    localStorage.setItem(DETECT_CACHE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export async function detectSubjectFromFiles(
  files: Array<{ fileId?: string; fileName: string; content: string }>,
  forceRefresh = false
): Promise<SubjectDetectionResult> {
  const snippets = files
    .map((f) => ({
      fileId: f.fileId,
      fileName: f.fileName,
      snippet: f.content.trim().slice(0, 3000),
    }))
    .filter((f) => f.snippet.length > 0);

  if (snippets.length === 0) {
    throw new Error('No readable text available to detect subject.');
  }

  const fingerprint = computeDetectFingerprint(snippets);
  if (!forceRefresh) {
    const cached = readLocalDetectCache(fingerprint);
    if (cached) {
      return {
        ...cached,
        fileDetections: cached.fileDetections?.map((fd, idx) => ({
          ...fd,
          fileId: snippets[idx]?.fileId || fd.fileId,
        })),
      };
    }
  }

  const detected = await postApiJson<SubjectDetectionResult>(
    '/api/gemini/detect-subject',
    { files: snippets }
  );

  writeLocalDetectCache(fingerprint, detected);
  return detected;
}

export interface LearnedPatternResult {
  profileName: string;
  category: SubjectCategory;
  language: PaperLanguage;
  subjectHint: string;
  defaultTotalMarks: number;
  defaultTimeAllowed: string;
  summary: string;
  sections: PaperSectionConfig[];
}

export async function learnPatternFromSampleText(
  sampleText: string,
  fileName: string
): Promise<LearnedPatternResult> {
  return postApiJson<LearnedPatternResult>('/api/gemini/learn-pattern', {
    sampleText,
    fileName,
  });
}

export interface RawChapterSplitMarker {
  title: string;
  startMarker: string;
  endMarker: string;
}

const SPLIT_CACHE_KEY = 'apg_split_cache_v1';
const memorySplitCache = new Map<string, RawChapterSplitMarker[]>();

function computeSplitFingerprint(text: string, fileName?: string): string {
  const sample = `${fileName || ''}::${text.length}::${text.slice(0, 4000)}::${text.slice(-2000)}`;
  let hash = 2166136261;
  for (let i = 0; i < sample.length; i++) {
    hash ^= sample.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `sp_${(hash >>> 0).toString(36)}_${text.length}`;
}

export async function splitTextIntoChapters(
  sourceText: string,
  fileName?: string,
  forceRefresh = false
): Promise<RawChapterSplitMarker[]> {
  const trimmed = sourceText.trim();
  if (!trimmed) return [];

  const fp = computeSplitFingerprint(trimmed, fileName);
  if (!forceRefresh) {
    if (memorySplitCache.has(fp)) {
      return memorySplitCache.get(fp) || [];
    }
    try {
      const raw = localStorage.getItem(SPLIT_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, RawChapterSplitMarker[]>;
        if (parsed && Array.isArray(parsed[fp]) && parsed[fp].length > 0) {
          memorySplitCache.set(fp, parsed[fp]);
          return parsed[fp];
        }
      }
    } catch {
      // ignore localStorage read error
    }
  }

  const res = await postApiJson<{ chapters?: RawChapterSplitMarker[] }>(
    '/api/gemini/split-chapters',
    {
      sourceText: prepareClientSourceText(trimmed),
      fileName,
    }
  );
  const chapters = Array.isArray(res.chapters) ? res.chapters : [];

  if (chapters.length > 0) {
    memorySplitCache.set(fp, chapters);
    try {
      const raw = localStorage.getItem(SPLIT_CACHE_KEY);
      const map: Record<string, RawChapterSplitMarker[]> = raw ? JSON.parse(raw) : {};
      const keys = Object.keys(map);
      if (keys.length >= 15) {
        delete map[keys[0]];
      }
      map[fp] = chapters;
      localStorage.setItem(SPLIT_CACHE_KEY, JSON.stringify(map));
    } catch {
      // ignore quota error
    }
  }

  return chapters;
}

export async function generateChapterPortion(options: {
  chapterId: string;
  chapterTitle: string;
  chapterText: string;
  portionType: QuestionBlockType;
  cell: ChapterPortionCell;
  questionNumber: number;
  config: PaperConfig;
  avoidPrompts?: string[];
}): Promise<GeneratedQuestionBlock> {
  const {
    chapterId,
    chapterTitle,
    chapterText,
    portionType,
    cell,
    questionNumber,
    config,
    avoidPrompts = [],
  } = options;

  const isPoolType =
    portionType === 'shortQuestions' ||
    portionType === 'longQuestions' ||
    portionType === 'scienceReasons' ||
    portionType === 'numericalProblems' ||
    portionType === 'referenceContext' ||
    portionType === 'diagramLabel' ||
    portionType === 'composition';

  const attemptCount = isPoolType
    ? Math.max(1, Math.min(cell.count, cell.attemptCount || cell.count))
    : undefined;
  const effectiveMultiplier = attemptCount ?? cell.count;
  const totalMarks = roundScore(effectiveMultiplier * Math.max(0.5, cell.marksPerQuestion));

  const blockId = `ch-${chapterId}-${portionType}`;
  const blockCfg: QuestionBlockConfig = {
    id: blockId,
    type: portionType,
    itemCount: portionType === 'centralIdea' ? 1 : Math.max(1, cell.count),
    attemptCount,
    hasOrChoice: Boolean(cell.hasOrChoice),
    totalMarks,
    lineLimit: cell.lineLimit ?? 0,
  };

  const res = await postApiJson<{ block?: RawGeneratedBlock }>(
    '/api/gemini/chapter-portion',
    {
      chapterTitle,
      chapterText: prepareClientSourceText(chapterText),
      config,
      block: blockCfg,
      questionNumber,
      avoidPrompts: avoidPrompts.slice(-60),
    }
  );

  return hydrateGeneratedBlock(blockCfg, res.block, questionNumber);
}

export function syncPaperLegacyCollections(
  meta: PaperConfig,
  sections: GeneratedSection[]
): {
  objective: PaperData['objective'];
  subjective: PaperData['subjective'];
} {
  const mcqs: McqQuestion[] = [];
  const fillInTheBlanks: FillBlankQuestion[] = [];
  const trueFalse: TrueFalseQuestion[] = [];
  const shortQuestions: SubjectiveQuestion[] = [];
  const longQuestions: SubjectiveQuestion[] = [];

  for (const sec of sections) {
    for (const blk of sec.blocks) {
      if (blk.type === 'mcqs') {
        const eachMark =
          blk.subItems.length > 0
            ? roundScore(blk.totalMarks / blk.subItems.length)
            : 1;
        blk.subItems.forEach((item, i) => {
          mcqs.push({
            id: item.id || `${blk.id}-mcq-${i}`,
            question: item.prompt,
            options: item.options || { A: '', B: '', C: '', D: '' },
            correctOption: normalizeCorrectOption(item.correctOption || item.answer),
            marks: eachMark,
          });
        });
      } else if (blk.type === 'fillInTheBlanks') {
        const eachMark =
          blk.subItems.length > 0
            ? roundScore(blk.totalMarks / blk.subItems.length)
            : 1;
        blk.subItems.forEach((item, i) => {
          fillInTheBlanks.push({
            id: item.id || `${blk.id}-fib-${i}`,
            question: item.prompt,
            answer: item.answer,
            marks: eachMark,
          });
        });
      } else if (blk.type === 'trueFalse') {
        const eachMark =
          blk.subItems.length > 0
            ? roundScore(blk.totalMarks / blk.subItems.length)
            : 1;
        blk.subItems.forEach((item, i) => {
          trueFalse.push({
            id: item.id || `${blk.id}-tf-${i}`,
            statement: item.prompt,
            answer: item.answer,
            marks: eachMark,
          });
        });
      } else if (blk.type === 'shortQuestions' || blk.type === 'scienceReasons') {
        const denom = Math.max(1, blk.attemptCount || blk.subItems.length);
        const eachMark = roundScore(blk.totalMarks / denom);
        blk.subItems.forEach((item, i) => {
          shortQuestions.push({
            id: item.id || `${blk.id}-sq-${i}`,
            question: item.prompt,
            answer: item.answer,
            marks: eachMark,
          });
        });
      } else if (
        blk.type === 'longQuestions' ||
        blk.type === 'numericalProblems' ||
        blk.type === 'referenceContext' ||
        blk.type === 'diagramLabel' ||
        blk.type === 'composition'
      ) {
        const denom = Math.max(1, blk.attemptCount || blk.subItems.length);
        const eachMark = roundScore(blk.totalMarks / denom);
        blk.subItems.forEach((item, i) => {
          longQuestions.push({
            id: item.id || `${blk.id}-lq-${i}`,
            question: item.orPrompt ? `${item.prompt} OR ${item.orPrompt}` : item.prompt,
            answer: item.orAnswer
              ? `${item.answer} | OR: ${item.orAnswer}`
              : item.answer,
            marks: eachMark,
          });
        });
      }
    }
  }

  void meta;

  return {
    objective: { mcqs, fillInTheBlanks, trueFalse },
    subjective: { shortQuestions, longQuestions },
  };
}

function hydrateGeneratedBlock(
  cfg: QuestionBlockConfig,
  raw: RawGeneratedBlock | undefined,
  questionNumber: number
): GeneratedQuestionBlock {
  const rawSubItems = (raw?.subItems || []).slice(
    0,
    cfg.type === 'centralIdea' ? 0 : Math.max(1, cfg.itemCount)
  );

  return {
    id: cfg.id,
    type: cfg.type,
    questionNumber,
    headingPrompt:
      (cfg.customHeading || '').trim() ||
      (raw?.headingPrompt || '').trim() ||
      '',
    passage: raw?.passage ? raw.passage.trim() : undefined,
    attemptCount: cfg.attemptCount,
    hasOrChoice: cfg.hasOrChoice,
    lineLimit: cfg.lineLimit,
    totalMarks: cfg.totalMarks,
    modelAnswer: raw?.modelAnswer ? raw.modelAnswer.trim() : undefined,
    subItems: rawSubItems.map((it, idx) => ({
      id: `${cfg.id}-item-${idx}-${Date.now()}`,
      prompt: (it.prompt || '').trim(),
      answer: (it.answer || '').trim(),
      ...(it.orPrompt?.trim() ? { orPrompt: it.orPrompt.trim() } : {}),
      ...(it.orAnswer?.trim() ? { orAnswer: it.orAnswer.trim() } : {}),
      options: it.options,
      correctOption: it.correctOption
        ? normalizeCorrectOption(it.correctOption)
        : undefined,
    })),
  };
}

export function validateGeneratedPaper(paper: PaperData): {
  paper: PaperData;
  issues: PaperValidationIssue[];
} {
  const issues: PaperValidationIssue[] = [];
  let updatedMeta = { ...paper.meta };
  let sections = paper.sections ? [...paper.sections] : undefined;

  // 1. Language & RTL/LTR direction consistency
  const expectsRtl =
    updatedMeta.language === 'Urdu' || updatedMeta.language === 'Sindhi';
  if (updatedMeta.language === 'Sindhi' && updatedMeta.direction !== 'rtl') {
    updatedMeta.direction = 'rtl';
    issues.push({
      id: 'val-dir-sindhi',
      severity: 'fixed',
      message: 'Adjusted text direction to RTL for Sindhi paper.',
    });
  } else if (
    !expectsRtl &&
    updatedMeta.language === 'English' &&
    updatedMeta.direction === 'rtl'
  ) {
    updatedMeta.direction = 'ltr';
    issues.push({
      id: 'val-dir-eng',
      severity: 'fixed',
      message: 'Adjusted text direction to LTR for English paper.',
    });
  }

  if (sections && sections.length > 0) {
    const seenPrompts = new Set<string>();
    let duplicateCount = 0;
    let mcqFixedCount = 0;
    let lineLimitFixedCount = 0;
    let totalBlockMarks = 0;

    sections = sections.map((sec) => ({
      ...sec,
      blocks: sec.blocks.map((blk) => {
        totalBlockMarks += Number(blk.totalMarks) || 0;
        let nextLineLimit = blk.lineLimit ?? 0;

        if (
          updatedMeta.category === 'linguistic' &&
          (blk.type === 'shortQuestions' ||
            blk.type === 'longQuestions' ||
            blk.type === 'centralIdea' ||
            blk.type === 'composition') &&
          nextLineLimit <= 0
        ) {
          nextLineLimit = suggestLineLimitForMarks(
            blk.type,
            blk.totalMarks,
            blk.subItems.length || 1,
            blk.attemptCount
          );
          if (nextLineLimit <= 0) {
            nextLineLimit = blk.type === 'shortQuestions' ? 4 : 8;
          }
          lineLimitFixedCount += 1;
        }

        const nextSubItems = blk.subItems.map((it) => {
          const normKey = it.prompt.trim().toLowerCase().replace(/\s+/g, ' ');
          if (normKey.length > 8) {
            if (seenPrompts.has(normKey)) {
              duplicateCount += 1;
            } else {
              seenPrompts.add(normKey);
            }
          }

          if (blk.type === 'mcqs') {
            const validOpt = ['A', 'B', 'C', 'D'].includes(
              (it.correctOption || '').toUpperCase()
            )
              ? (it.correctOption!.toUpperCase() as 'A' | 'B' | 'C' | 'D')
              : normalizeCorrectOption(it.answer);
            const opts = it.options || { A: '', B: '', C: '', D: '' };
            if (!it.correctOption || validOpt !== it.correctOption) {
              mcqFixedCount += 1;
            }
            return {
              ...it,
              options: {
                A: opts.A || 'Option A',
                B: opts.B || 'Option B',
                C: opts.C || 'Option C',
                D: opts.D || 'Option D',
              },
              correctOption: validOpt,
              answer: validOpt,
            };
          }

          return it;
        });

        return {
          ...blk,
          lineLimit: nextLineLimit,
          subItems: nextSubItems,
        };
      }),
    }));

    const targetW = Number(updatedMeta.marksBox?.w ?? updatedMeta.totalMarks) || 0;
    if (Math.abs(totalBlockMarks - targetW) >= 0.01) {
      updatedMeta = {
        ...updatedMeta,
        totalMarks: totalBlockMarks,
        marksBox: {
          ...(updatedMeta.marksBox || { hw: 10, r: 10, w: totalBlockMarks, t: totalBlockMarks + 20 }),
          w: totalBlockMarks,
          t:
            (updatedMeta.marksBox?.hw ?? 0) +
            (updatedMeta.marksBox?.r ?? 0) +
            totalBlockMarks,
        },
      };
      issues.push({
        id: 'val-marks-sync',
        severity: 'fixed',
        message: `Synced Written marks (W) to ${totalBlockMarks} to match the sum of section questions.`,
      });
    }

    if (lineLimitFixedCount > 0) {
      issues.push({
        id: 'val-line-limits',
        severity: 'fixed',
        message: `Added default line limits to ${lineLimitFixedCount} linguistic question block(s).`,
      });
    }
    if (mcqFixedCount > 0) {
      issues.push({
        id: 'val-mcq-opts',
        severity: 'fixed',
        message: `Normalized ${mcqFixedCount} MCQ answer key option(s) to A–D.`,
      });
    }
    if (duplicateCount > 0) {
      issues.push({
        id: 'val-dupes',
        severity: 'warning',
        message: `Detected ${duplicateCount} similar/repeated prompt(s) across blocks — use the regenerate button on any block to swap.`,
      });
    }
  }

  const syncedCollections = sections
    ? syncPaperLegacyCollections(updatedMeta, sections)
    : { objective: paper.objective, subjective: paper.subjective };

  const validatedPaper: PaperData = {
    meta: updatedMeta,
    sections,
    validationIssues: issues,
    ...syncedCollections,
  };

  return { paper: validatedPaper, issues };
}

export async function generateExamPaper(
  sourceText: string,
  config: PaperConfig,
  onProgress?: (status: string) => void
): Promise<PaperData> {
  if (!sourceText.trim()) {
    throw new Error(
      'Source text is empty. Please upload a file or paste chapter notes first.'
    );
  }

  const syncedConfig = syncLegacyCountsFromSections(config);
  const safeSourceText = prepareClientSourceText(sourceText);

  const breakdown = calculateMarksBreakdown(syncedConfig);
  if (!breakdown.matchesTarget) {
    throw new Error(
      `Marks total (${breakdown.grandSum}) must match Written marks W (${breakdown.targetWritten}) exactly.`
    );
  }

  // Strict section-by-section sequential generation (avoids cross-section repetition)
  if (Array.isArray(syncedConfig.sections) && syncedConfig.sections.length > 0) {
    const activeSections = syncedConfig.sections.filter(
      (s) => Array.isArray(s.blocks) && s.blocks.length > 0
    );
    if (activeSections.length === 0) {
      throw new Error('Please add at least one question block before generating.');
    }

    const rawMap = new Map<string, RawGeneratedBlock>();
    const accumulatedPrompts: string[] = [];
    let runningStart = 1;

    for (let i = 0; i < activeSections.length; i++) {
      const sec: PaperSectionConfig & { startQuestionNumber?: number } = {
        ...activeSections[i],
        startQuestionNumber: runningStart,
      };
      onProgress?.(
        `Generating Section ${i + 1} of ${activeSections.length}: ${
          sec.title || `Part ${i + 1}`
        }...`
      );

      const res = await postApiJson<{ blocks?: RawGeneratedBlock[] }>(
        '/api/gemini/paper-sections',
        {
          sourceText: safeSourceText,
          config: syncedConfig,
          sections: [sec],
          avoidPrompts: accumulatedPrompts.slice(-50),
        }
      );

      (res.blocks || []).forEach((b) => {
        if (b?.blockId) {
          rawMap.set(b.blockId, b);
          (b.subItems || []).forEach((si) => {
            if (si?.prompt?.trim()) {
              accumulatedPrompts.push(si.prompt.trim().slice(0, 120));
            }
          });
        }
      });

      runningStart += sec.blocks.length;
    }

    onProgress?.('Validating marks, uniqueness, and formatting...');

    let questionNumber = 1;
    const generatedSections: GeneratedSection[] = syncedConfig.sections.map((sec) => ({
      id: sec.id,
      title: sec.title,
      blocks: sec.blocks.map((blkCfg) => {
        const block = hydrateGeneratedBlock(
          blkCfg,
          rawMap.get(blkCfg.id),
          questionNumber
        );
        questionNumber += 1;
        return block;
      }),
    }));

    const { objective, subjective } = syncPaperLegacyCollections(
      syncedConfig,
      generatedSections
    );

    const { paper: validated } = validateGeneratedPaper({
      meta: syncedConfig,
      sections: generatedSections,
      objective,
      subjective,
    });

    return validated;
  }

  const hasObj = config.paperType === 'Objective only' || config.paperType === 'Both';
  const hasSubj = config.paperType === 'Subjective only' || config.paperType === 'Both';

  const mcqCount = hasObj ? Math.max(0, Number(config.mcqCount) || 0) : 0;
  const fibCount = hasObj ? Math.max(0, Number(config.fibCount) || 0) : 0;
  const tfCount = hasObj ? Math.max(0, Number(config.tfCount) || 0) : 0;
  const shortTotal = hasSubj ? Math.max(0, Number(config.shortTotal) || 0) : 0;
  const longTotal = hasSubj ? Math.max(0, Number(config.longTotal) || 0) : 0;

  const totalQuestions = mcqCount + fibCount + tfCount + shortTotal + longTotal;
  if (totalQuestions === 0) {
    throw new Error('Please configure at least one question to generate.');
  }

  const shouldSplit = totalQuestions > 40;

  if (!shouldSplit) {
    onProgress?.('Generating exam paper from your notes...');
    try {
      return await generateSingleCallPaper(safeSourceText, config, {
        mcqCount,
        fibCount,
        tfCount,
        shortTotal,
        longTotal,
      });
    } catch (singleCallErr) {
      const status =
        singleCallErr instanceof ApiRequestError ? singleCallErr.status : 0;
      const isNonFallbackStatus =
        status === 429 ||
        status === 503 ||
        status === 404 ||
        status === 403 ||
        status === 401 ||
        status === 400 ||
        status === 500;
      const activeSections =
        (mcqCount > 0 ? 1 : 0) +
        (fibCount + tfCount > 0 ? 1 : 0) +
        (shortTotal > 0 ? 1 : 0) +
        (longTotal > 0 ? 1 : 0);
      if (isNonFallbackStatus || activeSections <= 1) {
        throw singleCallErr;
      }
      console.warn(
        '[Auto Paper Generator] Combined paper call failed; falling back to section-by-section generation.',
        singleCallErr
      );
    }
  }

  const mergedMcqs: McqQuestion[] = [];
  if (mcqCount > 0) {
    const batchSize = 15;
    let remaining = mcqCount;
    let batchNum = 1;
    while (remaining > 0) {
      const currentCount = Math.min(remaining, batchSize);
      onProgress?.(
        mcqCount > batchSize
          ? `Generating MCQs (batch ${batchNum})...`
          : 'Generating MCQs...'
      );
      const batch = await generateMcqBatch(
        safeSourceText,
        config,
        currentCount,
        mergedMcqs.map((m) => m.question)
      );
      mergedMcqs.push(...batch);
      remaining -= currentCount;
      batchNum++;
    }
  }

  let fillInTheBlanks: FillBlankQuestion[] = [];
  let trueFalse: TrueFalseQuestion[] = [];
  if (fibCount > 0 || tfCount > 0) {
    onProgress?.('Generating Fill-in-the-Blanks & True/False...');
    const objRest = await generateFibAndTfSection(
      safeSourceText,
      config,
      fibCount,
      tfCount
    );
    fillInTheBlanks = objRest.fillInTheBlanks;
    trueFalse = objRest.trueFalse;
  }

  let shortQuestions: SubjectiveQuestion[] = [];
  if (shortTotal > 0) {
    onProgress?.('Generating Short Questions...');
    shortQuestions = await generateSubjectiveSection(
      safeSourceText,
      config,
      'short',
      shortTotal
    );
  }

  let longQuestions: SubjectiveQuestion[] = [];
  if (longTotal > 0) {
    onProgress?.('Generating Long Questions...');
    longQuestions = await generateSubjectiveSection(
      safeSourceText,
      config,
      'long',
      longTotal
    );
  }

  return {
    meta: { ...config },
    objective: {
      mcqs: mergedMcqs,
      fillInTheBlanks,
      trueFalse,
    },
    subjective: {
      shortQuestions,
      longQuestions,
    },
  };
}

export async function regenerateSingleBlock(options: {
  sourceText: string;
  config: PaperConfig;
  sectionTitle: string;
  block: GeneratedQuestionBlock;
}): Promise<GeneratedQuestionBlock> {
  const { sourceText, config, sectionTitle, block } = options;
  const blockCfg: QuestionBlockConfig = {
    id: block.id,
    type: block.type,
    customHeading: block.headingPrompt,
    itemCount: Math.max(1, block.subItems.length || 1),
    attemptCount: block.attemptCount,
    hasOrChoice: block.hasOrChoice,
    totalMarks: block.totalMarks,
    lineLimit: block.lineLimit,
  };
  const existingPrompts = block.subItems.map((it) => it.prompt).filter(Boolean);
  if (block.passage) existingPrompts.push(block.passage.slice(0, 120));

  const raw = await postApiJson<RawGeneratedBlock>('/api/gemini/regenerate-block', {
    sourceText: prepareClientSourceText(sourceText),
    config,
    sectionTitle,
    questionNumber: block.questionNumber,
    block: blockCfg,
    existingPrompts,
  });

  return hydrateGeneratedBlock(
    { ...blockCfg, customHeading: undefined },
    raw,
    block.questionNumber
  );
}

export async function regenerateSinglePaperQuestion(
  sourceText: string,
  config: PaperConfig,
  category: QuestionCategory,
  existingQuestions: string[]
): Promise<Record<string, unknown>> {
  return postApiJson<Record<string, unknown>>('/api/gemini/regenerate-question', {
    sourceText: prepareClientSourceText(sourceText),
    config,
    category,
    existingQuestions,
  });
}

export async function extractPdfTextWithGeminiVision(options: {
  fileName: string;
  mimeType?: string;
  base64Data?: string;
  images?: Array<{ mimeType: string; base64Data: string }>;
}): Promise<string> {
  const data = await postApiJson<{ text?: string }>('/api/gemini/extract-pdf', options);
  const extracted = (data.text || '').trim();
  if (!extracted) {
    throw new Error(
      `Gemini Vision could not find any readable text in "${options.fileName}". Please check if the scanned pages are clear.`
    );
  }
  return extracted;
}

export async function readObjectiveSheetWithVision(
  pages: SheetPageImage[],
  paper: PaperData
): Promise<ObjectiveVisionResult> {
  if (pages.length === 0) {
    throw new Error('Please upload a photo or PDF of the filled objective answer sheet.');
  }

  return postApiJson<ObjectiveVisionResult>('/api/gemini/check-objective-sheet', {
    pages,
    meta: paper.meta,
    counts: {
      mcqCount: paper.objective.mcqs.length,
      tfCount: paper.objective.trueFalse.length,
      fibCount: paper.objective.fillInTheBlanks.length,
    },
  });
}

export async function gradeSubjectiveSheetsWithVision(
  pages: SheetPageImage[],
  paper: PaperData,
  onProgress?: (msg: string) => void
): Promise<{
  detectedName: string;
  detectedRollNo: string;
  entries: SubjectiveGradeEntry[];
}> {
  if (pages.length === 0) {
    throw new Error(
      'Please upload at least one photo or PDF of the student answer sheet.'
    );
  }

  const allTargets: Array<{
    questionKey: string;
    section: 'short' | 'long';
    questionIndex: number;
    questionText: string;
    answerKey: string;
    maxMarks: number;
  }> = [
    ...paper.subjective.shortQuestions.map((sq, idx) => ({
      questionKey: `short-${idx}`,
      section: 'short' as const,
      questionIndex: idx,
      questionText: sq.question,
      answerKey: sq.answer,
      maxMarks: Number(sq.marks) || Number(paper.meta.shortMarks),
    })),
    ...paper.subjective.longQuestions.map((lq, idx) => ({
      questionKey: `long-${idx}`,
      section: 'long' as const,
      questionIndex: idx,
      questionText: lq.question,
      answerKey: lq.answer,
      maxMarks: Number(lq.marks) || Number(paper.meta.longMarks),
    })),
  ];

  if (allTargets.length === 0) {
    return { detectedName: '', detectedRollNo: '', entries: [] };
  }

  const rawByKey = new Map<string, RawSubjectiveGradeItem>();
  let detectedName = '';
  let detectedRollNo = '';

  const shouldSplit = allTargets.length > 16;
  if (!shouldSplit) {
    onProgress?.('Reading handwritten answers and grading with Gemini Vision...');
    const res = await postApiJson<{
      studentName: string;
      rollNo: string;
      items: RawSubjectiveGradeItem[];
    }>('/api/gemini/grade-subjective-batch', {
      pages,
      meta: paper.meta,
      targets: allTargets,
    });
    detectedName = res.studentName;
    detectedRollNo = res.rollNo;
    res.items.forEach((it) => rawByKey.set(it.questionKey, it));
  } else {
    const shortTargets = allTargets.filter((t) => t.section === 'short');
    const longTargets = allTargets.filter((t) => t.section === 'long');

    if (shortTargets.length > 0) {
      onProgress?.('Reading & grading Short Questions...');
      const res = await postApiJson<{
        studentName: string;
        rollNo: string;
        items: RawSubjectiveGradeItem[];
      }>('/api/gemini/grade-subjective-batch', {
        pages,
        meta: paper.meta,
        targets: shortTargets,
      });
      if (res.studentName) detectedName = res.studentName;
      if (res.rollNo) detectedRollNo = res.rollNo;
      res.items.forEach((it) => rawByKey.set(it.questionKey, it));
    }
    if (longTargets.length > 0) {
      onProgress?.('Reading & grading Long Questions...');
      const res = await postApiJson<{
        studentName: string;
        rollNo: string;
        items: RawSubjectiveGradeItem[];
      }>('/api/gemini/grade-subjective-batch', {
        pages,
        meta: paper.meta,
        targets: longTargets,
      });
      if (!detectedName && res.studentName) detectedName = res.studentName;
      if (!detectedRollNo && res.rollNo) detectedRollNo = res.rollNo;
      res.items.forEach((it) => rawByKey.set(it.questionKey, it));
    }
  }

  const entries: SubjectiveGradeEntry[] = allTargets.map((t) => {
    const found = rawByKey.get(t.questionKey);
    const extracted = (found?.extractedAnswer || '').trim();
    const attempted = Boolean(found?.attempted && extracted.length > 0);
    const clampedMarks = attempted
      ? roundScore(Math.min(Math.max(0, Number(found?.marksObtained) || 0), t.maxMarks))
      : 0;
    const pageIdx = Math.min(
      Math.max(1, Number(found?.pageIndex) || 1),
      pages.length
    );

    return {
      questionKey: t.questionKey,
      section: t.section,
      questionIndex: t.questionIndex,
      questionText: t.questionText,
      answerKey: t.answerKey,
      extractedAnswer: extracted,
      attempted,
      marksObtained: clampedMarks,
      maxMarks: t.maxMarks,
      reason:
        (found?.reason || '').trim() ||
        (attempted ? 'Graded against official answer key.' : 'Not attempted by student.'),
      confidence: !attempted || found?.confidence === 'low' ? 'low' : 'high',
      pageIndex: pageIdx,
    };
  });

  return { detectedName, detectedRollNo, entries };
}

export async function recheckSingleSubjectiveAnswer(
  pages: SheetPageImage[],
  paper: PaperData,
  entry: SubjectiveGradeEntry
): Promise<SubjectiveGradeEntry> {
  const res = await postApiJson<{
    attempted: boolean;
    extractedAnswer: string;
    marksObtained: number;
    reason: string;
    confidence: string;
    pageIndex: number;
  }>('/api/gemini/recheck-subjective', {
    pages,
    meta: paper.meta,
    entry,
  });

  const extracted = (res.extractedAnswer || '').trim();
  const attempted = Boolean(res.attempted && extracted.length > 0);
  const clampedMarks = attempted
    ? roundScore(Math.min(Math.max(0, Number(res.marksObtained) || 0), entry.maxMarks))
    : 0;

  return {
    ...entry,
    attempted,
    extractedAnswer: extracted,
    marksObtained: clampedMarks,
    reason: (res.reason || '').trim() || entry.reason,
    confidence: !attempted || res.confidence === 'low' ? 'low' : 'high',
    pageIndex: Math.min(
      Math.max(1, Number(res.pageIndex) || entry.pageIndex),
      Math.max(1, pages.length)
    ),
  };
}
