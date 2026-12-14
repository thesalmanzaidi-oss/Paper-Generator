import {
  getBlockTypeMeta,
  roundScore,
  suggestLineLimitForMarks,
  type ChapterItem,
  type ChapterPortionCell,
  type ChapterPortionPlan,
  type GeneratedQuestionBlock,
  type GeneratedSection,
  type MarksBox,
  type PaperConfig,
  type PaperData,
  type PaperLanguage,
  type PortionGenerationTask,
  type QuestionBlockType,
  type SavedBlueprint,
  type SubjectCategory,
  type UploadedTextFile,
} from '../types/paper';
import {
  syncPaperLegacyCollections,
  validateGeneratedPaper,
  type RawChapterSplitMarker,
} from '../services/geminiService';

export const DEFAULT_LINGUISTIC_PORTIONS: QuestionBlockType[] = [
  'comprehension',
  'centralIdea',
  'wordMeanings',
  'makeSentences',
  'proverbs',
  'plurals',
  'sentenceTypes',
  'tensesGrammar',
  'translation',
  'composition',
  'shortQuestions',
  'longQuestions',
  'mcqs',
  'trueFalse',
  'fillInTheBlanks',
];

export const DEFAULT_GENERAL_PORTIONS: QuestionBlockType[] = [
  'mcqs',
  'trueFalse',
  'fillInTheBlanks',
  'matchColumns',
  'shortQuestions',
  'longQuestions',
  'numericalProblems',
  'diagramLabel',
  'scienceReasons',
];

const OBJECTIVE_PORTIONS = new Set<QuestionBlockType>([
  'mcqs',
  'fillInTheBlanks',
  'trueFalse',
  'matchColumns',
]);

const POOL_PORTIONS = new Set<QuestionBlockType>([
  'shortQuestions',
  'longQuestions',
  'scienceReasons',
  'numericalProblems',
  'referenceContext',
  'diagramLabel',
  'composition',
]);

const GRAMMAR_PORTIONS = new Set<QuestionBlockType>([
  'makeSentences',
  'proverbs',
  'plurals',
  'sentenceTypes',
  'synonymsAntonyms',
  'translation',
  'tensesGrammar',
  'composition',
]);

export function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export function cleanFileChapterTitle(fileName: string): string {
  return (
    fileName
      .replace(/\.(txt|docx|pdf)$/i, '')
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'Chapter 1'
  );
}

