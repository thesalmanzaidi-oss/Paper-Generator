import type { IncomingMessage, ServerResponse } from 'http';
import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Part,
  type Schema,
} from '@google/genai';
import type {
  PaperConfig,
  QuestionBlockConfig,
  QuestionBlockType,
  SheetPageImage,
} from './types.js';

export interface ApiRequest extends IncomingMessage {
  body?: unknown;
  query?: Record<string, string | string[]>;
}

export interface ApiResponse extends ServerResponse {
  status: (statusCode: number) => ApiResponse;
  json: (body: unknown) => void;
}

export const MODEL_CANDIDATES = [
  'gemini-2.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
] as const;

export const MODEL_LITE_CANDIDATES = [
  'gemini-2.5-flash-lite',
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
  'gemini-2.5-flash',
] as const;

export function getThinkingConfigForModel(model: string): {
  thinkingConfig?: { thinkingLevel: ThinkingLevel };
} {
  if (model.startsWith('gemini-3') || model.startsWith('gemini-4')) {
    return { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } };
  }
  return {};
}
export const MAX_PROMPT_SOURCE_CHARS = 120_000;
const MAX_JSON_BODY_BYTES = 50 * 1024 * 1024; // 50 MB for multi-page sheet scans

let rateLimitCooldownUntil = 0;

export class ServerApiError extends Error {
  status: number;
  retryAfterSeconds?: number;

  constructor(message: string, status: number, retryAfterSeconds?: number) {
    super(message);
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function ensureResHelpers(res: ServerResponse): ApiResponse {
  const apiRes = res as ApiResponse;
  if (typeof apiRes.status !== 'function') {
    apiRes.status = (statusCode: number) => {
      apiRes.statusCode = statusCode;
      return apiRes;
    };
  }
  if (typeof apiRes.json !== 'function') {
    apiRes.json = (body: unknown) => {
      if (!apiRes.headersSent) {
        apiRes.setHeader('Content-Type', 'application/json; charset=utf-8');
      }
      apiRes.end(JSON.stringify(body));
    };
  }
  return apiRes;
}

export function requirePostMethod(req: ApiRequest, res: ApiResponse): boolean {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method not allowed. Use POST.' });
    return false;
  }
  return true;
}

export async function parseJsonBody<T = Record<string, unknown>>(
  req: ApiRequest
): Promise<T> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') {
      try {
        return (req.body.trim() ? JSON.parse(req.body) : {}) as T;
      } catch {
        throw new ServerApiError('Invalid JSON payload sent to server.', 400);
      }
    }
    if (Buffer.isBuffer(req.body)) {
      const text = req.body.toString('utf8').trim();
      try {
        return (text ? JSON.parse(text) : {}) as T;
      } catch {
        throw new ServerApiError('Invalid JSON payload sent to server.', 400);
      }
    }
    if (typeof req.body === 'object') {
      return req.body as T;
    }
  }

  return new Promise<T>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    req.on('data', (chunk: Buffer | string) => {
      if (settled) return;
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      totalBytes += buf.length;
      if (totalBytes > MAX_JSON_BODY_BYTES) {
        settled = true;
        reject(
          new ServerApiError(
            'Uploaded images or text exceeded the server request limit. Please upload fewer pages at a time.',
            413
          )
        );
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({} as T);
        return;
      }
      try {
        resolve(JSON.parse(raw) as T);
      } catch {
        reject(new ServerApiError('Invalid request data sent to the server.', 400));
      }
    });

    req.on('error', () => {
      if (settled) return;
      settled = true;
      reject(new ServerApiError('Failed to read request body.', 400));
    });
  });
}

function isRateLimitError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();
  return (
    (err as { status?: number })?.status === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('429') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  );
}

function isModelUnavailableOrOverloaded(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();
  return (
    status === 503 ||
    status === 404 ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('not_found') ||
    lower.includes('503')
  );
}

function isNonRetryableClientOrAuthError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();
  const status = (err as { status?: number })?.status;
  return (
    status === 400 ||
    status === 401 ||
    status === 403 ||
    lower.includes('missing_gemini_api_key') ||
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('invalid_argument') ||
    lower.includes('unauthorized') ||
    lower.includes('403') ||
    lower.includes('no_text_found')
  );
}

