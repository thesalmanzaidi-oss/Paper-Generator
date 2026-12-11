import { Type } from '@google/genai';
import type { PaperConfig } from '../../src/types/paper';
import {
  buildBasePromptHeader,
  callGeminiJsonServer,
  ensureResHelpers,
  MCQ_ITEM_SCHEMA,
  parseJsonBody,
  requirePostMethod,
  sendError,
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
    const {
      sourceText,
      config: paperConfig,
      count,
      avoidQuestions,
    } = await parseJsonBody<{
      sourceText?: string;
      config?: PaperConfig;
      count?: number;
      avoidQuestions?: string[];
    }>(req);

    if (typeof sourceText !== 'string' || !sourceText.trim() || !paperConfig) {
      res
        .status(400)
        .json({ error: 'Source text and paper configuration are required.' });
      return;
    }

    const safeCount = Math.max(1, Math.min(25, Number(count) || 1));
    const safeAvoid = Array.isArray(avoidQuestions)
      ? avoidQuestions.filter((q): q is string => typeof q === 'string').slice(0, 80)
      : [];

    const { rules, sourceBlock } = buildBasePromptHeader(paperConfig, sourceText);
    const avoidNote =
      safeAvoid.length > 0
        ? `\nDO NOT REPEAT ANY OF THESE EXISTING QUESTIONS:\n${safeAvoid
            .map((q, i) => `${i + 1}. ${q}`)
            .join('\n')}`
        : '';

    const prompt = `${rules}

REQUIRED OUTPUT:
- Generate EXACTLY ${safeCount} Multiple Choice Questions (MCQs), each with 4 distinct plausible options (A, B, C, D) and 1 correct option letter ("A", "B", "C", or "D"). Each worth ${paperConfig.mcqMarks} mark(s).${avoidNote}

${sourceBlock}`;

    const data = await callGeminiJsonServer<{ mcqs?: unknown[] }>({
      routeLabel: '/api/gemini/paper-mcqs',
      contents: prompt,
      systemInstruction:
        'You are a strict exam paper generator. Return valid JSON matching the schema, grounded exclusively in the source text.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          mcqs: { type: Type.ARRAY, items: MCQ_ITEM_SCHEMA },
        },
        required: ['mcqs'],
      },
    });

    res.status(200).json(data);
  } catch (err) {
    sendError(res, err, '/api/gemini/paper-mcqs');
  }
}
