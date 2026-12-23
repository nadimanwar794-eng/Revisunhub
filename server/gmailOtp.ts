import crypto from 'crypto';
import nodemailer from 'nodemailer';
import {
  createFirebaseCustomToken,
  findUserServerSide,
  isFirebaseAdminConfigured,
  updateUserPasswordServerSide,
  verifyPasswordWithFirebaseOrLegacy,
} from './firebaseAdminRest';

export const DEFAULT_GMAIL_SENDER = 'selfstudy.nsta@gmail.com';
export const DAILY_GMAIL_FREE_LIMIT = 500;
const SAFE_DAILY_SEND_CAP = 490; // Leave a small safety buffer below Gmail's 500/day free limit
const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
const MAX_VERIFY_ATTEMPTS = 5;
const IP_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_REQUESTS_PER_IP = 15;
const MAX_LOGIN_ATTEMPTS_PER_IP = 20;

const FALLBACK_EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getOtpSigningSecret(): string {
  const explicit = process.env.OTP_SIGNING_SECRET?.trim();
  if (explicit) return explicit;
  const smtpPass = (process.env.GMAIL_SMTP_PASS || '').replace(/\s+/g, '').trim();
  if (smtpPass) {
    return crypto.createHash('sha256').update(`nsta-otp-v1:${smtpPass}`).digest('hex');
  }
  return FALLBACK_EPHEMERAL_SECRET;
}

interface StoredOtpRecord {
  email: string;
  uid?: string;
  otpHash: string;
  nonce: string;
  expiresAt: number;
  createdAt: number;
  attempts: number;
}

const otpStore = new Map<string, StoredOtpRecord>();
const usedNonces = new Map<string, number>();
const ipHits = new Map<string, number[]>();
const loginIpHits = new Map<string, number[]>();

let dailyCountDate = '';
let dailySentCount = 0;

function getIstDateKey(): string {
  // IST = UTC + 5:30
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

function syncDailyCounter(): void {
  const today = getIstDateKey();
  if (dailyCountDate !== today) {
    dailyCountDate = today;
    dailySentCount = 0;
  }
}

function cleanupExpiredRecords(): void {
  const now = Date.now();
  for (const [key, rec] of otpStore.entries()) {
    if (rec.expiresAt <= now) otpStore.delete(key);
  }
  for (const [nonce, exp] of usedNonces.entries()) {
    if (exp <= now) usedNonces.delete(nonce);
  }
  for (const [ip, timestamps] of ipHits.entries()) {
    const fresh = timestamps.filter((t) => now - t < IP_WINDOW_MS);
    if (fresh.length === 0) ipHits.delete(ip);
    else ipHits.set(ip, fresh);
  }
  for (const [ip, timestamps] of loginIpHits.entries()) {
    const fresh = timestamps.filter((t) => now - t < IP_WINDOW_MS);
    if (fresh.length === 0) loginIpHits.delete(ip);
    else loginIpHits.set(ip, fresh);
  }
}

export function getGmailSenderEmail(): string {
  const envUser = (process.env.GMAIL_SMTP_USER || '').trim();
  return envUser || DEFAULT_GMAIL_SENDER;
}

function getGmailAppPassword(): string {
  // Strip spaces in case the 16-char Google App Password is pasted as "xxxx xxxx xxxx xxxx"
  return (process.env.GMAIL_SMTP_PASS || '').replace(/\s+/g, '').trim();
}

export function getOtpServiceStatus() {
  syncDailyCounter();
  const sender = getGmailSenderEmail();
  const configured = getGmailAppPassword().length >= 8;
  return {
    configured,
    firebaseAdminConfigured: isFirebaseAdminConfigured(),
    sender,
    dailyLimit: DAILY_GMAIL_FREE_LIMIT,
    sentToday: dailySentCount,
    remainingToday: Math.max(0, SAFE_DAILY_SEND_CAP - dailySentCount),
  };
}

function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned || cleaned.length > 254) return null;
  if (/[\r\n\0]/.test(cleaned)) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) return null;
  return cleaned;
}

function maskEmailAddress(email: string): string {
  const [localPart, domainPart] = email.split('@');
  if (!localPart || !domainPart) return email;
  const visible = localPart.slice(0, Math.min(2, localPart.length));
  return `${visible}***@${domainPart}`;
}

