import { Type, type Schema } from '@google/genai';
import type { PaperLanguage, QuestionBlockType, SubjectCategory } from '../_lib/types.js';
import {
  callGeminiJsonServer,
  ensureResHelpers,
  MODEL_CANDIDATES,
  parseJsonBody,
  prepareSourceTextForPrompt,
  requirePostMethod,
  sendError,
  type ApiRequest,
  type ApiResponse,
} from '../_lib/geminiServer.js';

export const config = {
  maxDuration: 60,
};

const ALLOWED_BLOCK_TYPES: QuestionBlockType[] = [
  'comprehension',
  'makeSentences',
  'proverbs',
  'plurals',
  'sentenceTypes',
  'synonymsAntonyms',
  'translation',
  'tensesGrammar',
  'composition',
  'wordMeanings',
  'centralIdea',
  'shortQuestions',
  'longQuestions',
  'mcqs',
  'fillInTheBlanks',
  'trueFalse',
  'matchColumns',
  'numericalProblems',
  'scienceReasons',
  'referenceContext',
];

function normalizeBlockType(raw: string | undefined): QuestionBlockType {
  const cleaned = (raw || '').trim() as QuestionBlockType;
  if (ALLOWED_BLOCK_TYPES.includes(cleaned)) return cleaned;
  return 'shortQuestions';
}

function normalizeLanguage(raw: string | undefined): PaperLanguage {
  const lower = (raw || '').trim().toLowerCase();
  if (lower === 'urdu') return 'Urdu';
  if (lower === 'sindhi') return 'Sindhi';
  if (lower === 'roman urdu') return 'Roman Urdu';
  if (lower === 'other') return 'Other';
  return 'English';
}

function normalizeCategory(raw: string | undefined): SubjectCategory {
  return (raw || '').trim().toLowerCase() === 'linguistic'
    ? 'linguistic'
    : 'general';
}

const LEARN_PATTERN_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    profileName: { type: Type.STRING },
    category: {
      type: Type.STRING,
      description: 'Either "linguistic" or "general"',
    },
    language: {
      type: Type.STRING,
      description: 'English, Urdu, Sindhi, Roman Urdu, or Other',
    },
    subjectHint: { type: Type.STRING },
    defaultTotalMarks: { type: Type.NUMBER },
    defaultTimeAllowed: { type: Type.STRING },
    summary: { type: Type.STRING },
    sections: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          blocks: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                type: {
                  type: Type.STRING,
                  description: `Must be one of: ${ALLOWED_BLOCK_TYPES.join(', ')}`,
                },
                customHeading: { type: Type.STRING },
                itemCount: { type: Type.INTEGER },
                attemptCount: { type: Type.INTEGER },
                hasOrChoice: { type: Type.BOOLEAN },
                totalMarks: { type: Type.NUMBER },
                lineLimit: { type: Type.INTEGER },
              },
              required: ['type', 'itemCount', 'totalMarks'],
            },
          },
        },
        required: ['title', 'blocks'],
      },
    },
  },
  required: [
    'profileName',
    'category',
    'language',
    'defaultTotalMarks',
    'defaultTimeAllowed',
    'summary',
    'sections',
  ],
};