function extractRetryDelaySeconds(err: unknown): number {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const retryDelayMatch = raw.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
  if (retryDelayMatch) {
    return Math.max(5, Math.ceil(Number(retryDelayMatch[1])));
  }
  const textMatch = raw.match(/retry in\s+(\d+(?:\.\d+)?)s/i);
  if (textMatch) {
    return Math.max(5, Math.ceil(Number(textMatch[1])));
  }
  return 30;
}

function extractInnerApiMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const jsonStart = raw.indexOf('{');
  const jsonEnd = raw.lastIndexOf('}');
  if (jsonStart !== -1 && jsonEnd > jsonStart) {
    try {
      const parsed = JSON.parse(raw.slice(jsonStart, jsonEnd + 1)) as {
        error?: { message?: string };
      };
      if (parsed?.error?.message) {
        return parsed.error.message;
      }
    } catch {
      // ignore non-JSON embedded message
    }
  }
  return raw;
}

function assertNotInCooldown(): void {
  const now = Date.now();
  if (now < rateLimitCooldownUntil) {
    const waitSec = Math.max(1, Math.ceil((rateLimitCooldownUntil - now) / 1000));
    throw new ServerApiError(
      `Gemini API free-tier rate limit reached. Please wait ${waitSec}s and click "Try again", or add a billing-enabled key in Settings > Secrets for higher limits.`,
      429,
      waitSec
    );
  }
}

export function getServerGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('MISSING_GEMINI_API_KEY');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function extractAndParseJson<T>(rawText: string | undefined): T {
  console.log('[Auto Paper Generator] Raw Gemini response:', rawText);

  let text = (rawText ?? '').trim();
  if (!text) {
    throw new Error('EMPTY_RESPONSE');
  }

  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace < firstBrace) {
    throw new Error('INVALID_JSON_BOUNDS');
  }

  return JSON.parse(text.slice(firstBrace, lastBrace + 1)) as T;
}

export function toFriendlyServerError(err: unknown): {
  status: number;
  message: string;
  retryAfterSeconds?: number;
} {
  if (err instanceof ServerApiError) {
    return {
      status: err.status,
      message: err.message,
      retryAfterSeconds: err.retryAfterSeconds,
    };
  }

  const upstreamStatus =
    typeof (err as { status?: unknown })?.status === 'number'
      ? (err as { status: number }).status
      : undefined;
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const innerMsg = extractInnerApiMessage(err);
  const lower = `${raw} ${innerMsg}`.toLowerCase();

  if (lower.includes('missing_gemini_api_key')) {
    return {
      status: 500,
      message:
        'GEMINI_API_KEY is not configured on the server. Please add it to your environment variables and try again.',
    };
  }
  if (
    upstreamStatus === 401 ||
    upstreamStatus === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthorized')
  ) {
    return {
      status: 403,
      message:
        'The server Gemini API key could not be authorized. Please verify GEMINI_API_KEY.',
    };
  }
  if (isRateLimitError(err)) {
    const waitSec = extractRetryDelaySeconds(err);
    return {
      status: 429,
      retryAfterSeconds: waitSec,
      message: `Gemini API rate limit reached. Please wait ${waitSec}s and click "Try again", or select a billing-enabled API key for higher limits.`,
    };
  }
  if (
    upstreamStatus === 503 ||
    lower.includes('unavailable') ||
    lower.includes('high demand')
  ) {
    return {
      status: 503,
      message:
        'The Gemini AI service is temporarily experiencing high demand. Please wait a few seconds and click "Try again".',
    };
  }
  if (upstreamStatus === 404 || lower.includes('not_found')) {
    return {
      status: 404,
      message:
        'The configured Gemini model was not found or is unavailable. Please click "Try again".',
    };
  }
  if (upstreamStatus === 400 || lower.includes('invalid_argument')) {
    return {
      status: 400,
      message:
        innerMsg && innerMsg.length < 240
          ? `Request limit or input error: ${innerMsg}`
          : 'The uploaded text or images exceeded the model input limit. Please trim the content and try again.',
    };
  }
  if (
    err instanceof SyntaxError ||
    lower.includes('empty_response') ||
    lower.includes('invalid_json_bounds') ||
    lower.includes('json')
  ) {
    return {
      status: 502,
      message: 'The AI response could not be formatted cleanly. Please click "Try again".',
    };
  }
  if (lower.includes('no_text_found')) {
    return {
      status: 422,
      message:
        'Gemini Vision could not find any readable text in this PDF. Please check if the scanned pages are clear.',
    };
  }
  if (lower.includes('network') || lower.includes('fetch') || lower.includes('timeout')) {
    return {
      status: 504,
      message:
        'A network interruption occurred while contacting Gemini. Please click "Try again".',
    };
  }

  return {
    status: upstreamStatus && upstreamStatus >= 400 ? upstreamStatus : 500,
    message:
      innerMsg && innerMsg.length < 220
        ? `${innerMsg} Please click "Try again".`
        : 'Could not complete the AI request right now. Please click "Try again".',
  };
}

