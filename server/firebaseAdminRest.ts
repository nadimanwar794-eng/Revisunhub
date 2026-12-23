import crypto from 'crypto';

const PROJECT_ID_DEFAULT = 'nsta-b09a4';
const RTDB_URL_DEFAULT = 'https://nsta-b09a4-default-rtdb.firebaseio.com';

export interface FirebaseServiceAccount {
  projectId: string;
  clientEmail: string;
  privateKey: string;
  rtdbUrl: string;
}

export interface ServerResolvedUser {
  uid: string;
  email: string;
  name: string;
  displayId: string;
  mobile: string;
  isArchived: boolean;
  legacyPassword: string;
}

let cachedAccessToken: { token: string; expiresAt: number } | null = null;

function stripWrappingQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function normalizePrivateKey(rawKey: string): string {
  return stripWrappingQuotes(rawKey)
    .replace(/\r\n/g, '\n')
    .replace(/\\\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .trim();
}

function parseServiceAccount(): FirebaseServiceAccount | null {
  const rawJson = stripWrappingQuotes(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '');
  const projectIdEnv = stripWrappingQuotes(process.env.FIREBASE_PROJECT_ID || '');
  const clientEmailEnv = stripWrappingQuotes(process.env.FIREBASE_CLIENT_EMAIL || '');
  const privateKeyEnv = normalizePrivateKey(process.env.FIREBASE_PRIVATE_KEY || '');
  const rtdbUrl = stripWrappingQuotes(process.env.FIREBASE_DATABASE_URL || RTDB_URL_DEFAULT).replace(/\/+$/, '');

  if (rawJson) {
    let decoded = rawJson;
    if (!decoded.startsWith('{')) {
      try {
        decoded = Buffer.from(rawJson, 'base64').toString('utf8').trim();
      } catch {
        // leave as-is
      }
    }
    try {
      const parsed = JSON.parse(decoded);
      const projectId = String(parsed.project_id || projectIdEnv || PROJECT_ID_DEFAULT).trim();
      const clientEmail = String(parsed.client_email || '').trim();
      const privateKey = normalizePrivateKey(String(parsed.private_key || ''));
      if (projectId && clientEmail && privateKey.includes('BEGIN PRIVATE KEY')) {
        return { projectId, clientEmail, privateKey, rtdbUrl };
      }
      console.warn('[firebaseAdminRest] FIREBASE_SERVICE_ACCOUNT_JSON is missing required fields (project_id/client_email/private_key).');
    } catch {
      // Fallback: handle env values containing raw unescaped newlines inside the JSON string
      try {
        const sanitized = decoded.replace(/\r\n/g, '\n').replace(/\n/g, '\\n');
        const parsed = JSON.parse(sanitized);
        const projectId = String(parsed.project_id || projectIdEnv || PROJECT_ID_DEFAULT).trim();
        const clientEmail = String(parsed.client_email || '').trim();
        const privateKey = normalizePrivateKey(String(parsed.private_key || ''));
        if (projectId && clientEmail && privateKey.includes('BEGIN PRIVATE KEY')) {
          return { projectId, clientEmail, privateKey, rtdbUrl };
        }
      } catch {
        console.warn('[firebaseAdminRest] Failed to parse FIREBASE_SERVICE_ACCOUNT_JSON.');
      }
      return null;
    }
  }

  if (clientEmailEnv && privateKeyEnv.includes('BEGIN PRIVATE KEY')) {
    return {
      projectId: projectIdEnv || PROJECT_ID_DEFAULT,
      clientEmail: clientEmailEnv,
      privateKey: privateKeyEnv,
      rtdbUrl,
    };
  }

  return null;
}

export function isFirebaseAdminConfigured(): boolean {
  return parseServiceAccount() !== null;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function signRs256Jwt(
  payload: Record<string, unknown>,
  privateKey: string
): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${header}.${body}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const sig = signer.sign(privateKey);
  return `${signingInput}.${base64UrlEncode(sig)}`;
}

export function createFirebaseCustomToken(uid: string): string | null {
  const sa = parseServiceAccount();
  if (!sa || !uid) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  return signRs256Jwt(
    {
      iss: sa.clientEmail,
      sub: sa.clientEmail,
      aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
      iat: nowSec,
      exp: nowSec + 3600,
      uid,
    },
    sa.privateKey
  );
}

async function getGoogleAccessToken(sa: FirebaseServiceAccount): Promise<string> {
  const now = Date.now();
  if (cachedAccessToken && cachedAccessToken.expiresAt - 60_000 > now) {
    return cachedAccessToken.token;
  }

  const nowSec = Math.floor(now / 1000);
  const assertion = signRs256Jwt(
    {
      iss: sa.clientEmail,
      scope: [
        'https://www.googleapis.com/auth/cloud-platform',
        'https://www.googleapis.com/auth/firebase.database',
        'https://www.googleapis.com/auth/identitytoolkit',
        'https://www.googleapis.com/auth/userinfo.email',
      ].join(' '),
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    },
    sa.privateKey
  );

  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!resp.ok) {
    throw new Error(`Google OAuth2 token failed (${resp.status})`);
  }
  const data = (await resp.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new Error('Google OAuth2 access_token missing');
  }
  cachedAccessToken = {
    token: data.access_token,
    expiresAt: now + (Number(data.expires_in) || 3600) * 1000,
  };
  return data.access_token;
}

