import { Type } from '@google/genai';
import type { PaperConfig, PaperSectionConfig } from '../_lib/types.js';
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
} from '../_lib/geminiServer.js';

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
      sections,
      avoidPrompts,
    } = await parseJsonBody<{
      sourceText?: string;
      config?: PaperConfig;
      sections?: Array<PaperSectionConfig & { startQuestionNumber?: number }>;
      avoidPrompts?: string[];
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

    const safeAvoid = Array.isArray(avoidPrompts)
      ? avoidPrompts
          .map((p) => String(p || '').trim().slice(0, 140))
          .filter(Boolean)
          .slice(0, 60)
      : [];

    const avoidBlock =
      safeAvoid.length > 0
        ? `\nDO NOT REPEAT THESE ALREADY-GENERATED QUESTIONS / WORDS / CONCEPTS FROM PREVIOUS SECTIONS:\n- ${safeAvoid.join(
            '\n- '
          )}\n`
        : '';

    const prompt = `${rules}

GENERATE THE FOLLOWING EXAM QUESTION BLOCKS (preserve every exact "blockId"):

${blockSpecs.join('\n\n')}
${avoidBlock}
IMPORTANT FORMATTING RULES:
- Return one entry in "blocks" for every blockId listed above, in the exact same order, and return the EXACT requested number of "subItems" for every block.
- Output clean, ready-to-print exam questions and answers ONLY — never include meta-commentary, self-corrections, or thinking notes in any field.
- Do NOT put "i.", "ii.", "1.", "Q1:", "سوال نمبر", or "سوال" inside subItem.prompt or headingPrompt — numbering is added automatically when rendering.
- Respect the subject category rules and spread questions evenly across the uploaded chapters.

${sourceBlock}`;

    const parsed = await callGeminiJsonServer<{
      blocks?: Array<{
        blockId: string;
        headingPrompt: string;
        passage?: string;
        subItems: Array<{
          prompt: string;
          answer: string;
          orPrompt?: string;
          orAnswer?: string;
          options?: { A: string; B: string; C: string; D: string };
          correctOption?: string;
        }>;
        modelAnswer?: string;
      }>;
    }>({
      routeLabel: '/api/gemini/paper-sections',
      contents: prompt,
      systemInstruction:
        'You are a strict school exam paper generator (English, Urdu, Sindhi & General subjects). Output valid JSON matching the schema, grounded in the provided source text.',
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
