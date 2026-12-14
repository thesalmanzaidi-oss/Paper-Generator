import {
  ensureResHelpers,
  requirePostMethod,
  sendError,
  type ApiRequest,
  type ApiResponse,
} from '../_lib/geminiServer.js';
import { handleChapterPortion } from '../_lib/routes/chapterPortion.js';
import { handleCheckObjectiveSheet } from '../_lib/routes/checkObjectiveSheet.js';
import { handleDetectSubject } from '../_lib/routes/detectSubject.js';
import { handleExtractPdf } from '../_lib/routes/extractPdf.js';
import { handleGradeSubjectiveBatch } from '../_lib/routes/gradeSubjectiveBatch.js';
import { handleLearnPattern } from '../_lib/routes/learnPattern.js';
import { handlePaperFibTf } from '../_lib/routes/paperFibTf.js';
import { handlePaperMcqs } from '../_lib/routes/paperMcqs.js';
import { handlePaperSections } from '../_lib/routes/paperSections.js';
import { handlePaperSingle } from '../_lib/routes/paperSingle.js';
import { handlePaperSubjective } from '../_lib/routes/paperSubjective.js';
import { handleRecheckSubjective } from '../_lib/routes/recheckSubjective.js';
import { handleRegenerateBlock } from '../_lib/routes/regenerateBlock.js';
import { handleRegenerateQuestion } from '../_lib/routes/regenerateQuestion.js';
import { handleSplitChapters } from '../_lib/routes/splitChapters.js';

export const config = {
  maxDuration: 60,
};

type RouteHandler = (req: ApiRequest, res: ApiResponse) => Promise<void>;

const ROUTE_HANDLERS: Record<string, RouteHandler> = {
  'chapter-portion': handleChapterPortion,
  'check-objective-sheet': handleCheckObjectiveSheet,
  'detect-subject': handleDetectSubject,
  'extract-pdf': handleExtractPdf,
  'grade-subjective-batch': handleGradeSubjectiveBatch,
  'learn-pattern': handleLearnPattern,
  'paper-fib-tf': handlePaperFibTf,
  'paper-mcqs': handlePaperMcqs,
  'paper-sections': handlePaperSections,
  'paper-single': handlePaperSingle,
  'paper-subjective': handlePaperSubjective,
  'recheck-subjective': handleRecheckSubjective,
  'regenerate-block': handleRegenerateBlock,
  'regenerate-question': handleRegenerateQuestion,
  'split-chapters': handleSplitChapters,
};

function resolveAction(req: ApiRequest): string {
  const rawQuery = req.query?.action;
  if (typeof rawQuery === 'string' && rawQuery.trim()) {
    return rawQuery.trim();
  }
  if (Array.isArray(rawQuery) && rawQuery[0]) {
    return String(rawQuery[0]).trim();
  }

  const rawUrl = (req.url || '').split('?')[0].replace(/^\/+|\/+$/g, '');
  if (!rawUrl) return '';
  const withoutPrefix = rawUrl.replace(/^api\/gemini\//, '').replace(/^gemini\//, '');
  const segment = withoutPrefix.split('/').filter(Boolean)[0] || '';
  return segment.trim();
}

export default async function handler(req: ApiRequest, rawRes: ApiResponse) {
  const res = ensureResHelpers(rawRes);

  try {
    if (!requirePostMethod(req, res)) return;

    const action = resolveAction(req);
    const routeFn = action ? ROUTE_HANDLERS[action] : undefined;

    if (!routeFn) {
      res.status(404).json({ error: 'Unknown route' });
      return;
    }

    await routeFn(req, res);
  } catch (err) {
    sendError(res, err, '/api/gemini/[action]');
  }
}