function decodeFirestoreValue(val: any): any {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('nullValue' in val) return null;
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) {
    return Array.isArray(val.arrayValue?.values)
      ? val.arrayValue.values.map(decodeFirestoreValue)
      : [];
  }
  if ('mapValue' in val) {
    const out: Record<string, any> = {};
    const fields = val.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

function decodeFirestoreDoc(docObj: any): Record<string, any> | null {
  if (!docObj || typeof docObj !== 'object' || !docObj.fields) return null;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(docObj.fields)) {
    out[k] = decodeFirestoreValue(v);
  }
  if (!out.id && typeof docObj.name === 'string') {
    const seg = docObj.name.split('/').pop();
    if (seg) out.id = seg;
  }
  return out;
}

function isSafePathSegment(value: string): boolean {
  return Boolean(value) && value.length <= 128 && !/[/.#$[\]\r\n\0]/.test(value);
}

function buildIdentifierCandidates(rawInput: string) {
  const raw = rawInput.trim();
  const lower = raw.toLowerCase();
  const upper = raw.toUpperCase();

  const isEmail = raw.includes('@');
  const digitsOnly = raw.replace(/\D/g, '');
  const last10Digits = digitsOnly.length >= 10 ? digitsOnly.slice(-10) : '';

  const mobileCandidates = Array.from(
    new Set(
      [
        raw,
        digitsOnly,
        last10Digits,
        last10Digits ? `+91${last10Digits}` : '',
        last10Digits ? `91${last10Digits}` : '',
        last10Digits ? `0${last10Digits}` : '',
      ].filter(Boolean)
    )
  );

  const idMatch = raw.match(/^(?:NSTA|IIC|NST)[-_ ]?(\d+)$/i) || raw.match(/^(\d{4,8})$/);
  const idDigits = idMatch?.[1] || '';
  const idCandidates = Array.from(
    new Set(
      [
        raw,
        upper,
        lower,
        raw.replace(/[-_\s]/g, ''),
        raw.replace(/[-_\s]/g, '').toUpperCase(),
        idDigits ? `NSTA-${idDigits.padStart(6, '0')}` : '',
        idDigits ? `NSTA-${idDigits}` : '',
        idDigits ? `NSTA${idDigits}` : '',
        idDigits ? `IIC-${idDigits.padStart(6, '0')}` : '',
        idDigits ? `IIC-${idDigits}` : '',
        idDigits ? `NST-${idDigits.padStart(6, '0')}` : '',
        idDigits ? `NST-${idDigits}` : '',
        idDigits,
      ].filter(Boolean)
    )
  );

  return { raw, lower, upper, isEmail, mobileCandidates, idCandidates };
}

async function queryFirestoreField(
  sa: FirebaseServiceAccount,
  accessToken: string,
  fieldPath: string,
  value: string
): Promise<Record<string, any> | null> {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    sa.projectId
  )}/databases/(default)/documents:runQuery`;

  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'users' }],
        where: {
          fieldFilter: {
            field: { fieldPath },
            op: 'EQUAL',
            value: { stringValue: value },
          },
        },
        limit: 1,
      },
    }),
  });

  if (!resp.ok) return null;
  const rows = (await resp.json()) as any[];
  if (!Array.isArray(rows)) return null;
  for (const row of rows) {
    if (row?.document) {
      return decodeFirestoreDoc(row.document);
    }
  }
  return null;
}

async function getFirestoreDocById(
  sa: FirebaseServiceAccount,
  accessToken: string,
  docId: string
): Promise<Record<string, any> | null> {
  if (!isSafePathSegment(docId)) return null;
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    sa.projectId
  )}/databases/(default)/documents/users/${encodeURIComponent(docId)}`;

  const resp = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!resp.ok) return null;
  return decodeFirestoreDoc(await resp.json());
}