export async function runWithServerRetry<T>(
  routeLabel: string,
  fn: (ai: GoogleGenAI, model: string) => Promise<T>,
  modelCandidates: readonly string[] = MODEL_CANDIDATES
): Promise<T> {
  assertNotInCooldown();
  const ai = getServerGeminiClient();
  let lastError: unknown;

  for (let modelIdx = 0; modelIdx < modelCandidates.length; modelIdx++) {
    const model = modelCandidates[modelIdx];

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await fn(ai, model);
      } catch (err) {
        lastError = err;
        const errStatus = (err as { status?: number })?.status;
        const errMessage = err instanceof Error ? err.message : String(err ?? '');

        console.error(
          `[Auto Paper Generator] ${routeLabel} (${model}) attempt ${attempt + 1} error:`,
          {
            status: errStatus ?? 'unknown',
            message: errMessage,
          }
        );

        if (isRateLimitError(err)) {
          const waitSec = extractRetryDelaySeconds(err);
          rateLimitCooldownUntil = Date.now() + waitSec * 1000;
          throw err;
        }

        const is404 =
          errStatus === 404 || errMessage.toLowerCase().includes('not_found');
        if (is404) {
          break;
        }

        if (isNonRetryableClientOrAuthError(err)) {
          throw err;
        }

        if (attempt === 1) {
          if (isModelUnavailableOrOverloaded(err)) {
            break;
          }
          throw err;
        }

        await new Promise((r) =>
          setTimeout(r, isModelUnavailableOrOverloaded(err) ? 1200 : 800)
        );
      }
    }
  }

  throw lastError;
}

export async function callGeminiJsonServer<T>(options: {
  routeLabel: string;
  contents: string | { parts: Part[] };
  systemInstruction: string;
  responseSchema: Schema;
  modelCandidates?: readonly string[];
}): Promise<T> {
  return runWithServerRetry(
    options.routeLabel,
    async (ai, model) => {
      const response = await ai.models.generateContent({
        model,
        contents: options.contents,
        config: {
          systemInstruction: options.systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: options.responseSchema,
          ...getThinkingConfigForModel(model),
        },
      });

      return extractAndParseJson<T>(response.text);
    },
    options.modelCandidates
  );
}

export function sendError(
  res: ServerResponse,
  err: unknown,
  routeLabel = 'unknown'
): void {
  const apiRes = ensureResHelpers(res);
  const errStatus = (err as { status?: unknown })?.status;
  const errMessage = err instanceof Error ? err.message : String(err ?? '');
  console.error(`[Auto Paper Generator] Route ${routeLabel} failed:`, {
    status: errStatus ?? 'none',
    message: errMessage,
  });

  const { status, message, retryAfterSeconds } = toFriendlyServerError(err);
  if (retryAfterSeconds && !apiRes.headersSent) {
    apiRes.setHeader('Retry-After', String(retryAfterSeconds));
  }
  apiRes.status(status).json({
    error: message,
    ...(retryAfterSeconds ? { retryAfterSeconds } : {}),
  });
}

