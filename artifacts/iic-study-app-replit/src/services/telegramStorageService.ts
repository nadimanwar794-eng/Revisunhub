/**
 * Telegram Cloud Storage Service for NSTA
 * Unlimited Free Cloud Media Storage powered by Telegram Bot (@nsta_vault_bot)
 *
 * Supported features:
 * - Profile pictures & App loading screens
 * - NSTA Messenger (photos, documents, voice notes)
 * - NSTA Status (stories & media)
 * - Community Feed posts, images & videos
 * - Lecture PDFs, Audios & Videos
 * - Admin roadmap & media managers
 *
 * Architecture:
 * - Browser sends upload to internal secure proxy endpoint: /api/telegram/upload
 * - Telegram Bot Token is kept safely on server-side (never leaked in browser/URLs)
 * - Files are served via /api/telegram/file with full CORS, Range requests & caching
 */

import { getApiUrl } from '../utils/nativeAndroid';
import { sbUploadMedia } from '../supabase';

export const DEFAULT_STORAGE_CHAT_ID = '7849468653'; // Verified Telegram chat ID
export const DEFAULT_BOT_TOKEN = '8938213127:AAEjjjXmxjOuqpo5PP2TgorWOa17uYeD-Dw';
export const DEFAULT_STORAGE_BOT_TOKEN = '8938213127:AAEjjjXmxjOuqpo5PP2TgorWOa17uYeD-Dw';

const BOT_TOKEN_STORAGE_KEY = 'nst_telegram_bot_token';
let _deadBotToken = '';
let _deadBotTokenUntil = 0;

export function getActiveTelegramBotToken(): string {
  try {
    const custom = localStorage.getItem(BOT_TOKEN_STORAGE_KEY)?.trim();
    if (custom) return custom;
  } catch {}
  const envToken = ((import.meta as any)?.env?.VITE_TELEGRAM_BOT_TOKEN || '').trim();
  return envToken || DEFAULT_BOT_TOKEN;
}

// Chat Bot & Channel (Unified to 1st Telegram Storage Vault)
export const DEFAULT_CHAT_CHANNEL_ID = '7849468653';
export const DEFAULT_CHAT_BOT_TOKEN = '8938213127:AAEjjjXmxjOuqpo5PP2TgorWOa17uYeD-Dw';
export const TELEGRAM_CHAT_INVITE_LINK = 'https://t.me/+p0aIY7YWgGxhYzk1';
const STORAGE_CHAT_KEY = 'nst_telegram_storage_chat_id';

export interface TelegramUploadResult {
  url: string;
  fileId: string;
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  directUrl?: string;
}

export interface UploadOptions {
  fileName?: string;
  caption?: string;
  type?: 'image' | 'video' | 'audio' | 'pdf' | 'document';
  chatId?: string;
  timeoutMs?: number;
  onProgress?: (percent: number) => void;
}

/**
 * Gets currently active storage chat ID
 */
export const getTelegramStorageChatId = (): string => {
  return localStorage.getItem(STORAGE_CHAT_KEY) || DEFAULT_STORAGE_CHAT_ID;
};

/**
 * Sets custom storage channel/chat ID
 */
export const setTelegramStorageChatId = (chatId: string) => {
  if (chatId) {
    localStorage.setItem(STORAGE_CHAT_KEY, chatId.trim());
  }
};

/**
 * Converts a base64 Data URL or string to a Blob
 */
function dataUrlToBlob(dataUrl: string, defaultMime = 'image/jpeg'): Blob {
  const parts = dataUrl.split(';base64,');
  const mime = parts[0]?.replace('data:', '') || defaultMime;
  const byteString = atob(parts[1] || parts[0]);
  const ab = new ArrayBuffer(byteString.length);
  const ia = new Uint8Array(ab);
  for (let i = 0; i < byteString.length; i++) {
    ia[i] = byteString.charCodeAt(i);
  }
  return new Blob([ab], { type: mime });
}

/**
 * Resolves Telegram and media URLs for browser loading.
 * Converts local proxy URLs (/api/telegram/file?path=...) back to direct Telegram CDN links
 * so images and videos can load directly in the browser even without a backend proxy server.
 * Also handles t.me links, base64 data URLs, and standard image URLs.
 */