export function createChapterItem(
  title: string,
  text: string,
  sourceFileName?: string
): ChapterItem {
  const cleanText = text.trim();
  return {
    id: `ch-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: title.trim() || 'Untitled Chapter',
    text: cleanText,
    sourceFileName,
    wordCount: countWords(cleanText),
    charCount: cleanText.length,
  };
}

export function buildDefaultChaptersFromSources(
  uploadedFiles: UploadedTextFile[],
  pastedText: string
): ChapterItem[] {
  const list: ChapterItem[] = [];
  for (const file of uploadedFiles) {
    if (file.status === 'ready' && file.content.trim()) {
      list.push(
        createChapterItem(
          cleanFileChapterTitle(file.name),
          file.content,
          file.name
        )
      );
    }
  }
  if (pastedText.trim()) {
    list.push(createChapterItem('Pasted Notes', pastedText, 'Pasted Text'));
  }
  return list;
}

function findMarkerIndex(
  haystack: string,
  marker: string,
  fromIndex: number
): number {
  const cleaned = marker.trim();
  if (!cleaned) return -1;

  const exactIdx = haystack.indexOf(cleaned, fromIndex);
  if (exactIdx !== -1) return exactIdx;

  // Fallback 1: shorter prefix of marker (first 24 chars)
  if (cleaned.length > 24) {
    const shortMarker = cleaned.slice(0, 24).trim();
    const shortIdx = haystack.indexOf(shortMarker, fromIndex);
    if (shortIdx !== -1) return shortIdx;
  }

  // Fallback 2: case-insensitive search from fromIndex
  const lowerHay = haystack.slice(fromIndex).toLowerCase();
  const lowerIdx = lowerHay.indexOf(cleaned.toLowerCase());
  if (lowerIdx !== -1) return fromIndex + lowerIdx;

  // Fallback 3: first line of marker
  const firstLine = cleaned.split(/\r?\n/)[0]?.trim();
  if (firstLine && firstLine.length >= 4) {
    const lineIdx = lowerHay.indexOf(firstLine.toLowerCase());
    if (lineIdx !== -1) return fromIndex + lineIdx;
  }

  return -1;
}

export function cutChaptersByMarkers(
  fullText: string,
  markers: RawChapterSplitMarker[],
  sourceFileName?: string
): ChapterItem[] {
  const text = fullText.trim();
  if (!text) return [];
  if (!Array.isArray(markers) || markers.length <= 1) {
    const title =
      markers[0]?.title?.trim() ||
      (sourceFileName ? cleanFileChapterTitle(sourceFileName) : 'Chapter 1');
    return [createChapterItem(title, text, sourceFileName)];
  }

  const located: Array<{ title: string; startIdx: number; endMarker: string }> = [];
  let searchCursor = 0;

  for (const m of markers) {
    let idx = findMarkerIndex(text, m.startMarker, searchCursor);
    if (idx === -1 && m.title) {
      idx = findMarkerIndex(text, m.title, searchCursor);
    }
    if (idx !== -1 && idx >= searchCursor) {
      located.push({
        title: (m.title || '').trim() || `Chapter ${located.length + 1}`,
        startIdx: idx,
        endMarker: m.endMarker || '',
      });
      searchCursor = idx + Math.max(1, Math.min(20, m.startMarker?.length || 1));
    }
  }

  if (located.length <= 1) {
    const fallbackTitle =
      located[0]?.title ||
      markers[0]?.title?.trim() ||
      (sourceFileName ? cleanFileChapterTitle(sourceFileName) : 'Chapter 1');
    return [createChapterItem(fallbackTitle, text, sourceFileName)];
  }

  // Ensure any preface before the first detected chapter is prepended to chapter 1 so nothing is lost
  const results: ChapterItem[] = [];
  for (let i = 0; i < located.length; i++) {
    const start = i === 0 ? 0 : located[i].startIdx;
    const end = i < located.length - 1 ? located[i + 1].startIdx : text.length;
    const chunk = text.slice(start, end).trim();
    if (chunk) {
      results.push(createChapterItem(located[i].title, chunk, sourceFileName));
    }
  }

  return results.length > 0
    ? results
    : [
        createChapterItem(
          sourceFileName ? cleanFileChapterTitle(sourceFileName) : 'Chapter 1',
          text,
          sourceFileName
        ),
      ];
}

export function getDefaultPortionsForCategory(
  category: SubjectCategory,
  config?: PaperConfig
): QuestionBlockType[] {
  const base =
    category === 'linguistic'
      ? [...DEFAULT_LINGUISTIC_PORTIONS]
      : [...DEFAULT_GENERAL_PORTIONS];
  const extras = (config?.sections || [])
    .flatMap((s) => s.blocks || [])
    .map((b) => b.type)
    .filter((t) => !base.includes(t));
  return [...base, ...Array.from(new Set(extras))];
}

export function supportsAttemptCountForPortion(type: QuestionBlockType): boolean {
  return POOL_PORTIONS.has(type) || getBlockTypeMeta(type).supportsAttemptCount;
}

export function getCellEffectiveAttemptCount(
  type: QuestionBlockType,
  cell: ChapterPortionCell
): number {
  if (type === 'centralIdea') return 1;
  if (supportsAttemptCountForPortion(type) && cell.attemptCount && cell.attemptCount > 0) {
    return Math.min(Math.max(1, cell.count), cell.attemptCount);
  }
  return Math.max(1, cell.count);
}

export function getCellMarks(
  type: QuestionBlockType,
  cell: ChapterPortionCell
): number {
  if (!cell.enabled || cell.count <= 0) return 0;
  const effective = getCellEffectiveAttemptCount(type, cell);
  return roundScore(effective * Math.max(0.5, Number(cell.marksPerQuestion) || 0));
}

export function createDefaultCell(type: QuestionBlockType): ChapterPortionCell {
  const meta = getBlockTypeMeta(type);
  const defaultCount = type === 'centralIdea' ? 1 : Math.min(5, Math.max(1, meta.defaultItemCount));
  const defaultAttempt = supportsAttemptCountForPortion(type)
    ? defaultCount
    : undefined;
  const perQ =
    defaultCount > 0 ? roundScore(Math.max(0.5, meta.defaultMarks / defaultCount)) : 1;
  return {
    enabled: false,
    count: defaultCount,
    attemptCount: defaultAttempt,
    marksPerQuestion: perQ || 1,
    lineLimit: meta.defaultLineLimit,
    hasOrChoice: false,
  };
}

export function createInitialPortionPlan(
  chapters: ChapterItem[],
  category: SubjectCategory,
  config: PaperConfig
): ChapterPortionPlan {
  const portions = getDefaultPortionsForCategory(category, config);
  const cells: Record<string, Record<string, ChapterPortionCell>> = {};

  for (const ch of chapters) {
    cells[ch.id] = {};
    for (const p of portions) {
      cells[ch.id][p] = createDefaultCell(p);
    }
  }

  if (chapters.length === 0) {
    return { portions, cells };
  }

  // Distribute configured pattern blocks across chapters so the teacher immediately has a valid starting grid
  const activeBlocks = (config.sections || []).flatMap((s) => s.blocks || []);
  if (activeBlocks.length === 0) {
    // Enable Short Questions & MCQs by default if config has no blocks
    const targetP: QuestionBlockType = category === 'linguistic' ? 'shortQuestions' : 'mcqs';
    const firstCh = chapters[0];
    if (firstCh && cells[firstCh.id]?.[targetP]) {
      cells[firstCh.id][targetP] = {
        ...cells[firstCh.id][targetP],
        enabled: true,
        count: 5,
        attemptCount: supportsAttemptCountForPortion(targetP) ? 5 : undefined,
        marksPerQuestion: 2,
      };
    }
    return { portions, cells };
  }

  const n = chapters.length;
  activeBlocks.forEach((blk, blkIdx) => {
    const type = blk.type;
    const totalCount = type === 'centralIdea' ? 1 : Math.max(1, blk.itemCount);
    const totalAttempt =
      supportsAttemptCountForPortion(type) && blk.attemptCount
        ? Math.min(totalCount, Math.max(1, blk.attemptCount))
        : totalCount;
    const perQ =
      totalAttempt > 0
        ? Math.max(0.5, roundScore(blk.totalMarks / totalAttempt))
        : 1;

    if (
      type === 'comprehension' ||
      type === 'centralIdea' ||
      type === 'composition' ||
      totalCount < n
    ) {
      // Assign block cleanly to rotating chapter index so each chapter gets balanced coverage
      const ch = chapters[blkIdx % n];
      const targetCell = cells[ch.id][type] || createDefaultCell(type);
      cells[ch.id][type] = {
        ...targetCell,
        enabled: true,
        count: totalCount,
        attemptCount: supportsAttemptCountForPortion(type) ? totalAttempt : undefined,
        marksPerQuestion: perQ,
        lineLimit: blk.lineLimit ?? targetCell.lineLimit,
        hasOrChoice: Boolean(blk.hasOrChoice),
      };
    } else {
      // Spread questions across all chapters evenly
      const baseCount = Math.floor(totalCount / n);
      let remCount = totalCount % n;
      const baseAttempt = Math.floor(totalAttempt / n);
      let remAttempt = totalAttempt % n;

      chapters.forEach((ch) => {
        const cCount = baseCount + (remCount > 0 ? 1 : 0);
        if (remCount > 0) remCount--;
        const cAttempt = Math.min(cCount, baseAttempt + (remAttempt > 0 ? 1 : 0));
        if (remAttempt > 0) remAttempt--;

        if (cCount > 0) {
          const prev = cells[ch.id][type] || createDefaultCell(type);
          const mergedCount = prev.enabled ? prev.count + cCount : cCount;
          const mergedAttempt = supportsAttemptCountForPortion(type)
            ? prev.enabled
              ? (prev.attemptCount || prev.count) + cAttempt
              : cAttempt
            : undefined;
          cells[ch.id][type] = {
            ...prev,
            enabled: true,
            count: mergedCount,
            attemptCount: mergedAttempt,
            marksPerQuestion: perQ,
            lineLimit: blk.lineLimit ?? prev.lineLimit,
            hasOrChoice: Boolean(blk.hasOrChoice || prev.hasOrChoice),
          };
        }
      });
    }
  });

  return { portions, cells };
}

export interface PlanSummary {
  totalMarks: number;
  targetWritten: number;
  matchesTarget: boolean;
  objectiveMarks: number;
  subjectiveMarks: number;
  byChapter: Record<string, number>;
  byPortion: Record<string, number>;
  enabledCount: number;
}

export function calculatePlanSummary(
  chapters: ChapterItem[],
  plan: ChapterPortionPlan,
  targetWritten: number
): PlanSummary {
  const byChapter: Record<string, number> = {};
  const byPortion: Record<string, number> = {};
  let objectiveMarks = 0;
  let subjectiveMarks = 0;
  let enabledCount = 0;

  for (const p of plan.portions) {
    byPortion[p] = 0;
  }

  for (const ch of chapters) {
    let chSum = 0;
    const row = plan.cells[ch.id] || {};
    for (const p of plan.portions) {
      const cell = row[p];
      if (!cell || !cell.enabled) continue;
      enabledCount++;
      const m = getCellMarks(p, cell);
      chSum += m;
      byPortion[p] = roundScore((byPortion[p] || 0) + m);
      if (OBJECTIVE_PORTIONS.has(p)) {
        objectiveMarks += m;
      } else {
        subjectiveMarks += m;
      }
    }
    byChapter[ch.id] = roundScore(chSum);
  }

  const totalMarks = roundScore(objectiveMarks + subjectiveMarks);
  const cleanTarget = roundScore(Number(targetWritten) || 0);

  return {
    totalMarks,
    targetWritten: cleanTarget,
    matchesTarget: totalMarks > 0 && Math.abs(totalMarks - cleanTarget) < 0.01,
    objectiveMarks: roundScore(objectiveMarks),
    subjectiveMarks: roundScore(subjectiveMarks),
    byChapter,
    byPortion,
    enabledCount,
  };
}

export function fixPlanMarksAutomatically(
  chapters: ChapterItem[],
  plan: ChapterPortionPlan,
  targetWritten: number
): ChapterPortionPlan {
  const cleanTarget = Math.max(1, roundScore(Number(targetWritten) || 0));
  const summary = calculatePlanSummary(chapters, plan, cleanTarget);
  if (summary.enabledCount === 0 || summary.totalMarks <= 0) {
    return plan;
  }

  const ratio = cleanTarget / summary.totalMarks;
  const nextCells: Record<string, Record<string, ChapterPortionCell>> = JSON.parse(
    JSON.stringify(plan.cells)
  );

  interface EnabledRef {
    chapterId: string;
    portionType: QuestionBlockType;
    effectiveCount: number;
  }
  const refs: EnabledRef[] = [];

  for (const ch of chapters) {
    for (const p of plan.portions) {
      const cell = nextCells[ch.id]?.[p];
      if (!cell || !cell.enabled) continue;
      const scaled = Math.max(0.5, Math.round(cell.marksPerQuestion * ratio * 2) / 2);
      cell.marksPerQuestion = scaled;
      refs.push({
        chapterId: ch.id,
        portionType: p,
        effectiveCount: getCellEffectiveAttemptCount(p, cell),
      });
    }
  }

  // Reconcile any remaining difference cleanly on an enabled cell (prefer single-item or unit-effective cell first)
  let updated = calculatePlanSummary(chapters, { ...plan, cells: nextCells }, cleanTarget);
  let diff = roundScore(cleanTarget - updated.totalMarks);
  if (Math.abs(diff) >= 0.01 && refs.length > 0) {
    const sortedRefs = [...refs].sort((a, b) => a.effectiveCount - b.effectiveCount);
    const chosen = sortedRefs[0];
    const targetCell = nextCells[chosen.chapterId][chosen.portionType];
    const perQDelta = diff / Math.max(1, chosen.effectiveCount);
    const adjusted = roundScore(targetCell.marksPerQuestion + perQDelta);
    if (adjusted >= 0.5) {
      targetCell.marksPerQuestion = adjusted;
    } else {
      // Fall back to dividing proportionally without half-step rounding
      for (const ch of chapters) {
        for (const p of plan.portions) {
          const c = nextCells[ch.id]?.[p];
          if (c && c.enabled) {
            c.marksPerQuestion = Math.max(
              0.5,
              roundScore(
                (getCellMarks(p, plan.cells[ch.id][p]) * ratio) /
                  Math.max(1, getCellEffectiveAttemptCount(p, c))
              )
            );
          }
        }
      }
      updated = calculatePlanSummary(chapters, { ...plan, cells: nextCells }, cleanTarget);
      diff = roundScore(cleanTarget - updated.totalMarks);
      if (Math.abs(diff) >= 0.01) {
        const last = sortedRefs[0];
        const lc = nextCells[last.chapterId][last.portionType];
        lc.marksPerQuestion = Math.max(
          0.5,
          roundScore(lc.marksPerQuestion + diff / Math.max(1, last.effectiveCount))
        );
      }
    }
  }

  return { portions: [...plan.portions], cells: nextCells };
}

export function applyPresetEvenCoverage(
  chapters: ChapterItem[],
  plan: ChapterPortionPlan,
  targetWritten: number,
  category: SubjectCategory
): ChapterPortionPlan {
  if (chapters.length === 0) return plan;

  const activePortions = plan.portions.filter((p) =>
    chapters.some((ch) => plan.cells[ch.id]?.[p]?.enabled)
  );
  const chosenPortions: QuestionBlockType[] =
    activePortions.length > 0
      ? activePortions
      : category === 'linguistic'
      ? ['comprehension', 'wordMeanings', 'makeSentences', 'shortQuestions', 'longQuestions']
      : ['mcqs', 'fillInTheBlanks', 'shortQuestions', 'longQuestions'];

  const nextCells: Record<string, Record<string, ChapterPortionCell>> = {};
  for (const ch of chapters) {
    nextCells[ch.id] = {};
    for (const p of plan.portions) {
      nextCells[ch.id][p] = createDefaultCell(p);
    }
  }

  chosenPortions.forEach((p, pIdx) => {
    const isSingle = p === 'comprehension' || p === 'centralIdea' || p === 'composition';
    if (isSingle) {
      const ch = chapters[pIdx % chapters.length];
      const base = createDefaultCell(p);
      nextCells[ch.id][p] = {
        ...base,
        enabled: true,
        count: p === 'centralIdea' ? 1 : 2,
        attemptCount: supportsAttemptCountForPortion(p) ? 1 : undefined,
        marksPerQuestion: p === 'centralIdea' ? 5 : 4,
      };
    } else {
      chapters.forEach((ch) => {
        const base = createDefaultCell(p);
        const qCount = OBJECTIVE_PORTIONS.has(p) ? 3 : p === 'longQuestions' ? 1 : 2;
        nextCells[ch.id][p] = {
          ...base,
          enabled: true,
          count: qCount,
          attemptCount: supportsAttemptCountForPortion(p) ? qCount : undefined,
          marksPerQuestion: OBJECTIVE_PORTIONS.has(p) ? 1 : p === 'longQuestions' ? 5 : 2,
        };
      });
    }
  });

  return fixPlanMarksAutomatically(
    chapters,
    { portions: plan.portions, cells: nextCells },
    targetWritten
  );
}

export function applyPresetWeightBySize(
  chapters: ChapterItem[],
  plan: ChapterPortionPlan,
  targetWritten: number,
  category: SubjectCategory
): ChapterPortionPlan {
  if (chapters.length === 0) return plan;

  const totalWords = Math.max(
    1,
    chapters.reduce((s, ch) => s + Math.max(50, ch.wordCount), 0)
  );
  const avgWords = totalWords / chapters.length;

  const activePortions = plan.portions.filter((p) =>
    chapters.some((ch) => plan.cells[ch.id]?.[p]?.enabled)
  );
  const chosenPortions: QuestionBlockType[] =
    activePortions.length > 0
      ? activePortions
      : category === 'linguistic'
      ? ['wordMeanings', 'makeSentences', 'shortQuestions', 'longQuestions', 'mcqs']
      : ['mcqs', 'shortQuestions', 'longQuestions'];

  const nextCells: Record<string, Record<string, ChapterPortionCell>> = {};
  for (const ch of chapters) {
    nextCells[ch.id] = {};
    for (const p of plan.portions) {
      nextCells[ch.id][p] = createDefaultCell(p);
    }
  }

  const sortedBySize = [...chapters].sort((a, b) => b.wordCount - a.wordCount);
  const largestId = sortedBySize[0]?.id;

  chosenPortions.forEach((p, idx) => {
    const isSingle = p === 'comprehension' || p === 'centralIdea' || p === 'composition';
    if (isSingle) {
      const targetCh = sortedBySize[idx % sortedBySize.length];
      const base = createDefaultCell(p);
      nextCells[targetCh.id][p] = {
        ...base,
        enabled: true,
        count: p === 'centralIdea' ? 1 : 3,
        attemptCount: supportsAttemptCountForPortion(p) ? 2 : undefined,
        marksPerQuestion: 5,
      };
      return;
    }

    chapters.forEach((ch) => {
      const weight = Math.max(50, ch.wordCount) / avgWords;
      const base = createDefaultCell(p);
      if (p === 'longQuestions' && ch.wordCount < avgWords * 0.5 && ch.id !== largestId) {
        return;
      }
      const baseCount = OBJECTIVE_PORTIONS.has(p) ? 3 : p === 'longQuestions' ? 1 : 2;
      const scaledCount = Math.max(1, Math.round(baseCount * weight));
      nextCells[ch.id][p] = {
        ...base,
        enabled: true,
        count: scaledCount,
        attemptCount: supportsAttemptCountForPortion(p) ? scaledCount : undefined,
        marksPerQuestion: OBJECTIVE_PORTIONS.has(p) ? 1 : p === 'longQuestions' ? 5 : 2,
      };
    });
  });

  return fixPlanMarksAutomatically(
    chapters,
    { portions: plan.portions, cells: nextCells },
    targetWritten
  );
}

// --- Blueprint Storage ---
const BLUEPRINTS_LS_KEY = 'apg_chapter_blueprints_v1';

export function loadBlueprints(): SavedBlueprint[] {
  try {
    const raw = window.localStorage.getItem(BLUEPRINTS_LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedBlueprint[]) : [];
  } catch {
    return [];
  }
}

export function saveBlueprints(list: SavedBlueprint[]): SavedBlueprint[] {
  try {
    window.localStorage.setItem(BLUEPRINTS_LS_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
  return list;
}

export function createBlueprintFromPlan(
  name: string,
  chapters: ChapterItem[],
  plan: ChapterPortionPlan,
  config: PaperConfig
): SavedBlueprint[] {
  const cleanName =
    name.trim() || `${config.className} ${config.subject} Blueprint`.trim();
  const chapterTemplates = chapters.map((ch) => {
    const row = plan.cells[ch.id] || {};
    const copy: Record<string, ChapterPortionCell> = {};
    for (const p of plan.portions) {
      if (row[p]?.enabled) {
        copy[p] = { ...row[p] };
      }
    }
    return copy;
  });

  const entry: SavedBlueprint = {
    id: `bp-${Date.now()}`,
    name: cleanName,
    category: config.category || 'linguistic',
    language: config.language,
    className: config.className,
    subject: config.subject,
    examTerm: config.examTerm,
    customTerm: config.customTerm,
    marksBox: { ...(config.marksBox || { hw: 10, r: 10, w: 80, t: 100 }) },
    portions: [...plan.portions],
    chapterTemplates,
    updatedAt: new Date().toISOString(),
  };

  const existing = loadBlueprints().filter(
    (b) => b.name.toLowerCase() !== cleanName.toLowerCase()
  );
  return saveBlueprints([entry, ...existing]);
}

export function deleteBlueprintById(id: string): SavedBlueprint[] {
  return saveBlueprints(loadBlueprints().filter((b) => b.id !== id));
}

export function applyBlueprintToChapters(
  blueprint: SavedBlueprint,
  chapters: ChapterItem[]
): ChapterPortionPlan {
  const portions = [...blueprint.portions];
  const cells: Record<string, Record<string, ChapterPortionCell>> = {};
  const templateCount = Math.max(1, blueprint.chapterTemplates.length);

  chapters.forEach((ch, idx) => {
    cells[ch.id] = {};
    const tpl = blueprint.chapterTemplates[idx % templateCount] || {};
    for (const p of portions) {
      const savedCell = tpl[p];
      cells[ch.id][p] = savedCell
        ? { ...savedCell }
        : createDefaultCell(p);
    }
  });

  return { portions, cells };
}

// --- Portion-by-Portion Task Builder & Paper Assembler ---
export function buildPortionTasks(
  chapters: ChapterItem[],
  plan: ChapterPortionPlan,
  startQuestionNumber = 1
): PortionGenerationTask[] {
  const tasks: PortionGenerationTask[] = [];
  let qNum = startQuestionNumber;

  for (const portionType of plan.portions) {
    for (const ch of chapters) {
      const cell = plan.cells[ch.id]?.[portionType];
      if (!cell || !cell.enabled || cell.count <= 0) continue;
      tasks.push({
        id: `task-${ch.id}-${portionType}`,
        chapterId: ch.id,
        chapterTitle: ch.title,
        portionType,
        cell: { ...cell },
        questionNumber: qNum,
        status: 'waiting',
      });
      qNum++;
    }
  }

  return tasks;
}

const MERGEABLE_PORTIONS = new Set<QuestionBlockType>([
  'mcqs',
  'fillInTheBlanks',
  'trueFalse',
  'wordMeanings',
  'makeSentences',
  'proverbs',
  'plurals',
  'sentenceTypes',
  'synonymsAntonyms',
  'translation',
  'tensesGrammar',
  'shortQuestions',
  'longQuestions',
  'numericalProblems',
  'scienceReasons',
  'diagramLabel',
  'referenceContext',
]);

function getLocalizedHeading(type: QuestionBlockType, language: PaperLanguage): string {
  const meta = getBlockTypeMeta(type);
  if (language === 'Urdu') return meta.defaultUrduHeading;
  if (language === 'Sindhi') return meta.defaultSindhiHeading;
  return meta.defaultEnglishHeading;
}

function getSectionBucketTitle(
  type: QuestionBlockType,
  config: PaperConfig
): { key: 'objective' | 'grammar' | 'subjective'; title: string } {
  const isUrdu = config.language === 'Urdu';
  const isSindhi = config.language === 'Sindhi';
  const isLinguistic = config.category === 'linguistic';

  if (OBJECTIVE_PORTIONS.has(type)) {
    return {
      key: 'objective',
      title: isUrdu
        ? 'حصہ معروضی (Objective)'
        : isSindhi
        ? 'حصو معروضي (Objective)'
        : 'Section A: Objective',
    };
  }

  if (isLinguistic && GRAMMAR_PORTIONS.has(type)) {
    return {
      key: 'grammar',
      title: isUrdu
        ? 'حصہ زبان و قواعد'
        : isSindhi
        ? 'حصو ٻولي ۽ گرامر'
        : 'Section B: Language & Grammar',
    };
  }

  return {
    key: 'subjective',
    title: isUrdu
      ? isLinguistic
        ? 'حصہ ادب و انشائیہ'
        : 'حصہ انشائیہ (Subjective)'
      : isSindhi
      ? isLinguistic
        ? 'حصو ادب ۽ انشائيه'
        : 'حصو انشائيه (Subjective)'
      : isLinguistic
      ? 'Section C: Literature & Composition'
      : 'Section B: Subjective',
  };
}

export function assemblePaperFromPortionTasks(
  tasks: PortionGenerationTask[],
  config: PaperConfig,
  chapters: ChapterItem[]
): PaperData {
  const completedBlocks = tasks
    .filter((t) => t.status === 'done' && t.generatedBlock)
    .map((t) => ({
      task: t,
      block: t.generatedBlock as GeneratedQuestionBlock,
    }));

  // Group into section buckets, merging multiple chapters of the same mergeable portion type
  const buckets = new Map<
    'objective' | 'grammar' | 'subjective',
    { title: string; blocks: GeneratedQuestionBlock[] }
  >();

  for (const { task, block } of completedBlocks) {
    const bucketMeta = getSectionBucketTitle(block.type, config);
    let bucket = buckets.get(bucketMeta.key);
    if (!bucket) {
      bucket = { title: bucketMeta.title, blocks: [] };
      buckets.set(bucketMeta.key, bucket);
    }

    const existingSameType = MERGEABLE_PORTIONS.has(block.type)
      ? bucket.blocks.find((b) => b.type === block.type)
      : undefined;

    if (existingSameType) {
      existingSameType.subItems = [...existingSameType.subItems, ...block.subItems];
      existingSameType.totalMarks = roundScore(
        existingSameType.totalMarks + block.totalMarks
      );
      if (existingSameType.attemptCount || block.attemptCount) {
        existingSameType.attemptCount =
          (existingSameType.attemptCount || existingSameType.subItems.length - block.subItems.length) +
          (block.attemptCount || block.subItems.length);
      }
      if ((block.lineLimit || 0) > (existingSameType.lineLimit || 0)) {
        existingSameType.lineLimit = block.lineLimit;
      }
      if (block.hasOrChoice) {
        existingSameType.hasOrChoice = true;
      }
    } else {
      const heading =
        (block.headingPrompt || '').trim() ||
        getLocalizedHeading(block.type, config.language);
      const chapterNote =
        !MERGEABLE_PORTIONS.has(block.type) && chapters.length > 1 && task.chapterTitle
          ? ` (${task.chapterTitle})`
          : '';
      bucket.blocks.push({
        ...block,
        headingPrompt:
          chapterNote && !heading.includes(task.chapterTitle)
            ? `${heading}${chapterNote}`
            : heading,
        subItems: [...block.subItems],
      });
    }
  }

  // Order sections cleanly: Objective -> Grammar -> Subjective, and number questions sequentially
  const order: Array<'objective' | 'grammar' | 'subjective'> = [
    'objective',
    'grammar',
    'subjective',
  ];
  let qNum = 1;
  const finalSections: GeneratedSection[] = [];

  for (const key of order) {
    const bucket = buckets.get(key);
    if (!bucket || bucket.blocks.length === 0) continue;
    finalSections.push({
      id: `sec-${key}-${Date.now()}`,
      title: bucket.title,
      blocks: bucket.blocks.map((blk) => ({
        ...blk,
        questionNumber: qNum++,
      })),
    });
  }

  const totalWritten = roundScore(
    finalSections
      .flatMap((s) => s.blocks)
      .reduce((sum, b) => sum + (Number(b.totalMarks) || 0), 0)
  );

  const chapterTitles = chapters.map((c) => c.title).filter(Boolean);
  const hw = config.marksBox?.hw ?? 0;
  const r = config.marksBox?.r ?? 0;

  const updatedMeta: PaperConfig = {
    ...config,
    chapters: chapterTitles.length > 0 ? chapterTitles.join(', ') : config.chapters,
    totalMarks: totalWritten,
    marksBox: {
      hw,
      r,
      w: totalWritten,
      t: roundScore(hw + r + totalWritten),
    },
    sections: finalSections.map((sec) => ({
      id: sec.id,
      title: sec.title,
      blocks: sec.blocks.map((blk) => ({
        id: blk.id,
        type: blk.type,
        customHeading: blk.headingPrompt,
        itemCount: blk.type === 'centralIdea' ? 1 : Math.max(1, blk.subItems.length),
        attemptCount: blk.attemptCount,
        hasOrChoice: blk.hasOrChoice,
        totalMarks: blk.totalMarks,
        lineLimit: blk.lineLimit,
      })),
    })),
  };

  // Suggest appropriate line limits if missing for linguistic subjective blocks
  for (const sec of finalSections) {
    for (const blk of sec.blocks) {
      if ((blk.lineLimit ?? 0) <= 0 && config.category === 'linguistic') {
        const suggested = suggestLineLimitForMarks(
          blk.type,
          blk.totalMarks,
          blk.subItems.length || 1,
          blk.attemptCount
        );
        if (suggested > 0) blk.lineLimit = suggested;
      }
    }
  }

  const { objective, subjective } = syncPaperLegacyCollections(
    updatedMeta,
    finalSections
  );

  const { paper } = validateGeneratedPaper({
    meta: updatedMeta,
    sections: finalSections,
    objective,
    subjective,
  });

  return paper;
}
