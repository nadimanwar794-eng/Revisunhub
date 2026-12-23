import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { fileURLToPath } from 'url';
import {
  getOtpServiceStatus,
  handleMobileOrIdLogin,
  handleSendGmailOtp,
  handleVerifyAndResetPassword,
  handleVerifyGmailOtp,
} from './server/gmailOtp.ts';
import {
  getCallServiceStatus,
  handleCreateLiveKitToken,
} from './server/livekitCall.ts';
import { fetchTtsAudioChunk } from './server/ttsProxy.ts';
import {
  getCompetitionBankCatalog,
  handleGenerateChapterMcqs,
} from './server/competitionBank.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const execFileAsync = promisify(execFile);

function readArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  const prefix = `${flag}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

const PORT = Number(readArg('--port') || process.env.PORT) || 3000;
const HOST = readArg('--host') || process.env.HOST || '0.0.0.0';
const IS_PROD = process.env.NODE_ENV === 'production';

process.on('unhandledRejection', (reason) => {
  console.error('[NSTA Server] Unhandled rejection:', reason);
});

const ALLOWED_ORIGINS = new Set(
  [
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
  ]
);

function getClientIp(req: express.Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function applyScopedCors(req: express.Request, res: express.Response): boolean {
  const origin = req.headers.origin;
  let allowed = false;
  if (origin) {
    if (ALLOWED_ORIGINS.has(origin)) {
      allowed = true;
    } else {
      try {
        const parsed = new URL(origin);
        allowed =
          parsed.protocol === 'https:' &&
          (parsed.hostname.endsWith('.run.app') || parsed.hostname.endsWith('.vercel.app'));
      } catch {
        allowed = false;
      }
    }
  }
  if (allowed && origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return true;
  }
  return false;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Scoped CORS for /api/auth/* (supports web app, Vercel backend, and Capacitor Android APK)
  app.use('/api/auth', (req, res, next) => {
    if (applyScopedCors(req, res)) return;
    next();
  });

  app.use('/api/auth', express.json({ limit: '16kb' }));

  app.get('/api/auth/otp-status', (_req, res) => {
    res.json(getOtpServiceStatus());
  });

  app.post('/api/auth/send-otp', async (req, res) => {
    const result = await handleSendGmailOtp(req.body || {}, getClientIp(req));
    res.status(result.status).json(result.body);
  });

  app.post('/api/auth/verify-otp', (req, res) => {
    const result = handleVerifyGmailOtp(req.body || {});
    res.status(result.status).json(result.body);
  });

  app.post('/api/auth/reset-password', async (req, res) => {
    const result = await handleVerifyAndResetPassword(req.body || {});
    res.status(result.status).json(result.body);
  });

  app.post('/api/auth/mobile-login', async (req, res) => {
    const result = await handleMobileOrIdLogin(req.body || {}, getClientIp(req));
    res.status(result.status).json(result.body);
  });

  // Scoped CORS & token endpoints for /api/call/* (LiveKit audio/video calls)
  app.use('/api/call', (req, res, next) => {
    if (applyScopedCors(req, res)) return;
    next();
  });

  app.use('/api/call', express.json({ limit: '16kb' }));

  app.get('/api/call/status', (_req, res) => {
    res.json(getCallServiceStatus());
  });

  app.post('/api/call/token', async (req, res) => {
    const result = await handleCreateLiveKitToken(
      req.body || {},
      req.headers.authorization,
      getClientIp(req)
    );
    res.status(result.status).json(result.body);
  });

  // Web & in-app browser TTS audio fallback endpoint
  app.use('/api/tts', (req, res, next) => {
    if (applyScopedCors(req, res)) return;
    next();
  });

  app.get('/api/tts', async (req, res) => {
    const result = await fetchTtsAudioChunk(req.query?.q, req.query?.lang);
    if (result.status !== 200 || !result.buffer) {
      res.status(result.status).json({ ok: false, error: result.error || 'TTS failed' });
      return;
    }
    res.setHeader('Content-Type', result.contentType || 'audio/mpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.status(200).send(result.buffer);
  });

  // Server-side 8-Format Gemini AI Competition Question Bank endpoints
  app.use('/api/competition-bank', (req, res, next) => {
    if (applyScopedCors(req, res)) return;
    next();
  });

  app.use('/api/competition-bank', express.json({ limit: '64kb' }));

  app.get('/api/competition-bank/catalog', async (_req, res) => {
    try {
      const catalog = await getCompetitionBankCatalog();
      res.json(catalog);
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Failed to read competition bank catalog' });
    }
  });

  app.post('/api/competition-bank/generate-chapter', async (req, res) => {
    try {
      const result = await handleGenerateChapterMcqs(req.body || {});
      res.status(result.status).json(result.body);
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Failed to generate chapter MCQs' });
    }
  });

  // Compact GitHub-ready ZIP protected by a temporary expiring download token
  app.get('/api/download-code-zip', async (req, res) => {
    const tokenFile = '/tmp/nsta-zip-token.json';
    const outZipPath = '/tmp/nsta-github-code.zip';
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');

    const providedToken = typeof req.query?.token === 'string' ? req.query.token.trim() : '';
    if (!providedToken || !fs.existsSync(tokenFile)) {
      res.status(403).json({ ok: false, error: 'Invalid or missing download token.' });
      return;
    }

    let tokenRecord: { token?: string; expiresAt?: number };
    try {
      tokenRecord = JSON.parse(fs.readFileSync(tokenFile, 'utf8'));
    } catch {
      res.status(403).json({ ok: false, error: 'Invalid download token state.' });
      return;
    }

    const expectedToken = typeof tokenRecord.token === 'string' ? tokenRecord.token : '';
    const expiresAt = Number(tokenRecord.expiresAt || 0);
    const a = Buffer.from(providedToken);
    const b = Buffer.from(expectedToken);
    if (!expectedToken || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(403).json({ ok: false, error: 'Invalid download token.' });
      return;
    }

    if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) {
      try { fs.unlinkSync(tokenFile); } catch {}
      try { fs.unlinkSync(outZipPath); } catch {}
      res.status(410).json({ ok: false, error: 'This download link has expired.' });
      return;
    }

    const pyScript = `