export function getLanguageInstruction(language: PaperConfig['language']): string {
  if (language === 'Urdu') {
    return 'Write EVERY question, MCQ option (A, B, C, D), True/False answer ("صحیح" or "غلط"), and answer key in proper Unicode Urdu script (اردو). Do not use English except for unavoidable scientific symbols or numbers.';
  }
  if (language === 'Sindhi') {
    return 'Write EVERY question, MCQ option (A, B, C, D), True/False answer ("صحيح" or "غلط"), and answer key in proper Unicode Sindhi script (سنڌي). Use natural Sindhi academic phrasing and do not mix Urdu or English unless unavoidable scientific symbols.';
  }
  if (language === 'Roman Urdu') {
    return 'Write EVERY question, MCQ option, True/False answer, and answer key in natural Roman Urdu (Urdu written using the English alphabet).';
  }
  if (language === 'Other') {
    return 'Write EVERY question, option, and answer key in the exact primary language of the SOURCE TEXT.';
  }
  return 'Write EVERY question, MCQ option, True/False answer, and answer key in clear, standard academic English.';
}

export function normalizeCorrectOption(val: string | undefined): 'A' | 'B' | 'C' | 'D' {
  const upper = (val ?? '').trim().toUpperCase();
  if (upper === 'A' || upper === 'B' || upper === 'C' || upper === 'D') {
    return upper;
  }
  return 'A';
}

export function prepareSourceTextForPrompt(
  sourceText: string,
  maxChars: number = MAX_PROMPT_SOURCE_CHARS
): string {
  const trimmed = sourceText.trim();
  if (trimmed.length <= maxChars) {
    return trimmed;
  }

  const headLen = Math.floor(maxChars * 0.45);
  const midLen = Math.floor(maxChars * 0.30);
  const tailLen = maxChars - headLen - midLen;

  const head = trimmed.slice(0, headLen);
  const midStart = Math.max(headLen, Math.floor((trimmed.length - midLen) / 2));
  const mid = trimmed.slice(midStart, midStart + midLen);
  const tail = trimmed.slice(Math.max(midStart + midLen, trimmed.length - tailLen));

  return [
    head,
    '\n\n[... middle excerpt from uploaded chapters ...]\n\n',
    mid,
    '\n\n[... closing excerpt from uploaded chapters ...]\n\n',
    tail,
  ].join('');
}

export function buildBasePromptHeader(
  config: PaperConfig,
  sourceText: string
): { rules: string; sourceBlock: string } {
  const category = config.category || 'general';
  const subjectName = String(config.subject || '');
  const subjectLower = subjectName.toLowerCase();
  const isMath =
    subjectLower.includes('math') ||
    subjectLower.includes('algebra') ||
    subjectLower.includes('geometry') ||
    subjectLower.includes('حساب') ||
    subjectLower.includes('ریاضی') ||
    subjectLower.includes('رياضي');
  const isScience =
    subjectLower.includes('science') ||
    subjectLower.includes('biology') ||
    subjectLower.includes('physics') ||
    subjectLower.includes('chemistry') ||
    subjectLower.includes('سائنس');

  const categoryRule =
    category === 'linguistic'
      ? config.grammarOnlyFromFile
        ? `CATEGORY RULE (LINGUISTIC — STRICT FILE MODE):
- Comprehension passages, poems, literature/lesson questions, AND grammar/composition items MUST come strictly from words, sentences, and topics in the SOURCE TEXT below. Do not invent unrelated outside material.`
        : `CATEGORY RULE (LINGUISTIC — BALANCED LANGUAGE & LITERATURE):
- Comprehension passages, poems, word meanings, and all literature/lesson questions MUST come ONLY from the uploaded SOURCE TEXT.
- Grammar and composition items (tenses, parts of speech, proverbs, plurals, synonyms/antonyms, letters, applications, essays) may use standard Class "${String(
            config.className || ''
          )}" level items, while strongly preferring vocabulary, idioms, and sentences drawn from the uploaded lessons.`
      : `CATEGORY RULE (GENERAL SUBJECT — STRICT SOURCE GROUNDING):
- Every single question, definition, reason, calculation, option, and answer MUST come ONLY from the SOURCE TEXT provided below.
- DO NOT invent outside facts or use external trivia not present in the SOURCE TEXT.${
          isMath
            ? '\n- MATH RULE: Include step-by-step worked solutions and final units/answers inside the "answer" field of every problem.'
            : ''
        }${
          isScience
            ? '\n- SCIENCE RULE: Emphasize precise definitions, "Why / Give reason" questions, clear differences/comparisons, and text-described diagram/labeling prompts grounded in the chapters.'
            : ''
        }`;

  const rules = `You are an experienced school teacher and examiner creating an official exam paper.

${categoryRule}

CHAPTER COVERAGE & CLASS-LEVEL RULES:
- Spread questions evenly across ALL chapters/files/topics in the SOURCE TEXT — never cluster all questions from only one paragraph.
- Avoid repeating the same question, vocabulary word, or concept across items or sections.
- Match vocabulary, cognitive depth, and question phrasing strictly to Class "${String(
    config.className || ''
  )}", Subject "${subjectName}"${
    config.chapters ? `, Chapters "${String(config.chapters)}"` : ''
  }.
- Difficulty level: ${String(config.difficulty || 'Mixed')}.
- Language: ${String(config.language || 'English')}. ${getLanguageInstruction(
    config.language
  )}`;

  const preparedSource = prepareSourceTextForPrompt(sourceText, MAX_PROMPT_SOURCE_CHARS);
  const sourceBlock = `SOURCE TEXT:
"""
${preparedSource}
"""`;

  return { rules, sourceBlock };
}