async function queryRtdbField(
  sa: FirebaseServiceAccount,
  accessToken: string,
  field: 'email' | 'mobile' | 'displayId',
  value: string
): Promise<Record<string, any> | null> {
  const url = `${sa.rtdbUrl}/users.json?orderBy=${encodeURIComponent(
    JSON.stringify(field)
  )}&equalTo=${encodeURIComponent(JSON.stringify(value))}&limitToFirst=1&access_token=${encodeURIComponent(
    accessToken
  )}`;
  const resp = await fetch(url);
  if (!resp.ok) return null;
  const data = (await resp.json()) as Record<string, any> | null;
  if (!data || typeof data !== 'object') return null;
  const entries = Object.entries(data);
  if (entries.length === 0) return null;
  const [key, val] = entries[0];
  if (!val || typeof val !== 'object') return null;
  return { id: key, uid: key, ...val };
}

async function getRtdbUserById(
  sa: FirebaseServiceAccount,
  accessToken: string,
  userId: string
): Promise<Record<string, any> | null> {
  if (!isSafePathSegment(userId)) return null;
  const url = `${sa.rtdbUrl}/users/${encodeURIComponent(
    userId
  )}.json?access_token=${encodeURIComponent(accessToken)}`;
  const resp = await fetch(url);
  if (!resp.ok) return null;
  const data = (await resp.json()) as Record<string, any> | null;
  if (!data || typeof data !== 'object') return null;
  return { id: userId, uid: userId, ...data };
}

async function lookupAuthUserByEmail(
  sa: FirebaseServiceAccount,
  accessToken: string,
  email: string
): Promise<{ uid: string; email: string; displayName: string; disabled: boolean } | null> {
  const url = `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(
    sa.projectId
  )}/accounts:lookup`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email: [email] }),
  });
  if (!resp.ok) return null;
  const data = (await resp.json()) as { users?: any[] };
  const user = data?.users?.[0];
  if (!user || !user.localId) return null;
  return {
    uid: String(user.localId),
    email: String(user.email || email).trim().toLowerCase(),
    displayName: String(user.displayName || 'Student'),
    disabled: Boolean(user.disabled),
  };
}

export async function findUserServerSide(rawIdentifier: string): Promise<ServerResolvedUser | null> {
  const sa = parseServiceAccount();
  if (!sa) return null;

  const trimmed = (rawIdentifier || '').trim();
  if (!trimmed || trimmed.length > 160 || /[\r\n\0]/.test(trimmed)) return null;

  const accessToken = await getGoogleAccessToken(sa);
  const { raw, lower, isEmail, mobileCandidates, idCandidates } = buildIdentifierCandidates(trimmed);

  let authUser: { uid: string; email: string; displayName: string; disabled: boolean } | null = null;
  let dbUser: Record<string, any> | null = null;

  if (isEmail) {
    authUser = await lookupAuthUserByEmail(sa, accessToken, lower);
    if (authUser?.uid) {
      dbUser =
        (await getFirestoreDocById(sa, accessToken, authUser.uid)) ||
        (await getRtdbUserById(sa, accessToken, authUser.uid));
    }
    if (!dbUser) {
      dbUser =
        (await queryFirestoreField(sa, accessToken, 'email', lower)) ||
        (raw !== lower ? await queryFirestoreField(sa, accessToken, 'email', raw) : null) ||
        (await queryRtdbField(sa, accessToken, 'email', lower)) ||
        (raw !== lower ? await queryRtdbField(sa, accessToken, 'email', raw) : null);
    }
  } else {
    for (const cand of idCandidates.slice(0, 6)) {
      dbUser = await getFirestoreDocById(sa, accessToken, cand);
      if (dbUser) break;
    }
    if (!dbUser) {
      for (const cand of idCandidates.slice(0, 6)) {
        dbUser =
          (await queryFirestoreField(sa, accessToken, 'displayId', cand)) ||
          (await queryFirestoreField(sa, accessToken, 'id', cand)) ||
          (await queryFirestoreField(sa, accessToken, 'uid', cand));
        if (dbUser) break;
      }
    }
    if (!dbUser) {
      for (const mob of mobileCandidates) {
        dbUser = await queryFirestoreField(sa, accessToken, 'mobile', mob);
        if (dbUser) break;
      }
    }
    if (!dbUser) {
      for (const cand of idCandidates.slice(0, 6)) {
        dbUser =
          (await getRtdbUserById(sa, accessToken, cand)) ||
          (await queryRtdbField(sa, accessToken, 'displayId', cand));
        if (dbUser) break;
      }
    }
    if (!dbUser) {
      for (const mob of mobileCandidates) {
        dbUser = await queryRtdbField(sa, accessToken, 'mobile', mob);
        if (dbUser) break;
      }
    }

    const dbEmail = String(dbUser?.email || '').trim().toLowerCase();
    if (dbEmail && dbEmail.includes('@')) {
      authUser = await lookupAuthUserByEmail(sa, accessToken, dbEmail);
    }
  }

  if (!authUser && !dbUser) return null;

  const uid = String(authUser?.uid || dbUser?.uid || dbUser?.id || '').trim();
  const email = String(dbUser?.email || authUser?.email || (isEmail ? lower : ''))
    .trim()
    .toLowerCase();
  const name = String(dbUser?.name || authUser?.displayName || 'Student').trim() || 'Student';
  const displayId = String(dbUser?.displayId || '').trim();
  const mobile = String(dbUser?.mobile || '').trim();
  const isArchived = Boolean(dbUser?.isArchived || authUser?.disabled);
  const legacyPassword = typeof dbUser?.password === 'string' ? dbUser.password : '';

  if (!uid) return null;
  return {
    uid,
    email,
    name,
    displayId,
    mobile,
    isArchived,
    legacyPassword,
  };
}