import os, zipfile
root_dir = os.getcwd()
out_path = ${JSON.stringify('/tmp/nsta-github-code.zip')}
skip_dirs = {'node_modules', '.git', '.vite', '.vite-temp', 'dist', 'android', 'apk-output', 'resources', 'attached_assets', '.aistudio'}
skip_prefixes = ('public/assets/aistudio', 'artifacts/iic-study-app-replit/public/downloads')
with zipfile.ZipFile(out_path, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
    for root, dirs, files in os.walk(root_dir):
        rel_root = os.path.relpath(root, root_dir)
        if rel_root == '.':
            rel_root = ''
        dirs[:] = sorted([
            d for d in dirs
            if d not in skip_dirs and not any((rel_root + '/' + d if rel_root else d).startswith(p) for p in skip_prefixes)
        ])
        for f in sorted(files):
            lower = f.lower()
            if f.endswith('.zip') or f.endswith('.tsbuildinfo') or lower.endswith('.pem') or lower.endswith('.key'):
                continue
            if (f == '.env' or f.startswith('.env.')) and f != '.env.example':
                continue
            rel_file = f if not rel_root else rel_root + '/' + f
            if any(rel_file.startswith(p) for p in skip_prefixes):
                continue
            zf.write(os.path.join(root, f), rel_file)
`;
    try {
      await execFileAsync('python3', ['-c', pyScript], { cwd: __dirname, timeout: 25000 });
      const stat = fs.statSync(outZipPath);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="nsta-github-code.zip"');
      res.setHeader('Content-Length', String(stat.size));
      fs.createReadStream(outZipPath).pipe(res);
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Failed to build code archive' });
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  if (!IS_PROD) {
    let viteReadyPromise: Promise<any> | null = null;
    const getVite = () => {
      if (!viteReadyPromise) {
        viteReadyPromise = import('vite')
          .then(({ createServer: createViteServer }) =>
            createViteServer({
              configFile: path.resolve(__dirname, 'artifacts/iic-study-app-replit/vite.config.ts'),
              server: {
                middlewareMode: true,
                hmr: false,
              },
              appType: 'spa',
            })
          )
          .catch((err) => {
            viteReadyPromise = null;
            throw err;
          });
      }
      return viteReadyPromise;
    };

    // Start warming Vite immediately in background without delaying port 3000 binding
    getVite().catch((err) => {
      console.error('[NSTA Server] Vite initialization error:', err);
    });

    app.use(async (req, res, next) => {
      try {
        const vite = await getVite();
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(__dirname, 'artifacts/iic-study-app-replit/dist/public');
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(`[NSTA Server] Running on http://${HOST}:${PORT} (${IS_PROD ? 'production' : 'dev'})`);
  });

  server.on('error', (err: any) => {
    console.error('[NSTA Server] Listen error:', err?.message || err);
    process.exit(1);
  });
}

startServer().catch((err) => {
  console.error('[NSTA Server] Failed to start:', err);
  process.exit(1);
});