export function isAllowedInlineMimeType(mime: unknown): mime is string {
  if (typeof mime !== 'string') return false;
  const trimmed = mime.trim().toLowerCase();
  return trimmed.startsWith('image/') || trimmed === 'application/pdf';
}

export function dataUrlToInlinePart(page: SheetPageImage): Part {
  const mimeType = isAllowedInlineMimeType(page.mimeType)
    ? page.mimeType
    : 'image/jpeg';
  const raw = typeof page.dataUrl === 'string' ? page.dataUrl : '';
  const base64 = raw.includes(',') ? raw.split(',')[1] : raw;
  return {
    inlineData: {
      mimeType,
      data: base64,
    },
  };
}

export const MCQ_ITEM_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    question: { type: Type.STRING },
    options: {
      type: Type.OBJECT,
      properties: {
        A: { type: Type.STRING },
        B: { type: Type.STRING },
        C: { type: Type.STRING },
        D: { type: Type.STRING },
      },
      required: ['A', 'B', 'C', 'D'],
    },
    correctOption: {
      type: Type.STRING,
      description: 'Exact single letter: A, B, C, or D',
    },
  },
  required: ['question', 'options', 'correctOption'],
};

export const FIB_ITEM_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    question: { type: Type.STRING },
    answer: { type: Type.STRING },
  },
  required: ['question', 'answer'],
};

export const TF_ITEM_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    statement: { type: Type.STRING },
    answer: { type: Type.STRING },
  },
  required: ['statement', 'answer'],
};

export const SUBJ_ITEM_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    question: { type: Type.STRING },
    answer: { type: Type.STRING },
  },
  required: ['question', 'answer'],
};

export const SUBJECTIVE_GRADE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    studentName: { type: Type.STRING },
    rollNo: { type: Type.STRING },
    grades: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          questionKey: { type: Type.STRING },
          attempted: { type: Type.BOOLEAN },
          extractedAnswer: { type: Type.STRING },
          marksObtained: { type: Type.NUMBER },
          reason: { type: Type.STRING },
          confidence: { type: Type.STRING },
          pageIndex: { type: Type.INTEGER },
        },
        required: [
          'questionKey',
          'attempted',
          'extractedAnswer',
          'marksObtained',
          'reason',
          'confidence',
          'pageIndex',
        ],
      },
    },
  },
  required: ['studentName', 'rollNo', 'grades'],
};

export const GENERATED_SUB_ITEM_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    prompt: { type: Type.STRING },
    answer: { type: Type.STRING },
    orPrompt: { type: Type.STRING },
    orAnswer: { type: Type.STRING },
    options: {
      type: Type.OBJECT,
      properties: {
        A: { type: Type.STRING },
        B: { type: Type.STRING },
        C: { type: Type.STRING },
        D: { type: Type.STRING },
      },
    },
    correctOption: { type: Type.STRING },
  },
  required: ['prompt', 'answer'],
};

export const GENERATED_BLOCK_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    blockId: { type: Type.STRING },
    headingPrompt: { type: Type.STRING },
    passage: { type: Type.STRING },
    subItems: { type: Type.ARRAY, items: GENERATED_SUB_ITEM_SCHEMA },
    modelAnswer: { type: Type.STRING },
  },
  required: ['blockId', 'headingPrompt', 'subItems'],
};