function sanitizeDisplayName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Student';
  const cleaned = raw.replace(/[^a-zA-Z0-9 ._-]/g, '').trim().slice(0, 40);
  return cleaned || 'Student';
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function computeOtpHmac(email: string, otp: string, expiresAt: number, nonce: string, uid = ''): string {
  return crypto
    .createHmac('sha256', getOtpSigningSecret())
    .update(`${email}|${otp}|${expiresAt}|${nonce}|${uid}`)
    .digest('hex');
}

function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

function createStatelessOtpToken(email: string, expiresAt: number, nonce: string, otpHash: string, uid = ''): string {
  const payload = JSON.stringify({ e: email, x: expiresAt, n: nonce, h: otpHash, u: uid || undefined });
  return Buffer.from(payload, 'utf8').toString('base64url');
}

function parseStatelessOtpToken(
  token: unknown
): { e: string; x: number; n: string; h: string; u?: string } | null {
  if (typeof token !== 'string' || token.length > 1024) return null;
  try {
    const parsed = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
    if (
      parsed &&
      typeof parsed.e === 'string' &&
      typeof parsed.x === 'number' &&
      typeof parsed.n === 'string' &&
      typeof parsed.h === 'string' &&
      /^[0-9a-f]{64}$/.test(parsed.h) &&
      (parsed.u === undefined || typeof parsed.u === 'string')
    ) {
      return parsed;
    }
  } catch {
    // invalid token
  }
  return null;
}

function checkIpRateLimit(ip: string): boolean {
  const now = Date.now();
  const key = ip || 'unknown';
  const hits = (ipHits.get(key) || []).filter((t) => now - t < IP_WINDOW_MS);
  if (hits.length >= MAX_REQUESTS_PER_IP) {
    ipHits.set(key, hits);
    return false;
  }
  hits.push(now);
  ipHits.set(key, hits);
  return true;
}

function checkLoginIpRateLimit(ip: string): boolean {
  const now = Date.now();
  const key = ip || 'unknown';
  const hits = (loginIpHits.get(key) || []).filter((t) => now - t < IP_WINDOW_MS);
  if (hits.length >= MAX_LOGIN_ATTEMPTS_PER_IP) {
    loginIpHits.set(key, hits);
    return false;
  }
  hits.push(now);
  loginIpHits.set(key, hits);
  return true;
}

export interface SendOtpResult {
  status: number;
  body: {
    ok: boolean;
    message: string;
    sender?: string;
    maskedEmail?: string;
    expiresInSeconds?: number;
    cooldownSeconds?: number;
    remainingToday?: number;
    otpToken?: string;
    code?: string;
  };
}