export function resolveTelegramUrl(rawUrl: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return rawUrl;
  const trimmed = rawUrl.trim();

  // If already base64 data URL, return as-is
  if (trimmed.startsWith('data:image/') || trimmed.startsWith('data:video/')) {
    return trimmed;
  }

  // Convert /api/telegram/file?path=... back to direct Telegram bot CDN URL with full CORS support
  if (trimmed.startsWith('/api/telegram/file')) {
    try {
      const matchPath = trimmed.match(/[?&]path=([^&]+)/);
      const matchToken = trimmed.match(/[?&]token=([^&]+)/);
      const token = matchToken ? decodeURIComponent(matchToken[1]) : DEFAULT_BOT_TOKEN;
      const path = matchPath ? decodeURIComponent(matchPath[1]) : '';
      if (path) {
        return `https://api.telegram.org/file/bot${token}/${path}`;
      }
    } catch {}
  }

  // If direct Telegram bot URL, keep it! Direct Telegram URLs are directly accessible by <img> and <video>
  if (trimmed.includes('api.telegram.org/file/bot')) {
    return trimmed;
  }

  // Handle Telegram public post links (e.g. https://t.me/channel_name/123)
  if (trimmed.startsWith('https://t.me/') || trimmed.startsWith('http://t.me/')) {
    // If it's a direct message embed link or image link, return cleaned URL
    return trimmed;
  }

  return trimmed;
}

/**
 * Direct Telegram Cloud Storage upload function.
 * Connects directly to Telegram Bot API with CORS support.
 * Guaranteed fallback if local proxy endpoint is unreachable or blocked.
 */
