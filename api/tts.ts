import { fetchTtsAudioChunk } from '../server/ttsProxy';

const EXACT_ALLOWED_ORIGINS = new Set([
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
  'https://nsta20-xi.vercel.app',
]);

function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return false;
  if (EXACT_ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'https:') return false;
    return parsed.hostname.endsWith('.vercel.app') || parsed.hostname.endsWith('.run.app');
  } catch {
    return false;
  }
}

export default async function handler(req: any, res: any) {
  const origin = req.headers?.origin;
  if (isAllowedOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (req.method !== 'GET') {
    res.status(405).json({ ok: false, message: 'Method Not Allowed' });
    return;
  }

  const q = req.query?.q;
  const lang = req.query?.lang;
  const result = await fetchTtsAudioChunk(q, lang);

  if (result.status !== 200 || !result.buffer) {
    res.status(result.status).json({ ok: false, error: result.error || 'TTS failed' });
    return;
  }

  res.setHeader('Content-Type', result.contentType || 'audio/mpeg');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.status(200).send(result.buffer);
}
