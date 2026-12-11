import { Type, type Part, type Schema } from '@google/genai';
import type {
  PaperConfig,
  SheetPageImage,
  SubjectiveGradeEntry,
} from '../../src/types/paper';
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
    const { pages, meta, entry } = await parseJsonBody<{
      pages?: SheetPageImage[];
      meta?: PaperConfig;
      entry?: SubjectiveGradeEntry;
    }>(req);

    if (!meta || !entry) {
      res
        .status(400)
        .json({ error: 'Question details are required to re-check.' });
      return;
    }

    const safePages = Array.isArray(pages) ? pages.slice(0, 16) : [];
    const parts: Part[] = safePages.map(dataUrlToInlinePart);
    const label = `${entry.section === 'short' ? 'Short' : 'Long'} Question ${
      entry.questionIndex + 1
    }`;

    parts.push({
      text: `Re-check ONLY ${label} (${entry.questionKey}) for this student.
Subject: ${meta.subject} | Class: ${meta.className} | Language: ${meta.language}

Question: ${entry.questionText}
Official Answer Key: ${entry.answerKey}
Maximum Marks: ${entry.maxMarks}

Current teacher/OCR text for reference (verify against the attached images if images are present):
"${entry.extractedAnswer || '(empty)'}"

Instructions:
- Re-read the attached sheet image(s) carefully (or evaluate the current text if no new handwriting differs).
- Extract the complete answer accurately (preserve Urdu script if written in Urdu).
- Assign fair marks between 0 and ${entry.maxMarks} (partial marks allowed, never above ${entry.maxMarks}).
- Give a concise one-line reason noting key points covered or missed.
- Set confidence to "high" or "low" (low if unclear handwriting or blank).
- Return pageIndex (1 to ${Math.max(1, safePages.length)}).`,
    });

    const schema: Schema = {
      type: Type.OBJECT,
      properties: {
        attempted: { type: Type.BOOLEAN },
        extractedAnswer: { type: Type.STRING },
        marksObtained: { type: Type.NUMBER },
        reason: { type: Type.STRING },
        confidence: { type: Type.STRING },
        pageIndex: { type: Type.INTEGER },
      },
      required: [
        'attempted',
        'extractedAnswer',
        'marksObtained',
        'reason',
        'confidence',
        'pageIndex',
      ],
    };

    const parsed = await callGeminiJsonServer<{
      attempted: boolean;
      extractedAnswer: string;
      marksObtained: number;
      reason: string;
      confidence: string;
      pageIndex: number;
    }>({
      routeLabel: '/api/gemini/recheck-subjective',
      contents: { parts },
      systemInstruction:
        'You are a careful school teacher re-evaluating one student exam answer. Return only valid JSON matching the schema.',
      responseSchema: schema,
    });

    res.status(200).json(parsed);
  } catch (err) {
    sendError(res, err, '/api/gemini/recheck-subjective');
  }
}
