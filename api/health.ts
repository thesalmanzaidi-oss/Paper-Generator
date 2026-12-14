import type { IncomingMessage, ServerResponse } from 'http';

interface HealthResponse extends ServerResponse {
  status?: (statusCode: number) => HealthResponse;
  json?: (body: unknown) => void;
}

export default function handler(_req: IncomingMessage, res: HealthResponse) {
  const payload = { ok: true, hasKey: Boolean(process.env.GEMINI_API_KEY) };
  if (typeof res.status === 'function') {
    const out = res.status(200);
    if (typeof out?.json === 'function') {
      out.json(payload);
      return;
    }
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}
