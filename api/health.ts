import {
  ensureResHelpers,
  type ApiRequest,
  type ApiResponse,
} from './_lib/geminiServer.js';

export const config = {
  maxDuration: 60,
};

export default async function handler(req: ApiRequest, rawRes: ApiResponse) {
  const res = ensureResHelpers(rawRes);
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ error: 'Method not allowed. Use GET.' });
    return;
  }

  res.status(200).json({
    ok: true,
    hasKey: Boolean(process.env.GEMINI_API_KEY),
  });
}
