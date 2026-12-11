import {
  calculateMarksBreakdown,
  roundScore,
  syncLegacyCountsFromSections,
  type FillBlankQuestion,
  type GeneratedQuestionBlock,
  type GeneratedSection,
  type McqQuestion,
  type PaperConfig,
  type PaperData,
  type PaperSectionConfig,
  type QuestionBlockConfig,
  type QuestionCategory,
  type SheetPageImage,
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
    options?: { A: string; B: string; C: string; D: string };
    correctOption?: string;
  }>;
  modelAnswer?: string;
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
      } else if (blk.type === 'shortQuestions') {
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
      } else if (blk.type === 'longQuestions') {
        const denom = Math.max(1, blk.attemptCount || blk.subItems.length);
        const eachMark = roundScore(blk.totalMarks / denom);
        blk.subItems.forEach((item, i) => {
          longQuestions.push({
            id: item.id || `${blk.id}-lq-${i}`,
            question: item.prompt,
            answer: item.answer,
            marks: eachMark,
          });
        });
      }
    }
  }

  // Fallback for older objective/subjective meta sync if needed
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
    lineLimit: cfg.lineLimit,
    totalMarks: cfg.totalMarks,
    modelAnswer: raw?.modelAnswer ? raw.modelAnswer.trim() : undefined,
    subItems: rawSubItems.map((it, idx) => ({
      id: `${cfg.id}-item-${idx}-${Date.now()}`,
      prompt: (it.prompt || '').trim(),
      answer: (it.answer || '').trim(),
      options: it.options,
      correctOption: it.correctOption
        ? normalizeCorrectOption(it.correctOption)
        : undefined,
    })),
  };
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

  // New section-based generation path
  if (Array.isArray(syncedConfig.sections) && syncedConfig.sections.length > 0) {
    const allBlocks = syncedConfig.sections.flatMap((s) => s.blocks || []);
    if (allBlocks.length === 0) {
      throw new Error('Please add at least one question block before generating.');
    }

    const totalItems = allBlocks.reduce((sum, b) => sum + (b.itemCount || 1), 0);
    const rawMap = new Map<string, RawGeneratedBlock>();

    if (allBlocks.length <= 10 && totalItems <= 50) {
      onProgress?.('Generating sections and questions from your notes...');
      const res = await postApiJson<{ blocks?: RawGeneratedBlock[] }>(
        '/api/gemini/paper-sections',
        {
          sourceText: safeSourceText,
          config: syncedConfig,
          sections: syncedConfig.sections,
        }
      );
      (res.blocks || []).forEach((b) => {
        if (b?.blockId) rawMap.set(b.blockId, b);
      });
    } else {
      let runningStart = 1;
      for (let i = 0; i < syncedConfig.sections.length; i++) {
        const sec: PaperSectionConfig & { startQuestionNumber?: number } = {
          ...syncedConfig.sections[i],
          startQuestionNumber: runningStart,
        };
        if (sec.blocks.length === 0) continue;
        onProgress?.(
          `Generating ${sec.title || `Section ${i + 1}`} (${i + 1}/${
            syncedConfig.sections.length
          })...`
        );
        const res = await postApiJson<{ blocks?: RawGeneratedBlock[] }>(
          '/api/gemini/paper-sections',
          {
            sourceText: safeSourceText,
            config: syncedConfig,
            sections: [sec],
          }
        );
        (res.blocks || []).forEach((b) => {
          if (b?.blockId) rawMap.set(b.blockId, b);
        });
        runningStart += sec.blocks.length;
      }
    }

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

    return {
      meta: syncedConfig,
      sections: generatedSections,
      objective,
      subjective,
    };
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
