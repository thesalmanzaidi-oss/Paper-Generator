import 'dotenv/config';
import express, {
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Part,
  type Schema,
} from '@google/genai';
import type {
  PaperConfig,
  PaperSectionConfig,
  QuestionBlockConfig,
  QuestionBlockType,
  QuestionCategory,
  SheetPageImage,
  SubjectiveGradeEntry,
} from './src/types/paper.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL_CANDIDATES = ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'] as const;
const MAX_PROMPT_SOURCE_CHARS = 120_000;

let rateLimitCooldownUntil = 0;

class ServerApiError extends Error {
  status: number;
  retryAfterSeconds?: number;

  constructor(message: string, status: number, retryAfterSeconds?: number) {
    super(message);
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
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

function getServerGeminiClient(): GoogleGenAI {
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

function extractAndParseJson<T>(rawText: string | undefined): T {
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

function toFriendlyServerError(err: unknown): {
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
        'GEMINI_API_KEY is not configured on the server. Please add it in Settings > Secrets and try again.',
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
        'The server Gemini API key could not be authorized. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (isRateLimitError(err)) {
    const waitSec = extractRetryDelaySeconds(err);
    return {
      status: 429,
      retryAfterSeconds: waitSec,
      message: `Gemini API rate limit reached. Please wait ${waitSec}s and click "Try again", or select a billing-enabled API key in Settings > Secrets for higher limits.`,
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

async function runWithServerRetry<T>(
  routeLabel: string,
  fn: (ai: GoogleGenAI, model: string) => Promise<T>
): Promise<T> {
  assertNotInCooldown();
  const ai = getServerGeminiClient();
  let lastError: unknown;

  for (let modelIdx = 0; modelIdx < MODEL_CANDIDATES.length; modelIdx++) {
    const model = MODEL_CANDIDATES[modelIdx];

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await fn(ai, model);
      } catch (err) {
        lastError = err;
        const errStatus = (err as { status?: number })?.status;
        const errMessage = err instanceof Error ? err.message : String(err ?? '');

        console.error(`[Auto Paper Generator] ${routeLabel} (${model}) attempt ${attempt + 1} error:`, {
          status: errStatus ?? 'unknown',
          message: errMessage,
        });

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

        await new Promise((r) => setTimeout(r, isModelUnavailableOrOverloaded(err) ? 1200 : 800));
      }
    }
  }

  throw lastError;
}

async function callGeminiJsonServer<T>(options: {
  routeLabel: string;
  contents: string | { parts: Part[] };
  systemInstruction: string;
  responseSchema: Schema;
}): Promise<T> {
  return runWithServerRetry(options.routeLabel, async (ai, model) => {
    const response = await ai.models.generateContent({
      model,
      contents: options.contents,
      config: {
        systemInstruction: options.systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: options.responseSchema,
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.LOW,
        },
      },
    });

    return extractAndParseJson<T>(response.text);
  });
}

function getLanguageInstruction(language: PaperConfig['language']): string {
  if (language === 'Urdu') {
    return 'Write EVERY question, MCQ option (A, B, C, D), True/False answer ("صحیح" or "غلط"), and answer key in proper Urdu script (اردو). Do not use English except for unavoidable scientific symbols or numbers.';
  }
  if (language === 'Roman Urdu') {
    return 'Write EVERY question, MCQ option, True/False answer, and answer key in natural Roman Urdu (Urdu written using the English alphabet).';
  }
  return 'Write EVERY question, MCQ option, True/False answer, and answer key in clear, standard academic English.';
}

function normalizeCorrectOption(val: string | undefined): 'A' | 'B' | 'C' | 'D' {
  const upper = (val ?? '').trim().toUpperCase();
  if (upper === 'A' || upper === 'B' || upper === 'C' || upper === 'D') {
    return upper;
  }
  return 'A';
}

function prepareSourceTextForPrompt(
  sourceText: string,
  maxChars: number = MAX_PROMPT_SOURCE_CHARS
): string {
  const trimmed = sourceText.trim();
  if (trimmed.length <= maxChars) {
    return trimmed;
  }

  // Sample beginning, middle, and end so questions still cover all uploaded chapters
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

function buildBasePromptHeader(
  config: PaperConfig,
  sourceText: string
): { rules: string; sourceBlock: string } {
  const rules = `You are an experienced school teacher and examiner creating an official exam paper.

STRICT GROUNDING RULE (MANDATORY):
- Generate every question, option, and answer ONLY from the SOURCE TEXT provided below.
- DO NOT invent facts or use outside knowledge that is not explicitly present in the SOURCE TEXT.
- Make questions clear, non-repetitive, and tailored for Class "${String(
    config.className || ''
  )}", Subject "${String(config.subject || '')}".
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

function isAllowedInlineMimeType(mime: unknown): mime is string {
  if (typeof mime !== 'string') return false;
  const trimmed = mime.trim().toLowerCase();
  return trimmed.startsWith('image/') || trimmed === 'application/pdf';
}

function dataUrlToInlinePart(page: SheetPageImage): Part {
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

const MCQ_ITEM_SCHEMA: Schema = {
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

const FIB_ITEM_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    question: { type: Type.STRING },
    answer: { type: Type.STRING },
  },
  required: ['question', 'answer'],
};

const TF_ITEM_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    statement: { type: Type.STRING },
    answer: { type: Type.STRING },
  },
  required: ['statement', 'answer'],
};

const SUBJ_ITEM_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    question: { type: Type.STRING },
    answer: { type: Type.STRING },
  },
  required: ['question', 'answer'],
};

const SUBJECTIVE_GRADE_SCHEMA: Schema = {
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

function sendError(res: Response, err: unknown, routeLabel = 'unknown') {
  const errStatus = (err as { status?: unknown })?.status;
  const errMessage = err instanceof Error ? err.message : String(err ?? '');
  console.error(`[Auto Paper Generator] Route ${routeLabel} failed:`, {
    status: errStatus ?? 'none',
    message: errMessage,
  });

  const { status, message, retryAfterSeconds } = toFriendlyServerError(err);
  if (retryAfterSeconds) {
    res.setHeader('Retry-After', String(retryAfterSeconds));
  }
  res.status(status).json({
    error: message,
    ...(retryAfterSeconds ? { retryAfterSeconds } : {}),
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  // Handle body-parser errors (e.g. payload too large or invalid JSON) as JSON
  app.use(
    (err: unknown, req: Request, res: Response, next: NextFunction) => {
      if (err && req.path.startsWith('/api/')) {
        const status =
          typeof (err as { status?: unknown }).status === 'number'
            ? (err as { status: number }).status
            : 400;
        const message =
          status === 413
            ? 'Uploaded images or text exceeded the server request limit. Please upload fewer pages at a time.'
            : 'Invalid request data sent to the server.';
        res.status(status).json({ error: message });
        return;
      }
      next(err);
    }
  );

  // 1. Single-call paper generation
  app.post('/api/gemini/paper-single', async (req: Request, res: Response) => {
    try {
      const { sourceText, config, counts } = req.body as {
        sourceText?: string;
        config?: PaperConfig;
        counts?: {
          mcqCount: number;
          fibCount: number;
          tfCount: number;
          shortTotal: number;
          longTotal: number;
        };
      };

      if (typeof sourceText !== 'string' || !sourceText.trim() || !config || !counts) {
        res.status(400).json({ error: 'Source text and paper configuration are required.' });
        return;
      }

      const mcqCount = Math.max(0, Math.min(60, Number(counts.mcqCount) || 0));
      const fibCount = Math.max(0, Math.min(40, Number(counts.fibCount) || 0));
      const tfCount = Math.max(0, Math.min(40, Number(counts.tfCount) || 0));
      const shortTotal = Math.max(0, Math.min(30, Number(counts.shortTotal) || 0));
      const longTotal = Math.max(0, Math.min(20, Number(counts.longTotal) || 0));

      const { rules, sourceBlock } = buildBasePromptHeader(config, sourceText);

      const requirements: string[] = [];
      if (mcqCount > 0) {
        requirements.push(
          `- Exactly ${mcqCount} Multiple Choice Questions (MCQs), each with 4 distinct plausible options (A, B, C, D) and 1 correct option letter ("A", "B", "C", or "D"). Each worth ${config.mcqMarks} mark(s).`
        );
      }
      if (fibCount > 0) {
        requirements.push(
          `- Exactly ${fibCount} Fill-in-the-Blank questions using "_____" for the missing word/phrase, plus the exact answer. Each worth ${config.fibMarks} mark(s).`
        );
      }
      if (tfCount > 0) {
        requirements.push(
          `- Exactly ${tfCount} True/False statements, plus the correct answer (${
            config.language === 'Urdu' ? '"صحیح" or "غلط"' : '"True" or "False"'
          }). Each worth ${config.tfMarks} mark(s).`
        );
      }
      if (shortTotal > 0) {
        requirements.push(
          `- Exactly ${shortTotal} Short Answer Questions (students will attempt ${config.shortAttempt} out of ${shortTotal}), plus a concise 2-3 sentence model answer drawn strictly from the text. Each worth ${config.shortMarks} mark(s).`
        );
      }
      if (longTotal > 0) {
        requirements.push(
          `- Exactly ${longTotal} Long Answer Questions (students will attempt ${config.longAttempt} out of ${longTotal}), plus a structured brief key/rubric answer drawn strictly from the text. Each worth ${config.longMarks} mark(s).`
        );
      }

      const rootProps: Record<string, Schema> = {};
      const rootRequired: string[] = [];

      if (mcqCount > 0 || fibCount > 0 || tfCount > 0) {
        const objProps: Record<string, Schema> = {};
        const objRequired: string[] = [];
        if (mcqCount > 0) {
          objProps.mcqs = { type: Type.ARRAY, items: MCQ_ITEM_SCHEMA };
          objRequired.push('mcqs');
        }
        if (fibCount > 0) {
          objProps.fillInTheBlanks = { type: Type.ARRAY, items: FIB_ITEM_SCHEMA };
          objRequired.push('fillInTheBlanks');
        }
        if (tfCount > 0) {
          objProps.trueFalse = { type: Type.ARRAY, items: TF_ITEM_SCHEMA };
          objRequired.push('trueFalse');
        }
        rootProps.objective = {
          type: Type.OBJECT,
          properties: objProps,
          required: objRequired,
        };
        rootRequired.push('objective');
      }

      if (shortTotal > 0 || longTotal > 0) {
        const subjProps: Record<string, Schema> = {};
        const subjRequired: string[] = [];
        if (shortTotal > 0) {
          subjProps.shortQuestions = { type: Type.ARRAY, items: SUBJ_ITEM_SCHEMA };
          subjRequired.push('shortQuestions');
        }
        if (longTotal > 0) {
          subjProps.longQuestions = { type: Type.ARRAY, items: SUBJ_ITEM_SCHEMA };
          subjRequired.push('longQuestions');
        }
        rootProps.subjective = {
          type: Type.OBJECT,
          properties: subjProps,
          required: subjRequired,
        };
        rootRequired.push('subjective');
      }

      const prompt = `${rules}

REQUIRED PAPER STRUCTURE:
${requirements.join('\n')}

${sourceBlock}`;

      const parsed = await callGeminiJsonServer<Record<string, unknown>>({
        routeLabel: '/api/gemini/paper-single',
        contents: prompt,
        systemInstruction:
          'You are a strict exam paper generator. Output only valid JSON matching the requested schema, grounded exclusively in the provided source text.',
        responseSchema: {
          type: Type.OBJECT,
          properties: rootProps,
          required: rootRequired,
        },
      });

      res.json(parsed);
    } catch (err) {
      sendError(res, err, '/api/gemini/paper-single');
    }
  });

  // 2. MCQ batch generation
  app.post('/api/gemini/paper-mcqs', async (req: Request, res: Response) => {
    try {
      const { sourceText, config, count, avoidQuestions } = req.body as {
        sourceText?: string;
        config?: PaperConfig;
        count?: number;
        avoidQuestions?: string[];
      };

      if (typeof sourceText !== 'string' || !sourceText.trim() || !config) {
        res.status(400).json({ error: 'Source text and paper configuration are required.' });
        return;
      }

      const safeCount = Math.max(1, Math.min(25, Number(count) || 1));
      const safeAvoid = Array.isArray(avoidQuestions)
        ? avoidQuestions.filter((q): q is string => typeof q === 'string').slice(0, 80)
        : [];

      const { rules, sourceBlock } = buildBasePromptHeader(config, sourceText);
      const avoidNote =
        safeAvoid.length > 0
          ? `\nDO NOT REPEAT ANY OF THESE EXISTING QUESTIONS:\n${safeAvoid
              .map((q, i) => `${i + 1}. ${q}`)
              .join('\n')}`
          : '';

      const prompt = `${rules}

REQUIRED OUTPUT:
- Generate EXACTLY ${safeCount} Multiple Choice Questions (MCQs), each with 4 distinct plausible options (A, B, C, D) and 1 correct option letter ("A", "B", "C", or "D"). Each worth ${config.mcqMarks} mark(s).${avoidNote}

${sourceBlock}`;

      const data = await callGeminiJsonServer<{ mcqs?: unknown[] }>({
        routeLabel: '/api/gemini/paper-mcqs',
        contents: prompt,
        systemInstruction:
          'You are a strict exam paper generator. Return valid JSON matching the schema, grounded exclusively in the source text.',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            mcqs: { type: Type.ARRAY, items: MCQ_ITEM_SCHEMA },
          },
          required: ['mcqs'],
        },
      });

      res.json(data);
    } catch (err) {
      sendError(res, err, '/api/gemini/paper-mcqs');
    }
  });

  // 3. Fill-in-the-Blanks & True/False generation
  app.post('/api/gemini/paper-fib-tf', async (req: Request, res: Response) => {
    try {
      const { sourceText, config, fibCount, tfCount } = req.body as {
        sourceText?: string;
        config?: PaperConfig;
        fibCount?: number;
        tfCount?: number;
      };

      if (typeof sourceText !== 'string' || !sourceText.trim() || !config) {
        res.status(400).json({ error: 'Source text and paper configuration are required.' });
        return;
      }

      const safeFib = Math.max(0, Math.min(40, Number(fibCount) || 0));
      const safeTf = Math.max(0, Math.min(40, Number(tfCount) || 0));
      if (safeFib === 0 && safeTf === 0) {
        res.json({ fillInTheBlanks: [], trueFalse: [] });
        return;
      }

      const { rules, sourceBlock } = buildBasePromptHeader(config, sourceText);
      const reqs: string[] = [];
      const props: Record<string, Schema> = {};
      const required: string[] = [];

      if (safeFib > 0) {
        reqs.push(
          `- Exactly ${safeFib} Fill-in-the-Blank questions using "_____" for the missing word/phrase, plus the exact answer. Each worth ${config.fibMarks} mark(s).`
        );
        props.fillInTheBlanks = { type: Type.ARRAY, items: FIB_ITEM_SCHEMA };
        required.push('fillInTheBlanks');
      }

      if (safeTf > 0) {
        reqs.push(
          `- Exactly ${safeTf} True/False statements, plus the correct answer (${
            config.language === 'Urdu' ? '"صحیح" or "غلط"' : '"True" or "False"'
          }). Each worth ${config.tfMarks} mark(s).`
        );
        props.trueFalse = { type: Type.ARRAY, items: TF_ITEM_SCHEMA };
        required.push('trueFalse');
      }

      const prompt = `${rules}

REQUIRED OUTPUT:
${reqs.join('\n')}

${sourceBlock}`;

      const data = await callGeminiJsonServer<Record<string, unknown>>({
        routeLabel: '/api/gemini/paper-fib-tf',
        contents: prompt,
        systemInstruction:
          'You are a strict exam paper generator. Return valid JSON matching the schema, grounded exclusively in the source text.',
        responseSchema: { type: Type.OBJECT, properties: props, required },
      });

      res.json(data);
    } catch (err) {
      sendError(res, err, '/api/gemini/paper-fib-tf');
    }
  });

  // 4. Subjective section generation (short or long)
  app.post('/api/gemini/paper-subjective', async (req: Request, res: Response) => {
    try {
      const { sourceText, config, kind, count } = req.body as {
        sourceText?: string;
        config?: PaperConfig;
        kind?: 'short' | 'long';
        count?: number;
      };

      if (
        typeof sourceText !== 'string' ||
        !sourceText.trim() ||
        !config ||
        (kind !== 'short' && kind !== 'long')
      ) {
        res.status(400).json({ error: 'Valid source text, configuration, and question kind are required.' });
        return;
      }

      const safeCount = Math.max(1, Math.min(30, Number(count) || 1));
      const { rules, sourceBlock } = buildBasePromptHeader(config, sourceText);
      const marks = kind === 'short' ? Number(config.shortMarks) : Number(config.longMarks);
      const attempt = kind === 'short' ? config.shortAttempt : config.longAttempt;
      const label =
        kind === 'short'
          ? `Short Answer Questions (students will attempt ${attempt} out of ${safeCount}), each with a concise 2-3 sentence model answer drawn strictly from the text`
          : `Long Answer Questions (students will attempt ${attempt} out of ${safeCount}), each with a structured key/rubric answer drawn strictly from the text`;

      const keyName = kind === 'short' ? 'shortQuestions' : 'longQuestions';

      const prompt = `${rules}

REQUIRED OUTPUT:
- Exactly ${safeCount} ${label}. Each worth ${marks} mark(s).

${sourceBlock}`;

      const data = await callGeminiJsonServer<Record<string, unknown>>({
        routeLabel: '/api/gemini/paper-subjective',
        contents: prompt,
        systemInstruction:
          'You are a strict exam paper generator. Return valid JSON matching the schema, grounded exclusively in the source text.',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            [keyName]: { type: Type.ARRAY, items: SUBJ_ITEM_SCHEMA },
          },
          required: [keyName],
        },
      });

      res.json(data);
    } catch (err) {
      sendError(res, err, '/api/gemini/paper-subjective');
    }
  });

  // 5. Regenerate a single question
  app.post('/api/gemini/regenerate-question', async (req: Request, res: Response) => {
    try {
      const { sourceText, config, category, existingQuestions } = req.body as {
        sourceText?: string;
        config?: PaperConfig;
        category?: QuestionCategory;
        existingQuestions?: string[];
      };

      const allowedCategories: QuestionCategory[] = [
        'mcqs',
        'fillInTheBlanks',
        'trueFalse',
        'shortQuestions',
        'longQuestions',
      ];
      if (
        typeof sourceText !== 'string' ||
        !sourceText.trim() ||
        !config ||
        !category ||
        !allowedCategories.includes(category)
      ) {
        res.status(400).json({ error: 'Invalid question regeneration request.' });
        return;
      }

      const typeDescriptions: Record<QuestionCategory, string> = {
        mcqs: '1 Multiple Choice Question (4 distinct options A, B, C, D and correctOption A/B/C/D)',
        fillInTheBlanks:
          '1 Fill-in-the-Blank question (using _____ for the blank, plus exact answer)',
        trueFalse: `1 True/False statement (with answer ${
          config.language === 'Urdu' ? '"صحیح" or "غلط"' : '"True" or "False"'
        })`,
        shortQuestions: '1 Short Answer Question with a concise 2-3 sentence model answer',
        longQuestions: '1 Long Answer Question with a structured brief key/rubric answer',
      };

      let schema: Schema;
      if (category === 'mcqs') {
        schema = MCQ_ITEM_SCHEMA;
      } else if (category === 'trueFalse') {
        schema = TF_ITEM_SCHEMA;
      } else {
        schema = SUBJ_ITEM_SCHEMA;
      }

      const { rules, sourceBlock } = buildBasePromptHeader(config, sourceText);
      const avoidList = Array.isArray(existingQuestions)
        ? existingQuestions.filter((q): q is string => typeof q === 'string' && q.length > 0)
        : [];

      const prompt = `${rules}

Generate EXACTLY ${typeDescriptions[category]} ONLY from the SOURCE TEXT below.
${
  avoidList.length > 0
    ? `\nDO NOT REPEAT OR PARAPHRASE ANY OF THESE EXISTING QUESTIONS:\n${avoidList
        .map((q, i) => `${i + 1}. ${q}`)
        .join('\n')}`
    : ''
}

${sourceBlock}`;

      const parsed = await callGeminiJsonServer<Record<string, unknown>>({
        routeLabel: '/api/gemini/regenerate-question',
        contents: prompt,
        systemInstruction:
          'You are a strict exam question generator. Return valid JSON matching the schema, grounded exclusively in the source text.',
        responseSchema: schema,
      });

      if (category === 'mcqs') {
        parsed.correctOption = normalizeCorrectOption(
          parsed.correctOption as string | undefined
        );
      }

      res.json(parsed);
    } catch (err) {
      sendError(res, err, '/api/gemini/regenerate-question');
    }
  });

  // 6. Scanned PDF OCR via Gemini Vision
  app.post('/api/gemini/extract-pdf', async (req: Request, res: Response) => {
    try {
      const { fileName, mimeType, base64Data, images } = req.body as {
        fileName?: string;
        mimeType?: string;
        base64Data?: string;
        images?: Array<{ mimeType: string; base64Data: string }>;
      };

      const parts: Part[] = [];
      if (base64Data && isAllowedInlineMimeType(mimeType)) {
        parts.push({
          inlineData: {
            mimeType,
            data: base64Data,
          },
        });
      } else if (Array.isArray(images)) {
        for (const img of images.slice(0, 20)) {
          if (img?.base64Data && isAllowedInlineMimeType(img.mimeType)) {
            parts.push({
              inlineData: {
                mimeType: img.mimeType,
                data: img.base64Data,
              },
            });
          }
        }
      }

      if (parts.length === 0) {
        res.status(400).json({ error: 'No PDF pages were available to send to Gemini Vision.' });
        return;
      }

      const safeFileName = String(fileName || 'document.pdf').slice(0, 120);
      parts.push({
        text: `Transcribe ALL readable text from the document "${safeFileName}" accurately.
Rules:
- Preserve headings, paragraph breaks, numbered lists, and question/answer structure.
- If the document contains Urdu (اردو), Arabic, or mixed English and Urdu text, transcribe it faithfully in its exact original script (proper Unicode Urdu script for Urdu text, English for English text).
- Do NOT summarize, translate, or add commentary. Output ONLY the transcribed text from the pages.`,
      });

      const extracted = await runWithServerRetry(
        '/api/gemini/extract-pdf',
        async (ai, model) => {
          const response = await ai.models.generateContent({
            model,
            contents: { parts },
            config: {
              systemInstruction:
                'You are a precise multilingual OCR transcriber for school textbooks and exam notes (including English and Urdu script). Output only the exact extracted text without extra commentary.',
              thinkingConfig: {
                thinkingLevel: ThinkingLevel.LOW,
              },
            },
          });

          console.log('[Auto Paper Generator] Raw Gemini Vision response:', response.text);
          const text = (response.text ?? '').trim();
          if (!text) {
            throw new Error('NO_TEXT_FOUND');
          }
          return text;
        }
      );

      res.json({ text: extracted });
    } catch (err) {
      sendError(res, err, '/api/gemini/extract-pdf');
    }
  });

  // 7. Objective bubble/answer sheet vision reader
  app.post('/api/gemini/check-objective-sheet', async (req: Request, res: Response) => {
    try {
      const { pages, meta, counts } = req.body as {
        pages?: SheetPageImage[];
        meta?: PaperConfig;
        counts?: { mcqCount: number; tfCount: number; fibCount: number };
      };

      if (!Array.isArray(pages) || pages.length === 0 || !meta || !counts) {
        res.status(400).json({ error: 'Please upload at least one objective sheet page.' });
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

      res.json({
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
  });

  // 8. Subjective answer sheet grading batch
  app.post('/api/gemini/grade-subjective-batch', async (req: Request, res: Response) => {
    try {
      const { pages, meta, targets } = req.body as {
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
      };

      if (
        !Array.isArray(pages) ||
        pages.length === 0 ||
        !meta ||
        !Array.isArray(targets) ||
        targets.length === 0
      ) {
        res.status(400).json({ error: 'Student sheet images and grading targets are required.' });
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
          : meta.language === 'Roman Urdu'
          ? 'The student answers may be written in Roman Urdu or English. Transcribe accurately and provide a clear one-line grading reason.'
          : 'Transcribe student answers accurately in English and provide a clear one-line grading reason.';

      parts.push({
        text: `You are grading a student's subjective exam answer sheet (${safePages.length} page(s) shown in order Page 1..${safePages.length}).
Subject: ${meta.subject} | Class: ${meta.className} | Paper Language: ${meta.language}
${langNote}

INSTRUCTIONS:
1. Extract Student Name and Roll Number if written on the sheet (else "").
2. Read the student's handwritten/typed answers across all pages and match each written answer to its exact questionKey below.
   - Note: Students may answer questions in any order, or skip optional questions.
   - If a question was NOT attempted by the student, set attempted: false, extractedAnswer: "", marksObtained: 0, confidence: "low", reason: "Not attempted by student", pageIndex: 1.
3. For each attempted question:
   - extractedAnswer: Accurate transcription of the student's written answer.
   - marksObtained: Grade fairly against the Official Answer Key. Partial marks (e.g., 0.5 steps) are allowed, NEVER below 0 and NEVER above Max Marks.
   - reason: A concise one-line explanation stating which key points were covered or missed.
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

      res.json({
        studentName: (parsed.studentName || '').trim(),
        rollNo: (parsed.rollNo || '').trim(),
        items: parsed.grades || [],
      });
    } catch (err) {
      sendError(res, err, '/api/gemini/grade-subjective-batch');
    }
  });

  // 9. Re-check a single subjective answer
  app.post('/api/gemini/recheck-subjective', async (req: Request, res: Response) => {
    try {
      const { pages, meta, entry } = req.body as {
        pages?: SheetPageImage[];
        meta?: PaperConfig;
        entry?: SubjectiveGradeEntry;
      };

      if (!meta || !entry) {
        res.status(400).json({ error: 'Question details are required to re-check.' });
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

      res.json(parsed);
    } catch (err) {
      sendError(res, err, '/api/gemini/recheck-subjective');
    }
  });

  // 10. Sectioned exam paper generation supporting all 12 question types
  const GENERATED_SUB_ITEM_SCHEMA: Schema = {
    type: Type.OBJECT,
    properties: {
      prompt: { type: Type.STRING },
      answer: { type: Type.STRING },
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

  const GENERATED_BLOCK_SCHEMA: Schema = {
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

  const describeBlockSpec = (
    block: QuestionBlockConfig,
    qNum: number,
    sectionTitle: string,
    language: PaperConfig['language']
  ): string => {
    const isUrdu = language === 'Urdu';
    const count = Math.max(1, Number(block.itemCount) || 1);
    const attempt = block.attemptCount
      ? Math.min(count, Math.max(1, Number(block.attemptCount)))
      : count;
    const customHint = (block.customHeading || '').trim();
    const headingDirective = customHint
      ? `Use this exact headingPrompt (in ${language}): "${customHint}"`
      : isUrdu
      ? `Write a clear, formal Urdu exam headingPrompt for this question (do NOT include "سوال نمبر X:" prefix — the UI prepends it automatically).`
      : `Write a clear formal exam headingPrompt in ${language} (do NOT include "Q1:" prefix — the UI prepends it automatically).`;

    const typeRules: Record<QuestionBlockType, string> = {
      comprehension: `Type: COMPREHENSION PASSAGE (تفہیم). Pick/adapt a cohesive 6-10 sentence passage directly from SOURCE TEXT and put it in "passage". Then create EXACTLY ${count} comprehension sub-questions in "subItems" based strictly on that passage, with concise answers in "answer".`,
      makeSentences: `Type: MAKE SENTENCES (جملے بنائیں). Pick EXACTLY ${count} meaningful words, idioms, or phrases from SOURCE TEXT. Put ONLY the word/phrase in each subItem's "prompt", and put an example sentence using it in "answer".`,
      proverbs: `Type: PROVERBS COMPLETE & MEANING (ضرب الامثال). Pick EXACTLY ${count} proverbs/sayings from SOURCE TEXT (or well-known proverbs explicitly appearing/referenced in the lesson). Put the incomplete proverb with "________" for the missing half in "prompt", and put the complete proverb + its meaning in "answer".`,
      plurals: `Type: PLURALS & PLURAL-OF-PLURALS (جمع اور جمع الجمع). Pick EXACTLY ${count} singular nouns/words from SOURCE TEXT that have standard plural & plural-of-plurals forms. Put ONLY the singular word in "prompt", and put "جمع: ... | جمع الجمع: ..." (or plural + plural-of-plural) in "answer".`,
      sentenceTypes: `Type: POSITIVE, NEGATIVE & INTERROGATIVE SENTENCES (فعلِ مثبت، منفی، سوالیہ). Create EXACTLY ${count} items grounded in SOURCE TEXT. Each subItem's "prompt" gives a sentence or verb/subject cue from the text to convert/illustrate in all 3 forms (مثبت، منفی، سوالیہ / Positive, Negative, Interrogative), and "answer" provides the 3 complete sentences.`,
      wordMeanings: `Type: WORD MEANINGS (الفاظ کے معانی). Pick EXACTLY ${count} important vocabulary words from SOURCE TEXT. Put ONLY the word in "prompt", and its contextual meaning from SOURCE TEXT in "answer".`,
      centralIdea: `Type: CENTRAL IDEA OF POEM / LESSON (نظم کا مرکزی خیال). Leave "subItems" as an empty array []. Write a clear question instruction in "headingPrompt" naming the poem/lesson from SOURCE TEXT, and write the complete model central idea answer in "modelAnswer" strictly from SOURCE TEXT.`,
      shortQuestions: `Type: SHORT QUESTIONS. Create EXACTLY ${count} short questions strictly from SOURCE TEXT (students will attempt ${attempt} out of ${count}; mention the choice instruction naturally in "headingPrompt"). Put each question in subItem "prompt" and a concise 2-3 sentence model answer in "answer".`,
      longQuestions: `Type: LONG QUESTIONS. Create EXACTLY ${count} detailed long questions strictly from SOURCE TEXT (students will attempt ${attempt} out of ${count}; mention the choice instruction naturally in "headingPrompt"). Put each question in subItem "prompt" and a structured rubric/model answer in "answer".`,
      mcqs: `Type: MCQs. Create EXACTLY ${count} Multiple Choice Questions strictly from SOURCE TEXT. Put each stem in "prompt", 4 distinct options in "options" ({A, B, C, D}), the single letter in "correctOption", and also put that letter in "answer".`,
      fillInTheBlanks: `Type: FILL IN THE BLANKS. Create EXACTLY ${count} fill-in-the-blank sentences strictly from SOURCE TEXT using "_____" for the blank in "prompt", and the exact missing word/phrase in "answer".`,
      trueFalse: `Type: TRUE / FALSE. Create EXACTLY ${count} True/False statements strictly from SOURCE TEXT in "prompt", and ${
        isUrdu ? '"صحیح" or "غلط"' : '"True" or "False"'
      } in "answer".`,
    };

    return `BLOCK [blockId="${block.id}", Section="${sectionTitle}", Question #${qNum}, Marks=${block.totalMarks}]:
${headingDirective}
${typeRules[block.type]}`;
  };

  app.post('/api/gemini/paper-sections', async (req: Request, res: Response) => {
    try {
      const { sourceText, config, sections } = req.body as {
        sourceText?: string;
        config?: PaperConfig;
        sections?: Array<PaperSectionConfig & { startQuestionNumber?: number }>;
      };

      if (
        typeof sourceText !== 'string' ||
        !sourceText.trim() ||
        !config ||
        !Array.isArray(sections) ||
        sections.length === 0
      ) {
        res.status(400).json({ error: 'Source text, configuration, and sections are required.' });
        return;
      }

      const { rules, sourceBlock } = buildBasePromptHeader(config, sourceText);

      let runningNum = 1;
      const blockSpecs: string[] = [];
      for (const sec of sections) {
        if (typeof sec.startQuestionNumber === 'number' && sec.startQuestionNumber > 0) {
          runningNum = sec.startQuestionNumber;
        }
        for (const blk of sec.blocks || []) {
          blockSpecs.push(describeBlockSpec(blk, runningNum, sec.title, config.language));
          runningNum += 1;
        }
      }

      if (blockSpecs.length === 0) {
        res.json({ blocks: [] });
        return;
      }

      const prompt = `${rules}

GENERATE THE FOLLOWING EXAM QUESTION BLOCKS (preserve every exact "blockId"):

${blockSpecs.join('\n\n')}

IMPORTANT FORMATTING RULES:
- Return one entry in "blocks" for every blockId listed above, in the exact same order.
- Do NOT put "i.", "ii.", "1.", "Q1:", or "سوال نمبر" inside subItem.prompt or headingPrompt — numbering is added automatically when rendering.
- Keep everything grounded ONLY in the SOURCE TEXT below.

${sourceBlock}`;

      const parsed = await callGeminiJsonServer<{
        blocks?: Array<{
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
        }>;
      }>({
        routeLabel: '/api/gemini/paper-sections',
        contents: prompt,
        systemInstruction:
          'You are a strict school exam paper generator (English & Urdu). Output valid JSON matching the schema, grounded exclusively in the provided source text.',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            blocks: { type: Type.ARRAY, items: GENERATED_BLOCK_SCHEMA },
          },
          required: ['blocks'],
        },
      });

      res.json({ blocks: parsed.blocks || [] });
    } catch (err) {
      sendError(res, err, '/api/gemini/paper-sections');
    }
  });

  app.post('/api/gemini/regenerate-block', async (req: Request, res: Response) => {
    try {
      const {
        sourceText,
        config,
        sectionTitle,
        questionNumber,
        block,
        existingPrompts,
      } = req.body as {
        sourceText?: string;
        config?: PaperConfig;
        sectionTitle?: string;
        questionNumber?: number;
        block?: QuestionBlockConfig;
        existingPrompts?: string[];
      };

      if (typeof sourceText !== 'string' || !sourceText.trim() || !config || !block) {
        res.status(400).json({ error: 'Source text, config, and block details are required.' });
        return;
      }

      const { rules, sourceBlock } = buildBasePromptHeader(config, sourceText);
      const spec = describeBlockSpec(
        block,
        Number(questionNumber) || 1,
        sectionTitle || '',
        config.language
      );

      const avoidList = Array.isArray(existingPrompts)
        ? existingPrompts.filter((p): p is string => typeof p === 'string' && p.trim().length > 0).slice(0, 40)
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

      res.json(parsed);
    } catch (err) {
      sendError(res, err, '/api/gemini/regenerate-block');
    }
  });

  // Catch any unmatched /api/* route with JSON 404 (never return HTML)
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  // Global /api/* error safeguard so Express never renders an HTML error page
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/')) {
      sendError(res, err, req.path);
      return;
    }
    next(err);
  });

  // Mount Vite middleware in development, or serve dist/ in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      const indexHtml = path.join(distPath, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Auto Paper Generator] Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[Auto Paper Generator] Fatal startup error:', err);
  process.exit(1);
});
