import { Type, type Schema } from '@google/genai';
import type { PaperConfig } from '../../src/types/paper';
import {
  buildBasePromptHeader,
  callGeminiJsonServer,
  ensureResHelpers,
  FIB_ITEM_SCHEMA,
  MCQ_ITEM_SCHEMA,
  parseJsonBody,
  requirePostMethod,
  sendError,
  SUBJ_ITEM_SCHEMA,
  TF_ITEM_SCHEMA,
  type ApiRequest,
  type ApiResponse,
} from '../_lib/geminiServer';

export const config = {
  maxDuration: 60,
};

export default async function handler(req: ApiRequest, rawRes: ApiResponse) {
  const res = ensureResHelpers(rawRes);
  if (!requirePostMethod(req, res)) return;

  try {
    const { sourceText, config: paperConfig, counts } = await parseJsonBody<{
      sourceText?: string;
      config?: PaperConfig;
      counts?: {
        mcqCount: number;
        fibCount: number;
        tfCount: number;
        shortTotal: number;
        longTotal: number;
      };
    }>(req);

    if (
      typeof sourceText !== 'string' ||
      !sourceText.trim() ||
      !paperConfig ||
      !counts
    ) {
      res
        .status(400)
        .json({ error: 'Source text and paper configuration are required.' });
      return;
    }

    const mcqCount = Math.max(0, Math.min(60, Number(counts.mcqCount) || 0));
    const fibCount = Math.max(0, Math.min(40, Number(counts.fibCount) || 0));
    const tfCount = Math.max(0, Math.min(40, Number(counts.tfCount) || 0));
    const shortTotal = Math.max(0, Math.min(30, Number(counts.shortTotal) || 0));
    const longTotal = Math.max(0, Math.min(20, Number(counts.longTotal) || 0));

    const { rules, sourceBlock } = buildBasePromptHeader(paperConfig, sourceText);

    const requirements: string[] = [];
    if (mcqCount > 0) {
      requirements.push(
        `- Exactly ${mcqCount} Multiple Choice Questions (MCQs), each with 4 distinct plausible options (A, B, C, D) and 1 correct option letter ("A", "B", "C", or "D"). Each worth ${paperConfig.mcqMarks} mark(s).`
      );
    }
    if (fibCount > 0) {
      requirements.push(
        `- Exactly ${fibCount} Fill-in-the-Blank questions using "_____" for the missing word/phrase, plus the exact answer. Each worth ${paperConfig.fibMarks} mark(s).`
      );
    }
    if (tfCount > 0) {
      requirements.push(
        `- Exactly ${tfCount} True/False statements, plus the correct answer (${
          paperConfig.language === 'Urdu' ? '"صحیح" or "غلط"' : '"True" or "False"'
        }). Each worth ${paperConfig.tfMarks} mark(s).`
      );
    }
    if (shortTotal > 0) {
      requirements.push(
        `- Exactly ${shortTotal} Short Answer Questions (students will attempt ${paperConfig.shortAttempt} out of ${shortTotal}), plus a concise 2-3 sentence model answer drawn strictly from the text. Each worth ${paperConfig.shortMarks} mark(s).`
      );
    }
    if (longTotal > 0) {
      requirements.push(
        `- Exactly ${longTotal} Long Answer Questions (students will attempt ${paperConfig.longAttempt} out of ${longTotal}), plus a structured brief key/rubric answer drawn strictly from the text. Each worth ${paperConfig.longMarks} mark(s).`
      );
    }

    const rootProps: Record<string, Schema> = {};
    const rootRequired: string[] = [];

    if (mcqCount > 0 || fibCount > 0 || tfCount > 0) {
      const objProps: Record<string, Schema> = {};
      const objRequired: string[] = [];
      if (mcqCount > 0) {
        objProps.mcqs = { type: Type.ARRAY, items: MCQ_ITEM_SCHEMA };
        objRequired.push('mcqs');
      }
      if (fibCount > 0) {
        objProps.fillInTheBlanks = { type: Type.ARRAY, items: FIB_ITEM_SCHEMA };
        objRequired.push('fillInTheBlanks');
      }
      if (tfCount > 0) {
        objProps.trueFalse = { type: Type.ARRAY, items: TF_ITEM_SCHEMA };
        objRequired.push('trueFalse');
      }
      rootProps.objective = {
        type: Type.OBJECT,
        properties: objProps,
        required: objRequired,
      };
      rootRequired.push('objective');
    }

    if (shortTotal > 0 || longTotal > 0) {
      const subjProps: Record<string, Schema> = {};
      const subjRequired: string[] = [];
      if (shortTotal > 0) {
        subjProps.shortQuestions = { type: Type.ARRAY, items: SUBJ_ITEM_SCHEMA };
        subjRequired.push('shortQuestions');
      }
      if (longTotal > 0) {
        subjProps.longQuestions = { type: Type.ARRAY, items: SUBJ_ITEM_SCHEMA };
        subjRequired.push('longQuestions');
      }
      rootProps.subjective = {
        type: Type.OBJECT,
        properties: subjProps,
        required: subjRequired,
      };
      rootRequired.push('subjective');
    }

    const prompt = `${rules}

REQUIRED PAPER STRUCTURE:
${requirements.join('\n')}

${sourceBlock}`;

    const parsed = await callGeminiJsonServer<Record<string, unknown>>({
      routeLabel: '/api/gemini/paper-single',
      contents: prompt,
      systemInstruction:
        'You are a strict exam paper generator. Output only valid JSON matching the requested schema, grounded exclusively in the provided source text.',
      responseSchema: {
        type: Type.OBJECT,
        properties: rootProps,
        required: rootRequired,
      },
    });

    res.status(200).json(parsed);
  } catch (err) {
    sendError(res, err, '/api/gemini/paper-single');
  }
}