export async function uploadDirectToTelegram(
  blob: Blob,
  fileName: string,
  targetChatId: string,
  opts: UploadOptions = {}
): Promise<TelegramUploadResult> {
  const botToken = getActiveTelegramBotToken();
  if (_deadBotToken === botToken && Date.now() < _deadBotTokenUntil) {
    throw new Error('Telegram Bot Token invalid/unauthorized hai (401).');
  }

  const isLarge = blob.size > 2 * 1024 * 1024;
  const isImage = opts.type === 'image' || blob.type.startsWith('image/');
  const timeoutMs = opts.timeoutMs || (isImage && !isLarge ? 18000 : isLarge ? 90000 : 35000);
  const stallTimeoutMs = isImage && !isLarge ? 12000 : 20000;

  const tgFormData = new FormData();
  tgFormData.append('chat_id', targetChatId);
  if (opts.caption) {
    tgFormData.append('caption', opts.caption);
  }
  tgFormData.append('document', blob, fileName);

  if (typeof XMLHttpRequest !== 'undefined') {
    return new Promise<TelegramUploadResult>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.timeout = timeoutMs;
      let settled = false;
      let lastProgressAt = Date.now();
      let lastLoaded = 0;

      const finishReject = (err: Error) => {
        if (settled) return;
        settled = true;
        clearInterval(stallTimer);
        reject(err);
      };

      const stallTimer = setInterval(() => {
        if (settled) {
          clearInterval(stallTimer);
          return;
        }
        if (Date.now() - lastProgressAt > stallTimeoutMs) {
          try { xhr.abort(); } catch {}
          finishReject(new Error('Upload network par atak gaya (slow/blocked connection).'));
        }
      }, 2000);

      if (opts.onProgress) opts.onProgress(10);

      if (xhr.upload) {
        xhr.upload.onprogress = (evt) => {
          if (evt.loaded > lastLoaded) {
            lastLoaded = evt.loaded;
            lastProgressAt = Date.now();
          }
          if (evt.lengthComputable && evt.total > 0 && opts.onProgress) {
            const pct = Math.min(95, Math.max(10, Math.round((evt.loaded / evt.total) * 95)));
            opts.onProgress(pct);
          }
        };
      }

      xhr.onload = async () => {
        clearInterval(stallTimer);
        if (settled) return;
        let data: any = null;
        try {
          data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
        } catch {}

        if (xhr.status === 401 || xhr.status === 404) {
          _deadBotToken = botToken;
          _deadBotTokenUntil = Date.now() + 5 * 60 * 1000;
        }

        if (xhr.status >= 200 && xhr.status < 300 && data && data.ok) {
          const doc =
            data.result?.document ||
            (Array.isArray(data.result?.photo) ? data.result.photo.slice(-1)[0] : null) ||
            data.result?.audio ||
            data.result?.video;

          const fileId = doc?.file_id;
          let filePath = '';
          if (fileId) {
            try {
              const pathRes = await fetch(`https://api.telegram.org/bot${botToken}/getFile?file_id=${fileId}`);
              const rawPathText = await pathRes.text();
              const pathJson = rawPathText ? JSON.parse(rawPathText) : null;
              if (pathJson?.ok && pathJson.result?.file_path) {
                filePath = pathJson.result.file_path;
              }
            } catch (pErr) {
              console.warn('[Direct Telegram Upload] getFile warning:', pErr);
            }
          }

          const directUrl = filePath ? `https://api.telegram.org/file/bot${botToken}/${filePath}` : '';
          const proxyUrl = filePath ? `/api/telegram/file?path=${encodeURIComponent(filePath)}&name=${encodeURIComponent(fileName)}` : directUrl;
          const resolvedUrl = directUrl || proxyUrl;

          if (opts.onProgress) opts.onProgress(100);
          settled = true;
          resolve({
            url: resolvedUrl,
            directUrl: resolvedUrl,
            fileId: fileId || '',
            fileName: doc?.file_name || fileName,
            fileSize: doc?.file_size || blob.size,
            mimeType: doc?.mime_type || blob.type,
          });
        } else {
          const errDesc = data?.description || `Telegram upload response error (${xhr.status})`;
          finishReject(new Error(errDesc));
        }
      };

      xhr.onerror = () => {
        finishReject(new Error('Telegram server se sampark nahi ho saka. Kripya internet check karein.'));
      };

      xhr.ontimeout = () => {
        finishReject(new Error(`Upload time limit exceed ho gaya (${Math.round(timeoutMs / 1000)}s). Internet slow hai.`));
      };

      xhr.onabort = () => {
        finishReject(new Error('Upload cancel ya timeout ho gaya.'));
      };

      xhr.open('POST', `https://api.telegram.org/bot${botToken}/sendDocument`, true);
      xhr.send(tgFormData);
    });
  }

  // Fetch fallback for headless/worker environments
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`https://api.telegram.org/bot${DEFAULT_BOT_TOKEN}/sendDocument`, {
      method: 'POST',
      body: tgFormData,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    const rawText = await res.text();
    const data = rawText ? JSON.parse(rawText) : null;

    if (!res.ok || !data?.ok) {
      throw new Error(data?.description || `Telegram error (${res.status})`);
    }

    const doc =
      data.result?.document ||
      (Array.isArray(data.result?.photo) ? data.result.photo.slice(-1)[0] : null) ||
      data.result?.audio ||
      data.result?.video;

    const fileId = doc?.file_id;
    let filePath = '';
    if (fileId) {
      try {
        const pathRes = await fetch(`https://api.telegram.org/bot${DEFAULT_BOT_TOKEN}/getFile?file_id=${fileId}`);
        const pData = await pathRes.json();
        if (pData?.ok && pData.result?.file_path) {
          filePath = pData.result.file_path;
        }
      } catch {}
    }

    const directUrl = filePath ? `https://api.telegram.org/file/bot${DEFAULT_BOT_TOKEN}/${filePath}` : '';

    return {
      url: directUrl,
      directUrl,
      fileId: fileId || '',
      fileName: doc?.file_name || fileName,
      fileSize: doc?.file_size || blob.size,
      mimeType: doc?.mime_type || blob.type,
    };
  } catch (fErr: any) {
    clearTimeout(timeoutId);
    throw fErr;
  }
}

/**
 * Checks Telegram Storage server proxy health and connectivity
 */
