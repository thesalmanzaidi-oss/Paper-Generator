import type { Schema } from '@google/genai';
import type { PaperConfig, QuestionCategory } from '../../src/types/paper';
import {
  buildBasePromptHeader,
  callGeminiJsonServer,
  ensureResHelpers,
  MCQ_ITEM_SCHEMA,
  normalizeCorrectOption,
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
    const {
      sourceText,
      config: paperConfig,
      category,
      existingQuestions,
    } = await parseJsonBody<{
      sourceText?: string;
      config?: PaperConfig;
      category?: QuestionCategory;
      existingQuestions?: string[];
    }>(req);

    const allowedCategories: QuestionCategory[] = [
      'mcqs',
      'fillInTheBlanks',
      'trueFalse',
      'shortQuestions',
      'longQuestions',
    ];
    if (
      typeof sourceText !== 'string' ||
      !sourceText.trim() ||
      !paperConfig ||
      !category ||
      !allowedCategories.includes(category)
    ) {
      res.status(400).json({ error: 'Invalid question regeneration request.' });
      return;
    }

    const typeDescriptions: Record<QuestionCategory, string> = {
      mcqs: '1 Multiple Choice Question (4 distinct options A, B, C, D and correctOption A/B/C/D)',
      fillInTheBlanks:
        '1 Fill-in-the-Blank question (using _____ for the blank, plus exact answer)',
      trueFalse: `1 True/False statement (with answer ${
        paperConfig.language === 'Urdu' ? '"صحیح" or "غلط"' : '"True" or "False"'
      })`,
      shortQuestions: '1 Short Answer Question with a concise 2-3 sentence model answer',
      longQuestions: '1 Long Answer Question with a structured brief key/rubric answer',
    };

    let schema: Schema;
    if (category === 'mcqs') {
      schema = MCQ_ITEM_SCHEMA;
    } else if (category === 'trueFalse') {
      schema = TF_ITEM_SCHEMA;
    } else {
      schema = SUBJ_ITEM_SCHEMA;
    }

    const { rules, sourceBlock } = buildBasePromptHeader(paperConfig, sourceText);
    const avoidList = Array.isArray(existingQuestions)
      ? existingQuestions.filter((q): q is string => typeof q === 'string' && q.length > 0)
      : [];

    const prompt = `${rules}

Generate EXACTLY ${typeDescriptions[category]} ONLY from the SOURCE TEXT below.
${
  avoidList.length > 0
    ? `\nDO NOT REPEAT OR PARAPHRASE ANY OF THESE EXISTING QUESTIONS:\n${avoidList
        .map((q, i) => `${i + 1}. ${q}`)
        .join('\n')}`
    : ''
}

${sourceBlock}`;

    const parsed = await callGeminiJsonServer<Record<string, unknown>>({
      routeLabel: '/api/gemini/regenerate-question',
      contents: prompt,
      systemInstruction:
        'You are a strict exam question generator. Return valid JSON matching the schema, grounded exclusively in the source text.',
      responseSchema: schema,
    });

    if (category === 'mcqs') {
      parsed.correctOption = normalizeCorrectOption(
        parsed.correctOption as string | undefined
      );
    }

    res.status(200).json(parsed);
  } catch (err) {
    sendError(res, err, '/api/gemini/regenerate-question');
  }
}
