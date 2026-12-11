import { Type, type Schema } from '@google/genai';
import type { PaperLanguage, SubjectCategory } from '../_lib/types.js';
import {
  callGeminiJsonServer,
  ensureResHelpers,
  MODEL_LITE_CANDIDATES,
  parseJsonBody,
  requirePostMethod,
  sendError,
  type ApiRequest,
  type ApiResponse,
} from '../_lib/geminiServer.js';

export const config = {
  maxDuration: 60,
};

interface FileSnippetInput {
  fileId?: string;
  fileName?: string;
  snippet?: string;
}

const VALID_LANGUAGES: PaperLanguage[] = [
  'English',
  'Urdu',
  'Sindhi',
  'Roman Urdu',
  'Other',
];

const VALID_CONTENT_TYPES = [
  'prose lesson',
  'poem',
  'grammar',
  'exercises',
  'science concepts',
  'numerical problems',
  'mixed',
] as const;

function normalizeLanguage(raw: string | undefined): PaperLanguage {
  const lower = (raw || '').trim().toLowerCase();
  if (lower === 'urdu' || lower.includes('اردو')) return 'Urdu';
  if (lower === 'sindhi' || lower.includes('سنڌي')) return 'Sindhi';
  if (lower === 'roman urdu' || lower === 'roman-urdu') return 'Roman Urdu';
  if (lower === 'english') return 'English';
  if (VALID_LANGUAGES.includes(raw as PaperLanguage)) return raw as PaperLanguage;
  return 'Other';
}

function normalizeCategory(raw: string | undefined): SubjectCategory {
  return (raw || '').trim().toLowerCase() === 'linguistic'
    ? 'linguistic'
    : 'general';
}

function normalizeContentType(
  raw: string | undefined
): (typeof VALID_CONTENT_TYPES)[number] {
  const lower = (raw || '').trim().toLowerCase();
  const match = VALID_CONTENT_TYPES.find((t) => t === lower);
  return match || 'mixed';
}

const DETECT_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    subject: { type: Type.STRING },
    language: {
      type: Type.STRING,
      description: 'Must be one of: English, Urdu, Sindhi, Roman Urdu, Other',
    },
    category: {
      type: Type.STRING,
      description: 'Must be either "linguistic" or "general"',
    },
    contentType: {
      type: Type.STRING,
      description:
        'Must be one of: prose lesson, poem, grammar, exercises, science concepts, numerical problems, mixed',
    },
    chapters: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    classLevelGuess: { type: Type.STRING },
    confidence: { type: Type.NUMBER },
    reason: { type: Type.STRING },
    mixedSubjectsDetected: { type: Type.BOOLEAN },
    fileDetections: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          fileName: { type: Type.STRING },
          subject: { type: Type.STRING },
          language: { type: Type.STRING },
          category: { type: Type.STRING },
          confidence: { type: Type.NUMBER },
          chapters: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: [
          'fileName',
          'subject',
          'language',
          'category',
          'confidence',
          'chapters',
        ],
      },
    },
  },
  required: [
    'subject',
    'language',
    'category',
    'contentType',
    'chapters',
    'classLevelGuess',
    'confidence',
    'reason',
    'mixedSubjectsDetected',
    'fileDetections',
  ],
};