export function describeBlockSpec(
  block: QuestionBlockConfig,
  qNum: number,
  sectionTitle: string,
  language: PaperConfig['language']
): string {
  const isUrdu = language === 'Urdu';
  const isSindhi = language === 'Sindhi';
  const count = Math.max(1, Number(block.itemCount) || 1);
  const attempt = block.attemptCount
    ? Math.min(count, Math.max(1, Number(block.attemptCount)))
    : count;
  const customHint = (block.customHeading || '').trim();
  const headingDirective = customHint
    ? `Use this exact headingPrompt (in ${language}): "${customHint}"`
    : isUrdu
    ? `Write a clear, formal Urdu exam headingPrompt for this question (do NOT include "سوال نمبر X:" prefix — the UI prepends it automatically).`
    : isSindhi
    ? `Write a clear, formal Sindhi (سنڌي) exam headingPrompt for this question (do NOT include "سوال X:" prefix — the UI prepends it automatically).`
    : `Write a clear formal exam headingPrompt in ${language} (do NOT include "Q1:" prefix — the UI prepends it automatically).`;

  const orChoiceNote = block.hasOrChoice
    ? ` INTERNAL CHOICE ("OR"): Return EXACTLY ${count} items in "subItems". For EVERY item, you MUST provide BOTH "orPrompt" (a distinct alternative question of equal marks) AND "orAnswer" (its complete model answer) so each item prints as "Part A OR Part B".`
    : '';

  const typeRules: Record<QuestionBlockType, string> = {
    comprehension: `Type: COMPREHENSION PASSAGE (تفہیم / تفھيم). Pick/adapt a cohesive 6-10 sentence passage directly from SOURCE TEXT and put it in "passage". Then create EXACTLY ${count} comprehension sub-questions in "subItems" based strictly on that passage, with concise answers in "answer".`,
    makeSentences: `Type: MAKE SENTENCES (جملے بنائیں). Pick EXACTLY ${count} meaningful words, idioms, or phrases from SOURCE TEXT. Put ONLY the word/phrase in each subItem's "prompt", and put an example sentence using it in "answer".`,
    proverbs: `Type: PROVERBS COMPLETE & MEANING (ضرب الامثال / پهاڪا). Pick EXACTLY ${count} proverbs/sayings from SOURCE TEXT (or standard class-level proverbs if allowed). Put the incomplete proverb with "________" for the missing half in "prompt", and put the complete proverb + its meaning in "answer".`,
    plurals: `Type: PLURALS & PLURAL-OF-PLURALS (جمع اور جمع الجمع). Pick EXACTLY ${count} singular nouns/words from SOURCE TEXT. Put ONLY the singular word in "prompt", and put the plural & plural-of-plurals in "answer".`,
    sentenceTypes: `Type: POSITIVE, NEGATIVE & INTERROGATIVE SENTENCES (فعلِ مثبت، منفی، سوالیہ). Create EXACTLY ${count} items grounded in SOURCE TEXT. Each subItem's "prompt" gives a sentence/cue to convert into Positive, Negative, and Interrogative forms, and "answer" provides the 3 complete sentences.`,
    synonymsAntonyms: `Type: SYNONYMS & ANTONYMS (مترادف و متضاد / هم معنيٰ ۽ ضد). Pick EXACTLY ${count} vocabulary words (preferring SOURCE TEXT). Put ONLY the word in "prompt", and put "Synonym / Antonym" (or مترادف / متضاد) clearly in "answer".`,
    translation: `Type: TRANSLATION (ترجمہ / ترجمو). Create EXACTLY ${count} sentences or short excerpts from SOURCE TEXT to translate accurately, with the target translation in "answer".`,
    tensesGrammar: `Type: TENSES & PARTS OF SPEECH / GRAMMAR. Create EXACTLY ${count} grammar questions (e.g., identify parts of speech, change tense, or correct sentence structure, preferring sentences/words from SOURCE TEXT) in "prompt" and the exact grammatical answer in "answer".`,
    composition: `Type: LETTER / APPLICATION / ESSAY COMPOSITION. Create EXACTLY ${count} age-appropriate composition prompts (preferring themes from SOURCE TEXT; students attempt ${attempt}). Put the topic/prompt in "prompt" and a key outline/points in "answer".${orChoiceNote}`,
    wordMeanings: `Type: WORD MEANINGS (الفاظ کے معانی). Pick EXACTLY ${count} important vocabulary words from SOURCE TEXT. Put ONLY the word in "prompt", and its contextual meaning from SOURCE TEXT in "answer".`,
    centralIdea: `Type: CENTRAL IDEA OF POEM / LESSON (نظم کا مرکزی خیال). Leave "subItems" as an empty array []. Write a clear question instruction in "headingPrompt" naming the poem/lesson from SOURCE TEXT, and write the complete model central idea answer in "modelAnswer" strictly from SOURCE TEXT.`,
    shortQuestions: `Type: SHORT QUESTIONS. Create EXACTLY ${count} short questions strictly from SOURCE TEXT (students will attempt ${attempt} out of ${count}; mention the choice instruction naturally in "headingPrompt"). Put each question in subItem "prompt" and a concise 2-3 sentence model answer in "answer".${orChoiceNote}`,
    longQuestions: `Type: LONG QUESTIONS. Create EXACTLY ${count} detailed long questions strictly from SOURCE TEXT (students will attempt ${attempt} out of ${count}; mention the choice instruction naturally in "headingPrompt"). Put each question in subItem "prompt" and a structured rubric/model answer in "answer".${orChoiceNote}`,
    mcqs: `Type: MCQs. Create EXACTLY ${count} Multiple Choice Questions strictly from SOURCE TEXT. Put each stem in "prompt", 4 distinct options in "options" ({A, B, C, D}), the single letter in "correctOption", and also put that letter in "answer".`,
    fillInTheBlanks: `Type: FILL IN THE BLANKS. Create EXACTLY ${count} fill-in-the-blank sentences strictly from SOURCE TEXT using "_____" for the blank in "prompt", and the exact missing word/phrase in "answer".`,
    trueFalse: `Type: TRUE / FALSE. Create EXACTLY ${count} True/False statements strictly from SOURCE TEXT in "prompt", and ${
      isUrdu ? '"صحیح" or "غلط"' : isSindhi ? '"صحيح" or "غلط"' : '"True" or "False"'
    } in "answer".`,
    matchColumns: `Type: MATCH THE COLUMNS (Column A & Column B). Create EXACTLY ${count} matching pairs strictly from SOURCE TEXT. Put the Column A term/phrase in "prompt" and its exact matching Column B statement/definition in "answer" (the UI formats them as shuffled Column A and Column B!).`,
    numericalProblems: `Type: NUMERICAL / PROBLEM-SOLVING QUESTIONS. Create EXACTLY ${count} calculation/problem-solving questions strictly from SOURCE TEXT (students attempt ${attempt}). Put the full problem statement with given values in "prompt", and put clear step-by-step working + final answer with units in "answer".${orChoiceNote}`,
    scienceReasons: `Type: SCIENCE REASONS ("WHY"), DEFINITIONS & COMPARISONS. Create EXACTLY ${count} conceptual questions strictly from SOURCE TEXT (students attempt ${attempt}). Emphasize "Give reason why...", definitions, or differences/comparisons in "prompt", and concise key points in "answer".${orChoiceNote}`,
    diagramLabel: `Type: DIAGRAM / LABELING QUESTIONS. Create EXACTLY ${count} diagram-drawing or text-described labeling questions strictly from SOURCE TEXT (students attempt ${attempt}). Describe clearly what diagram to draw/label and which parts to label in "prompt", and list all key labeled parts + functions in "answer".${orChoiceNote}`,
    referenceContext: `Type: REFERENCE TO CONTEXT / MAP / SOURCE-BASED QUESTIONS. Create EXACTLY ${count} questions strictly from SOURCE TEXT referencing a lesson event, quote, historical/Islamiyat reference, or map feature mentioned in the text, with model answers in "answer".${orChoiceNote}`,
  };

  return `BLOCK [blockId="${block.id}", Section="${sectionTitle}", Question #${qNum}, Marks=${block.totalMarks}]:
${headingDirective}
${typeRules[block.type] || typeRules.shortQuestions}`;
}