export default async function handler(req: ApiRequest, rawRes: ApiResponse) {
  const res = ensureResHelpers(rawRes);
  if (!requirePostMethod(req, res)) return;

  try {
    const { sampleText, fileName } = await parseJsonBody<{
      sampleText?: string;
      fileName?: string;
    }>(req);

    if (typeof sampleText !== 'string' || sampleText.trim().length < 20) {
      res
        .status(400)
        .json({ error: 'Sample Word paper text is empty or too short to analyze.' });
      return;
    }

    const prepared = prepareSourceTextForPrompt(sampleText, 45_000);

    const prompt = `Analyze this sample school exam paper (${String(
      fileName || 'sample.docx'
    )}) and extract ONLY its structural layout/pattern (do NOT copy specific textbook answers, just capture the paper blueprint).

Extract:
1. "profileName": A clear name for this blueprint (e.g., "Class VII Urdu Pattern (from sample)" or "Science 80-Mark Mid-Term Pattern").
2. "category": "linguistic" for English/Urdu/Sindhi language & literature papers, or "general" for Science/Math/S.St/Islamiyat/Computer/GK.
3. "language": "English", "Urdu", "Sindhi", "Roman Urdu", or "Other".
4. "subjectHint": e.g., "urdu", "english", "science", "math", or "".
5. "defaultTotalMarks": Total written marks across all extracted blocks (ensure sum of block totalMarks equals defaultTotalMarks).
6. "defaultTimeAllowed": e.g. "2 Hours" or extracted duration.
7. "summary": 1-2 plain sentences describing the extracted pattern.
8. "sections": Ordered list of sections and question blocks.
   - Each block "type" MUST be one of: ${ALLOWED_BLOCK_TYPES.join(', ')}.
   - Extract "itemCount" (total sub-questions given), "attemptCount" (if "attempt any N" is shown; omit or equal to itemCount otherwise), "hasOrChoice": true if questions have internal "OR" choice, "totalMarks", "lineLimit" (if "(N lines)" / "(N سطریں)" / "(N سٽون)" is shown, else 0), and "customHeading" (clean wording without Q1/سوال نمبر prefixes).

SAMPLE PAPER TEXT:
"""
${prepared}
"""`;

    const raw = await callGeminiJsonServer<{
      profileName?: string;
      category?: string;
      language?: string;
      subjectHint?: string;
      defaultTotalMarks?: number;
      defaultTimeAllowed?: string;
      summary?: string;
      sections?: Array<{
        title?: string;
        blocks?: Array<{
          type?: string;
          customHeading?: string;
          itemCount?: number;
          attemptCount?: number;
          hasOrChoice?: boolean;
          totalMarks?: number;
          lineLimit?: number;
        }>;
      }>;
    }>({
      routeLabel: '/api/gemini/learn-pattern',
      modelCandidates: MODEL_CANDIDATES,
      contents: prompt,
      systemInstruction:
        'You are an exam paper structure analyzer. Extract sections, question block types, marks, item counts, attempt limits, OR choices, and line limits cleanly as valid JSON matching the schema.',
      responseSchema: LEARN_PATTERN_SCHEMA,
    });

    const ts = Date.now();
    const sections = (raw.sections || [])
      .filter((s) => Array.isArray(s.blocks) && s.blocks.length > 0)
      .map((sec, sIdx) => ({
        id: `sec-learned-${ts}-${sIdx}`,
        title: (sec.title || `Section ${sIdx + 1}`).trim(),
        blocks: (sec.blocks || []).map((b, bIdx) => {
          const itemCount = Math.max(1, Math.round(Number(b.itemCount) || 1));
          const attemptCount =
            typeof b.attemptCount === 'number' && b.attemptCount > 0
              ? Math.min(itemCount, Math.round(b.attemptCount))
              : undefined;
          return {
            id: `blk-learned-${ts}-${sIdx}-${bIdx}`,
            type: normalizeBlockType(b.type),
            ...(b.customHeading?.trim()
              ? { customHeading: b.customHeading.trim() }
              : {}),
            itemCount,
            ...(attemptCount && attemptCount < itemCount
              ? { attemptCount }
              : {}),
            ...(b.hasOrChoice ? { hasOrChoice: true } : {}),
            totalMarks: Math.max(0.5, Number(b.totalMarks) || 5),
            lineLimit: Math.max(0, Math.round(Number(b.lineLimit) || 0)),
          };
        }),
      }));

    if (sections.length === 0) {
      res.status(422).json({
        error:
          'Could not detect clear question sections in this sample document. Please upload a sample exam paper with numbered questions and marks.',
      });
      return;
    }

    const computedMarks = sections
      .flatMap((s) => s.blocks)
      .reduce((sum, b) => sum + b.totalMarks, 0);

    res.status(200).json({
      profileName: (raw.profileName || `Learned Pattern (${fileName || 'Sample'})`).trim(),
      category: normalizeCategory(raw.category),
      language: normalizeLanguage(raw.language),
      subjectHint: (raw.subjectHint || '').trim().toLowerCase(),
      defaultTotalMarks: computedMarks || Number(raw.defaultTotalMarks) || 80,
      defaultTimeAllowed: (raw.defaultTimeAllowed || '2 Hours').trim(),
      summary: (raw.summary || 'Learned sections, question types, and marks from uploaded Word paper.').trim(),
      sections,
    });
  } catch (err) {
    sendError(res, err, '/api/gemini/learn-pattern');
  }
}
