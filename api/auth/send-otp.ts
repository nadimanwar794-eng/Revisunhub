import { handleSendGmailOtp } from '../../server/gmailOtp';

const EXACT_ALLOWED_ORIGINS = new Set([
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
  'https://nsta20-xi.vercel.app',
  ...(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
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

function parseJsonBody(rawBody: unknown): Record<string, unknown> {
  if (!rawBody) return {};
  if (typeof rawBody === 'string') {
    try {
      const parsed = JSON.parse(rawBody);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {};
}

export default async function handler(req: any, res: any) {
  const origin = req.headers?.origin;
  if (isAllowedOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, message: 'Method Not Allowed' });
    return;
  }

  try {
    const fwd = req.headers?.['x-forwarded-for'];
    const ip =
      typeof fwd === 'string' && fwd.length > 0
        ? fwd.split(',')[0].trim()
        : req.socket?.remoteAddress || 'unknown';

    const result = await handleSendGmailOtp(parseJsonBody(req.body), ip);
    res.status(result.status).json(result.body);
  } catch (err) {
    console.error('[api/auth/send-otp] Unexpected error:', err);
    res.status(500).json({
      ok: false,
      message: 'OTP bhejne me server error aaya. Thodi der baad dubara try karein.',
    });
  }
}