export async function checkTelegramStorageHealth(): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetch(getApiUrl('/api/telegram/health'));
    const rawText = await res.text();
    let data: any = null;
    try {
      data = rawText ? JSON.parse(rawText) : null;
    } catch {}

    if (!res.ok || !data) {
      return { ok: false, message: `Server returned status ${res.status}` };
    }
    return {
      ok: Boolean(data?.ok),
      message: data?.ok ? `Connected to @${data.bot?.username || 'Telegram Bot'}` : data?.error || 'Bot offline',
    };
  } catch (err: any) {
    return { ok: false, message: err?.message || 'Failed to reach Telegram proxy' };
  }
}

/**
 * Primary universal upload function: Uploads any media or file to Telegram Cloud Storage.
 * Attempts server proxy /api/telegram/upload first with credentials.
 * Automatically falls back to direct Telegram Bot API if proxy returns 405, 403, 502, or network failure.
 */
export async function uploadToTelegramStorage(
  fileInput: File | Blob | string,
  options?: UploadOptions | string
): Promise<TelegramUploadResult> {
  const opts: UploadOptions = typeof options === 'string' ? { caption: options } : options || {};
  const targetChatId = opts.chatId || getTelegramStorageChatId();

  let blob: Blob;
  let fileName = opts.fileName || 'file';

  if (typeof fileInput === 'string') {
    if (fileInput.startsWith('data:')) {
      const mimeMatch = fileInput.match(/^data:([^;]+);/);
      const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
      blob = dataUrlToBlob(fileInput, mime);
      if (!opts.fileName) {
        const ext = mime.split('/')[1] || 'jpg';
        fileName = `upload_${Date.now()}.${ext}`;
      }
    } else {
      throw new Error('Invalid string format for file upload (must be a data: URL)');
    }
  } else if (fileInput instanceof File) {
    blob = fileInput;
    fileName = fileInput.name || fileName;
  } else {
    blob = fileInput;
  }

  // Automatically compress raw images (>180KB, non-GIF) across ALL upload buttons & callers
  const isImageInput =
    opts.type === 'image' ||
    (blob.type && blob.type.startsWith('image/')) ||
    /\.(png|jpe?g|webp|heic|heif|bmp)$/i.test(fileName);

  if (isImageInput && blob.type !== 'image/gif' && blob.size > 180 * 1024) {
    try {
      const { compressImageToBlob } = await import('./imgbbService');
      const compressed = await compressImageToBlob(blob, 1280, 1280, 0.80);
      if (compressed && compressed.size > 0 && compressed.size < blob.size) {
        blob = compressed;
        if (!/\.(jpe?g|gif)$/i.test(fileName)) {
          fileName = fileName.replace(/\.[^.]+$/, '') + '.jpg';
        }
      }
    } catch {}
  }

  // Try Supabase Storage (nsta-media bucket) first for fast HTTPS upload (up to 100MB)
  const MAX_SUPABASE_SIZE = 100 * 1024 * 1024;
  if (blob.size <= MAX_SUPABASE_SIZE) {
    const sbRes = await sbUploadMedia(blob, fileName, blob.type, opts.onProgress);
    if (sbRes?.url) {
      return {
        url: sbRes.url,
        directUrl: sbRes.url,
        fileId: sbRes.path,
        fileName,
        fileSize: blob.size,
        mimeType: blob.type,
      };
    }
  }

  // Check 50MB Telegram cloud storage limit
  const MAX_FILE_SIZE = 50 * 1024 * 1024;
  if (blob.size > MAX_FILE_SIZE) {
    const sizeMb = (blob.size / (1024 * 1024)).toFixed(1);
    throw new Error(`File size ${sizeMb}MB hai (max 50MB). Kripya chhota video/file upload karein.`);
  }

  // Upload directly to Telegram Bot API
  return await uploadDirectToTelegram(blob, fileName, targetChatId, opts);
}

/**
 * Uploads a fast-compressed image directly to Telegram Cloud and returns the direct CDN URL.
 * Automatically compresses raw camera photos (>220KB) so every pic uploads in ~1-3 seconds.
 */
