import { Type } from '@google/genai';
import type { PaperConfig, PaperSectionConfig } from '../../src/types/paper';
import {
  buildBasePromptHeader,
  callGeminiJsonServer,
  describeBlockSpec,
  ensureResHelpers,
  GENERATED_BLOCK_SCHEMA,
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
    const { sourceText, config: paperConfig, sections } = await parseJsonBody<{
      sourceText?: string;
      config?: PaperConfig;
      sections?: Array<PaperSectionConfig & { startQuestionNumber?: number }>;
    }>(req);

    if (
      typeof sourceText !== 'string' ||
      !sourceText.trim() ||
      !paperConfig ||
      !Array.isArray(sections) ||
      sections.length === 0
    ) {
      res
        .status(400)
        .json({ error: 'Source text, configuration, and sections are required.' });
      return;
    }

    const { rules, sourceBlock } = buildBasePromptHeader(paperConfig, sourceText);

    let runningNum = 1;
    const blockSpecs: string[] = [];
    for (const sec of sections) {
      if (typeof sec.startQuestionNumber === 'number' && sec.startQuestionNumber > 0) {
        runningNum = sec.startQuestionNumber;
      }
      for (const blk of sec.blocks || []) {
        blockSpecs.push(describeBlockSpec(blk, runningNum, sec.title, paperConfig.language));
        runningNum += 1;
      }
    }

    if (blockSpecs.length === 0) {
      res.status(200).json({ blocks: [] });
      return;
    }

    const prompt = `${rules}

GENERATE THE FOLLOWING EXAM QUESTION BLOCKS (preserve every exact "blockId"):

${blockSpecs.join('\n\n')}

IMPORTANT FORMATTING RULES:
- Return one entry in "blocks" for every blockId listed above, in the exact same order.
- Do NOT put "i.", "ii.", "1.", "Q1:", or "سوال نمبر" inside subItem.prompt or headingPrompt — numbering is added automatically when rendering.
- Keep everything grounded ONLY in the SOURCE TEXT below.

${sourceBlock}`;

    const parsed = await callGeminiJsonServer<{
      blocks?: Array<{
        blockId: string;
        headingPrompt: string;
        passage?: string;
        subItems: Array<{
          prompt: string;
          answer: string;
          options?: { A: string; B: string; C: string; D: string };
          correctOption?: string;
        }>;
        modelAnswer?: string;
      }>;
    }>({
      routeLabel: '/api/gemini/paper-sections',
      contents: prompt,
      systemInstruction:
        'You are a strict school exam paper generator (English & Urdu). Output valid JSON matching the schema, grounded exclusively in the provided source text.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          blocks: { type: Type.ARRAY, items: GENERATED_BLOCK_SCHEMA },
        },
        required: ['blocks'],
      },
    });

    res.status(200).json({ blocks: parsed.blocks || [] });
  } catch (err) {
    sendError(res, err, '/api/gemini/paper-sections');
  }
}
