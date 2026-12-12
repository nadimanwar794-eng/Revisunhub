import crypto from 'crypto';

const LIVEKIT_TOKEN_TTL_SECONDS = 2 * 60 * 60; // 2 hours
const TOKEN_RATE_LIMIT_MAX = 30;
const TOKEN_RATE_LIMIT_WINDOW_MS = 60 * 1000;

const tokenIpWindow = new Map<string, { count: number; resetAt: number }>();

function getLiveKitConfig() {
  const url = (process.env.LIVEKIT_URL || '').trim().replace(/\/+$/, '');
  const apiKey = (process.env.LIVEKIT_API_KEY || '').trim();
  const apiSecret = (process.env.LIVEKIT_API_SECRET || '').trim();
  return {
    url,
    apiKey,
    apiSecret,
    configured: Boolean(url && apiKey && apiSecret),
  };
}

function base64UrlEncode(input: string | Buffer): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function signLiveKitJwt(payload: Record<string, unknown>, apiSecret: string): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64UrlEncode(JSON.stringify(payload));
  const signature = base64UrlEncode(
    crypto.createHmac('sha256', apiSecret).update(`${header}.${body}`).digest()
  );
  return `${header}.${body}.${signature}`;
}

function sanitizeIdentifier(value: unknown, maxLen = 64): string {
  return String(value ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_@.:-]/g, '_')
    .slice(0, maxLen);
}

function isValidRoomName(roomName: string): boolean {
  return /^nsta_(dm|grp)_[a-zA-Z0-9_-]{4,96}$/.test(roomName);
}

function isValidLiveKitUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'wss:' ||
      parsed.protocol === 'https:' ||
      (parsed.protocol === 'ws:' &&
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'))
    );
  } catch {
    return false;
  }
}

function checkRateLimit(clientIp: string): boolean {
  const now = Date.now();
  const existing = tokenIpWindow.get(clientIp);
  if (!existing || existing.resetAt <= now) {
    tokenIpWindow.set(clientIp, { count: 1, resetAt: now + TOKEN_RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (existing.count >= TOKEN_RATE_LIMIT_MAX) {
    return false;
  }
  existing.count += 1;
  return true;
}

async function verifyFirebaseBearerToken(
  authHeader: string | undefined
): Promise<{ verified: boolean; uid?: string; reason?: string }> {
  const webApiKey = (process.env.FIREBASE_WEB_API_KEY || '').trim();
  const bearer = typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : '';

  if (!bearer) {
    return webApiKey
      ? { verified: false, reason: 'Missing Authorization Bearer token' }
      : { verified: true };
  }

  if (!webApiKey) {
    // When FIREBASE_WEB_API_KEY is not configured in env, still check basic JWT structure & subject
    const parts = bearer.split('.');
    if (parts.length !== 3) {
      return { verified: false, reason: 'Invalid auth token format' };
    }
    try {
      const padded = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const json = JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
      const exp = Number(json?.exp || 0);
      if (exp && exp * 1000 < Date.now() - 60_000) {
        return { verified: false, reason: 'Session token expired' };
      }
      return { verified: true, uid: typeof json?.user_id === 'string' ? json.user_id : json?.sub };
    } catch {
      return { verified: false, reason: 'Invalid auth token payload' };
    }
  }

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(webApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: bearer }),
      }
    );
    if (!resp.ok) {
      return { verified: false, reason: 'Invalid or expired Firebase session' };
    }
    const data: any = await resp.json().catch(() => null);
    const localId = data?.users?.[0]?.localId;
    if (!localId) {
      return { verified: false, reason: 'User session could not be verified' };
    }
    return { verified: true, uid: String(localId) };
  } catch {
    return { verified: false, reason: 'Auth verification request failed' };
  }
}

export function getCallServiceStatus() {
  const cfg = getLiveKitConfig();
  return {
    ok: true,
    configured: cfg.configured && isValidLiveKitUrl(cfg.url),
    provider: 'livekit+supabase',
  };
}

export async function handleCreateLiveKitToken(
  body: Record<string, unknown>,
  authHeader: string | undefined,
  clientIp = 'unknown'
): Promise<{ status: number; body: Record<string, unknown> }> {
  if (!checkRateLimit(clientIp)) {
    return {
      status: 429,
      body: {
        ok: false,
        code: 'RATE_LIMITED',
        message: 'Bahut zyada call requests bheje gaye. 1 minute baad try karein.',
      },
    };
  }

  const cfg = getLiveKitConfig();
  if (!cfg.configured || !isValidLiveKitUrl(cfg.url)) {
    return {
      status: 503,
      body: {
        ok: false,
        code: 'LIVEKIT_NOT_CONFIGURED',
        message:
          'Call server abhi configure nahi hai. Admin Vercel Env me LIVEKIT_URL, LIVEKIT_API_KEY aur LIVEKIT_API_SECRET add karein.',
      },
    };
  }

  const roomName = String(body.roomName ?? '').trim();
  const participantId = sanitizeIdentifier(body.participantId, 64);
  const participantName = String(body.participantName ?? 'Student')
    .trim()
    .slice(0, 60) || 'Student';
  const callType = body.callType === 'video' ? 'video' : 'audio';

  if (!isValidRoomName(roomName)) {
    return {
      status: 400,
      body: {
        ok: false,
        code: 'INVALID_ROOM',
        message: 'Invalid call room identifier.',
      },
    };
  }

  if (!participantId || participantId.length < 2) {
    return {
      status: 400,
      body: {
        ok: false,
        code: 'INVALID_PARTICIPANT',
        message: 'Call join karne ke liye valid user ID zaroori hai.',
      },
    };
  }

  const authCheck = await verifyFirebaseBearerToken(authHeader);
  if (!authCheck.verified) {
    return {
      status: 401,
      body: {
        ok: false,
        code: 'UNAUTHORIZED',
        message: authCheck.reason || 'Unauthorized call request.',
      },
    };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const jwtPayload: Record<string, unknown> = {
    iss: cfg.apiKey,
    sub: participantId,
    name: participantName,
    nbf: nowSec - 5,
    exp: nowSec + LIVEKIT_TOKEN_TTL_SECONDS,
    metadata: JSON.stringify({ callType }),
    video: {
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    },
  };

  const token = signLiveKitJwt(jwtPayload, cfg.apiSecret);

  return {
    status: 200,
    body: {
      ok: true,
      token,
      url: cfg.url,
      roomName,
      participantIdentity: participantId,
      callType,
    },
  };
}
