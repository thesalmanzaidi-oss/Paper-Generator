import type { Part } from '@google/genai';
import type { PaperConfig, SheetPageImage } from '../_lib/types.js';
import {
  callGeminiJsonServer,
  dataUrlToInlinePart,
  ensureResHelpers,
  parseJsonBody,
  requirePostMethod,
  sendError,
  SUBJECTIVE_GRADE_SCHEMA,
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
    const { pages, meta, targets } = await parseJsonBody<{
      pages?: SheetPageImage[];
      meta?: PaperConfig;
      targets?: Array<{
        questionKey: string;
        section: 'short' | 'long';
        questionIndex: number;
        questionText: string;
        answerKey: string;
        maxMarks: number;
      }>;
    }>(req);

    if (
      !Array.isArray(pages) ||
      pages.length === 0 ||
      !meta ||
      !Array.isArray(targets) ||
      targets.length === 0
    ) {
      res
        .status(400)
        .json({ error: 'Student sheet images and grading targets are required.' });
      return;
    }

    const safePages = pages.slice(0, 16);
    const parts: Part[] = safePages.map(dataUrlToInlinePart);

    const rubricList = targets
      .map(
        (t) =>
          `[${t.questionKey}] (${t.section === 'short' ? 'Short' : 'Long'} Q${
            t.questionIndex + 1
          }, Max Marks: ${t.maxMarks})
Question: ${t.questionText}
Official Answer Key: ${t.answerKey}`
      )
      .join('\n\n');

    const langNote =
      meta.language === 'Urdu'
        ? 'The student answers may be written in Urdu script (اردو). Transcribe Urdu handwriting accurately in proper Unicode Urdu script, and write the one-line grading reason in clear Urdu or simple English.'
        : meta.language === 'Sindhi'
        ? 'The student answers may be written in Sindhi script (سنڌي). Transcribe Sindhi handwriting accurately in proper Unicode Sindhi script, and write the one-line grading reason in clear Sindhi or simple English.'
        : meta.language === 'Roman Urdu'
        ? 'The student answers may be written in Roman Urdu or English. Transcribe accurately and provide a clear one-line grading reason.'
        : 'Transcribe student answers accurately in English and provide a clear one-line grading reason.';

    const category = meta.category || 'general';
    const categoryGradingRule =
      category === 'linguistic'
        ? 'GRADING FOCUS (LINGUISTIC SUBJECT): Evaluate content relevance, language & grammar/spelling accuracy, and completeness of expression.'
        : 'GRADING FOCUS (GENERAL SUBJECT): Evaluate key factual points, scientific/conceptual accuracy, and step-by-step numerical/calculation accuracy (even if written in Urdu or Sindhi).';

    parts.push({
      text: `You are grading a student's subjective exam answer sheet (${safePages.length} page(s) shown in order Page 1..${safePages.length}).
Subject: ${meta.subject} | Category: ${category} | Class: ${meta.className} | Paper Language: ${meta.language}
${langNote}
${categoryGradingRule}

INSTRUCTIONS:
1. Extract Student Name and Roll Number if written on the sheet (else "").
2. Read the student's handwritten/typed answers across all pages and match each written answer to its exact questionKey below.
   - Note: Students may answer questions in any order, or skip optional questions.
   - If a question was NOT attempted by the student, set attempted: false, extractedAnswer: "", marksObtained: 0, confidence: "low", reason: "Not attempted by student", pageIndex: 1.
3. For each attempted question:
   - extractedAnswer: Accurate transcription of the student's written answer.
   - marksObtained: Grade fairly against the Official Answer Key. Partial marks (e.g., 0.5 steps) are allowed, NEVER below 0 and NEVER above Max Marks.
   - reason: A concise one-line explanation stating which key points (or language/step accuracy) were covered or missed.
   - confidence: Set to "low" if handwriting is unclear/hard to read, question numbering is ambiguous, or the answer is blank/incomplete; otherwise "high".
   - pageIndex: 1-based page number (1 to ${safePages.length}) where this answer appears.

QUESTIONS & ANSWER KEYS TO GRADE:
${rubricList}`,
    });

    const parsed = await callGeminiJsonServer<{
      studentName?: string;
      rollNo?: string;
      grades?: unknown[];
    }>({
      routeLabel: '/api/gemini/grade-subjective-batch',
      contents: { parts },
      systemInstruction:
        'You are an experienced school teacher grading student exam sheets from images. Return strictly valid JSON matching the schema.',
      responseSchema: SUBJECTIVE_GRADE_SCHEMA,
    });

    res.status(200).json({
      studentName: (parsed.studentName || '').trim(),
      rollNo: (parsed.rollNo || '').trim(),
      items: parsed.grades || [],
    });
  } catch (err) {
    sendError(res, err, '/api/gemini/grade-subjective-batch');
  }
}