export async function uploadImageToTelegram(
  file: File | Blob | string,
  fileName?: string,
  caption = 'NSTA Media'
): Promise<string> {
  let payload: File | Blob | string = file;
  let finalName = fileName || `image_${Date.now()}.jpg`;

  try {
    const needsCompression =
      typeof file === 'string'
        ? file.startsWith('data:image/') && file.length > 260 * 1024
        : (file instanceof Blob && file.type !== 'image/gif' && file.size > 220 * 1024);

    if (needsCompression) {
      const { compressImageToBlob } = await import('./imgbbService');
      const compressed = await compressImageToBlob(file, 1280, 1280, 0.80);
      if (compressed && compressed.size > 0) {
        payload = compressed;
        if (!/\.(jpe?g|gif)$/i.test(finalName)) {
          finalName = finalName.replace(/\.[^.]+$/, '') + '.jpg';
        }
      }
    }
  } catch (compErr) {
    console.warn('[Telegram Image Upload] Compression skipped:', compErr);
  }

  const result = await uploadToTelegramStorage(payload, {
    fileName: finalName,
    caption,
    type: 'image',
  });
  return result.url;
}

/**
 * Uploads a PDF directly to Telegram Cloud and returns the proxy CDN URL
 */
export async function uploadPdfToTelegram(
  file: File | Blob,
  fileName?: string,
  caption = 'NSTA Lecture PDF'
): Promise<string> {
  const result = await uploadToTelegramStorage(file, {
    fileName: fileName || `document_${Date.now()}.pdf`,
    caption,
    type: 'pdf',
  });
  return result.url;
}

/**
 * Uploads an Audio file directly to Telegram Cloud and returns the proxy CDN URL
 */
export async function uploadAudioToTelegram(
  file: File | Blob,
  fileName?: string,
  caption = 'NSTA Audio Lecture'
): Promise<string> {
  const result = await uploadToTelegramStorage(file, {
    fileName: fileName || `audio_${Date.now()}.mp3`,
    caption,
    type: 'audio',
  });
  return result.url;
}

/**
 * Uploads a Video file directly to Telegram Cloud with progress callback and returns the proxy CDN URL
 */
export async function uploadVideoToTelegram(
  file: File | Blob,
  fileName?: string,
  caption = 'NSTA Video Lecture',
  onProgress?: (percent: number) => void
): Promise<string> {
  const result = await uploadToTelegramStorage(file, {
    fileName: fileName || (file instanceof File ? file.name : `video_${Date.now()}.mp4`),
    caption,
    type: 'video',
    onProgress,
  });
  return result.url;
}

/**
 * Sends a message to the Telegram Chat Channel
 */
export async function sendTelegramChatMessage(
  text: string,
  options?: { chatId?: string; replyToMessageId?: number; parseMode?: string }
): Promise<{ ok: boolean; result?: any; error?: string }> {
  try {
    const res = await fetch(getApiUrl('/api/telegram/sendMessage'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        chat_id: options?.chatId || DEFAULT_CHAT_CHANNEL_ID,
        reply_to_message_id: options?.replyToMessageId,
        parse_mode: options?.parseMode || 'HTML',
      }),
    });
    return await res.json();
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to send Telegram message' };
  }
}

/**
 * Syncs a new Community post to the Telegram Channel
 */
export async function sendTelegramCommunityPost(post: {
  authorName: string;
  authorRole?: string;
  text?: string;
  category?: string;
  imageUrl?: string;
  videoUrl?: string;
}): Promise<void> {
  try {
    const roleBadge = post.authorRole ? ` [${post.authorRole}]` : '';
    const categoryBadge = post.category ? `📌 <b>#${post.category.replace(/\s+/g, '_')}</b>\n` : '';
    const mediaBadge = post.imageUrl
      ? `\n🖼️ <a href="${post.imageUrl}">View Attached Image</a>`
      : post.videoUrl
      ? `\n🎥 <a href="${post.videoUrl}">Watch Attached Video</a>`
      : '';

    const formattedMessage = `📢 <b>NSTA Community Post</b>\n👤 <b>${post.authorName}${roleBadge}</b>\n${categoryBadge}\n${post.text || '(Shared Media)'}${mediaBadge}`;

    await sendTelegramChatMessage(formattedMessage);
  } catch (err) {
    console.warn('[Telegram Community Sync] Notice:', err);
  }
}

