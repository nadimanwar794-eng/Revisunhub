export interface TtsAudioResult {
  status: number;
  buffer?: Buffer;
  contentType?: string;
  error?: string;
}

const ALLOWED_TTS_LANGS = new Map<string, string>([
  ['hi', 'hi'],
  ['hi-in', 'hi'],
  ['en', 'en'],
  ['en-in', 'en'],
  ['en-us', 'en'],
  ['en-gb', 'en'],
]);

export function normalizeTtsLang(rawLang?: string): string {
  const key = String(rawLang || 'hi').trim().toLowerCase();
  if (ALLOWED_TTS_LANGS.has(key)) {
    return ALLOWED_TTS_LANGS.get(key)!;
  }
  if (key.startsWith('hi')) return 'hi';
  if (key.startsWith('en')) return 'en';
  return 'hi';
}

export async function fetchTtsAudioChunk(
  rawText: unknown,
  rawLang?: unknown
): Promise<TtsAudioResult> {
  const cleanText = String(rawText || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);

  if (!cleanText) {
    return { status: 400, error: 'Missing text parameter' };
  }

  const tl = normalizeTtsLang(typeof rawLang === 'string' ? rawLang : 'hi');
  const upstreamUrl = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(
    tl
  )}&q=${encodeURIComponent(cleanText)}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const resp = await fetch(upstreamUrl, {
      method: 'GET',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
        Referer: 'https://translate.google.com/',
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!resp.ok) {
      return { status: 502, error: `Upstream TTS failed (${resp.status})` };
    }

    const arr = await resp.arrayBuffer();
    const buffer = Buffer.from(arr);
    if (buffer.length === 0) {
      return { status: 502, error: 'Empty audio response' };
    }

    return {
      status: 200,
      buffer,
      contentType: resp.headers.get('content-type') || 'audio/mpeg',
    };
  } catch (err: any) {
    clearTimeout(timeout);
    return {
      status: 502,
      error: err?.message || 'TTS audio service unreachable',
    };
  }
}