export async function handleSendGmailOtp(
  input: { email?: unknown; name?: unknown; identifier?: unknown },
  clientIp: string
): Promise<SendOtpResult> {
  cleanupExpiredRecords();
  syncDailyCounter();

  if (!checkIpRateLimit(clientIp)) {
    return {
      status: 429,
      body: {
        ok: false,
        code: 'RATE_LIMITED',
        message: 'Bahut zyada OTP requests ho gayi hain. 15 minute baad dobara try karein.',
      },
    };
  }

  let email = normalizeEmail(input?.email);
  let resolvedName = sanitizeDisplayName(input?.name);
  let resolvedUid = '';

  const rawIdentifier = typeof input?.identifier === 'string' ? input.identifier.trim() : '';

  if (rawIdentifier || (!email && typeof input?.email === 'string')) {
    const lookupKey = rawIdentifier || String(input?.email || '').trim();
    if (isFirebaseAdminConfigured()) {
      let serverUser;
      try {
        serverUser = await findUserServerSide(lookupKey);
      } catch (lookupErr: any) {
        console.error('[gmailOtp] findUserServerSide failed:', lookupErr?.message || lookupErr);
        return {
          status: 502,
          body: {
            ok: false,
            code: 'FIREBASE_LOOKUP_FAILED',
            message: 'Account verify karne me server error aaya. Please apna registered Gmail address enter karein.',
          },
        };
      }
      if (!serverUser) {
        return {
          status: 404,
          body: {
            ok: false,
            code: 'ACCOUNT_NOT_FOUND',
            message: 'Is detail se koi account nahi mila.',
          },
        };
      }
      if (serverUser.isArchived) {
        return {
          status: 403,
          body: {
            ok: false,
            code: 'ACCOUNT_ARCHIVED',
            message: 'Yeh account deleted/blocked hai.',
          },
        };
      }
      if (!serverUser.email || !normalizeEmail(serverUser.email)) {
        return {
          status: 400,
          body: {
            ok: false,
            code: 'NO_EMAIL_LINKED',
            message: 'Is account ke saath koi Gmail/Email linked nahi hai. Admin se contact karein.',
          },
        };
      }
      email = normalizeEmail(serverUser.email);
      resolvedUid = serverUser.uid;
      if (serverUser.name) {
        resolvedName = sanitizeDisplayName(serverUser.name);
      }
    } else if (!email) {
      return {
        status: 503,
        body: {
          ok: false,
          code: 'FIREBASE_ADMIN_NOT_CONFIGURED',
          message:
            'Server par FIREBASE_SERVICE_ACCOUNT_JSON configured nahi hai aur Firebase Anonymous Auth band hai.',
        },
      };
    }
  }

  if (!email) {
    return {
      status: 400,
      body: { ok: false, message: 'Sahi Gmail / Email address enter karein.' },
    };
  }

  const existing = otpStore.get(email);
  const now = Date.now();
  if (existing && now - existing.createdAt < RESEND_COOLDOWN_MS) {
    const waitSec = Math.ceil((RESEND_COOLDOWN_MS - (now - existing.createdAt)) / 1000);
    return {
      status: 429,
      body: {
        ok: false,
        code: 'COOLDOWN',
        cooldownSeconds: waitSec,
        message: `Naya OTP bhejne ke liye ${waitSec} second wait karein.`,
      },
    };
  }

  if (dailySentCount >= SAFE_DAILY_SEND_CAP) {
    return {
      status: 429,
      body: {
        ok: false,
        code: 'DAILY_LIMIT_REACHED',
        message: 'Aaj ka 500 Gmail OTP free limit poora ho gaya hai. Kal dobara try karein.',
      },
    };
  }

  const senderEmail = getGmailSenderEmail();
  const appPassword = getGmailAppPassword();
  if (!appPassword) {
    return {
      status: 503,
      body: {
        ok: false,
        code: 'SMTP_NOT_CONFIGURED',
        sender: senderEmail,
        message: `Gmail OTP abhi activate nahi hai. Server Settings/Secrets me ${senderEmail} ka 16-digit Gmail App Password (GMAIL_SMTP_PASS) add karein.`,
      },
    };
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const expiresAt = now + OTP_TTL_MS;
  const nonce = crypto.randomBytes(12).toString('hex');
  const otpHash = computeOtpHmac(email, otp, expiresAt, nonce, resolvedUid);
  const safeName = escapeHtml(resolvedName);

  const mailOptions = {
    from: `"NSTA Study App" <${senderEmail}>`,
    to: email,
    subject: `${otp} is your NSTA Password Reset OTP`,
    text: `Namaste ${resolvedName},\n\nAapka NSTA Password Reset OTP hai: ${otp}\n\nYeh OTP 5 minute tak valid hai. Agar aapne yeh request nahi ki hai to is email ko ignore karein.\n\n- NSTA Study App (${senderEmail})`,
    html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; background: #f8fafc; border-radius: 16px;">
          <div style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 28px; text-align: center;">
            <div style="display: inline-block; background: #0f172a; color: #fbbf24; font-weight: 900; font-size: 13px; letter-spacing: 1px; padding: 6px 14px; border-radius: 999px; margin-bottom: 16px;">NSTA STUDENT PORTAL</div>
            <h2 style="margin: 0 0 8px; color: #0f172a; font-size: 20px;">Password Reset OTP</h2>
            <p style="margin: 0 0 20px; color: #475569; font-size: 14px;">Namaste <strong>${safeName}</strong>, apna password reset karne ke liye neeche diya gaya 6-digit OTP enter karein:</p>
            <div style="background: #f1f5f9; border: 2px dashed #6366f1; border-radius: 14px; padding: 16px 24px; margin: 0 auto 20px; display: inline-block;">
              <span style="font-family: 'Courier New', monospace; font-size: 32px; font-weight: 900; letter-spacing: 8px; color: #1e1b4b;">${otp}</span>
            </div>
            <p style="margin: 0 0 8px; color: #64748b; font-size: 12px;">Yeh OTP sirf <strong>5 minute</strong> ke liye valid hai aur kisi ke saath share na karein.</p>
            <p style="margin: 0; color: #94a3b8; font-size: 11px;">Sent via ${escapeHtml(senderEmail)}</p>
          </div>
        </div>
      `,
  };

  const sendViaPort = async (port: 465 | 587) => {
    const transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port,
      secure: port === 465,
      auth: {
        user: senderEmail,
        pass: appPassword,
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });
    await transporter.sendMail(mailOptions);
  };

  try {
    try {
      await sendViaPort(465);
    } catch (primaryErr: any) {
      const primaryMsg = typeof primaryErr?.message === 'string' ? primaryErr.message : '';
      const isAuthError =
        primaryErr?.code === 'EAUTH' ||
        primaryMsg.includes('Invalid login') ||
        primaryMsg.includes('Username and Password');
      if (isAuthError) {
        throw primaryErr;
      }
      console.warn('[gmailOtp] Port 465 failed, retrying via STARTTLS port 587:', primaryErr?.code || primaryMsg);
      await sendViaPort(587);
    }

    otpStore.set(email, {
      email,
      uid: resolvedUid || undefined,
      otpHash,
      nonce,
      expiresAt,
      createdAt: now,
      attempts: 0,
    });
    dailySentCount += 1;

    const otpToken = createStatelessOtpToken(email, expiresAt, nonce, otpHash, resolvedUid);

    return {
      status: 200,
      body: {
        ok: true,
        message: `6-digit OTP aapke email par bhej diya gaya hai.`,
        sender: senderEmail,
        maskedEmail: maskEmailAddress(email),
        expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
        cooldownSeconds: Math.floor(RESEND_COOLDOWN_MS / 1000),
        remainingToday: Math.max(0, SAFE_DAILY_SEND_CAP - dailySentCount),
        otpToken,
      },
    };
  } catch (err: any) {
    const errMsg = typeof err?.message === 'string' ? err.message : '';
    console.error('[gmailOtp] SMTP send failed:', err?.code || 'UNKNOWN', errMsg);
    if (err?.code === 'EAUTH' || errMsg.includes('Invalid login') || errMsg.includes('Username and Password')) {
      return {
        status: 502,
        body: {
          ok: false,
          code: 'SMTP_AUTH_FAILED',
          message: `Gmail SMTP login fail hua (${senderEmail}). Google Account me 2-Step Verification ON karke sahi 16-digit App Password (GMAIL_SMTP_PASS) set karein.`,
        },
      };
    }
    return {
      status: 502,
      body: {
        ok: false,
        code: 'SMTP_SEND_FAILED',
        message: 'OTP email bhejne me samasya aayi. Thodi der baad dobara try karein.',
      },
    };
  }
}

export interface VerifyOtpResult {
  status: number;
  body: {
    ok: boolean;
    verified: boolean;
    email?: string;
    uid?: string;
    message: string;
    code?: string;
  };
}

export function handleVerifyGmailOtp(input: {
  email?: unknown;
  otp?: unknown;
  otpToken?: unknown;
}): VerifyOtpResult {
  cleanupExpiredRecords();

  const parsedToken = parseStatelessOtpToken(input?.otpToken);
  const email = normalizeEmail(input?.email) || (parsedToken ? normalizeEmail(parsedToken.e) : null);
  const otp = typeof input?.otp === 'string' ? input.otp.replace(/\s+/g, '').trim() : '';

  if (!email) {
    return {
      status: 400,
      body: { ok: false, verified: false, message: 'Valid email address zaroori hai.' },
    };
  }
  if (!/^\d{6}$/.test(otp)) {
    return {
      status: 400,
      body: { ok: false, verified: false, message: '6-digit numeric OTP enter karein.' },
    };
  }

  const now = Date.now();
  const record = otpStore.get(email);

  if (record) {
    if (record.expiresAt <= now) {
      otpStore.delete(email);
      return {
        status: 400,
        body: { ok: false, verified: false, code: 'EXPIRED', message: 'OTP expire ho gaya hai. Naya OTP bhejein.' },
      };
    }
    if (record.attempts >= MAX_VERIFY_ATTEMPTS) {
      otpStore.delete(email);
      return {
        status: 429,
        body: {
          ok: false,
          verified: false,
          code: 'TOO_MANY_ATTEMPTS',
          message: 'Bahut galat attempts ho gaye. Naya OTP request karein.',
        },
      };
    }

    const expectedHash = computeOtpHmac(email, otp, record.expiresAt, record.nonce, record.uid || '');
    if (safeEqualHex(record.otpHash, expectedHash)) {
      otpStore.delete(email);
      usedNonces.set(record.nonce, record.expiresAt);
      return {
        status: 200,
        body: {
          ok: true,
          verified: true,
          email,
          uid: record.uid,
          message: 'OTP verified successfully.',
        },
      };
    }

    record.attempts += 1;
    const left = Math.max(0, MAX_VERIFY_ATTEMPTS - record.attempts);
    if (left === 0) otpStore.delete(email);
    return {
      status: 400,
      body: {
        ok: false,
        verified: false,
        code: 'INVALID_OTP',
        message: left > 0 ? `Galat OTP! (${left} attempts bache hain)` : 'Galat OTP! Naya OTP bhejein.',
      },
    };
  }

  // Stateless fallback for serverless environments (e.g. Vercel cold starts)
  if (parsedToken && parsedToken.e === email) {
    if (usedNonces.has(parsedToken.n)) {
      return {
        status: 400,
        body: { ok: false, verified: false, code: 'ALREADY_USED', message: 'Yeh OTP pehle hi use ho chuka hai. Naya OTP bhejein.' },
      };
    }
    if (parsedToken.x <= now) {
      return {
        status: 400,
        body: { ok: false, verified: false, code: 'EXPIRED', message: 'OTP expire ho gaya hai. Naya OTP bhejein.' },
      };
    }
    const expectedHash = computeOtpHmac(email, otp, parsedToken.x, parsedToken.n, parsedToken.u || '');
    if (safeEqualHex(parsedToken.h, expectedHash)) {
      usedNonces.set(parsedToken.n, parsedToken.x);
      return {
        status: 200,
        body: {
          ok: true,
          verified: true,
          email,
          uid: parsedToken.u,
          message: 'OTP verified successfully.',
        },
      };
    }
    return {
      status: 400,
      body: { ok: false, verified: false, code: 'INVALID_OTP', message: 'Galat OTP! Dobara check karein.' },
    };
  }

  return {
    status: 400,
    body: {
      ok: false,
      verified: false,
      code: 'OTP_NOT_FOUND',
      message: 'OTP nahi mila ya expire ho gaya hai. Pehle Send OTP par click karein.',
    },
  };
}

export interface ResetPasswordResult {
  status: number;
  body: {
    ok: boolean;
    verified: boolean;
    passwordUpdated?: boolean;
    email?: string;
    uid?: string;
    customToken?: string;
    message: string;
    code?: string;
  };
}

export async function handleVerifyAndResetPassword(input: {
  email?: unknown;
  otp?: unknown;
  otpToken?: unknown;
  newPassword?: unknown;
}): Promise<ResetPasswordResult> {
  const newPassword = typeof input?.newPassword === 'string' ? input.newPassword.trim() : '';
  if (newPassword.length < 6 || newPassword.length > 128) {
    return {
      status: 400,
      body: {
        ok: false,
        verified: false,
        message: 'Naya password 6 se 128 characters ke beech hona chahiye.',
      },
    };
  }

  const verifyRes = handleVerifyGmailOtp({
    email: input?.email,
    otp: input?.otp,
    otpToken: input?.otpToken,
  });
  if (!verifyRes.body.verified || !verifyRes.body.email) {
    return {
      status: verifyRes.status,
      body: { ...verifyRes.body, passwordUpdated: false },
    };
  }

  const verifiedEmail = verifyRes.body.email;
  const knownUid = verifyRes.body.uid;

  if (!isFirebaseAdminConfigured()) {
    return {
      status: 200,
      body: {
        ok: true,
        verified: true,
        passwordUpdated: false,
        email: verifiedEmail,
        uid: knownUid,
        message: 'OTP verified.',
      },
    };
  }

  let updateRes: { ok: boolean; uid: string | null; error?: string };
  try {
    updateRes = await updateUserPasswordServerSide(verifiedEmail, newPassword, knownUid);
  } catch (updateErr: any) {
    console.error('[gmailOtp] updateUserPasswordServerSide threw:', updateErr?.message || updateErr);
    return {
      status: 500,
      body: {
        ok: false,
        verified: true,
        passwordUpdated: false,
        email: verifiedEmail,
        code: 'AUTH_UPDATE_FAILED',
        message: 'OTP verify ho gaya par Firebase password update nahi ho saka. Dubara try karein.',
      },
    };
  }
  if (!updateRes.ok || !updateRes.uid) {
    console.error('[gmailOtp] updateUserPasswordServerSide failed:', updateRes.error);
    return {
      status: 500,
      body: {
        ok: false,
        verified: true,
        passwordUpdated: false,
        email: verifiedEmail,
        code: 'AUTH_UPDATE_FAILED',
        message: 'OTP verify ho gaya par Firebase password update nahi ho saka. Dubara try karein.',
      },
    };
  }

  const customToken = createFirebaseCustomToken(updateRes.uid) || undefined;
  return {
    status: 200,
    body: {
      ok: true,
      verified: true,
      passwordUpdated: true,
      email: verifiedEmail,
      uid: updateRes.uid,
      customToken,
      message: 'Password successfully reset ho gaya!',
    },
  };
}

export interface MobileLoginResult {
  status: number;
  body: {
    ok: boolean;
    uid?: string;
    customToken?: string;
    message: string;
    code?: string;
  };
}

export async function handleMobileOrIdLogin(
  input: { identifier?: unknown; password?: unknown },
  clientIp: string
): Promise<MobileLoginResult> {
  cleanupExpiredRecords();

  if (!checkLoginIpRateLimit(clientIp)) {
    return {
      status: 429,
      body: {
        ok: false,
        code: 'RATE_LIMITED',
        message: 'Bahut galat login attempts ho gaye hain. 15 minute baad try karein.',
      },
    };
  }

  if (!isFirebaseAdminConfigured()) {
    return {
      status: 503,
      body: {
        ok: false,
        code: 'FIREBASE_ADMIN_NOT_CONFIGURED',
        message: 'Server-side ID/Mobile login configured nahi hai. Email se sign in karein.',
      },
    };
  }

  const identifier = typeof input?.identifier === 'string' ? input.identifier.trim() : '';
  const password = typeof input?.password === 'string' ? input.password.trim() : '';
  if (!identifier || !password || identifier.length > 160 || password.length > 128) {
    return {
      status: 400,
      body: { ok: false, message: 'ID/Mobile aur Password sahi se enter karein.' },
    };
  }

  let user;
  try {
    user = await findUserServerSide(identifier);
  } catch (lookupErr: any) {
    console.error('[gmailOtp] mobile login findUserServerSide failed:', lookupErr?.message || lookupErr);
    return {
      status: 502,
      body: {
        ok: false,
        code: 'FIREBASE_LOOKUP_FAILED',
        message: 'Login verify karne me server error aaya. Email se sign in karein.',
      },
    };
  }
  if (!user) {
    return {
      status: 401,
      body: { ok: false, code: 'INVALID_CREDENTIALS', message: 'Account ya Password galat hai.' },
    };
  }
  if (user.isArchived) {
    return {
      status: 403,
      body: { ok: false, code: 'ACCOUNT_ARCHIVED', message: 'Yeh account deleted/blocked hai.' },
    };
  }

  const valid = await verifyPasswordWithFirebaseOrLegacy(user, password);
  if (!valid) {
    return {
      status: 401,
      body: { ok: false, code: 'INVALID_CREDENTIALS', message: 'Account ya Password galat hai.' },
    };
  }

  if (user.email) {
    await updateUserPasswordServerSide(user.email, password, user.uid).catch(() => {});
  }

  const customToken = createFirebaseCustomToken(user.uid);
  if (!customToken) {
    return {
      status: 500,
      body: { ok: false, message: 'Login session create karne me samasya aayi.' },
    };
  }

  return {
    status: 200,
    body: {
      ok: true,
      uid: user.uid,
      customToken,
      message: 'Login successful.',
    },
  };
}