export default async function handler(req: ApiRequest, rawRes: ApiResponse) {
  const res = ensureResHelpers(rawRes);
  if (!requirePostMethod(req, res)) return;

  try {
    const { files } = await parseJsonBody<{ files?: FileSnippetInput[] }>(req);

    if (!Array.isArray(files) || files.length === 0) {
      res.status(400).json({ error: 'At least one file snippet is required for detection.' });
      return;
    }

    const boundedFiles = files
      .slice(0, 12)
      .map((f, idx) => ({
        fileId: f.fileId || `file-${idx}`,
        fileName: String(f.fileName || `File ${idx + 1}`).slice(0, 140),
        snippet: String(f.snippet || '').trim().slice(0, 3200),
      }))
      .filter((f) => f.snippet.length > 0);

    if (boundedFiles.length === 0) {
      res.status(400).json({ error: 'No readable text snippets were provided.' });
      return;
    }

    const snippetBlock = boundedFiles
      .map(
        (f, idx) =>
          `=== FILE ${idx + 1}: "${f.fileName}" ===\n${f.snippet}`
      )
      .join('\n\n');

    const prompt = `Analyze the following study text excerpt(s) (first ~3,000 characters of each uploaded file) and detect the school subject, script/language, category, content type, chapters, and class level.

CRITICAL CLASSIFICATION RULES:
1. CATEGORY ("linguistic" vs "general"):
   - "linguistic" = Language & Literature subjects ONLY: English (lessons, poems, comprehension, grammar, vocabulary), Urdu (اسباق، نظم، قواعد، تفہیم), or Sindhi (سنڌي، سبق، نظم، گرامر).
   - "general" = All content subjects: Science (Physics, Chemistry, Biology, General Science), Mathematics (Algebra, Geometry, Arithmetic), Social Studies / History / Geography, Islamiyat, Computer Science, Pakistan Studies, General Knowledge — EVEN IF the text is written in Urdu script (اردو) or Sindhi script (سنڌي)! Decide strictly by WHAT the subject is, NOT by the writing script.
   - Example: "سائنس — مادہ اور اس کی حالتیں" written in Urdu -> language: "Urdu", subject: "Science (سائنس)", category: "general", contentType: "science concepts".
   - Example: "ریاضی — کسر اور فیصد" written in Urdu -> language: "Urdu", subject: "Mathematics (ریاضی)", category: "general", contentType: "numerical problems".
   - Example: "سبق: دیانت داری / حمد" -> language: "Urdu", subject: "اردو", category: "linguistic", contentType: "prose lesson" or "poem".
2. LANGUAGE: Must be one of "English", "Urdu", "Sindhi", "Roman Urdu", "Other".
3. MIXED SUBJECTS:
   - Inspect each file individually in "fileDetections".
   - Set "mixedSubjectsDetected": true ONLY if different uploaded files clearly belong to genuinely different school subjects (e.g., one file is Science and another is Urdu Literature or Math). Two chapters of the same subject are NOT mixed subjects (false).
4. CHAPTERS: Extract clean chapter/lesson/unit titles seen in the excerpts (e.g., ["Chapter 3: Force and Motion"] or ["سبق 2: ہجرتِ نبوی"]).
5. CLASS LEVEL GUESS: Infer grade/class if mentioned or evident from vocabulary (e.g., "Class VII", "Grade 6", "Class 9"), or "" if unclear.
6. CONFIDENCE: 0.0 to 1.0 reflecting how unambiguous the subject & category detection is. Give < 0.7 if the text is too short, ambiguous, or mixed across subjects.

EXCERPTS:
${snippetBlock}`;

    const raw = await callGeminiJsonServer<{
      subject?: string;
      language?: string;
      category?: string;
      contentType?: string;
      chapters?: string[];
      classLevelGuess?: string;
      confidence?: number;
      reason?: string;
      mixedSubjectsDetected?: boolean;
      fileDetections?: Array<{
        fileName?: string;
        subject?: string;
        language?: string;
        category?: string;
        confidence?: number;
        chapters?: string[];
      }>;
    }>({
      routeLabel: '/api/gemini/detect-subject',
      modelCandidates: MODEL_LITE_CANDIDATES,
      contents: prompt,
      systemInstruction:
        'You are a school curriculum classifier. Return strictly valid JSON matching the schema. Classify category by subject matter ("linguistic" vs "general"), never solely by script.',
      responseSchema: DETECT_SCHEMA,
    });

    const normalizedFileDetections = (raw.fileDetections || []).map((fd, idx) => ({
      fileId: boundedFiles[idx]?.fileId,
      fileName: fd.fileName || boundedFiles[idx]?.fileName || `File ${idx + 1}`,
      subject: (fd.subject || raw.subject || 'General').trim(),
      language: normalizeLanguage(fd.language || raw.language),
      category: normalizeCategory(fd.category || raw.category),
      confidence: Math.min(1, Math.max(0, Number(fd.confidence ?? raw.confidence ?? 0.7))),
      chapters: Array.isArray(fd.chapters)
        ? fd.chapters.map((c) => String(c).trim()).filter(Boolean)
        : [],
    }));

    const confidence = Math.min(
      1,
      Math.max(0, Number(raw.confidence ?? 0.75))
    );

    res.status(200).json({
      subject: (raw.subject || 'General').trim(),
      language: normalizeLanguage(raw.language),
      category: normalizeCategory(raw.category),
      contentType: normalizeContentType(raw.contentType),
      chapters: Array.isArray(raw.chapters)
        ? raw.chapters.map((c) => String(c).trim()).filter(Boolean)
        : [],
      classLevelGuess: (raw.classLevelGuess || '').trim(),
      confidence,
      reason: (raw.reason || '').trim(),
      mixedSubjectsDetected: Boolean(raw.mixedSubjectsDetected),
      fileDetections: normalizedFileDetections,
    });
  } catch (err) {
    sendError(res, err, '/api/gemini/detect-subject');
  }
}
