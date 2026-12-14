import { Type, type Schema } from '@google/genai';
import {
  callGeminiJsonServer,
  MODEL_LITE_CANDIDATES,
  parseJsonBody,
  sendError,
  type ApiRequest,
  type ApiResponse,
} from '../geminiServer.js';

const SPLIT_CHAPTERS_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    chapters: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          startMarker: {
            type: Type.STRING,
            description:
              'Exact verbatim 20-60 character substring copied directly from the start/heading of this chapter in the input text.',
          },
          endMarker: {
            type: Type.STRING,
            description:
              'Exact verbatim 20-50 character substring near the end of this chapter, or empty string "" if it ends right before the next chapter.',
          },
        },
        required: ['title', 'startMarker', 'endMarker'],
      },
    },
  },
  required: ['chapters'],
};

const MAX_SPLIT_INPUT_CHARS = 120_000;

function buildOutlineForVeryLargeText(raw: string): string {
  // For documents > 120k chars, send heading-rich lines plus surrounding context
  // while keeping exact verbatim substrings intact so markers match the original text.
  const lines = raw.split(/\r?\n/);
  const picked: string[] = [];
  let charBudget = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    const looksLikeHeading =
      trimmed.length > 0 &&
      trimmed.length <= 120 &&
      (/^(chapter|unit|lesson|poem|part|module|section|bab|sabaq|سبق|باب|نظم|حصہ|یونٹ|فصل)\b/i.test(
        trimmed
      ) ||
        /^(#+\s|[0-9]+[.)]\s|[IVXLCDM]+[.)]\s)/.test(trimmed) ||
        (trimmed.length >= 4 && trimmed === trimmed.toUpperCase() && /[A-Z]/.test(trimmed)));

    if (looksLikeHeading || i < 40 || i > lines.length - 20) {
      const nextLine = lines[i + 1] ? `\n${lines[i + 1].slice(0, 120)}` : '';
      const snippet = `${line}${nextLine}`;
      if (charBudget + snippet.length + 2 > MAX_SPLIT_INPUT_CHARS) break;
      picked.push(snippet);
      charBudget += snippet.length + 2;
    }
  }

  const joined = picked.join('\n');
  if (joined.trim().length >= 300) {
    return joined;
  }
  return raw.slice(0, MAX_SPLIT_INPUT_CHARS);
}

export async function handleSplitChapters(
  req: ApiRequest,
  res: ApiResponse
): Promise<void> {
  try {
    const body = await parseJsonBody<{
      sourceText?: string;
      text?: string;
      fileName?: string;
    }>(req);

    const rawInput =
      typeof body.sourceText === 'string' && body.sourceText.trim()
        ? body.sourceText
        : body.text;
    const fileName = body.fileName;

    if (typeof rawInput !== 'string' || !rawInput.trim()) {
      res.status(400).json({ error: 'Study text is required to split chapters.' });
      return;
    }

    const trimmed = rawInput.trim();
    const inputForModel =
      trimmed.length <= MAX_SPLIT_INPUT_CHARS
        ? trimmed
        : buildOutlineForVeryLargeText(trimmed);

    const prompt = `Identify all distinct chapters, units, lessons, or poems in the document "${String(
      fileName || 'study_material'
    ).slice(0, 120)}".

INSTRUCTIONS:
1. Return an ordered list of chapters in "chapters".
2. For each chapter:
   - "title": Clean, descriptive chapter/lesson title (e.g., "Chapter 1: Cell Structure" or "سبق 2: ہجرتِ نبوی").
   - "startMarker": Copy an EXACT, VERBATIM substring (20 to 60 characters) directly from the heading or opening line of that chapter in the text below. Do NOT paraphrase or alter spacing/punctuation—it will be searched via indexOf() to cut the full text locally.
   - "endMarker": Copy an EXACT, VERBATIM substring (20 to 50 characters) from the last line/sentence of that chapter, or "" if it runs up to the next chapter's startMarker.
3. If the document is only a single chapter/lesson, return 1 item covering it.

TEXT:
"""
${inputForModel}
"""`;

    const parsed = await callGeminiJsonServer<{
      chapters?: Array<{
        title?: string;
        startMarker?: string;
        endMarker?: string;
      }>;
    }>({
      routeLabel: '/api/gemini/split-chapters',
      modelCandidates: MODEL_LITE_CANDIDATES,
      contents: prompt,
      systemInstruction:
        'You identify chapter boundaries in school textbooks and notes. Return strictly valid JSON matching the schema with verbatim startMarker substrings from the provided text.',
      responseSchema: SPLIT_CHAPTERS_SCHEMA,
    });

    const cleaned = (parsed.chapters || [])
      .map((ch, idx) => ({
        title: (ch.title || `Chapter ${idx + 1}`).trim(),
        startMarker: (ch.startMarker || '').trim(),
        endMarker: (ch.endMarker || '').trim(),
      }))
      .filter((ch) => ch.title.length > 0);

    res.status(200).json({ chapters: cleaned });
  } catch (err) {
    sendError(res, err, '/api/gemini/split-chapters');
  }
}
