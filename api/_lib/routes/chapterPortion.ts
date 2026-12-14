import { Type } from '@google/genai';
import type { PaperConfig, QuestionBlockConfig } from '../types.js';
import {
  buildBasePromptHeader,
  callGeminiJsonServer,
  describeBlockSpec,
  GENERATED_BLOCK_SCHEMA,
  parseJsonBody,
  sendError,
  type ApiRequest,
  type ApiResponse,
} from '../geminiServer.js';

export async function handleChapterPortion(
  req: ApiRequest,
  res: ApiResponse
): Promise<void> {
  try {
    const {
      chapterTitle,
      chapterText,
      config: paperConfig,
      sectionTitle,
      questionNumber,
      block,
      avoidPrompts,
    } = await parseJsonBody<{
      chapterId?: string;
      chapterTitle?: string;
      chapterText?: string;
      config?: PaperConfig;
      sectionTitle?: string;
      questionNumber?: number;
      block?: QuestionBlockConfig;
      avoidPrompts?: string[];
    }>(req);

    if (
      typeof chapterText !== 'string' ||
      !chapterText.trim() ||
      !paperConfig ||
      !block
    ) {
      res.status(400).json({
        error: 'Chapter text, paper configuration, and portion specification are required.',
      });
      return;
    }

    const safeChapterTitle = String(chapterTitle || 'Chapter').trim().slice(0, 140);
    const { rules, sourceBlock } = buildBasePromptHeader(paperConfig, chapterText);
    const spec = describeBlockSpec(
      block,
      Number(questionNumber) || 1,
      sectionTitle || safeChapterTitle,
      paperConfig.language
    );

    const safeAvoid = Array.isArray(avoidPrompts)
      ? avoidPrompts
          .map((p) => String(p || '').trim().slice(0, 140))
          .filter(Boolean)
          .slice(0, 60)
      : [];

    const avoidBlock =
      safeAvoid.length > 0
        ? `\nDO NOT REPEAT THESE ALREADY-GENERATED QUESTIONS / WORDS / CONCEPTS FROM EARLIER PORTIONS:\n- ${safeAvoid.join(
            '\n- '
          )}\n`
        : '';

    const prompt = `${rules}

TARGET CHAPTER: "${safeChapterTitle}"
- Ground this portion strictly in the "${safeChapterTitle}" text below.

GENERATE THIS SINGLE PORTION BLOCK (preserve exact "blockId"):
${spec}
${avoidBlock}
IMPORTANT FORMATTING RULES:
- Return the EXACT requested number of "subItems" (${Math.max(1, Number(block.itemCount) || 1)}) for this block (or [] for centralIdea with modelAnswer).
- Output clean, ready-to-print exam questions and answers ONLY — never include meta-commentary or thinking notes.
- Do NOT put "i.", "ii.", "1.", "Q1:", "سوال نمبر", or "سوال" inside subItem.prompt or headingPrompt.

${sourceBlock}`;

    const parsed = await callGeminiJsonServer<{
      block?: {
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
      };
    }>({
      routeLabel: '/api/gemini/chapter-portion',
      contents: prompt,
      systemInstruction:
        'You are a strict school exam paper generator creating questions from a specific chapter. Output valid JSON matching the schema.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          block: GENERATED_BLOCK_SCHEMA,
        },
        required: ['block'],
      },
    });

    res.status(200).json({ block: parsed.block || null });
  } catch (err) {
    sendError(res, err, '/api/gemini/chapter-portion');
  }
}
