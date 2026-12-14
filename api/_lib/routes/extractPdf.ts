import type { Part } from '@google/genai';
import {
  getThinkingConfigForModel,
  isAllowedInlineMimeType,
  parseJsonBody,
  runWithServerRetry,
  sendError,
  type ApiRequest,
  type ApiResponse,
} from '../geminiServer.js';

export async function handleExtractPdf(
  req: ApiRequest,
  res: ApiResponse
): Promise<void> {
  try {
    const { fileName, mimeType, base64Data, images } = await parseJsonBody<{
      fileName?: string;
      mimeType?: string;
      base64Data?: string;
      images?: Array<{ mimeType: string; base64Data: string }>;
    }>(req);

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
      res
        .status(400)
        .json({ error: 'No PDF pages were available to send to Gemini Vision.' });
      return;
    }

    const safeFileName = String(fileName || 'document.pdf').slice(0, 120);
    parts.push({
      text: `Transcribe ALL readable text from the document "${safeFileName}" accurately.
Rules:
- Preserve headings, paragraph breaks, numbered lists, and question/answer structure.
- If the document contains Urdu (اردو), Sindhi (سنڌي), Arabic, or mixed English and Urdu/Sindhi text, transcribe it faithfully in its exact original script (proper Unicode script for Urdu/Sindhi, English for English text).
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
              'You are a precise multilingual OCR transcriber for school textbooks and exam notes (including English, Urdu, and Sindhi script). Output only the exact extracted text without extra commentary.',
            ...getThinkingConfigForModel(model),
          },
        });

        const text = (response.text ?? '').trim();
        if (!text) {
          throw new Error('NO_TEXT_FOUND');
        }
        return text;
      }
    );

    res.status(200).json({ text: extracted });
  } catch (err) {
    sendError(res, err, '/api/gemini/extract-pdf');
  }
}