export async function updateUserPasswordServerSide(
  email: string,
  newPassword: string,
  knownUid?: string
): Promise<{ ok: boolean; uid: string | null; error?: string }> {
  const sa = parseServiceAccount();
  if (!sa) return { ok: false, uid: null, error: 'FIREBASE_ADMIN_NOT_CONFIGURED' };

  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { ok: false, uid: null, error: 'INVALID_EMAIL' };
  }

  const accessToken = await getGoogleAccessToken(sa);
  let authUser = await lookupAuthUserByEmail(sa, accessToken, cleanEmail);
  let targetUid = authUser?.uid || knownUid || '';

  if (authUser?.uid) {
    const updateUrl = `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(
      sa.projectId
    )}/accounts:update`;
    const updateResp = await fetch(updateUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        localId: authUser.uid,
        password: newPassword,
      }),
    });
    if (!updateResp.ok) {
      const errText = await updateResp.text().catch(() => '');
      return { ok: false, uid: authUser.uid, error: `AUTH_UPDATE_FAILED: ${errText.slice(0, 120)}` };
    }
    targetUid = authUser.uid;
  } else {
    // Legacy user exists in Firestore/RTDB without a Firebase Auth account yet — create/link it
    const createUrl = `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(
      sa.projectId
    )}/accounts`;
    const createBody: Record<string, unknown> = {
      email: cleanEmail,
      password: newPassword,
      emailVerified: true,
    };
    if (knownUid && isSafePathSegment(knownUid)) {
      createBody.localId = knownUid;
    }
    const createResp = await fetch(createUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(createBody),
    });
    if (!createResp.ok) {
      const errText = await createResp.text().catch(() => '');
      return { ok: false, uid: targetUid || null, error: `AUTH_CREATE_FAILED: ${errText.slice(0, 120)}` };
    }
    const created = (await createResp.json()) as { localId?: string };
    targetUid = String(created.localId || knownUid || '').trim();
  }

  if (targetUid && isSafePathSegment(targetUid)) {
    // Best-effort sync of password metadata to Firestore & RTDB profile
    const fsUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      sa.projectId
    )}/databases/(default)/documents/users/${encodeURIComponent(
      targetUid
    )}?updateMask.fieldPaths=password&updateMask.fieldPaths=email&updateMask.fieldPaths=provider`;
    await fetch(fsUrl, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fields: {
          password: { stringValue: newPassword },
          email: { stringValue: cleanEmail },
          provider: { stringValue: 'email' },
        },
      }),
    }).catch(() => {});

    const rtdbUrl = `${sa.rtdbUrl}/users/${encodeURIComponent(
      targetUid
    )}.json?access_token=${encodeURIComponent(accessToken)}`;
    await fetch(rtdbUrl, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        password: newPassword,
        email: cleanEmail,
        provider: 'email',
      }),
    }).catch(() => {});
  }

  return { ok: true, uid: targetUid || null };
}

export async function verifyPasswordWithFirebaseOrLegacy(
  user: ServerResolvedUser,
  password: string
): Promise<boolean> {
  const webApiKey = (
    process.env.FIREBASE_WEB_API_KEY ||
    process.env.VITE_FIREBASE_API_KEY ||
    ''
  ).trim();

  if (webApiKey && user.email) {
    try {
      const resp = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(
          webApiKey
        )}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: user.email,
            password,
            returnSecureToken: false,
          }),
        }
      );
      if (resp.ok) return true;
    } catch {
      // fall through to legacy check
    }
  }

  if (user.legacyPassword) {
    const a = crypto.createHash('sha256').update(password).digest();
    const b = crypto.createHash('sha256').update(user.legacyPassword).digest();
    if (crypto.timingSafeEqual(a, b)) {
      return true;
    }
  }

  return false;
}
