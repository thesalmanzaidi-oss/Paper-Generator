import { Type, type Part, type Schema } from '@google/genai';
import type { PaperConfig, SheetPageImage } from '../../src/types/paper';
import {
  callGeminiJsonServer,
  dataUrlToInlinePart,
  ensureResHelpers,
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
    const { pages, meta, counts } = await parseJsonBody<{
      pages?: SheetPageImage[];
      meta?: PaperConfig;
      counts?: { mcqCount: number; tfCount: number; fibCount: number };
    }>(req);

    if (!Array.isArray(pages) || pages.length === 0 || !meta || !counts) {
      res
        .status(400)
        .json({ error: 'Please upload at least one objective sheet page.' });
      return;
    }

    const parts: Part[] = pages.slice(0, 10).map(dataUrlToInlinePart);
    parts.push({
      text: `You are reading a student's filled objective answer sheet photo/scan for:
Subject: ${meta.subject}, Class: ${meta.className}, Language: ${meta.language}.

Extract:
1. Student Name and Roll Number if written at the top (empty string "" if not visible).
2. MCQs (1 to ${Number(counts.mcqCount) || 0}): Look carefully at the filled/circled/ticked bubbles (A, B, C, or D) for each numbered row.
   - Return selectedOption as "A", "B", "C", "D", or "" if left blank or ambiguous.
   - Set confidence to "low" if a mark is faint, smudged, multiple bubbles look marked, or ambiguous; otherwise "high".
3. True/False (1 to ${Number(counts.tfCount) || 0}): If present on the sheet, return "True", "False" (or "صحیح"/"غلط" if Urdu), or "" if blank.
4. Fill in the Blanks (1 to ${Number(counts.fibCount) || 0}): If present on the sheet, transcribe the student's written answer verbatim (preserve Urdu script if written in Urdu).`,
    });

    const schema: Schema = {
      type: Type.OBJECT,
      properties: {
        studentName: { type: Type.STRING },
        rollNo: { type: Type.STRING },
        mcqAnswers: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              questionNumber: { type: Type.INTEGER },
              selectedOption: { type: Type.STRING },
              confidence: { type: Type.STRING },
            },
            required: ['questionNumber', 'selectedOption', 'confidence'],
          },
        },
        tfAnswers: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              questionNumber: { type: Type.INTEGER },
              selectedAnswer: { type: Type.STRING },
            },
            required: ['questionNumber', 'selectedAnswer'],
          },
        },
        fibAnswers: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              questionNumber: { type: Type.INTEGER },
              writtenAnswer: { type: Type.STRING },
            },
            required: ['questionNumber', 'writtenAnswer'],
          },
        },
      },
      required: ['studentName', 'rollNo', 'mcqAnswers', 'tfAnswers', 'fibAnswers'],
    };

    const raw = await callGeminiJsonServer<{
      studentName?: string;
      rollNo?: string;
      mcqAnswers?: Array<{
        questionNumber: number;
        selectedOption: string;
        confidence: string;
      }>;
      tfAnswers?: Array<{ questionNumber: number; selectedAnswer: string }>;
      fibAnswers?: Array<{ questionNumber: number; writtenAnswer: string }>;
    }>({
      routeLabel: '/api/gemini/check-objective-sheet',
      contents: { parts },
      systemInstruction:
        'You are an accurate OMR bubble sheet and handwritten objective sheet reader. Return only structured JSON matching the schema.',
      responseSchema: schema,
    });

    res.status(200).json({
      studentName: (raw.studentName || '').trim(),
      rollNo: (raw.rollNo || '').trim(),
      mcqAnswers: (raw.mcqAnswers || []).map((item) => {
        const opt = (item.selectedOption || '').trim().toUpperCase();
        return {
          questionNumber: item.questionNumber,
          selectedOption: ['A', 'B', 'C', 'D'].includes(opt) ? opt : '',
          confidence: item.confidence === 'low' ? 'low' : 'high',
        };
      }),
      tfAnswers: raw.tfAnswers || [],
      fibAnswers: raw.fibAnswers || [],
    });
  } catch (err) {
    sendError(res, err, '/api/gemini/check-objective-sheet');
  }
}
