import { Type, type Schema } from '@google/genai';
import type { PaperConfig } from '../../src/types/paper';
import {
  buildBasePromptHeader,
  callGeminiJsonServer,
  ensureResHelpers,
  FIB_ITEM_SCHEMA,
  parseJsonBody,
  requirePostMethod,
  sendError,
  TF_ITEM_SCHEMA,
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
      fibCount,
      tfCount,
    } = await parseJsonBody<{
      sourceText?: string;
      config?: PaperConfig;
      fibCount?: number;
      tfCount?: number;
    }>(req);

    if (typeof sourceText !== 'string' || !sourceText.trim() || !paperConfig) {
      res
        .status(400)
        .json({ error: 'Source text and paper configuration are required.' });
      return;
    }

    const safeFib = Math.max(0, Math.min(40, Number(fibCount) || 0));
    const safeTf = Math.max(0, Math.min(40, Number(tfCount) || 0));
    if (safeFib === 0 && safeTf === 0) {
      res.status(200).json({ fillInTheBlanks: [], trueFalse: [] });
      return;
    }

    const { rules, sourceBlock } = buildBasePromptHeader(paperConfig, sourceText);
    const reqs: string[] = [];
    const props: Record<string, Schema> = {};
    const required: string[] = [];

    if (safeFib > 0) {
      reqs.push(
        `- Exactly ${safeFib} Fill-in-the-Blank questions using "_____" for the missing word/phrase, plus the exact answer. Each worth ${paperConfig.fibMarks} mark(s).`
      );
      props.fillInTheBlanks = { type: Type.ARRAY, items: FIB_ITEM_SCHEMA };
      required.push('fillInTheBlanks');
    }

    if (safeTf > 0) {
      reqs.push(
        `- Exactly ${safeTf} True/False statements, plus the correct answer (${
          paperConfig.language === 'Urdu' ? '"صحیح" or "غلط"' : '"True" or "False"'
        }). Each worth ${paperConfig.tfMarks} mark(s).`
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

    res.status(200).json(data);
  } catch (err) {
    sendError(res, err, '/api/gemini/paper-fib-tf');
  }
}
