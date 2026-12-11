import type { PaperConfig, QuestionBlockConfig } from '../../src/types/paper';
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
    const {
      sourceText,
      config: paperConfig,
      sectionTitle,
      questionNumber,
      block,
      existingPrompts,
    } = await parseJsonBody<{
      sourceText?: string;
      config?: PaperConfig;
      sectionTitle?: string;
      questionNumber?: number;
      block?: QuestionBlockConfig;
      existingPrompts?: string[];
    }>(req);

    if (
      typeof sourceText !== 'string' ||
      !sourceText.trim() ||
      !paperConfig ||
      !block
    ) {
      res
        .status(400)
        .json({ error: 'Source text, config, and block details are required.' });
      return;
    }

    const { rules, sourceBlock } = buildBasePromptHeader(paperConfig, sourceText);
    const spec = describeBlockSpec(
      block,
      Number(questionNumber) || 1,
      sectionTitle || '',
      paperConfig.language
    );

    const avoidList = Array.isArray(existingPrompts)
      ? existingPrompts
          .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
          .slice(0, 40)
      : [];
    const avoidNote =
      avoidList.length > 0
        ? `\nDO NOT REPEAT OR REUSE THESE PREVIOUS ITEMS:\n${avoidList
            .map((p, i) => `${i + 1}. ${p}`)
            .join('\n')}`
        : '';

    const prompt = `${rules}

REGENERATE THIS SINGLE QUESTION BLOCK WITH FRESH CONTENT ONLY FROM SOURCE TEXT:
${spec}
${avoidNote}

${sourceBlock}`;

    const parsed = await callGeminiJsonServer<{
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
    }>({
      routeLabel: '/api/gemini/regenerate-block',
      contents: prompt,
      systemInstruction:
        'You are a strict school exam paper generator. Return valid JSON matching the schema, grounded exclusively in the provided source text.',
      responseSchema: GENERATED_BLOCK_SCHEMA,
    });

    res.status(200).json(parsed);
  } catch (err) {
    sendError(res, err, '/api/gemini/regenerate-block');
  }
}
