/**
 * Lightweight Cache-API helper for saving the default MCQ bank (~8 MB compressed)
 * offline on the user's device without inflating the APK or requiring APK rebuilds
 * when new MCQs are deployed to Vercel.
 *
 * Uses the exact same cache bucket (`nsta-mcq-bank-v1`) as `src/sw.ts`, so any
 * file downloaded here is immediately served offline everywhere in the app.
 */

export const OFFLINE_MCQ_BANK_CACHE = 'nsta-mcq-bank-v1';
const MANIFEST_URL = '/data/mcq-bank/manifest.json';

export interface OfflineMcqBankStatus {
  cachedCount: number;
  totalCount: number;
  isComplete: boolean;
}

export async function getOfflineMcqBankStatus(): Promise<OfflineMcqBankStatus> {
  if (typeof window === 'undefined' || !('caches' in window)) {
    return { cachedCount: 0, totalCount: 0, isComplete: false };
  }
  try {
    const cache = await caches.open(OFFLINE_MCQ_BANK_CACHE);
    let manifestData: { files?: string[] } | null = null;

    try {
      const cachedManifest = await cache.match(MANIFEST_URL);
      if (cachedManifest) {
        manifestData = (await cachedManifest.json()) as { files?: string[] };
      }
    } catch {}

    if (!manifestData && navigator.onLine) {
      try {
        const res = await fetch(MANIFEST_URL);
        if (res.ok) {
          await cache.put(MANIFEST_URL, res.clone());
          manifestData = (await res.json()) as { files?: string[] };
        }
      } catch {}
    }

    const files = Array.isArray(manifestData?.files) ? manifestData.files : [];
    if (files.length === 0) {
      return { cachedCount: 0, totalCount: 0, isComplete: false };
    }

    let cachedCount = 0;
    const keys = await cache.keys();
    const cachedPaths = new Set(
      keys.map((req) => {
        try {
          return new URL(req.url).pathname;
        } catch {
          return req.url;
        }
      }),
    );
    for (const file of files) {
      if (cachedPaths.has(`/data/mcq-bank/${file}.json`)) {
        cachedCount += 1;
      }
    }
    return {
      cachedCount,
      totalCount: files.length,
      isComplete: cachedCount >= files.length,
    };
  } catch {
    return { cachedCount: 0, totalCount: 0, isComplete: false };
  }
}

export async function saveDefaultMcqBankOffline(
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<OfflineMcqBankStatus> {
  if (typeof window === 'undefined' || !('caches' in window)) {
    throw new Error('Offline storage is not supported on this browser.');
  }
  const cache = await caches.open(OFFLINE_MCQ_BANK_CACHE);
  const manifestRes = await fetch(MANIFEST_URL, { signal, cache: 'no-cache' });
  if (!manifestRes.ok) {
    throw new Error(`Manifest load failed (HTTP ${manifestRes.status})`);
  }
  await cache.put(MANIFEST_URL, manifestRes.clone());
  const data = (await manifestRes.json()) as { files?: string[] };
  const files = Array.isArray(data?.files) ? data.files : [];
  if (files.length === 0) {
    return { cachedCount: 0, totalCount: 0, isComplete: false };
  }

  let done = 0;
  let saved = 0;
  onProgress?.(0, files.length);

  const CONCURRENCY = 4;
  let cursor = 0;
  const workers = Array.from({ length: Math.min(CONCURRENCY, files.length) }, async () => {
    while (cursor < files.length) {
      if (signal?.aborted) break;
      const idx = cursor++;
      const url = `/data/mcq-bank/${files[idx]}.json`;
      try {
        const res = await fetch(url, { signal });
        if (res.ok) {
          await cache.put(url, res);
          saved += 1;
        }
      } catch {
        // Keep going so one hiccup does not cancel the entire pack
      } finally {
        done += 1;
        onProgress?.(done, files.length);
      }
    }
  });

  await Promise.all(workers);
  const finalStatus = await getOfflineMcqBankStatus();
  return finalStatus.totalCount > 0
    ? finalStatus
    : {
        cachedCount: saved,
        totalCount: files.length,
        isComplete: saved >= files.length,
      };
}

export async function clearOfflineMcqBankCache(): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    await caches.delete(OFFLINE_MCQ_BANK_CACHE);
  } catch {}
}
