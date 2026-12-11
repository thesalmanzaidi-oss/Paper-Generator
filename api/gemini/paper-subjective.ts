import { Type } from '@google/genai';
import type { PaperConfig } from '../../src/types/paper';
import {
  buildBasePromptHeader,
  callGeminiJsonServer,
  ensureResHelpers,
  parseJsonBody,
  requirePostMethod,
  sendError,
  SUBJ_ITEM_SCHEMA,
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
    const { sourceText, config: paperConfig, kind, count } = await parseJsonBody<{
      sourceText?: string;
      config?: PaperConfig;
      kind?: 'short' | 'long';
      count?: number;
    }>(req);

    if (
      typeof sourceText !== 'string' ||
      !sourceText.trim() ||
      !paperConfig ||
      (kind !== 'short' && kind !== 'long')
    ) {
      res.status(400).json({
        error: 'Valid source text, configuration, and question kind are required.',
      });
      return;
    }

    const safeCount = Math.max(1, Math.min(30, Number(count) || 1));
    const { rules, sourceBlock } = buildBasePromptHeader(paperConfig, sourceText);
    const marks =
      kind === 'short' ? Number(paperConfig.shortMarks) : Number(paperConfig.longMarks);
    const attempt =
      kind === 'short' ? paperConfig.shortAttempt : paperConfig.longAttempt;
    const label =
      kind === 'short'
        ? `Short Answer Questions (students will attempt ${attempt} out of ${safeCount}), each with a concise 2-3 sentence model answer drawn strictly from the text`
        : `Long Answer Questions (students will attempt ${attempt} out of ${safeCount}), each with a structured key/rubric answer drawn strictly from the text`;

    const keyName = kind === 'short' ? 'shortQuestions' : 'longQuestions';

    const prompt = `${rules}

REQUIRED OUTPUT:
- Exactly ${safeCount} ${label}. Each worth ${marks} mark(s).

${sourceBlock}`;

    const data = await callGeminiJsonServer<Record<string, unknown>>({
      routeLabel: '/api/gemini/paper-subjective',
      contents: prompt,
      systemInstruction:
        'You are a strict exam paper generator. Return valid JSON matching the schema, grounded exclusively in the source text.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          [keyName]: { type: Type.ARRAY, items: SUBJ_ITEM_SCHEMA },
        },
        required: [keyName],
      },
    });

    res.status(200).json(data);
  } catch (err) {
    sendError(res, err, '/api/gemini/paper-subjective');
  }
}
