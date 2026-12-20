import { getApp, getApps, initializeApp } from "firebase/app";
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, setLogLevel, doc, setDoc, getDoc, getDocFromServer, collection, updateDoc, deleteDoc, onSnapshot, getDocs, query, where, limitToLast, orderBy, increment, arrayUnion, limit, startAfter, QueryDocumentSnapshot } from "firebase/firestore";
import { getDatabase, ref, set, get, onValue, update, remove, query as rtdbQuery, limitToLast as rtdbLimitToLast, orderByChild as rtdbOrderByChild, equalTo as rtdbEqualTo, runTransaction, serverTimestamp } from "firebase/database";
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signOut } from "firebase/auth";
import { storage } from "./utils/storage";
import { ADMIN_EMAIL } from "./constants";
import { CLASS_10_FAKE_LESSONS } from "./constants/class10SeedLessons";
import {
  sbGetChapterData,
  sbSaveChapterData,
  sbGetMcqLesson,
  sbSaveMcqLesson,
  sbDeleteMcqLesson,
  sbGetCustomSyllabus,
  sbSaveCustomSyllabus,
  sbDeleteCustomSyllabus,
  sbSaveTestResult,
  sbSaveUserHistory,
  sbGetUserHistory,
  sbSaveScoreLog,
  sbGetScoreLog,
  sbSaveUserStatus,
  sbSavePublicActivity,
  sbSaveUniversalAnalysis,
  sbSaveAiInteraction,
  sbGetAllAiInteractions,
  sbSavePublicWebsiteConfig,
  sbGetPublicWebsiteConfig,
} from "./supabase";

// --- FIREBASE CONFIGURATION ---
const firebaseConfig = {
  apiKey: "AIzaSyB8HAnSpjO7ljNPzYNamfopTPLblr0ErSU",
  authDomain: "nsta-b09a4.firebaseapp.com",
  databaseURL: "https://nsta-b09a4-default-rtdb.firebaseio.com",
  projectId: "nsta-b09a4",
  storageBucket: "nsta-b09a4.firebasestorage.app",
  messagingSenderId: "874802599278",
  appId: "1:874802599278:web:79406811f06f0352f31d7f"
};

// ── Stale IndexedDB guard ──────────────────────────────────────────────────
// When the Firebase project changes the old Firestore IndexedDB cache causes
// "INTERNAL ASSERTION FAILED" crashes. Detect the switch, delete every
// firestore/firebase IndexedDB database, then continue normally.
const _FSP_KEY = 'nst_firebase_project_id';
const _lastProject = (() => { try { return localStorage.getItem(_FSP_KEY); } catch { return null; } })();
if (_lastProject && _lastProject !== firebaseConfig.projectId) {
  // Project switched — nuke stale caches synchronously before init
  try {
    localStorage.removeItem('nst_cached_battle_mcqs');
    localStorage.removeItem('nst_system_settings');
    localStorage.removeItem('nst_official_mcqs_cache');
    localStorage.removeItem('nst_current_user');
    localStorage.removeItem('nst_last_user_id');
    localStorage.removeItem('nst_is_guest');
    (indexedDB as any).databases?.().then((dbs: { name?: string }[]) => {
      dbs.filter(d => d.name && (d.name.includes('firestore') || d.name.includes('firebase')))
        .forEach(d => { try { indexedDB.deleteDatabase(d.name!); } catch {} });
    }).catch(() => {});
  } catch {}
}
try { localStorage.setItem(_FSP_KEY, firebaseConfig.projectId); } catch {}

const isPermissionDeniedError = (err: any): boolean => {
  const msg = String(err?.message || err?.code || err || '');
  return (
    msg.includes('Permission denied') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('permission-denied') ||
    msg.includes('Missing or insufficient permissions')
  );
};

// ── Global Firestore assertion-error auto-recovery ─────────────────────────
// If the assertion error slips through (e.g. mid-session project switch),
// delete all Firebase IndexedDB databases and hard-reload automatically.
if (typeof window !== 'undefined') {
  const handleQuotaOrNetwork = (msg: string, event: Event) => {
    if (msg.includes('analytics') || msg.includes('@firebase/analytics')) {
      event.preventDefault();
      return true;
    }
    if (
      msg.includes('Permission denied') ||
      msg.includes('PERMISSION_DENIED') ||
      msg.includes('permission-denied') ||
      msg.includes('Missing or insufficient permissions')
    ) {
      event.preventDefault();
      return true;
    }
    if (msg.includes('resource-exhausted') || msg.includes('Quota exceeded') || msg.includes('Write stream exhausted')) {
      event.preventDefault();
      console.warn('[IIC] Firestore write stream / quota limit — falling back to RTDB and local cache seamlessly.');
      return true;
    }
    if (
      msg.includes('Could not reach Cloud Firestore backend') ||
      msg.includes('client will operate in offline mode') ||
      msg.includes("backend didn't respond within") ||
      msg.includes('Failed to get document because the client is offline') ||
      msg.includes('client is offline')
    ) {
      event.preventDefault();
      console.warn('[IIC] Firestore operating in offline cache mode.');
      return true;
    }
    return false;
  };

  window.addEventListener('error', (event) => {
    const msg = String(event?.message || (event as any)?.error?.message || '');
    handleQuotaOrNetwork(msg, event);
  });

  window.addEventListener('unhandledrejection', (event) => {
    const msg = String(event?.reason?.message || event?.reason || '');
    if (handleQuotaOrNetwork(msg, event)) {
      return;
    }
    if (msg.includes('Pending promise was never set') || (msg.includes('@firebase/auth') && msg.includes('INTERNAL ASSERTION FAILED'))) {
      event.preventDefault();
      console.warn('[IIC] Suppressed Firebase Auth internal assertion:', msg);
      return;
    }
    if (msg.includes('FIRESTORE') && msg.includes('INTERNAL ASSERTION FAILED')) {
      event.preventDefault();
      console.warn('[IIC] Firestore assertion caught — clearing corrupt Firestore IndexedDB without crashing session.');
      const lastRecovery = (() => {
        try { return Number(sessionStorage.getItem('nsta_fs_recovered_ts') || '0'); } catch { return 0; }
      })();
      if (Date.now() - lastRecovery < 30000) return;
      try { sessionStorage.setItem('nsta_fs_recovered_ts', String(Date.now())); } catch {}
      try { localStorage.removeItem(_FSP_KEY); } catch {}
      try {
        (indexedDB as any).databases?.().then((dbs: { name?: string }[]) => {
          dbs
            .filter(d => d.name && (d.name.includes('firestore') || d.name.includes('firebase')))
            .forEach(d => {
              try { indexedDB.deleteDatabase(d.name!); } catch {}
            });
        }).catch(() => {});
      } catch {}
    }
  });
}

// Initialize Firebase
const analytics: any = null;
export { analytics };

let app: any;
let db: any;

try {
  setLogLevel('silent');
} catch {}

try {
  if (!getApps().length) {
    app = initializeApp(firebaseConfig);
    try {
      db = initializeFirestore(app, {
        localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
      });
    } catch (cacheErr) {
      console.warn('[Firebase] initializeFirestore with persistentLocalCache failed, falling back to default Firestore:', cacheErr);
      try {
        db = getFirestore(app);
      } catch (fallbackErr) {
        console.error('[Firebase] getFirestore fallback failed:', fallbackErr);
      }
    }
  } else {
    app = getApp();
    try {
      db = getFirestore(app);
    } catch (e) {
      console.error('[Firebase] getFirestore on existing app failed:', e);
    }
  }
} catch (appErr) {
  console.error('[Firebase] initializeApp failed:', appErr);
}

let rtdb: any;
let auth: any;
try {
  rtdb = getDatabase(app);
} catch (e) {
  console.error('[Firebase] getDatabase failed:', e);
}
try {
  auth = getAuth(app);
} catch (e) {
  console.error('[Firebase] getAuth failed:', e);
}
export const VAPID_KEY = 'BIZ9FrX99-hm4cM6pgBIKqZPevNkrVNM0AliLpTPbSr23eX4Vw_DGyC2GMLyJqTbogbuTseW5suFRWE6qQzbrL0';

let _messagingInstance: any = null;
export const getFirebaseMessaging = async () => {
  if (_messagingInstance) return _messagingInstance;
  if (typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator) {
    try {
      const { getMessaging, isSupported } = await import('firebase/messaging');
      const supported = await isSupported().catch(() => false);
      if (supported && app) {
        _messagingInstance = getMessaging(app);
        return _messagingInstance;
      }
    } catch (e) {
      console.warn('[Firebase] messaging not supported:', e);
    }
  }
  return null;
};

// --- EXPORTED HELPERS ---

// Helper to remove undefined fields (Firestore doesn't support them)
export const sanitizeForFirestore = (obj: any): any => {
  // Preserve Date objects (Firestore supports them or converts to Timestamp)
  if (obj instanceof Date) {
      return obj;
  }
  
  if (Array.isArray(obj)) {
    // Filter out undefineds from arrays (Firestore rejects arrays with undefined)
    return obj.map(v => sanitizeForFirestore(v)).filter(v => v !== undefined);
  } else if (obj !== null && typeof obj === 'object') {
    return Object.keys(obj).reduce((acc, key) => {
      const value = sanitizeForFirestore(obj[key]);
      if (value !== undefined) {
        acc[key] = value;
      }
      return acc;
    }, {} as any);
  }
  return obj;
};

// Connection State Monitoring
let isFirebaseConnected = false;
const connectedRef = ref(rtdb, ".info/connected");
onValue(connectedRef, (snap) => {
  isFirebaseConnected = !!snap.val();
});

export const checkFirebaseConnection = () => {
  // Return true if either navigator is online AND we have a realtime connection
  // Fallback to navigator.onLine if RTDB isn't initialized yet (rare)
  return isFirebaseConnected;
};

export const subscribeToAuth = (callback: (user: any) => void) => {
  return onAuthStateChanged(auth, (user) => {
    callback(user);
  });
};

// --- SAFE CACHE RESET (replaces Nuclear Reset) ---
// ── Backup ALL existing Firebase content_data → __backup__ path ──────────────
// Run this once to seed the backup with existing data. After this, every
// saveChapterData call automatically keeps the backup fresh.
export const backupAllContentToFirebase = async (
  onProgress?: (done: number, total: number, key: string) => void
): Promise<{ backed: number; failed: number }> => {
  let backed = 0, failed = 0;

  // ── 1. content_data (chapters / notes) ──────────────────────────────────────
  try {
    const snap = await get(ref(rtdb, 'content_data'));
    if (snap.exists()) {
      const all = snap.val() as Record<string, any>;
      const keys = Object.keys(all);
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        try {
          await set(ref(rtdb, `__backup__/content_data/${key}`), all[key]);
          backed++;
          onProgress?.(i + 1, keys.length, key);
        } catch {
          failed++;
        }
      }
    }
  } catch {}

  // ── 2. homework_entries & lucent_entries (per-item collections) ──────────────
  try {
    const hwSnap = await get(ref(rtdb, 'homework_entries'));
    if (hwSnap.exists()) await set(ref(rtdb, '__backup__/homework_entries'), hwSnap.val());
    backed++;
  } catch { failed++; }
  try {
    const luSnap = await get(ref(rtdb, 'lucent_entries'));
    if (luSnap.exists()) await set(ref(rtdb, '__backup__/lucent_entries'), luSnap.val());
    backed++;
  } catch { failed++; }

  // ── 3. Sharded arrays: competition MCQs, daily GK, and related ───────────────
  const shardedPaths = [
    'competition_mcqs',
    'daily_gk',
    'notifications',
    'broadcast_codes',
    'global_challenge_mcq',
  ];
  for (const prefix of shardedPaths) {
    try {
      // Read meta to know how many shards exist
      const metaSnap = await get(ref(rtdb, `${prefix}_meta`));
      const shardCount: number = metaSnap.exists() ? (metaSnap.val()?.shardCount ?? 1) : 1;
      for (let idx = 0; idx < shardCount; idx++) {
        try {
          const shardSnap = await get(ref(rtdb, `${prefix}_shard_${idx}`));
          if (shardSnap.exists()) {
            await set(ref(rtdb, `__backup__/${prefix}_shard_${idx}`), shardSnap.val());
            backed++;
            onProgress?.(backed, backed + failed, `${prefix}_shard_${idx}`);
          }
        } catch { failed++; }
      }
      // Also backup meta
      if (metaSnap.exists()) {
        await set(ref(rtdb, `__backup__/${prefix}_meta`), metaSnap.val());
      }
    } catch {}
  }

  console.log(`[IIC] Full Snapshot complete: ${backed} items backed up, ${failed} failed`);
  return { backed, failed };
};

// ── Restore content_data from __backup__ → main paths ────────────────────────
// Use when content_data was accidentally deleted but backup survived.
export const restoreContentFromFirebaseBackup = async (
  onProgress?: (done: number, total: number, key: string) => void
): Promise<{ restored: number; failed: number }> => {
  const snap = await get(ref(rtdb, '__backup__/content_data'));
  if (!snap.exists()) throw new Error('Koi backup nahi mila Firebase mein. Pehle "Backup Now" karo.');
  const all = snap.val() as Record<string, any>;
  const keys = Object.keys(all);
  let restored = 0, failed = 0;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    try {
      await set(ref(rtdb, `content_data/${key}`), all[key]);
      await setDoc(doc(db, "content_data", key), sanitizeForFirestore(all[key]));
      restored++;
      onProgress?.(i + 1, keys.length, key);
    } catch {
      failed++;
    }
  }
  // ── Restore homework & lucent entries ────────────────────────────────────────
  try {
    const hwSnap = await get(ref(rtdb, '__backup__/homework_entries'));
    if (hwSnap.exists()) await set(ref(rtdb, 'homework_entries'), hwSnap.val());
    restored++;
  } catch { failed++; }
  try {
    const luSnap = await get(ref(rtdb, '__backup__/lucent_entries'));
    if (luSnap.exists()) await set(ref(rtdb, 'lucent_entries'), luSnap.val());
    restored++;
  } catch { failed++; }

  // ── Restore sharded arrays: competition MCQs, daily GK, and related ──────────
  const shardedPaths = [
    'competition_mcqs',
    'daily_gk',
    'notifications',
    'broadcast_codes',
    'global_challenge_mcq',
  ];
  for (const prefix of shardedPaths) {
    try {
      const metaSnap = await get(ref(rtdb, `__backup__/${prefix}_meta`));
      const shardCount: number = metaSnap.exists() ? (metaSnap.val()?.shardCount ?? 1) : 1;
      for (let idx = 0; idx < shardCount; idx++) {
        try {
          const shardSnap = await get(ref(rtdb, `__backup__/${prefix}_shard_${idx}`));
          if (shardSnap.exists()) {
            await set(ref(rtdb, `${prefix}_shard_${idx}`), shardSnap.val());
            await setDoc(doc(db, 'config', `${prefix}_shard_${idx}`), sanitizeForFirestore(shardSnap.val()));
            restored++;
            onProgress?.(restored, restored + failed, `${prefix}_shard_${idx}`);
          }
        } catch { failed++; }
      }
      if (metaSnap.exists()) {
        await set(ref(rtdb, `${prefix}_meta`), metaSnap.val());
        await setDoc(doc(db, 'config', `${prefix}_meta`), sanitizeForFirestore(metaSnap.val()));
      }
    } catch {}
  }

  console.log(`[IIC] Restore complete: ${restored} items restored, ${failed} failed`);
  return { restored, failed };
};

// ── Export __backup__ snapshot → downloadable JSON file ──────────────────────
// Reads all data from RTDB __backup__ path and triggers a browser file download.
export const exportBackupAsJson = async (
  onProgress?: (msg: string) => void
): Promise<void> => {
  const SHARDED = ['competition_mcqs', 'daily_gk', 'notifications', 'broadcast_codes', 'global_challenge_mcq'];
  const bundle: Record<string, any> = {
    _version: 2,
    _exportedAt: new Date().toISOString(),
    _app: 'IIC',
  };

  onProgress?.('Reading content_data…');
  try {
    const snap = await get(ref(rtdb, '__backup__/content_data'));
    if (snap.exists()) bundle.content_data = snap.val();
  } catch {}

  onProgress?.('Reading homework & lucent entries…');
  try {
    const hw = await get(ref(rtdb, '__backup__/homework_entries'));
    if (hw.exists()) bundle.homework_entries = hw.val();
  } catch {}
  try {
    const lu = await get(ref(rtdb, '__backup__/lucent_entries'));
    if (lu.exists()) bundle.lucent_entries = lu.val();
  } catch {}

  for (const prefix of SHARDED) {
    try {
      const metaSnap = await get(ref(rtdb, `__backup__/${prefix}_meta`));
      const shardCount: number = metaSnap.exists() ? (metaSnap.val()?.shardCount ?? 1) : 1;
      if (metaSnap.exists()) bundle[`${prefix}_meta`] = metaSnap.val();
      for (let idx = 0; idx < shardCount; idx++) {
        onProgress?.(`Reading ${prefix} shard ${idx}…`);
        try {
          const s = await get(ref(rtdb, `__backup__/${prefix}_shard_${idx}`));
          if (s.exists()) bundle[`${prefix}_shard_${idx}`] = s.val();
        } catch {}
      }
    } catch {}
  }

  const json = JSON.stringify(bundle, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `iic_backup_${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); document.body.removeChild(a); }, 1000);
  onProgress?.('✅ Download shuru ho gaya!');
};

// ── Import JSON backup file → restore everything to Firebase ─────────────────
// Takes a parsed JSON bundle (from exportBackupAsJson) and writes it back.
// RTDB is the primary store — Firestore sync is best-effort (permission errors are tolerated).
export const importBackupFromJson = async (
  bundle: Record<string, any>,
  onProgress?: (done: number, total: number, msg: string) => void
): Promise<{ restored: number; failed: number }> => {
  if (!bundle._version) throw new Error('Invalid backup file — IIC JSON backup nahi hai.');
  const SHARDED = ['competition_mcqs', 'daily_gk', 'notifications', 'broadcast_codes', 'global_challenge_mcq'];
  let restored = 0, failed = 0;
  let step = 0;
  const contentKeys = bundle.content_data ? Object.keys(bundle.content_data) : [];
  const totalSteps = contentKeys.length + Object.keys(bundle).filter(k => !k.startsWith('_') && k !== 'content_data').length;

  // ── Restore content_data (primary: RTDB, secondary: Firestore best-effort) ──
  for (const key of contentKeys) {
    const data = bundle.content_data[key];
    let rtdbOk = false;
    try {
      await set(ref(rtdb, `content_data/${key}`), data);
      // Also write to backup path so future exports work
      await set(ref(rtdb, `__backup__/content_data/${key}`), data);
      rtdbOk = true;
    } catch (e) {
      console.error(`[IIC] RTDB write failed for ${key}:`, e);
    }
    if (rtdbOk) {
      // Firestore is best-effort — permission errors are common in dev; don't fail the item
      try {
        await setDoc(doc(db, 'content_data', key), sanitizeForFirestore(data));
      } catch (e) {
        console.warn(`[IIC] Firestore sync skipped for ${key} (non-fatal):`, (e as any)?.code ?? e);
      }
      restored++;
    } else {
      failed++;
    }
    onProgress?.(++step, totalSteps, `content_data/${key}`);
  }

  // ── Restore homework_entries ──
  if (bundle.homework_entries) {
    try {
      await set(ref(rtdb, 'homework_entries'), bundle.homework_entries);
      restored++;
    } catch { failed++; }
    onProgress?.(++step, totalSteps, 'homework_entries');
  }

  // ── Restore lucent_entries ──
  if (bundle.lucent_entries) {
    try {
      await set(ref(rtdb, 'lucent_entries'), bundle.lucent_entries);
      restored++;
    } catch { failed++; }
    onProgress?.(++step, totalSteps, 'lucent_entries');
  }

  // ── Restore sharded arrays ──
  for (const prefix of SHARDED) {
    try {
      const meta = bundle[`${prefix}_meta`];
      const shardCount: number = meta?.shardCount ?? 1;
      if (meta) {
        try { await set(ref(rtdb, `${prefix}_meta`), meta); } catch {}
        try { await setDoc(doc(db, 'config', `${prefix}_meta`), sanitizeForFirestore(meta)); } catch {}
      }
      for (let idx = 0; idx < shardCount; idx++) {
        const shardKey = `${prefix}_shard_${idx}`;
        const shardData = bundle[shardKey];
        if (!shardData) continue;
        let ok = false;
        try { await set(ref(rtdb, shardKey), shardData); ok = true; } catch { failed++; }
        if (ok) {
          try { await setDoc(doc(db, 'config', shardKey), sanitizeForFirestore(shardData)); } catch {}
          restored++;
        }
        onProgress?.(++step, totalSteps, shardKey);
      }
    } catch {}
  }

  // ── Post-import: clear stale localforage so RTDB data is fetched fresh ──────
  // getChapterData reads localforage FIRST. If old empty data was cached there,
  // it returns that instead of the freshly imported RTDB data. We must wipe it.
  try {
    const localforage = (await import('localforage')).default;
    localforage.config({ name: 'nst_storage' });
    const allCachedKeys = await localforage.keys();
    const contentCachedKeys = allCachedKeys.filter(k => k.startsWith('nst_content_'));
    await Promise.all(contentCachedKeys.map(k => localforage.removeItem(k)));
    console.log(`[IIC] Cleared ${contentCachedKeys.length} stale localforage entries`);
  } catch (e) {
    console.warn('[IIC] localforage clear failed (non-fatal):', e);
  }
  // Also clear in-memory chapter cache
  try { invalidateChapterCache(); } catch {}

  // ── Post-import: rebuild content_index so subject card badges update ────────
  // content_index is what SubjectSelection reads for Notes/PDF/MCQ badge counts.
  // Without this, all subject cards show 0 even though content is in RTDB.
  if (bundle.content_data && Object.keys(bundle.content_data).length > 0) {
    try {
      await rebuildContentIndex();
      console.log('[IIC] content_index rebuilt after JSON import');
    } catch (e) {
      console.warn('[IIC] content_index rebuild failed (non-fatal):', e);
    }
  }

  console.log(`[IIC] JSON Import complete: ${restored} restored, ${failed} failed`);
  return { restored, failed };
};

// ── Content Recovery: re-uploads all cached chapter data from IndexedDB → Firebase ──
// Useful when Firebase content got accidentally deleted but local cache (IndexedDB) still has it.
// Reads all 'nst_content_*' keys from localforage and pushes them back to RTDB + Firestore.
export const recoverContentFromCache = async (
  onProgress?: (done: number, total: number, key: string) => void
): Promise<{ recovered: number; failed: number; keys: string[] }> => {
  const localforage = (await import('localforage')).default;
  localforage.config({ name: 'nst_storage' });
  const allKeys = await localforage.keys();
  const contentKeys = allKeys.filter(k => k.startsWith('nst_content_'));
  let recovered = 0;
  let failed = 0;
  const recoveredKeys: string[] = [];
  for (let i = 0; i < contentKeys.length; i++) {
    const key = contentKeys[i];
    try {
      const data = await localforage.getItem<any>(key);
      if (!data) { failed++; continue; }
      await saveChapterData(key, data);
      recovered++;
      recoveredKeys.push(key);
      onProgress?.(i + 1, contentKeys.length, key);
    } catch (e) {
      console.error(`[IIC] Recovery failed for ${key}:`, e);
      failed++;
    }
  }
  console.log(`[IIC] Recovery complete: ${recovered} recovered, ${failed} failed`);
  return { recovered, failed, keys: recoveredKeys };
};

// ── Check what's available for recovery — shows counts from all sources ──────
// Run this BEFORE recovery to understand what options exist.
export const checkRecoveryStatus = async (): Promise<{
  localforageCount: number;
  backupCount: number;
  liveCount: number;
  localforageKeys: string[];
  backupKeys: string[];
}> => {
  const localforage = (await import('localforage')).default;
  localforage.config({ name: 'nst_storage' });

  // 1. Check localforage (this device's browser cache)
  let localforageKeys: string[] = [];
  try {
    const allKeys = await localforage.keys();
    localforageKeys = allKeys.filter(k => k.startsWith('nst_content_'));
  } catch {}

  // 2. Check Firebase __backup__/content_data
  let backupKeys: string[] = [];
  try {
    const snap = await get(ref(rtdb, '__backup__/content_data'));
    if (snap.exists()) {
      backupKeys = Object.keys(snap.val()).filter(k => k.startsWith('nst_content_'));
    }
  } catch {}

  // 3. Check live content_data in Firebase
  let liveCount = 0;
  try {
    const snap = await get(ref(rtdb, 'content_data'));
    if (snap.exists()) {
      liveCount = Object.keys(snap.val()).filter(k => k.startsWith('nst_content_')).length;
    }
  } catch {}

  return {
    localforageCount: localforageKeys.length,
    backupCount: backupKeys.length,
    liveCount,
    localforageKeys,
    backupKeys,
  };
};

// PROTECTED: content_data is NEVER deleted — it contains all educational content.
// Only local caches are cleared. User sessions and cloud data are preserved.
// ── Explicit single-item delete — ONLY way to remove homework/lucent entries ──
// These are the ONLY functions allowed to delete from homework_entries or
// lucent_entries. _savePerItemCollection NEVER deletes — it only writes/updates.
export const deleteHomeworkEntry = async (id: string): Promise<void> => {
  // Save to trash — both local storage AND Firebase RTDB/Firestore (so recoverable from any device)
  try {
    const snap = await getDoc(doc(db, 'homework_entries', id));
    const data = snap.exists() ? snap.data() : { id };
    const trashPayload = {
      collectionName: 'homework_entries',
      rtdbBasePath: 'homework_entries',
      id,
      data,
      name: (data as any)?.title || id,
      deletedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(),
    };
    // Local cache trash (device-specific)
    await storage.setItem(`nst_trash_homework_entries_${id}_${Date.now()}`, trashPayload).catch(() => {});
    // Firebase trash — survives device change & cache clear, recoverable from Firebase console
    await Promise.allSettled([
      set(ref(rtdb, `trash/homework_entries/${id}`), trashPayload),
      setDoc(doc(db, 'trash_homework_entries', id), trashPayload),
    ]);
  } catch (e) {
    console.warn('[deleteHomeworkEntry] Trash backup failed (non-fatal):', e);
  }
  await Promise.allSettled([
    deleteDoc(doc(db, 'homework_entries', id)),
    remove(ref(rtdb, `homework_entries/${id}`)),
    remove(ref(rtdb, `__backup__/homework_entries/${id}`)),
  ]);
  // Update index: remove this id from config/homework_index
  try {
    const idxSnap = await getDoc(doc(db, 'config', 'homework_index'));
    const oldIds: string[] = idxSnap.exists() ? (idxSnap.data()?.ids ?? []) : [];
    const newIds = oldIds.filter(i => i !== id);
    await Promise.allSettled([
      setDoc(doc(db, 'config', 'homework_index'), { ids: newIds }),
      set(ref(rtdb, 'homework_index'), { ids: newIds }),
    ]);
  } catch {}
  console.log(`[IIC] deleteHomeworkEntry: ${id} deleted from Firebase`);
};

export const deleteLucentEntry = async (id: string): Promise<void> => {
  // Save to trash — both local storage AND Firebase RTDB/Firestore (so recoverable from any device)
  try {
    const snap = await getDoc(doc(db, 'lucent_entries', id));
    const data = snap.exists() ? snap.data() : { id };
    const trashPayload = {
      collectionName: 'lucent_entries',
      rtdbBasePath: 'lucent_entries',
      id,
      data,
      name: (data as any)?.lessonTitle || id,
      deletedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(),
    };
    // Local cache trash (device-specific)
    await storage.setItem(`nst_trash_lucent_entries_${id}_${Date.now()}`, trashPayload).catch(() => {});
    // Firebase trash — survives device change & cache clear, recoverable from Firebase console
    await Promise.allSettled([
      set(ref(rtdb, `trash/lucent_entries/${id}`), trashPayload),
      setDoc(doc(db, 'trash_lucent_entries', id), trashPayload),
    ]);
  } catch (e) {
    console.warn('[deleteLucentEntry] Trash backup failed (non-fatal):', e);
  }
  await Promise.allSettled([
    deleteDoc(doc(db, 'lucent_entries', id)),
    remove(ref(rtdb, `lucent_entries/${id}`)),
    remove(ref(rtdb, `__backup__/lucent_entries/${id}`)),
  ]);
  // Update index: remove this id from config/lucent_index
  try {
    const idxSnap = await getDoc(doc(db, 'config', 'lucent_index'));
    const oldIds: string[] = idxSnap.exists() ? (idxSnap.data()?.ids ?? []) : [];
    const newIds = oldIds.filter(i => i !== id);
    await Promise.allSettled([
      setDoc(doc(db, 'config', 'lucent_index'), { ids: newIds }),
      set(ref(rtdb, 'lucent_index'), { ids: newIds }),
    ]);
  } catch {}
  console.log(`[IIC] deleteLucentEntry: ${id} deleted from Firebase`);
};

export const saveLucentEntryDirect = async (entry: any): Promise<void> => {
  const id = entry.id as string;
  const payload = sanitizeForFirestore(entry);
  await Promise.allSettled([
    setDoc(doc(db, 'lucent_entries', id), payload),
    set(ref(rtdb, `lucent_entries/${id}`), payload),
    set(ref(rtdb, `__backup__/lucent_entries/${id}`), payload),
  ]);
  console.log(`[IIC] saveLucentEntryDirect: ${id} saved`);
};

export const saveHomeworkEntryDirect = async (entry: any): Promise<void> => {
  const id = entry.id as string;
  const payload = sanitizeForFirestore(entry);
  await Promise.allSettled([
    setDoc(doc(db, 'homework_entries', id), payload),
    set(ref(rtdb, `homework_entries/${id}`), payload),
    set(ref(rtdb, `__backup__/homework_entries/${id}`), payload),
  ]);
  console.log(`[IIC] saveHomeworkEntryDirect: ${id} saved`);
};

// ── MCQ Lessons (Supabase + RTDB + IndexedDB cache via localforage) ───────────
const MCQ_LESSONS_IDB_KEY = 'nst_mcq_lessons_cache_idb';
let _mcqLessonsMemCache: Record<string, any> | null = null;
const _mcqLessonSubscribers = new Set<(lessons: any[]) => void>();
let _mcqLessonsRtdbUnsub: (() => void) | null = null;
let _mcqLessonsCacheLoaded = false;

const evictLegacyMcqLocalStorage = () => {
  try {
    if (localStorage.getItem('nst_mcq_lessons_cache') !== null) {
      localStorage.removeItem('nst_mcq_lessons_cache');
    }
  } catch {}
};

const readMcqLessonsCacheMap = async (): Promise<Record<string, any>> => {
  if (_mcqLessonsMemCache) return _mcqLessonsMemCache;
  evictLegacyMcqLocalStorage();
  try {
    const idbVal = await storage.getItem<Record<string, any>>(MCQ_LESSONS_IDB_KEY);
    if (idbVal && typeof idbVal === 'object') {
      _mcqLessonsMemCache = idbVal;
      return idbVal;
    }
  } catch {}
  return {};
};

const writeMcqLessonsCacheMap = async (map: Record<string, any>): Promise<void> => {
  _mcqLessonsMemCache = map;
  evictLegacyMcqLocalStorage();
  try {
    await storage.setItem(MCQ_LESSONS_IDB_KEY, map);
  } catch {}
};

const sortMcqLessonsArray = (lessons: any[]): any[] => {
  return [...lessons].sort((a: any, b: any) =>
    String(b?.createdAt || '').localeCompare(String(a?.createdAt || ''))
  );
};

export const saveMcqLesson = async (lesson: any): Promise<void> => {
  const id = lesson.id as string;
  const payload = sanitizeForFirestore(lesson);
  const savedToSupabase = await sbSaveMcqLesson(id, payload);
  const firebaseOps: Promise<any>[] = [set(ref(rtdb, `mcq_lessons/${id}`), payload)];
  if (!savedToSupabase) {
    firebaseOps.push(setDoc(doc(db, 'mcq_lessons', id), payload));
  }
  await Promise.allSettled(firebaseOps);
  try {
    const existingMap = { ...(await readMcqLessonsCacheMap()) };
    existingMap[id] = payload;
    await writeMcqLessonsCacheMap(existingMap);
  } catch (_) {}
  console.log(`[IIC] saveMcqLesson: ${id} saved (${lesson.mcqCount ?? (lesson.mcqs || []).length} MCQs)`);
};

export const fetchMcqLesson = async (id: string): Promise<any | null> => {
  if (!id) return null;
  try {
    const sbLesson = await sbGetMcqLesson(id);
    if (sbLesson) return sbLesson;
  } catch (_) {}
  try {
    const snap = await get(ref(rtdb, `mcq_lessons/${id}`));
    if (snap.exists()) {
      const val = snap.val();
      void sbSaveMcqLesson(id, val);
      return val;
    }
  } catch (_) {}
  try {
    const docSnap = await getDoc(doc(db, 'mcq_lessons', id));
    if (docSnap.exists()) {
      const val = docSnap.data();
      void sbSaveMcqLesson(id, val);
      return val;
    }
  } catch (_) {}
  try {
    const map = await readMcqLessonsCacheMap();
    if (map && map[id]) return map[id];
  } catch (_) {}
  return null;
};

/**
 * Search Firebase chapter content for a specific topic note.
 * Uses the content_index to find candidate chapters (by board/class/subject),
 * then fetches each candidate and looks for a matching topicNotes entry.
 * Caps at 8 candidates to limit network requests.
 */
export const fetchTopicNoteFromChapters = async (
  board: string,
  classLevel: string,
  subjectName: string,
  topicName: string
): Promise<{ title: string; content: string } | null> => {
  if (!board || !classLevel || !topicName) return null;
  try {
    const statsKey = `${board}_${classLevel}`;
    const snap = await get(ref(rtdb, `content_index/${statsKey}`));
    if (!snap.exists()) return null;
    const indexRaw = snap.val() as Record<string, { notes: boolean; subject?: string }>;
    const topicLower = topicName.trim().toLowerCase();
    const subjectLower = (subjectName || '').trim().toLowerCase();

    const findNote = async (keys: string[]) => {
      for (const safeKey of keys) {
        try {
          const data = await getChapterData(safeKey);
          if (!data || !Array.isArray(data.topicNotes)) continue;
          const note = data.topicNotes.find((n: any) =>
            n?.title && n.title.trim().toLowerCase() === topicLower
          ) || data.topicNotes.find((n: any) =>
            n?.title && (
              n.title.trim().toLowerCase().includes(topicLower) ||
              topicLower.includes(n.title.trim().toLowerCase())
            )
          );
          if (note?.content) return { title: note.title as string, content: note.content as string };
        } catch (_) { continue; }
      }
      return null;
    };

    const allKeys = Object.keys(indexRaw);

    // Pass 1: subject-filtered candidates (up to 8)
    if (subjectLower) {
      const subjectFiltered = allKeys.filter(safeKey => {
        const entry = indexRaw[safeKey];
        if (!entry?.notes) return false;
        const entrySubject = (entry.subject || '').replace(/-/g, ' ').toLowerCase();
        return entrySubject.includes(subjectLower) || subjectLower.includes(entrySubject);
      }).slice(0, 8);
      const found = await findNote(subjectFiltered);
      if (found) return found;
    }

    // Pass 2: all chapters with notes (up to 8), excluding already-checked ones
    const allWithNotes = allKeys.filter(k => indexRaw[k]?.notes).slice(0, 8);
    return await findNote(allWithNotes);
  } catch (_) {}
  return null;
};

export const deleteMcqLesson = async (id: string): Promise<void> => {
  await Promise.allSettled([
    sbDeleteMcqLesson(id),
    deleteDoc(doc(db, 'mcq_lessons', id)),
    remove(ref(rtdb, `mcq_lessons/${id}`)),
  ]);
  try {
    const existingMap = { ...(await readMcqLessonsCacheMap()) };
    if (existingMap[id]) {
      delete existingMap[id];
      await writeMcqLessonsCacheMap(existingMap);
    }
  } catch (_) {}
  console.log(`[IIC] deleteMcqLesson: ${id} deleted`);
};

export const subscribeMcqLessons = (cb: (lessons: any[]) => void): (() => void) => {
  let active = true;
  let initialDelivered = false;
  _mcqLessonSubscribers.add(cb);

  const emitAll = (lessons: any[]) => {
    _mcqLessonSubscribers.forEach((listener) => {
      try { listener(lessons); } catch {}
    });
  };

  // 1. Immediate delivery from memory or IndexedDB cache (async, non-blocking)
  if (_mcqLessonsMemCache && Object.keys(_mcqLessonsMemCache).length > 0) {
    const cached = sortMcqLessonsArray(Object.values(_mcqLessonsMemCache));
    cb(cached);
    initialDelivered = true;
  } else if (!_mcqLessonsCacheLoaded) {
    _mcqLessonsCacheLoaded = true;
    void readMcqLessonsCacheMap().then((map) => {
      if (!active) return;
      const cached = sortMcqLessonsArray(Object.values(map || {}));
      if (cached.length > 0) {
        initialDelivered = true;
        cb(cached);
      }
    });
  }

  // 2. Single multiplexed RTDB listener across all active subscribers
  if (!_mcqLessonsRtdbUnsub) {
    const r = ref(rtdb, 'mcq_lessons');
    _mcqLessonsRtdbUnsub = onValue(r, (snap) => {
      if (snap.exists()) {
        const val = snap.val();
        const lessons = sortMcqLessonsArray(Object.values(val || {}));
        void writeMcqLessonsCacheMap(val || {});
        emitAll(lessons);
      } else {
        getDocs(collection(db, 'mcq_lessons')).then((snapFs) => {
          if (!snapFs.empty) {
            const fsLessons = sortMcqLessonsArray(snapFs.docs.map(d => d.data()));
            const map: Record<string, any> = {};
            fsLessons.forEach((l: any) => { if (l && l.id) map[l.id] = l; });
            void writeMcqLessonsCacheMap(map);
            emitAll(fsLessons);
          } else if (!initialDelivered) {
            emitAll([]);
          }
        }).catch(() => {
          if (!initialDelivered) emitAll([]);
        });
      }
    }, (err) => {
      console.warn('[subscribeMcqLessons] RTDB listener error, checking Firestore fallback:', err);
      getDocs(collection(db, 'mcq_lessons')).then((snapFs) => {
        if (!snapFs.empty) {
          const fsLessons = sortMcqLessonsArray(snapFs.docs.map(d => d.data()));
          emitAll(fsLessons);
        }
      }).catch(() => {});
    });
  }

  return () => {
    active = false;
    _mcqLessonSubscribers.delete(cb);
    if (_mcqLessonSubscribers.size === 0 && _mcqLessonsRtdbUnsub) {
      _mcqLessonsRtdbUnsub();
      _mcqLessonsRtdbUnsub = null;
      // Release heavy lessons array from RAM when no UI view subscribes
      _mcqLessonsMemCache = null;
      _mcqLessonsCacheLoaded = false;
    }
  };
};

export const resetAllContent = async () => {
  let cloudError = null;
  try {
    console.log("STARTING SAFE CACHE RESET...");

    // 1. Clear only LOCAL CACHE — preserve user session and important keys
    try {
        const PRESERVE_KEYS = [
          'nst_current_user', 'nst_users', 'nst_firebase_project_id',
          'nst_system_settings', 'nst_user_history',
        ];
        const keysToRemove = Object.keys(localStorage).filter(k => !PRESERVE_KEYS.includes(k));
        keysToRemove.forEach(k => { try { localStorage.removeItem(k); } catch {} });
        // Only clear content cache in IndexedDB — NOT full wipe
        await storage.clearContentCache();
        console.log("✅ Local Cache Cleared (user session preserved)");
    } catch (localErr) {
        console.error("Local Clear Error (Non-Fatal):", localErr);
    }

    // 2. RTDB — only clear analytics/logs, NEVER content_data
    try {
        const rtdbPaths = ['public_activity', 'ai_interactions', 'universal_analysis_logs'];
        await Promise.all(rtdbPaths.map(path => remove(ref(rtdb, path))));
        console.log("✅ RTDB Analytics Cleared (content_data preserved)");
    } catch (e: any) {
        console.error("RTDB Reset Error:", e);
        cloudError = e;
    }

    // 3. Firestore — only clear analytics/logs, NEVER content_data or users
    try {
        const collections = ['public_activity', 'ai_interactions', 'universal_analysis_logs'];
        for (const colName of collections) {
          const q = query(collection(db, colName));
          const snapshot = await getDocs(q);
          const deletePromises = snapshot.docs.map(doc => deleteDoc(doc.ref));
          await Promise.all(deletePromises);
        }
        console.log("✅ Firestore Analytics Cleared (content_data & users preserved)");
    } catch (e: any) {
        console.error("Firestore Reset Error:", e);
        if (!cloudError) cloudError = e;
    }

    // Report Outcome
    if (cloudError) {
        throw new Error(`LOCAL CACHE CLEARED, but Cloud Reset had an error. Check Console.`);
    }

    console.log("SAFE CACHE RESET COMPLETE");
  } catch (e) {
    console.error("RESET ERROR", e);
    throw e;
  }
};

// ── Rebuild content_index from ALL existing content_data in Firebase ──────────
// Run this once to backfill the index for any content uploaded before the
// real-time index feature existed. After this, every saveChapterData call keeps
// the index fresh automatically. Progress callback: (done, total, key) => void.
export const rebuildContentIndex = async (
  onProgress?: (done: number, total: number, key: string) => void
): Promise<{ indexed: number; failed: number }> => {
  let indexed = 0, failed = 0;
  try {
    const snap = await get(ref(rtdb, 'content_data'));
    if (!snap.exists()) return { indexed: 0, failed: 0 };
    const all = snap.val() as Record<string, any>;
    const keys = Object.keys(all).filter(k => k.startsWith('nst_content_'));
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      try {
        const data = all[key] || {};
        const withoutPrefix = key.slice('nst_content_'.length);
        const parts = withoutPrefix.split('_');
        if (parts.length < 3) continue;
        const board      = parts[0];
        const classLevel = parts[1];
        const statsKey   = `${board}_${classLevel}`;
        const safeKey    = key.replace(/[.#$[\]/]/g, '-');
        const subjectName = parts.slice(2, parts.length - 1).join(' ');
        const hasNotes = !!(data.freeNotes || data.topicNotes?.length || data.premiumNotes || data.content || data.teachingStrategyNotes);
        const hasPdf   = !!(data.pdfUrl || data.pdfList?.length);
        const hasVideo = !!(data.videoPlaylist?.length || data.topicVideos?.length);
        const hasAudio = !!(data.audioPlaylist?.length);
        const hasMcq   = !!(data.manualMcqData?.length || data.weeklyTestMcqData?.length || data.mcqList?.length);
        await set(ref(rtdb, `content_index/${statsKey}/${safeKey}`), {
          notes: hasNotes, pdf: hasPdf, video: hasVideo, audio: hasAudio, mcq: hasMcq,
          subject: subjectName,
        });
        indexed++;
        onProgress?.(i + 1, keys.length, key);
      } catch {
        failed++;
      }
    }
  } catch (e) {
    console.error('[IIC] rebuildContentIndex failed:', e);
    throw e;
  }
  return { indexed, failed };
};

// --- SCORE LOG HYBRID SYNC (Supabase primary + RTDB fallback) ---
export const saveScoreLogToFirebase = async (userId: string, log: any[]): Promise<void> => {
  if (!userId || !log) return;
  const savedToSupabase = await sbSaveScoreLog(userId, log);
  if (!savedToSupabase) {
    try {
      await set(ref(rtdb, `users/${userId}/scoreLog`), log);
    } catch {}
  }
};

// Reads score log from Supabase first, falling back to RTDB and backfilling Supabase
export const getScoreLogFromFirebase = async (userId: string): Promise<any[]> => {
  if (!userId) return [];
  try {
    const sbLog = await sbGetScoreLog(userId);
    if (sbLog) return sbLog;
  } catch {}
  try {
    const snap = await get(ref(rtdb, `users/${userId}/scoreLog`));
    if (snap.exists()) {
      const val = snap.val();
      const arr = Array.isArray(val) ? val : [];
      if (arr.length > 0) void sbSaveScoreLog(userId, arr);
      return arr;
    }
    return [];
  } catch { return []; }
};

// --- DUAL WRITE / SMART READ LOGIC ---

// These fields determine access to paid features and represent account value.
// They are duplicated in the per-user data document so that a profile write
// cannot accidentally leave credits/subscriptions behind in a device cache.
const ACCOUNT_STATE_FIELDS = [
  'credits',
  'bonusCredits',
  'giftedCredits',
  'giftedCreditsExpiry',
  'diamonds',
  'diamondSubscription',
  'isPremium',
  'subscriptionTier',
  'subscriptionLevel',
  'subscriptionEndDate',
  'subscriptionPrice',
  'subscriptionSource',
  'grantedByAdmin',
  'customSubscriptionName',
  'customSubscriptionDuration',
  'activeSubscriptions',
  'subscriptionHistory',
  'pendingRewards',
  'redeemedCodes',
  'inbox',
  'isRewardsUnlocked',
  'lastRewardClaimDate',
  'lastLoginRewardDate',
  'dailyMcqDate',
  'dailyMcqCount',
  'dailyMcqCorrect',
  'dailyMcqRewardClaimed',
  'totalScore',
  'scoreBoostPercent',
  'scoreBoostExpiry',
  'scoreLimitBoostPercent',
  'scoreLimitBoostExpiry',
  'creditSubscription',
  'creditSubscriptionHistory',
] as const;

const getAccountState = (user: any): Record<string, any> => {
  const accountState: Record<string, any> = {};
  for (const field of ACCOUNT_STATE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(user, field)) {
      accountState[field] = user[field];
    }
  }
  return accountState;
};

// 1. User Data Sync - Throttled & Coalesced Write Queue
interface UserSaveBatch {
  user: any;
  resolvers: Array<(value: boolean) => void>;
  timer: ReturnType<typeof setTimeout> | null;
}

const _pendingUserSaves = new Map<string, UserSaveBatch>();
const _inFlightUserSaves = new Set<string>();
const _lastSavedPayloadSignatures = new Map<string, string>();

const PRIVILEGED_USER_ROLES = ['ADMIN', 'SUB_ADMIN'] as const;

const resolvePrivilegedRole = (
  email?: string | null,
  ...roles: Array<string | undefined | null>
): string => {
  if ((email || '').trim().toLowerCase() === ADMIN_EMAIL.toLowerCase()) {
    return 'ADMIN';
  }
  for (const r of roles) {
    if (r === 'ADMIN') return 'ADMIN';
  }
  for (const r of roles) {
    if (r === 'SUB_ADMIN') return 'SUB_ADMIN';
  }
  for (const r of roles) {
    if (r && typeof r === 'string' && r.trim()) return r.trim();
  }
  return 'STUDENT';
};

const _executeSaveUserToLive = async (user: any): Promise<boolean> => {
  if (!user || !user.id) return false;

  try {
    // Ensure Firebase Auth state is ready before initiating writes
    if (auth && typeof auth.authStateReady === 'function' && !auth.currentUser) {
      await auth.authStateReady().catch(() => {});
    }

    // Sanitize data before saving
    const sanitizedUser = sanitizeForFirestore(user);
    const accountState = getAccountState(sanitizedUser);

    // Immediate local persistence guarantee
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem('nst_user_profile', JSON.stringify(sanitizedUser));
        if (sanitizedUser.id) {
          window.localStorage.setItem(`nst_user_profile_${sanitizedUser.id}`, JSON.stringify(sanitizedUser));
        }
      }
    } catch (_) {}

    // Guest accounts are stored only locally in browser; do not register them in live database
    if (user.isGuest || user.isAnonymous || String(user.id).startsWith('guest_')) {
      return true;
    }

    // EXTRACT BULKY DATA FOR SEGREGATION
    const {
      mcqHistory, usageHistory, progress, testResults, inbox,
      topicStrength, subscriptionHistory, activeSubscriptions,
      pendingRewards, redeemedCodes, unlockedContent, timedUnlocks, dailyRoutine,
      loadingScreenSlotUnlocks, loadingScreenUnlocks, loadingScreenSlotAssignments,
      ...coreProfile
    } = sanitizedUser;

    // ── ROLE PROTECTION ────────────────────────────────────────────────────────
    // Never downgrade a privileged role (ADMIN / SUB_ADMIN) to a lower one via
    // a regular save. Always check canonical ADMIN_EMAIL plus BOTH RTDB and Firestore.
    if ((coreProfile.email || '').trim().toLowerCase() === ADMIN_EMAIL.toLowerCase()) {
      coreProfile.role = 'ADMIN';
    } else if (!coreProfile.role || !PRIVILEGED_USER_ROLES.includes(coreProfile.role as any)) {
      try {
        const [rtdbRes, fsRes] = await Promise.allSettled([
          get(ref(rtdb, `users/${user.id}/role`)),
          getDoc(doc(db, "users", user.id)),
        ]);
        const rtdbRole = rtdbRes.status === 'fulfilled' && rtdbRes.value.exists() ? rtdbRes.value.val() : undefined;
        const fsRole = fsRes.status === 'fulfilled' && fsRes.value.exists() ? fsRes.value.data()?.role : undefined;
        const protectedRole = resolvePrivilegedRole(coreProfile.email, rtdbRole, fsRole, coreProfile.role);
        if (PRIVILEGED_USER_ROLES.includes(protectedRole as any)) {
          console.warn(`[saveUserToLive] Role protection: preserving '${protectedRole}' for user ${user.id} — incoming role '${coreProfile.role}' ignored.`);
          coreProfile.role = protectedRole;
        }
      } catch (roleCheckErr) {
        console.warn('[saveUserToLive] Role protection check failed (non-fatal):', roleCheckErr);
      }
    }
    // ──────────────────────────────────────────────────────────────────────────

    const bulkyData: any = {};
    if (user.hasOwnProperty('mcqHistory')) bulkyData.mcqHistory = mcqHistory;
    if (user.hasOwnProperty('usageHistory')) bulkyData.usageHistory = usageHistory;
    if (user.hasOwnProperty('progress')) bulkyData.progress = progress;
    if (user.hasOwnProperty('testResults')) bulkyData.testResults = testResults;
    if (user.hasOwnProperty('inbox')) bulkyData.inbox = inbox;
    if (user.hasOwnProperty('topicStrength')) bulkyData.topicStrength = topicStrength;
    if (user.hasOwnProperty('subscriptionHistory')) bulkyData.subscriptionHistory = subscriptionHistory;
    if (user.hasOwnProperty('activeSubscriptions')) bulkyData.activeSubscriptions = activeSubscriptions;
    if (user.hasOwnProperty('pendingRewards')) bulkyData.pendingRewards = pendingRewards;
    if (user.hasOwnProperty('redeemedCodes')) bulkyData.redeemedCodes = redeemedCodes;
    if (user.hasOwnProperty('unlockedContent')) bulkyData.unlockedContent = unlockedContent;
    if (user.hasOwnProperty('timedUnlocks')) bulkyData.timedUnlocks = timedUnlocks;
    if (user.hasOwnProperty('dailyRoutine')) bulkyData.dailyRoutine = dailyRoutine;
    if (user.hasOwnProperty('loadingScreenSlotUnlocks')) bulkyData.loadingScreenSlotUnlocks = loadingScreenSlotUnlocks;
    if (user.hasOwnProperty('loadingScreenUnlocks')) bulkyData.loadingScreenUnlocks = loadingScreenUnlocks;
    if (user.hasOwnProperty('loadingScreenSlotAssignments')) bulkyData.loadingScreenSlotAssignments = loadingScreenSlotAssignments;

    // Account state is written to the backend data document on every account mutation.
    Object.assign(bulkyData, accountState);
    delete bulkyData.role;

    // Signature check: if no fields have changed since last successful backend write, skip network writes
    const payloadSignature = `${JSON.stringify(coreProfile)}:::${JSON.stringify(accountState)}:::${user.totalScore || 0}:::${(mcqHistory || []).length}:::${(user.inbox || []).length}`;
    if (_lastSavedPayloadSignatures.get(user.id) === payloadSignature) {
      return true;
    }

    const writes: Array<{ name: string; promise: Promise<unknown> }> = [];

    // 1. Save the profile and account state to both backend stores.
    // RTDB is also kept complete enough for fresh-device fallback login.
    writes.push({
      name: 'RTDB profile',
      promise: update(ref(rtdb, `users/${user.id}`), { ...coreProfile, ...accountState }).catch(e => {
        const msg = String(e?.message || e || '');
        if (!msg.includes('permission-denied') && !msg.includes('Permission denied')) {
          console.warn('[saveUserToLive] RTDB update warning:', e);
        }
      }),
    });
    writes.push({
      name: 'Firestore profile',
      promise: setDoc(doc(db, "users", user.id), coreProfile, { merge: true }),
    });

    // Mirror topicStrength and latest MCQ performance to RTDB
    if (rtdb && user.id) {
      const rtdbSync: any = {};
      if (topicStrength && typeof topicStrength === 'object') {
        rtdbSync[`users/${user.id}/topicStrength`] = sanitizeForFirestore(topicStrength);
      }
      if (Array.isArray(mcqHistory) && mcqHistory.length > 0) {
        const latestMcq = mcqHistory[0];
        if (latestMcq) {
          rtdbSync[`users/${user.id}/lastMcqPerformance`] = sanitizeForFirestore({
            testId: latestMcq.id || latestMcq.testId || `mcq_${Date.now()}`,
            score: latestMcq.score ?? latestMcq.correctCount ?? 0,
            total: latestMcq.totalQuestions ?? latestMcq.total ?? 0,
            topic: latestMcq.topic || latestMcq.chapterTitle || 'MCQ Practice',
            date: latestMcq.date || new Date().toISOString(),
            timestamp: Date.now(),
          });
        }
      }
      if (Object.keys(rtdbSync).length > 0) {
        writes.push({
          name: 'RTDB performance & topic strength mirror',
          promise: update(ref(rtdb), rtdbSync).catch(() => {}),
        });
      }
    }

    if (Object.keys(bulkyData).length > 0) {
      writes.push({
        name: 'Firestore user data',
        promise: setDoc(doc(db, "user_data", user.id), sanitizeForFirestore(bulkyData), { merge: true }),
      });
    }

    const results = await Promise.allSettled(writes.map(write => write.promise));

    const rtdbProfileSaved = results[0]?.status === 'fulfilled';
    const firestoreProfileSaved = results[1]?.status === 'fulfilled';
    const accountDataIndex = writes.findIndex(write => write.name === 'Firestore user data');
    const accountDataSaved =
      accountDataIndex === -1 ||
      rtdbProfileSaved ||
      results[accountDataIndex]?.status === 'fulfilled';

    if (firestoreProfileSaved || rtdbProfileSaved) {
      _lastSavedPayloadSignatures.set(user.id, payloadSignature);
    }

    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        const writeName = writes[index].name;
        const reason = result.reason;
        const msg = String(reason?.message || reason || '');
        const isPermissionDenied = msg.includes('PERMISSION_DENIED') ||
                                   msg.includes('Permission denied') ||
                                   String(reason?.code || '').includes('permission-denied');

        if (msg.includes('resource-exhausted') || msg.includes('Write stream exhausted')) {
          console.warn(`[saveUserToLive] Firestore write stream backpressure for ${writeName}. Queued changes will sync once stream drains.`);
        } else if (writeName === 'RTDB profile' && firestoreProfileSaved && isPermissionDenied) {
          console.warn(`[saveUserToLive] RTDB profile mirror write permission denied (Firestore profile saved successfully).`);
        } else {
          console.warn(`[saveUserToLive] ${writeName} non-fatal notice:`, reason);
        }
      }
    });

    // Never report success when the account only exists in local state.
    if (!rtdbProfileSaved && !firestoreProfileSaved) {
      throw new Error('Account profile could not be saved to the backend.');
    }
    if (Object.keys(accountState).length > 0 && !accountDataSaved) {
      throw new Error('Account credits and rewards could not be saved to the backend.');
    }
    return true;
  } catch (error) {
    console.warn("[saveUserToLive] Error saving user (data cached locally):", error);
    return false;
  }
};

export const saveUserToLive = async (user: any, options?: { immediate?: boolean }): Promise<boolean> => {
  if (!user || !user.id) return false;

  // Immediate local persistence guarantee — synchronous
  try {
    const sanitizedUser = sanitizeForFirestore(user);
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem('nst_user_profile', JSON.stringify(sanitizedUser));
      if (sanitizedUser.id) {
        window.localStorage.setItem(`nst_user_profile_${sanitizedUser.id}`, JSON.stringify(sanitizedUser));
      }
    }
  } catch (_) {}

  // If immediate flush is requested (e.g. auth login, code redemption)
  if (options?.immediate) {
    const pending = _pendingUserSaves.get(user.id);
    if (pending?.timer) {
      clearTimeout(pending.timer);
    }
    _pendingUserSaves.delete(user.id);
    return _executeSaveUserToLive(user);
  }

  // Coalesce rapid updates with 1000ms debounce
  return new Promise<boolean>((resolve) => {
    let pending = _pendingUserSaves.get(user.id);
    if (!pending) {
      pending = {
        user,
        resolvers: [resolve],
        timer: null,
      };
      _pendingUserSaves.set(user.id, pending);
    } else {
      pending.user = user;
      pending.resolvers.push(resolve);
      if (pending.timer) {
        clearTimeout(pending.timer);
      }
    }

    pending.timer = setTimeout(async () => {
      const currentPending = _pendingUserSaves.get(user.id);
      _pendingUserSaves.delete(user.id);
      if (!currentPending) return;

      // Prevent concurrent executions for the same user
      if (_inFlightUserSaves.has(user.id)) {
        // Re-queue with short backoff
        setTimeout(() => saveUserToLive(currentPending.user), 500);
        currentPending.resolvers.forEach(r => r(true));
        return;
      }

      _inFlightUserSaves.add(user.id);
      let success = false;
      try {
        success = await _executeSaveUserToLive(currentPending.user);
      } finally {
        _inFlightUserSaves.delete(user.id);
      }
      currentPending.resolvers.forEach(r => r(success));
    }, 1000);
  });
};

export const subscribeToUsers = (callback: (users: any[]) => void) => {
  // Prefer Firestore for Admin List (More Reliable)
  const q = collection(db, "users");
  return onSnapshot(
    q,
    (snapshot) => {
      const users = snapshot.docs.map(doc => doc.data());
      if (users.length > 0) {
          callback(users);
      } else {
          // Fallback to RTDB if Firestore is empty (migration scenario)
          const usersRef = ref(rtdb, 'users');
          onValue(usersRef, (snap) => {
             const data = snap.val();
             const userList = data ? Object.values(data) : [];
             callback(userList);
          }, { onlyOnce: true });
      }
    },
    (err) => {
      console.warn('[firebase] subscribeToUsers error:', err?.code || err);
      // Fallback to RTDB on permission-denied or offline
      const usersRef = ref(rtdb, 'users');
      onValue(usersRef, (snap) => {
         const data = snap.val();
         const userList = data ? Object.values(data) : [];
         callback(userList);
      }, { onlyOnce: true });
    }
  );
};

// ── Paginated user loading (saves reads for 1000+ user apps) ──────────────
// Loads users in pages of PAGE_SIZE instead of fetching all at once.
// Each call costs PAGE_SIZE reads instead of total-users reads.
const USERS_PAGE_SIZE = 100;

export const getUsersPage = async (
  afterDoc?: QueryDocumentSnapshot
): Promise<{ users: any[]; lastDoc: QueryDocumentSnapshot | null; hasMore: boolean }> => {
  try {
    const constraints: any[] = [orderBy('createdAt', 'desc'), limit(USERS_PAGE_SIZE)];
    if (afterDoc) constraints.push(startAfter(afterDoc));
    const q = query(collection(db, 'users'), ...constraints);
    const snap = await getDocs(q);
    const users = snap.docs.map(d => d.data());
    return {
      users,
      lastDoc: snap.docs[snap.docs.length - 1] ?? null,
      hasMore: snap.docs.length === USERS_PAGE_SIZE,
    };
  } catch {
    // Fallback to RTDB
    const usersRef = ref(rtdb, 'users');
    const snap = await get(usersRef);
    const data = snap.val();
    const all: any[] = data ? Object.values(data) : [];
    return { users: all, lastDoc: null, hasMore: false };
  }
};

// Watch only the 10 most-recently-created users for new-signup notifications.
// Costs max 10 reads per change instead of total-users reads.
export const subscribeToRecentUsers = (callback: (users: any[]) => void) => {
  const q = query(collection(db, 'users'), orderBy('createdAt', 'desc'), limit(10));
  return onSnapshot(
    q,
    (snap) => {
      callback(snap.docs.map(d => d.data()));
    },
    (err) => {
      console.warn('[firebase] subscribeToRecentUsers error:', err?.code || err);
      callback([]);
    }
  );
};

export const subscribeToUser = (userId: string, callback: (user: any) => void) => {
    // Listen to both stores. Firestore is the canonical profile store, while RTDB
    // is the account-state mirror and fresh-device fallback. Keeping both active
    // avoids a cached Firestore snapshot hiding a newer balance from RTDB.
    let latestRtdbCore: any = null;
    let unsubUserData: (() => void) | null = null;
    let latestCore: any = null;
    let latestUserData: any = null;

    const emitCombined = () => {
        if (!latestCore && !latestRtdbCore) return;

        // Account fields are deliberately resolved from user_data first, then
        // RTDB, then the profile document. This prevents a stale local Firestore
        // profile cache from replacing the balance just received from another
        // device. Profile/settings fields continue to prefer Firestore.
        const { role: _ignoredUserDataRole, ...safeUserData } = (latestUserData || {});
        const combined: any = { ...(latestRtdbCore || {}), ...(latestCore || {}), ...safeUserData };
        combined.role = resolvePrivilegedRole(
            combined.email || latestCore?.email || latestRtdbCore?.email,
            latestCore?.role,
            latestRtdbCore?.role,
            combined.role,
        );
        for (const field of ACCOUNT_STATE_FIELDS) {
            if (latestUserData && Object.prototype.hasOwnProperty.call(latestUserData, field)) {
                combined[field] = latestUserData[field];
            } else if (latestRtdbCore && Object.prototype.hasOwnProperty.call(latestRtdbCore, field)) {
                combined[field] = latestRtdbCore[field];
            } else if (latestCore && Object.prototype.hasOwnProperty.call(latestCore, field)) {
                combined[field] = latestCore[field];
            }
        }
        callback(combined);
    };

    const unsubRtdb = onValue(ref(rtdb, `users/${userId}`), (snap) => {
        if (snap.exists()) {
            latestRtdbCore = snap.val();
            emitCombined();
        }
    }, (error: any) => {
        console.warn('[IIC] subscribeToUser RTDB error:', error?.code || error);
    });

    const unsubFirestore = onSnapshot(
        doc(db, "users", userId),
        (docSnap) => {
            if (docSnap.exists()) {
                latestCore = docSnap.data();
                emitCombined();
            } else {
                // Only treat as deleted when we have an active Firebase Auth session.
                // Without a session, Firestore returns a non-existent snapshot due to
                // permission-denied — NOT because the document was truly deleted.
                if (auth.currentUser) {
                    callback(null); // genuinely deleted by admin → force logout
                }
                // No auth session → permission-denied masquerading as missing doc → ignore
            }
        },
        (error) => {
            // RTDB stays active regardless of Firestore permission/cache state.
            // Any Firestore error must not log the user out or hide account data.
            if (error.code !== 'permission-denied') {
                console.warn('[IIC] subscribeToUser Firestore error:', error.code);
            }
        }
    );

    // Account state and bulky data live separately from the profile document.
    // Listening here prevents a stale local cache from winning over a credit,
    // subscription, reward, or redemption update made in another device/tab.
    unsubUserData = onSnapshot(
        doc(db, "user_data", userId),
        (dataSnap) => {
            latestUserData = dataSnap.exists() ? dataSnap.data() : null;
            emitCombined();
        },
        (error) => {
            if (error.code !== 'permission-denied') {
                console.warn('[IIC] subscribeToUser user_data error:', error.code);
            }
        },
    );

    return () => {
        unsubFirestore();
        unsubRtdb();
        if (unsubUserData) unsubUserData();
    };
};

export const getUserData = async (userId: string) => {
    if (!userId || userId === 'guest' || String(userId).startsWith('guest_')) {
        return null;
    }
    try {
        if (auth && !auth.currentUser && typeof auth.authStateReady === 'function') {
            await Promise.race([
                auth.authStateReady().catch(() => {}),
                new Promise(res => setTimeout(res, 1500)),
            ]);
        }

        let coreData: any = null;

        // Firestore is the canonical read for account data. RTDB remains the
        // fallback required by the app's recovery login on a fresh device.
        try {
            const docSnap = await getDoc(doc(db, "users", userId));
            if (docSnap.exists()) coreData = docSnap.data();
        } catch {
            // Firestore can be unavailable before Firebase Auth is restored.
        }
        if (!coreData && rtdb) {
            try {
                const snap = await get(ref(rtdb, `users/${userId}`));
                if (snap.exists()) coreData = snap.val();
            } catch (rtdbErr) {
                if (!isPermissionDeniedError(rtdbErr)) {
                    console.warn('[IIC] getUserData RTDB fallback notice:', rtdbErr);
                }
            }
        }

        if (coreData) {
             // Fetch segregated bulky data
             const bulkySnap = await getDoc(doc(db, "user_data", userId)).catch(() => null);
             if (bulkySnap && bulkySnap.exists()) {
                  const { role: _ignoredBulkyRole, ...safeBulky } = (bulkySnap.data() || {});
                  const merged = { ...coreData, ...safeBulky };
                  merged.role = resolvePrivilegedRole(merged.email, coreData.role, merged.role);
                  return merged;
             }
             return { ...coreData, role: resolvePrivilegedRole(coreData.email, coreData.role) };
        }

        return null;
    } catch (e) {
        if (!isPermissionDeniedError(e)) {
            console.warn('[IIC] getUserData notice:', e);
        }
        return null;
    }
};

// Login-time read that bypasses a device's persistent Firestore cache. The
// normal getUserData helper intentionally supports offline cache; authentication
// must not use that cache to initialize a new device with an old credit balance.
export const getFreshUserData = async (userId: string) => {
    if (!userId) return null;
    try {
        let coreData: any = null;
        let rtdbData: any = null;
        try {
            const docSnap = await getDocFromServer(doc(db, "users", userId));
            if (docSnap.exists()) coreData = docSnap.data();
        } catch {
            // RTDB / local cache is used when Firestore is offline or unauthenticated.
            try {
                const cacheSnap = await getDoc(doc(db, "users", userId));
                if (cacheSnap.exists()) coreData = cacheSnap.data();
            } catch {}
            if (!coreData) {
                try {
                    const snap = await get(ref(rtdb, `users/${userId}`));
                    if (snap.exists()) coreData = snap.val();
                } catch {}
            }
        }

        if (!coreData) return null;

        // Always read the RTDB mirror as a second account-state source. This
        // covers the case where the profile is available from Firestore but
        // user_data is temporarily blocked or unavailable.
        try {
            const snap = await get(ref(rtdb, `users/${userId}`));
            if (snap.exists()) rtdbData = snap.val();
        } catch {}

        let accountData: any = null;
        try {
            const bulkySnap = await getDocFromServer(doc(db, "user_data", userId));
            if (bulkySnap.exists()) accountData = bulkySnap.data();
        } catch {
            try {
                const cacheSnap = await getDoc(doc(db, "user_data", userId));
                if (cacheSnap.exists()) accountData = cacheSnap.data();
            } catch {}
        }

        const { role: _ignoredAccountRole, ...safeAccountData } = (accountData || {});
        const merged: any = { ...(rtdbData || {}), ...coreData, ...safeAccountData };
        merged.role = resolvePrivilegedRole(
            merged.email || coreData?.email || rtdbData?.email,
            coreData?.role,
            rtdbData?.role,
            merged.role,
        );
        for (const field of ACCOUNT_STATE_FIELDS) {
            if (accountData && Object.prototype.hasOwnProperty.call(accountData, field)) {
                merged[field] = accountData[field];
            } else if (rtdbData && Object.prototype.hasOwnProperty.call(rtdbData, field)) {
                merged[field] = rtdbData[field];
            } else if (coreData && Object.prototype.hasOwnProperty.call(coreData, field)) {
                merged[field] = coreData[field];
            }
        }
        return merged;
    } catch (error) {
        console.warn('[IIC] Fresh user read failed:', error);
        return getUserData(userId);
    }
};

export const getUserByEmail = async (email: string) => {
    const clean = (email || '').trim();
    const lower = clean.toLowerCase();
    if (!lower) return null;
    try {
        for (const cand of Array.from(new Set([lower, clean]))) {
            const q = query(collection(db, "users"), where("email", "==", cand));
            const querySnapshot = await getDocs(q).catch(() => null);
            if (querySnapshot && !querySnapshot.empty) {
                const coreData = querySnapshot.docs[0].data();
                if (coreData && coreData.id) {
                    const bulkySnap = await getDoc(doc(db, "user_data", coreData.id)).catch(() => null);
                    if (bulkySnap && bulkySnap.exists()) {
                        const { role: _ignoredBulkyRole, ...safeBulky } = (bulkySnap.data() || {});
                        const merged = { ...coreData, ...safeBulky };
                        merged.role = resolvePrivilegedRole(merged.email, coreData.role, merged.role);
                        return merged;
                    }
                }
                return { ...coreData, role: resolvePrivilegedRole(coreData.email, coreData.role) };
            }
        }
        const rtdbMatch =
            (await getUserFromRTDB('email', lower).catch(() => null)) ||
            (clean !== lower ? await getUserFromRTDB('email', clean).catch(() => null) : null);
        if (rtdbMatch && (rtdbMatch.id || rtdbMatch.uid || rtdbMatch.email)) {
            return { ...rtdbMatch, role: resolvePrivilegedRole(rtdbMatch.email, rtdbMatch.role) };
        }
        return null;
    } catch (e) {
        if (!isPermissionDeniedError(e)) console.warn('[IIC] getUserByEmail notice:', e);
        return null;
    }
};

export const getUserByNameAndClass = async (name: string, classLevel: string) => {
    try {
        const nameNorm = name.trim().toLowerCase();
        const q = query(collection(db, "users"), where("classLevel", "==", classLevel));
        const snap = await getDocs(q);
        if (snap.empty) return null;

        // Find by case-insensitive name match
        const matched = snap.docs.find(d => {
            const n = (d.data().name || '').toLowerCase().trim();
            return n === nameNorm;
        });
        if (!matched) return null;

        const coreData = matched.data();
        if (coreData?.id) {
            const bulkySnap = await getDoc(doc(db, "user_data", coreData.id)).catch(() => null);
            if (bulkySnap && bulkySnap.exists()) {
                const { role: _ignoredBulkyRole, ...safeBulky } = (bulkySnap.data() || {});
                const merged = { ...coreData, ...safeBulky };
                merged.role = resolvePrivilegedRole(merged.email, coreData.role, merged.role);
                return merged;
            }
        }
        return { ...coreData, role: resolvePrivilegedRole(coreData.email, coreData.role) };
    } catch (e) {
        if (!isPermissionDeniedError(e)) console.warn('[IIC] getUserByNameAndClass notice:', e);
        return null;
    }
};

export const getUserByLinkedGoogleUid = async (googleUid: string) => {
    try {
        const q = query(collection(db, "users"), where("linkedGoogleUid", "==", googleUid));
        const querySnapshot = await getDocs(q);
        if (!querySnapshot.empty) {
            const coreData = querySnapshot.docs[0].data();
            if (coreData && coreData.id) {
                const bulkySnap = await getDoc(doc(db, "user_data", coreData.id)).catch(() => null);
                if (bulkySnap && bulkySnap.exists()) {
                    const { role: _ignoredBulkyRole, ...safeBulky } = (bulkySnap.data() || {});
                    const merged = { ...coreData, ...safeBulky };
                    merged.role = resolvePrivilegedRole(merged.email, coreData.role, merged.role);
                    return merged;
                }
            }
            return { ...coreData, role: resolvePrivilegedRole(coreData.email, coreData.role) };
        }
        return null;
    } catch (e) {
        if (!isPermissionDeniedError(e)) console.warn('[IIC] getUserByLinkedGoogleUid notice:', e);
        return null;
    }
};

// ── RTDB-based user lookup (works without Firebase Auth session) ──
const getUserFromRTDB = async (field: 'mobile' | 'displayId' | 'email', value: string): Promise<any | null> => {
    try {
        const q = rtdbQuery(ref(rtdb, 'users'), rtdbOrderByChild(field), rtdbEqualTo(value));
        const snap = await get(q);
        if (!snap.exists()) return null;
        const entries = Object.values(snap.val() as Record<string, any>);
        return entries.length > 0 ? entries[0] : null;
    } catch { return null; }
};

const getUserFromRTDBWithStatus = async (
    field: 'mobile' | 'displayId' | 'email',
    value: string
): Promise<{ user: any | null; permissionDenied: boolean }> => {
    try {
        const q = rtdbQuery(ref(rtdb, 'users'), rtdbOrderByChild(field), rtdbEqualTo(value));
        const snap = await get(q);
        if (!snap.exists()) return { user: null, permissionDenied: false };
        const entries = Object.values(snap.val() as Record<string, any>);
        return { user: entries.length > 0 ? entries[0] : null, permissionDenied: false };
    } catch (err: any) {
        return { user: null, permissionDenied: isPermissionDeniedError(err) };
    }
};

const findLocalCachedUser = (input: string): any | null => {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    try {
        const raw = (input || '').trim();
        if (!raw) return null;
        const lower = raw.toLowerCase();
        const upper = raw.toUpperCase();
        const digitsOnly = raw.replace(/\D/g, '');
        const last10 = digitsOnly.length >= 10 ? digitsOnly.slice(-10) : '';

        const candidates: any[] = [];
        for (const key of ['nst_current_user', 'nst_user_profile']) {
            try {
                const v = window.localStorage.getItem(key);
                if (v) candidates.push(JSON.parse(v));
            } catch {}
        }
        try {
            for (let i = 0; i < window.localStorage.length; i++) {
                const k = window.localStorage.key(i);
                if (k && k.startsWith('nst_user_profile_')) {
                    try {
                        const v = window.localStorage.getItem(k);
                        if (v) candidates.push(JSON.parse(v));
                    } catch {}
                }
            }
        } catch {}
        try {
            const listStr = window.localStorage.getItem('nst_users');
            if (listStr) {
                const arr = JSON.parse(listStr);
                if (Array.isArray(arr)) candidates.push(...arr);
            }
        } catch {}

        for (const u of candidates) {
            if (!u || typeof u !== 'object') continue;
            if (u.isGuest || u.isAnonymous || String(u.id || '').startsWith('guest_')) continue;
            const uEmail = String(u.email || '').trim().toLowerCase();
            const uMobile = String(u.mobile || '').trim();
            const uMobileDigits = uMobile.replace(/\D/g, '');
            const uMobileLast10 = uMobileDigits.length >= 10 ? uMobileDigits.slice(-10) : '';
            const uDisplayId = String(u.displayId || '').trim().toUpperCase();
            const uId = String(u.id || u.uid || '').trim();

            if (uEmail && uEmail === lower) return u;
            if (uId && (uId === raw || uId === upper)) return u;
            if (uDisplayId && (uDisplayId === upper || uDisplayId.replace(/[-_\s]/g, '') === upper.replace(/[-_\s]/g, ''))) return u;
            if (uMobile && (uMobile === raw || (last10 && uMobileLast10 === last10))) return u;
        }
    } catch {}
    return null;
};

export const lookupUserForAuth = async (
    input: string
): Promise<{ user: any | null; blockedByAuthRules: boolean; source: 'firestore' | 'rtdb' | 'local' | 'none' }> => {
    const rawInput = (input || '').trim();
    if (!rawInput) return { user: null, blockedByAuthRules: false, source: 'none' };

    const upperInput = rawInput.toUpperCase();
    const lowerInput = rawInput.toLowerCase();
    const digitsOnly = rawInput.replace(/\D/g, '');
    const last10 = digitsOnly.length >= 10 ? digitsOnly.slice(-10) : '';

    const mobileCandidates = Array.from(
        new Set(
            [
                rawInput,
                digitsOnly,
                last10,
                last10 ? `+91${last10}` : '',
                last10 ? `91${last10}` : '',
                last10 ? `0${last10}` : '',
            ].filter(Boolean)
        )
    );

    const digitsMatch = rawInput.match(/^(?:NSTA|IIC|NST)[-_\s]?(\d+)$/i) || rawInput.match(/^(\d{4,8})$/);
    const extractedDigits = digitsMatch && digitsMatch[1] ? digitsMatch[1] : null;
    const candidateIds = Array.from(
        new Set(
            [
                rawInput,
                upperInput,
                lowerInput,
                extractedDigits ? `NSTA-${extractedDigits.padStart(6, '0')}` : null,
                extractedDigits ? `NSTA-${extractedDigits}` : null,
                extractedDigits ? `NSTA${extractedDigits}` : null,
                extractedDigits ? `nsta-${extractedDigits.padStart(6, '0')}` : null,
                extractedDigits ? `IIC-${extractedDigits.padStart(6, '0')}` : null,
                extractedDigits ? `IIC-${extractedDigits}` : null,
                extractedDigits ? `NST-${extractedDigits.padStart(6, '0')}` : null,
                extractedDigits ? `NST-${extractedDigits}` : null,
                extractedDigits,
                extractedDigits ? extractedDigits.padStart(6, '0') : null,
                rawInput.replace(/[-_\s]/g, ''),
                rawInput.replace(/[-_\s]/g, '').toUpperCase(),
            ].filter(Boolean) as string[]
        )
    );

    let firestoreBlocked = false;
    let rtdbBlocked = false;

    // 1. Firestore attempt
    try {
        const directResults = await Promise.all(
            candidateIds.slice(0, 6).map(async (candDocId) => {
                try {
                    return { snap: await getDoc(doc(db, "users", candDocId)), denied: false };
                } catch (err: any) {
                    return { snap: null, denied: isPermissionDeniedError(err) };
                }
            })
        );
        if (directResults.some(r => r.denied)) firestoreBlocked = true;
        for (const res of directResults) {
            if (res.snap && res.snap.exists()) {
                const coreData = res.snap.data();
                const bulkySnap = await getDoc(doc(db, "user_data", res.snap.id)).catch(() => null);
                return {
                    user: bulkySnap && bulkySnap.exists() ? { ...coreData, ...bulkySnap.data() } : coreData,
                    blockedByAuthRules: false,
                    source: 'firestore',
                };
            }
        }

        const queries = [
            query(collection(db, "users"), where("email", "==", lowerInput)),
            ...(rawInput !== lowerInput ? [query(collection(db, "users"), where("email", "==", rawInput))] : []),
            ...mobileCandidates.slice(0, 4).map(m => query(collection(db, "users"), where("mobile", "==", m))),
            ...candidateIds.slice(0, 6).flatMap(id => [
                query(collection(db, "users"), where("displayId", "==", id)),
                query(collection(db, "users"), where("id", "==", id)),
                query(collection(db, "users"), where("uid", "==", id)),
            ]),
        ];

        const queryResults = await Promise.all(
            queries.map(async (q) => {
                try {
                    return { snap: await getDocs(q), denied: false };
                } catch (err: any) {
                    return { snap: null, denied: isPermissionDeniedError(err) };
                }
            })
        );
        if (queryResults.some(r => r.denied)) firestoreBlocked = true;

        let coreData: any = null;
        for (const res of queryResults) {
            if (res.snap && !res.snap.empty) {
                coreData = res.snap.docs[0].data();
                break;
            }
        }
        if (coreData && (coreData.id || coreData.uid)) {
            const docKey = coreData.id || coreData.uid;
            const bulkySnap = await getDoc(doc(db, "user_data", docKey)).catch(() => null);
            return {
                user: bulkySnap && bulkySnap.exists() ? { ...coreData, ...bulkySnap.data() } : coreData,
                blockedByAuthRules: false,
                source: 'firestore',
            };
        }
    } catch (firestoreErr: any) {
        if (isPermissionDeniedError(firestoreErr)) firestoreBlocked = true;
    }

    // 2. RTDB fallback
    let rtdbUser: any = null;
    const rtdbDirectResults = await Promise.all(
        candidateIds.slice(0, 6).map(async (candId) => {
            try {
                return { snap: await get(ref(rtdb, `users/${candId}`)), denied: false };
            } catch (err: any) {
                return { snap: null, denied: isPermissionDeniedError(err) };
            }
        })
    );
    if (rtdbDirectResults.some(r => r.denied)) rtdbBlocked = true;
    for (const res of rtdbDirectResults) {
        if (res.snap && typeof res.snap.exists === 'function' && res.snap.exists()) {
            rtdbUser = res.snap.val();
            if (rtdbUser) break;
        }
    }

    if (!rtdbUser) {
        for (const candId of candidateIds.slice(0, 5)) {
            const r = await getUserFromRTDBWithStatus('displayId', candId);
            if (r.permissionDenied) rtdbBlocked = true;
            if (r.user) { rtdbUser = r.user; break; }
        }
    }
    if (!rtdbUser) {
        for (const mob of mobileCandidates.slice(0, 4)) {
            const r = await getUserFromRTDBWithStatus('mobile', mob);
            if (r.permissionDenied) rtdbBlocked = true;
            if (r.user) { rtdbUser = r.user; break; }
        }
    }
    if (!rtdbUser && lowerInput.includes('@')) {
        for (const em of Array.from(new Set([lowerInput, rawInput]))) {
            const r = await getUserFromRTDBWithStatus('email', em);
            if (r.permissionDenied) rtdbBlocked = true;
            if (r.user) { rtdbUser = r.user; break; }
        }
    }

    if (rtdbUser && (rtdbUser.id || rtdbUser.uid || rtdbUser.email)) {
        return { user: rtdbUser, blockedByAuthRules: false, source: 'rtdb' };
    }

    // 3. Same-device local profile cache fallback
    const localMatch = findLocalCachedUser(rawInput);
    if (localMatch) {
        return { user: localMatch, blockedByAuthRules: firestoreBlocked || rtdbBlocked, source: 'local' };
    }

    return { user: null, blockedByAuthRules: firestoreBlocked || rtdbBlocked, source: 'none' };
};

export const getUserByMobileOrId = async (input: string) => {
    try {
        const res = await lookupUserForAuth(input);
        return res.user;
    } catch (e) {
        if (!isPermissionDeniedError(e)) console.warn('[IIC] getUserByMobileOrId notice:', e);
        return null;
    }
};

// 2. System Settings Sync
export const getSystemSettings = async () => {
    try {
        const snap = await get(ref(rtdb, 'system_settings'));
        if (snap.exists()) return snap.val();
    } catch (e) {
        console.warn("RTDB getSystemSettings failed:", e);
    }

    try {
        const docSnap = await getDoc(doc(db, "config", "system_settings"));
        if (docSnap.exists()) return docSnap.data();
    } catch (e: any) {
        if (e?.code === 'unavailable' || String(e?.message || '').includes('offline')) {
            console.warn("Firestore getSystemSettings (offline):", e?.message || e);
        } else {
            console.warn("Firestore getSystemSettings notice:", e?.message || e);
        }
    }

    return null;
};

// ── Auto-sharding storage helpers ─────────────────────────────────────────────
// Firestore limit: 1 MB per document. We use 512 KB (50%) as the shard
// boundary so data stays safely under the limit even with metadata overhead.
// Layout:
//   Firestore: config/{prefix}_shard_0, config/{prefix}_shard_1, …
//              config/{prefix}_meta  → { shardCount: N }
//   RTDB:      {rtdbPrefix}_shard_0, …   /  {rtdbPrefix}_meta
// Both stores are kept in sync. Firestore is the source of truth.

const SHARD_LIMIT_BYTES = 512 * 1024; // 512 KB = 50% of Firestore 1 MB limit

const _estimateBytes = (obj: any): number => {
  try { return new TextEncoder().encode(JSON.stringify(obj)).length; } catch { return 999_999; }
};

const _splitIntoShards = (items: any[]): any[][] => {
  if (items.length === 0) return [[]];
  const shards: any[][] = [];
  let shard: any[] = [];
  let shardBytes = 2; // '[]' wrapper
  for (const item of items) {
    const sz = _estimateBytes(item) + 1; // +1 for comma
    if (shardBytes + sz > SHARD_LIMIT_BYTES && shard.length > 0) {
      shards.push(shard);
      shard = [];
      shardBytes = 2;
    }
    shard.push(item);
    shardBytes += sz;
  }
  if (shard.length > 0) shards.push(shard);
  if (shards.length === 0) shards.push([]);
  return shards;
};

// Saves items across auto-sized shards. Returns a promise that resolves once
// old-shard metadata is read (needed to delete stale shards).
const _saveShardsForArray = async (
  fsPrefix: string,
  rtdbPrefix: string,
  items: any[],
  writes: Promise<any>[],
): Promise<void> => {
  const sanitized = sanitizeForFirestore(items);
  const shards = _splitIntoShards(sanitized);
  const newShardCount = shards.length;

  let oldShardCount = 1;
  try {
    const metaSnap = await getDoc(doc(db, "config", `${fsPrefix}_meta`));
    if (metaSnap.exists()) oldShardCount = metaSnap.data()?.shardCount ?? 1;
  } catch {}

  shards.forEach((shardItems, idx) => {
    writes.push(setDoc(doc(db, "config", `${fsPrefix}_shard_${idx}`), { items: shardItems }));
    writes.push(set(ref(rtdb, `${rtdbPrefix}_shard_${idx}`), { items: shardItems }));
    // ── Auto-backup mirror (never deleted) ──────────────────────────────────
    writes.push(set(ref(rtdb, `__backup__/${rtdbPrefix}_shard_${idx}`), { items: shardItems }));
  });

  for (let i = newShardCount; i < oldShardCount; i++) {
    writes.push(deleteDoc(doc(db, "config", `${fsPrefix}_shard_${i}`)));
    writes.push(remove(ref(rtdb, `${rtdbPrefix}_shard_${i}`)));
  }

  writes.push(setDoc(doc(db, "config", `${fsPrefix}_meta`), { shardCount: newShardCount }));
  writes.push(set(ref(rtdb, `${rtdbPrefix}_meta`), { shardCount: newShardCount }));
};

// Real-time subscription that dynamically tracks shard count and rebuilds the
// merged array whenever any shard or the metadata doc changes.
const _subscribeShardedArray = (
  fsPrefix: string,
  rtdbPrefix: string,
  onUpdate: (arr: any[]) => void,
): (() => void) => {
  let shardCount = 1;
  const shardsData: Record<number, any[]> = {};
  const shardsConfirmed = new Set<number>(); // which shards have fired at least once
  let metaConfirmed = false;                 // meta doc has fired at least once
  let shardUnsubs: (() => void)[] = [];

  // Only emit once meta AND every known shard have responded at least once.
  // This prevents partial / out-of-order data from being shown during initial load.
  const _rebuild = () => {
    if (!metaConfirmed) return;
    for (let i = 0; i < shardCount; i++) {
      if (!shardsConfirmed.has(i)) return; // still waiting for this shard
    }
    const all: any[] = [];
    for (let i = 0; i < shardCount; i++) {
      const s = shardsData[i];
      if (s) all.push(...s);
    }
    onUpdate(all);
  };

  const _listenToShard = (idx: number): (() => void) => {
    let fsOk = false;
    const unsubFs = onSnapshot(
      doc(db, "config", `${fsPrefix}_shard_${idx}`),
      (snap) => {
        fsOk = true;
        shardsData[idx] = snap.exists() ? (snap.data()?.items ?? []) : [];
        shardsConfirmed.add(idx);
        _rebuild();
      },
      (err) => {
        console.warn(`[firebase] _listenToShard error (${fsPrefix}_shard_${idx}):`, err?.code || err);
      }
    );
    const unsubRtdb = onValue(ref(rtdb, `${rtdbPrefix}_shard_${idx}`), (snap) => {
      if (fsOk) return;
      shardsData[idx] = snap.val()?.items ?? [];
      shardsConfirmed.add(idx);
      _rebuild();
    });
    return () => { unsubFs(); unsubRtdb(); };
  };

  const _applyShardCount = (count: number) => {
    if (count === shardCount && shardUnsubs.length === count) return;
    // Tear down extra listeners if shard count shrank
    for (let i = count; i < shardUnsubs.length; i++) {
      shardUnsubs[i]?.();
      delete shardsData[i];
      shardsConfirmed.delete(i);
    }
    shardUnsubs = shardUnsubs.slice(0, count);
    // Add new listeners for newly added shards
    for (let i = shardUnsubs.length; i < count; i++) {
      shardUnsubs.push(_listenToShard(i));
    }
    shardCount = count;
  };

  // Start listening to shard 0 immediately — it will be ready before meta.
  _applyShardCount(1);

  let metaFromFs = false;
  const unsubMeta = onSnapshot(
    doc(db, "config", `${fsPrefix}_meta`),
    (snap) => {
      metaFromFs = true;
      metaConfirmed = true;
      _applyShardCount(snap.exists() ? (snap.data()?.shardCount ?? 1) : 1);
      _rebuild(); // re-check now that meta is confirmed
    },
    (err) => {
      console.warn(`[firebase] unsubMeta error (${fsPrefix}_meta):`, err?.code || err);
    }
  );
  const unsubMetaRtdb = onValue(ref(rtdb, `${rtdbPrefix}_meta`), (snap) => {
    if (metaFromFs) return;
    metaConfirmed = true;
    _applyShardCount(snap.val()?.shardCount ?? 1);
    _rebuild();
  });

  return () => {
    shardUnsubs.forEach(u => u());
    unsubMeta();
    unsubMetaRtdb();
  };
};

// Per-item collection helper: saves each item as its own Firestore document
// (identical to the lucent_entries pattern). Use for arrays whose individual
// items can themselves be large (e.g. HomeworkItem with embedded HTML + MCQs).
const _savePerItemCollection = async (
  collectionName: string,
  rtdbBasePath: string,
  indexFsDocId: string,
  rtdbIndexPath: string,
  items: any[],
  writes: Promise<any>[],
): Promise<void> => {
  const sanitized: any[] = sanitizeForFirestore(items);
  const newIds: string[] = sanitized.map((e: any) => e?.id).filter(Boolean);

  // ── If new array is empty, skip entirely — never touch index ────────────────
  // An empty array almost certainly means the collection hasn't loaded yet
  // (race condition). Overwriting with empty would hide all existing entries.
  if (newIds.length === 0) {
    console.warn(`[IIC] _savePerItemCollection(${collectionName}): new array is empty — skipping entirely to protect existing Firebase data.`);
    return;
  }

  // Firestore hard limit: 1 MB per document. We guard at 800 KB (80%) to
  // leave room for Firestore metadata overhead and future field additions.
  // Documents that exceed this are saved to RTDB only — they will still be
  // readable because _subscribePerItemCollection merges RTDB for missing IDs.
  const FS_DOC_LIMIT_BYTES = 800 * 1024; // 800 KB safety threshold

  // Write/update every document in this batch
  sanitized.forEach((entry: any) => {
    if (!entry?.id) return;
    const entryBytes = _estimateBytes(entry);
    if (entryBytes >= FS_DOC_LIMIT_BYTES) {
      // Too large for Firestore — RTDB only (10 MB limit, no per-doc cap).
      // The subscription will fetch this from RTDB via the missing-IDs fallback.
      console.warn(
        `[IIC] _savePerItemCollection(${collectionName}): entry "${entry.id}" is ${Math.round(entryBytes / 1024)} KB — ` +
        `skipping Firestore write (limit 800 KB), saving to RTDB only.`
      );
    } else {
      writes.push(setDoc(doc(db, collectionName, entry.id), entry));
    }
    // RTDB always gets the full document regardless of size
    writes.push(set(ref(rtdb, `${rtdbBasePath}/${entry.id}`), entry));
    // ── Backup mirror (NEVER deleted by any cleanup) ─────────────────────────
    writes.push(set(ref(rtdb, `__backup__/${rtdbBasePath}/${entry.id}`), entry));
  });

  // ── SAFE INDEX UPDATE: MERGE, not overwrite ───────────────────────────────
  // Read the current index from Firebase and UNION it with newIds.
  // This ensures IDs present in Firebase but not in this batch (because the
  // admin session hadn't loaded them yet) are NEVER silently removed.
  // Removal from the index happens ONLY via explicit deleteHomeworkEntry /
  // deleteLucentEntry calls — never as a side-effect of a settings save.
  try {
    const oldSnap = await getDoc(doc(db, "config", indexFsDocId));
    const existingIds: string[] = oldSnap.exists() ? (oldSnap.data()?.ids ?? []) : [];
    // Union: keep all existing IDs + add any brand-new ones from this batch
    const mergedIds: string[] = [...new Set([...existingIds, ...newIds])];
    const indexPayload = { ids: mergedIds };
    writes.push(setDoc(doc(db, "config", indexFsDocId), indexPayload));
    writes.push(set(ref(rtdb, rtdbIndexPath), indexPayload));
    console.log(`[IIC] _savePerItemCollection(${collectionName}): index merged — existing ${existingIds.length} + new ${newIds.length} → ${mergedIds.length} total IDs`);
  } catch (e) {
    // Firestore index read failed — try RTDB as secondary fallback before giving up.
    // NEVER write partial newIds as the index: that would erase all existing entries
    // that weren't in this save batch (the original data-loss bug).
    console.warn(`[IIC] _savePerItemCollection(${collectionName}): Firestore index read failed, trying RTDB fallback:`, e);
    try {
      const rtdbSnap = await get(ref(rtdb, rtdbIndexPath));
      const rtdbIds: string[] = rtdbSnap.val()?.ids ?? [];
      const mergedIds: string[] = [...new Set([...rtdbIds, ...newIds])];
      const indexPayload = { ids: mergedIds };
      writes.push(setDoc(doc(db, "config", indexFsDocId), indexPayload));
      writes.push(set(ref(rtdb, rtdbIndexPath), indexPayload));
      console.log(`[IIC] _savePerItemCollection(${collectionName}): RTDB fallback index merged — ${rtdbIds.length} existing + ${newIds.length} new → ${mergedIds.length} total IDs`);
    } catch (e2) {
      // Both Firestore AND RTDB index reads failed.
      // Skip the index update entirely — better to leave the old index intact
      // (new entry won't show until next successful save) than to overwrite it
      // with only partial IDs and erase all existing entries.
      console.error(`[IIC] _savePerItemCollection(${collectionName}): both index reads failed — skipping index update to protect existing entries. New IDs will appear on next save.`, e2);
    }
  }
};

// Per-item collection subscriber. Returns up to 4 unsub functions.
// IMPORTANT: only emits once BOTH the collection snapshot AND the index have
// responded at least once. This prevents empty-flash (index loads first →
// order=[] → empty array emitted) or orphan-flash (collection loads first →
// items shown in arbitrary order before index arrives).
const _subscribePerItemCollection = (
  collectionName: string,
  rtdbBasePath: string,
  indexFsDocId: string,
  rtdbIndexPath: string,
  onUpdate: (arr: any[]) => void,
): (() => void)[] => {
  let itemMap: Record<string, any> = {};
  let order: string[] = [];
  let collectionConfirmed = false; // collection snapshot has fired at least once
  let indexConfirmed = false;      // index snapshot has fired at least once
  let collectionFromFs = false;
  let indexFromFs = false;

  // Only emit when BOTH collection AND index are confirmed.
  const _rebuild = () => {
    if (!collectionConfirmed || !indexConfirmed) return;
    const result = order.map(id => itemMap[id]).filter(Boolean);

    // If any index IDs are missing from itemMap (e.g. document was too large
    // for Firestore and was saved to RTDB only), fetch them from RTDB now.
    const missingIds = order.filter(id => !itemMap[id]);
    if (missingIds.length > 0) {
      Promise.all(missingIds.map(id => get(ref(rtdb, `${rtdbBasePath}/${id}`))))
        .then(snaps => {
          let added = false;
          snaps.forEach(snap => {
            if (snap.exists() && snap.key) {
              itemMap[snap.key] = snap.val();
              added = true;
            }
          });
          if (added) onUpdate(order.map(id => itemMap[id]).filter(Boolean));
        })
        .catch(() => {}); // non-fatal — best-effort
    }

    onUpdate(result);
  };

  // Firestore collection — source of truth for item data
  const unsubCollection = onSnapshot(
    collection(db, collectionName),
    (snapshot) => {
      collectionFromFs = true;
      collectionConfirmed = true;
      itemMap = {};
      snapshot.forEach(d => { itemMap[d.id] = d.data(); });
      _rebuild();
    },
    (err) => {
      console.warn(`[firebase] collection listener error (${collectionName}):`, err?.code || err);
    }
  );

  // RTDB backup — only fills itemMap before Firestore confirms (offline / cold start)
  const unsubRtdb = onValue(ref(rtdb, rtdbBasePath), (snap) => {
    if (collectionFromFs) return; // Firestore is source of truth once it responds
    const data = snap.val();
    if (data && typeof data === 'object') {
      collectionConfirmed = true;
      Object.entries(data).forEach(([id, entry]: [string, any]) => {
        if (!itemMap[id]) itemMap[id] = entry;
      });
      _rebuild();
    }
  });

  // Firestore index — source of truth for ordering
  const unsubIndex = onSnapshot(
    doc(db, "config", indexFsDocId),
    (snap) => {
      indexFromFs = true;
      indexConfirmed = true;
      order = snap.exists() ? (snap.data()?.ids ?? []) : [];
      _rebuild();
    },
    (err) => {
      console.warn(`[firebase] index listener error (${indexFsDocId}):`, err?.code || err);
    }
  );

  // RTDB index backup
  const unsubIndexRtdb = onValue(ref(rtdb, rtdbIndexPath), (snap) => {
    if (indexFromFs) return;
    const d = snap.val();
    if (d?.ids) {
      indexConfirmed = true;
      order = d.ids;
      _rebuild();
    } else if (!indexConfirmed) {
      // RTDB responded but no index yet — treat as confirmed empty so we don't block forever
      indexConfirmed = true;
      _rebuild();
    }
  });

  return [unsubCollection, unsubRtdb, unsubIndex, unsubIndexRtdb];
};

// ─────────────────────────────────────────────────────────────────────────────

export const saveSystemSettings = async (settings: any) => {
  try {
    // ── Extract ALL bulky arrays from core settings ───────────────────────────
    // config/system_settings now contains ONLY scalar settings — it will never
    // approach 1 MB. Each array type lives in its own segregated storage path.
    const {
      lucentNotes,
      homework,
      competitionMcqs,
      dailyGk,
      notifications,
      broadcastRedeemCodes,
      globalChallengeMcq,
      ...coreSettings
    } = settings;
    const sanitizedCore = sanitizeForFirestore(coreSettings);

    const writes: Promise<any>[] = [
      set(ref(rtdb, 'system_settings'), sanitizedCore),
      setDoc(doc(db, "config", "system_settings"), sanitizedCore),
      sbSavePublicWebsiteConfig(sanitizedCore),
    ];

    // ── homework: per-item documents (each can be large — HTML + MCQs) ───────
    // BUG FIX: Only save homework when array has actual entries.
    // An empty array passed before the subscription loads would wipe ALL homework entries.
    // This mirrors the same protection already applied to lucentNotes in handleSaveSettings.
    if (homework != null && Array.isArray(homework) && homework.length > 0) {
      await _savePerItemCollection(
        "homework_entries", "homework_entries",
        "homework_index", "homework_index",
        homework, writes,
      );
    }

    // ── competitionMcqs: auto-sharded at 512 KB ───────────────────────────────
    if (competitionMcqs != null && Array.isArray(competitionMcqs)) {
      await _saveShardsForArray("competition_mcqs", "competition_mcqs", competitionMcqs, writes);
    }

    // ── dailyGk: auto-sharded at 512 KB ──────────────────────────────────────
    if (dailyGk != null && Array.isArray(dailyGk)) {
      await _saveShardsForArray("daily_gk", "daily_gk", dailyGk, writes);
    }

    // ── notifications: auto-sharded at 512 KB ────────────────────────────────
    if (notifications != null && Array.isArray(notifications)) {
      await _saveShardsForArray("notifications", "notifications", notifications, writes);
    }

    // ── broadcastRedeemCodes: auto-sharded at 512 KB ──────────────────────────
    if (broadcastRedeemCodes != null && Array.isArray(broadcastRedeemCodes)) {
      await _saveShardsForArray("broadcast_codes", "broadcast_codes", broadcastRedeemCodes, writes);
    }

    // ── globalChallengeMcq: auto-sharded at 512 KB ───────────────────────────
    if (globalChallengeMcq != null && Array.isArray(globalChallengeMcq)) {
      await _saveShardsForArray("global_challenge_mcq", "global_challenge_mcq", globalChallengeMcq, writes);
    }

    // ── lucentNotes: per-item documents (existing pattern — unchanged) ────────
    if (lucentNotes != null && Array.isArray(lucentNotes)) {
      await _savePerItemCollection(
        "lucent_entries", "lucent_entries",
        "lucent_index", "lucent_index",
        lucentNotes, writes,
      );
    }

    const results = await Promise.allSettled(writes);
    const anySuccess = results.some(r => r.status === 'fulfilled');
    const errors = results.filter(r => r.status === 'rejected').map((r: any) => r.reason);

    if (!anySuccess) {
      throw new Error(errors.map(e => e.message).join(' | ') || "All writes failed");
    } else if (errors.length > 0) {
      console.warn("Partial Save Warning:", errors);
    }
  } catch (error) {
    console.error("Error saving settings:", error);
    throw error;
  }
};

export const subscribeToSettings = (callback: (settings: any) => void) => {
  // ── State ────────────────────────────────────────────────────────────────────
  let latestCore: any = null;

  // Bulky arrays — null = not yet loaded (fall back to embedded value in latestCore).
  let latestHomework:          any[] | null = null;
  let latestCompetitionMcqs:   any[] | null = null;
  let latestDailyGk:           any[] | null = null;
  let latestNotifications:     any[] | null = null;
  let latestBroadcastCodes:    any[] | null = null;
  let latestGlobalChallengeMcq: any[] | null = null;

  // Lucent per-item state
  let latestLucentMap: Record<string, any> = {};
  let latestOrder: string[] = [];
  let lucentEntriesConfirmed = false;

  // ── Public website config (readable without Firebase login) ──────────────
  let latestPublicConfig: any = null;
  let unsubscribed = false;

  // ── Emit ─────────────────────────────────────────────────────────────────────
  const emit = () => {
    if (unsubscribed) return;
    if (latestCore == null) {
      if (latestPublicConfig) {
        callback({ ...latestPublicConfig });
      }
      return;
    }

    // Prefer separately-loaded arrays; fall back to any embedded value in
    // latestCore for backward compat with data saved before this migration.
    const merged: any = {
      ...latestCore,
      homework:            latestHomework            ?? latestCore.homework            ?? [],
      competitionMcqs:     latestCompetitionMcqs     ?? latestCore.competitionMcqs     ?? [],
      dailyGk:             latestDailyGk             ?? latestCore.dailyGk             ?? [],
      notifications:       latestNotifications       ?? latestCore.notifications       ?? [],
      broadcastRedeemCodes: latestBroadcastCodes     ?? latestCore.broadcastRedeemCodes ?? [],
      globalChallengeMcq:  latestGlobalChallengeMcq  ?? latestCore.globalChallengeMcq  ?? [],
    };

    if (latestPublicConfig) {
      if (!merged.apkDownloadUrl && latestPublicConfig.apkDownloadUrl) {
        merged.apkDownloadUrl = latestPublicConfig.apkDownloadUrl;
      }
      if (!merged.websiteDemoVideoUrl && latestPublicConfig.websiteDemoVideoUrl) {
        merged.websiteDemoVideoUrl = latestPublicConfig.websiteDemoVideoUrl;
      }
      if (typeof merged.websiteShowcaseEnabled !== 'boolean' && typeof latestPublicConfig.websiteShowcaseEnabled === 'boolean') {
        merged.websiteShowcaseEnabled = latestPublicConfig.websiteShowcaseEnabled;
      }
      if (typeof merged.apkDownloadPopupEnabled !== 'boolean' && typeof latestPublicConfig.apkDownloadPopupEnabled === 'boolean') {
        merged.apkDownloadPopupEnabled = latestPublicConfig.apkDownloadPopupEnabled;
      }
    }

    if (lucentEntriesConfirmed) {
      merged.lucentNotes = latestOrder.map(id => latestLucentMap[id]).filter(Boolean);
    }

    const currentNotes = Array.isArray(merged.lucentNotes) ? merged.lucentNotes : [];
    const noteIds = new Set(currentNotes.map((n: any) => n.id));
    const missingFakeNotes = CLASS_10_FAKE_LESSONS.filter(l => !noteIds.has(l.id));
    merged.lucentNotes = [...currentNotes, ...missingFakeNotes];

    callback(merged);
  };

  sbGetPublicWebsiteConfig()
    .then((pubCfg) => {
      if (unsubscribed || !pubCfg) return;
      latestPublicConfig = pubCfg;
      emit();
    })
    .catch(() => {});

  // ── Core settings (Firestore primary, RTDB backup) ────────────────────────
  let coreFromFs = false;
  const unsubCoreFs = onSnapshot(
    doc(db, "config", "system_settings"),
    (snap) => {
      coreFromFs = true;
      if (snap.exists()) { latestCore = snap.data(); emit(); }
    },
    (err) => {
      console.warn('[firebase] unsubCoreFs error:', err?.code || err);
    }
  );
  const unsubCoreRtdb = onValue(
    ref(rtdb, 'system_settings'),
    (snap) => {
      if (coreFromFs) return;
      const d = snap.val(); if (d) { latestCore = d; emit(); }
    },
    (err) => {
      console.warn('[firebase] unsubCoreRtdb error:', (err as any)?.code || err);
    }
  );

  // ── homework: per-item collection subscription ────────────────────────────
  const unsubHomework = _subscribePerItemCollection(
    "homework_entries", "homework_entries", "homework_index", "homework_index",
    (arr) => { latestHomework = arr; emit(); },
  );

  // ── sharded array subscriptions ───────────────────────────────────────────
  const unsubCompetition = _subscribeShardedArray(
    "competition_mcqs", "competition_mcqs",
    (arr) => { latestCompetitionMcqs = arr; emit(); },
  );
  const unsubDailyGk = _subscribeShardedArray(
    "daily_gk", "daily_gk",
    (arr) => { latestDailyGk = arr; emit(); },
  );
  const unsubNotifs = _subscribeShardedArray(
    "notifications", "notifications",
    (arr) => { latestNotifications = arr; emit(); },
  );
  const unsubBroadcast = _subscribeShardedArray(
    "broadcast_codes", "broadcast_codes",
    (arr) => { latestBroadcastCodes = arr; emit(); },
  );
  const unsubGlobalMcq = _subscribeShardedArray(
    "global_challenge_mcq", "global_challenge_mcq",
    (arr) => { latestGlobalChallengeMcq = arr; emit(); },
  );

  // ── lucent: per-item collection (Firestore primary) ───────────────────────
  const unsubLucentEntries = onSnapshot(
    collection(db, "lucent_entries"),
    (snapshot) => {
      latestLucentMap = {};
      snapshot.forEach(d => { latestLucentMap[d.id] = d.data(); });
      lucentEntriesConfirmed = true;
      emit();
    },
    (err) => {
      console.warn('[firebase] unsubLucentEntries error:', err?.code || err);
    }
  );
  const unsubLucentRtdb = onValue(ref(rtdb, 'lucent_entries'), (snap) => {
    if (lucentEntriesConfirmed) return;
    const data = snap.val();
    if (data && typeof data === 'object') {
      Object.entries(data).forEach(([id, entry]: [string, any]) => {
        if (!latestLucentMap[id]) latestLucentMap[id] = entry;
      });
      lucentEntriesConfirmed = true;
      emit();
    }
  });
  let lucentIndexFromFs = false;
  const unsubLucentIndex = onSnapshot(
    doc(db, "config", "lucent_index"),
    (snap) => {
      lucentIndexFromFs = true;
      if (snap.exists()) { latestOrder = snap.data()?.ids ?? []; emit(); }
    },
    (err) => {
      console.warn('[firebase] unsubLucentIndex error:', err?.code || err);
    }
  );
  const unsubLucentIndexRtdb = onValue(ref(rtdb, 'lucent_index'), (snap) => {
    if (lucentIndexFromFs) return;
    const d = snap.val(); if (d?.ids) { latestOrder = d.ids; emit(); }
  });

  return () => {
    unsubscribed = true;
    unsubCoreFs(); unsubCoreRtdb();
    unsubHomework.forEach(u => u());
    unsubCompetition();
    unsubDailyGk();
    unsubNotifs();
    unsubBroadcast();
    unsubGlobalMcq();
    unsubLucentEntries(); unsubLucentRtdb();
    unsubLucentIndex(); unsubLucentIndexRtdb();
  };
};

// 3. Content Links Sync (Bulk Uploads)
export const bulkSaveLinks = async (updates: Record<string, any>) => {
  try {
    const sanitizedUpdates = sanitizeForFirestore(updates);
    const promises = [];

    // RTDB
    promises.push(update(ref(rtdb, 'content_links'), sanitizedUpdates));
    
    // Firestore - Merge into existing content_data documents so that only
    // freeLink/premiumLink/price fields are updated — all other fields (notes,
    // videos, PDFs, MCQs) are preserved even if they are absent from `data`.
    // Using plain setDoc (no merge) here would REPLACE the entire document and
    // silently wipe all chapter content whenever localStorage is stale/empty.
    Object.entries(sanitizedUpdates).forEach(([key, data]) => {
         promises.push(setDoc(doc(db, "content_data", key), data as any, { merge: true }));
    });

    const results = await Promise.allSettled(promises);
    const anySuccess = results.some(r => r.status === 'fulfilled');
    const errors = results.filter(r => r.status === 'rejected').map((r: any) => r.reason);

    if (!anySuccess) {
      throw new Error(errors.map(e => e.message).join(' | ') || "All bulk saves failed");
    } else if (errors.length > 0) {
      console.warn("Partial Bulk Save Warning:", errors);
    }
  } catch (error) {
    console.error("Error bulk saving links:", error);
    throw error;
  }
};

// 4. Chapter Data Sync (Individual)
export const saveChapterData = async (key: string, data: any, _historyMeta?: { updatedBy?: string; reason?: string }) => {
  try {
    // 1. Sanitize Data
    const sanitizedData = sanitizeForFirestore(data);

    // ── Inject _meta: readable board/class/subject/lesson fields ─────────────
    // Har document mein explicit metadata hoga taaki Firebase console mein
    // sirf key decode kiye bina bhi pata chale kiska content hai.
    // Key format: nst_content_{BOARD}_{CLASS}_{SUBJECT...}_{LESSON_ID}
    if (key.startsWith('nst_content_')) {
      try {
        const withoutPrefix = key.slice('nst_content_'.length);
        const parts = withoutPrefix.split('_');
        if (parts.length >= 3) {
          sanitizedData._meta = {
            board:     parts[0],
            class:     parts[1],
            subject:   parts.slice(2, parts.length - 1).join(' '),
            lesson:    parts[parts.length - 1],
            key,
            updatedAt: new Date().toISOString(),
          };
        }
      } catch (_metaErr) { /* non-fatal */ }
    }

    // 2. Cache Locally (Primary Source of Truth for this user session) +
    //    update the in-memory cache so next read is instant and fresh.
    await storage.setItem(key, sanitizedData);
    try { _memCachePut(key, sanitizedData); } catch {}

    // 3. Cloud Sync (Supabase primary to save Firebase Firestore quota, with RTDB live mirror)
    const savedToSupabase = await sbSaveChapterData(key, sanitizedData);
    const promises: Promise<any>[] = [];
    if (savedToSupabase) {
      promises.push(Promise.resolve(true));
    }
    promises.push(set(ref(rtdb, `content_data/${key}`), sanitizedData));
    // ── Backup mirror: RTDB __backup__/content_data/{key} — never deleted ────
    promises.push(set(ref(rtdb, `__backup__/content_data/${key}`), sanitizedData));

    // Only write to Firestore & V2 Firestore shards when Supabase is unavailable
    if (!savedToSupabase) {
      promises.push(setDoc(doc(db, "content_data", key), sanitizedData));
      promises.push(
        (async () => {
          try {
            const { saveChapterDataV2 } = await import('./utils/lessonStorage');
            await saveChapterDataV2(key, sanitizedData, _historyMeta ?? {});
          } catch (v2Err) {
            console.warn('[V2] saveChapterDataV2 failed (V1 backup is intact):', v2Err);
          }
        })()
      );
    }

    // 4. Update content_index for real-time stats on home screen
    if (key.startsWith('nst_content_')) {
      try {
        const withoutPrefix = key.slice('nst_content_'.length); // e.g. "CBSE_10_Physics_ch1"
        const parts = withoutPrefix.split('_');
        if (parts.length >= 3) {
          const board = parts[0];       // CBSE or BSEB
          const classLevel = parts[1];  // 6-12 or COMPETITION
          const statsKey = `${board}_${classLevel}`;
          const safeKey = key.replace(/[.#$[\]/]/g, '-');
          // Subject is everything between classLevel and last part (chapterId)
          const subjectName = parts.slice(2, parts.length - 1).join(' ');
          const hasNotes = !!(sanitizedData.freeNotes || sanitizedData.topicNotes?.length || sanitizedData.premiumNotes || sanitizedData.content || sanitizedData.teachingStrategyNotes);
          const hasPdf   = !!(sanitizedData.pdfUrl || sanitizedData.pdfList?.length);
          const hasVideo = !!(sanitizedData.videoPlaylist?.length || sanitizedData.topicVideos?.length);
          const hasAudio = !!(sanitizedData.audioPlaylist?.length);
          const hasMcq   = !!(sanitizedData.manualMcqData?.length || sanitizedData.weeklyTestMcqData?.length || sanitizedData.mcqList?.length);
          promises.push(
            set(ref(rtdb, `content_index/${statsKey}/${safeKey}`), {
              notes: hasNotes, pdf: hasPdf, video: hasVideo, audio: hasAudio, mcq: hasMcq,
              subject: subjectName,
            })
          );
        }
      } catch (_indexErr) {
        // Non-fatal — index update failure should not block content save
      }
    }

    const results = await Promise.allSettled(promises);
    const anySuccess = results.some(r => r.status === 'fulfilled');
    const errors = results.filter(r => r.status === 'rejected').map((r: any) => r.reason);

    if (!anySuccess) {
      throw new Error(errors.map(e => e.message).join(' | ') || "All chapter saves failed");
    } else if (errors.length > 0) {
      console.warn("Partial Chapter Save Warning:", errors);
    }
    return true;
  } catch (error) {
    console.error("Error saving chapter data:", error);
    throw error;
  }
};

// Subscribe to content_index stats for a board+class — returns an unsubscribe fn.
export interface ContentTypeStats { notes: number; pdf: number; video: number; audio: number; mcq: number; }
export type ContentIndexMap = Record<string, { notes: boolean; pdf: boolean; video: boolean; audio: boolean; mcq: boolean; subject?: string }>;
export const subscribeToContentIndex = (
  board: string,
  classLevel: string,
  callback: (stats: ContentTypeStats, rawIndex: ContentIndexMap) => void
): (() => void) => {
  const statsKey = `${board}_${classLevel}`;
  const indexRef = ref(rtdb, `content_index/${statsKey}`);
  return onValue(indexRef, (snap) => {
    if (!snap.exists()) { callback({ notes: 0, pdf: 0, video: 0, audio: 0, mcq: 0 }, {}); return; }
    const raw = snap.val() as ContentIndexMap;
    const entries = Object.values(raw);
    callback({
      notes: entries.filter(e => e?.notes).length,
      pdf:   entries.filter(e => e?.pdf).length,
      video: entries.filter(e => e?.video).length,
      audio: entries.filter(e => e?.audio).length,
      mcq:   entries.filter(e => e?.mcq).length,
    }, raw);
  });
};

// ── In-memory LRU cache for chapter data ─────────────────────────────────────
// Same-session repeat fetches return INSTANTLY from this map (no IndexedDB,
// no network). Capped to 60 entries so memory stays bounded even after a long
// session. We use a Map (insertion-ordered) so the eviction-of-oldest strategy
// is just `keys().next().value`. Cache is invalidated by: (a) saveChapterData
// after a successful write, and (b) the realtime subscriber in
// `subscribeToChapterData` whenever a fresh snapshot arrives.
const CHAPTER_MEM_CACHE: Map<string, any> = new Map();
const CHAPTER_MEM_CACHE_MAX = 60;
const _memCachePut = (key: string, data: any) => {
    if (CHAPTER_MEM_CACHE.has(key)) CHAPTER_MEM_CACHE.delete(key);
    CHAPTER_MEM_CACHE.set(key, data);
    if (CHAPTER_MEM_CACHE.size > CHAPTER_MEM_CACHE_MAX) {
        const oldest = CHAPTER_MEM_CACHE.keys().next().value;
        if (oldest) CHAPTER_MEM_CACHE.delete(oldest);
    }
};
export const invalidateChapterCache = (key?: string) => {
    if (key) CHAPTER_MEM_CACHE.delete(key);
    else CHAPTER_MEM_CACHE.clear();
};

// Stale-while-revalidate: returns the FASTEST source (memory > storage)
// immediately, while refreshing from the network in the background.
// Worst-case latency: ~5 ms (storage hit) instead of ~500-2000 ms (RTDB hit).
export const getChapterData = async (key: string) => {
    // 1. ⚡ In-memory cache — instant (microseconds)
    if (CHAPTER_MEM_CACHE.has(key)) {
        const cached = CHAPTER_MEM_CACHE.get(key);
        _backgroundRefreshChapter(key);
        return cached;
    }

    // 2. ⚡ Local storage — very fast (~5 ms via IndexedDB)
    try {
        const stored = await storage.getItem(key);
        if (stored) {
            _memCachePut(key, stored);
            _backgroundRefreshChapter(key);
            return stored;
        }
    } catch (e) {
        // continue to network
    }

    // 2.5. ⚡ Supabase PostgreSQL (PRIMARY network source — unlimited reads, saves Firestore quota)
    try {
        const sbData = await sbGetChapterData(key);
        if (sbData) {
            _memCachePut(key, sbData);
            await storage.setItem(key, sbData);
            return sbData;
        }
    } catch (e) {
        // continue to Firebase fallback
    }

    // 3. V2 mode-wise collections (Firebase fallback + auto-backfill into Supabase)
    if (key.startsWith('nst_content_')) {
        try {
            const { getChapterDataV2 } = await import('./utils/lessonStorage');
            const v2Data = await getChapterDataV2(key);
            if (v2Data) {
                _memCachePut(key, v2Data);
                await storage.setItem(key, v2Data);
                void sbSaveChapterData(key, v2Data);
                return v2Data;
            }
        } catch (v2Err) {
            console.warn('[V2] getChapterDataV2 failed, falling back to V1:', v2Err);
        }
    }

    // 4. V1 fallback — RTDB first, then Firestore (with background backfill to Supabase)
    try {
        const snapshot = await get(ref(rtdb, `content_data/${key}`));
        if (snapshot.exists()) {
            const data = snapshot.val();
            _memCachePut(key, data);
            await storage.setItem(key, data);
            void sbSaveChapterData(key, data);
            return data;
        }
    } catch (e) {
        console.warn("RTDB fetch failed for chapter data:", e);
    }

    try {
        const docSnap = await getDoc(doc(db, "content_data", key));
        if (docSnap.exists()) {
            const data = docSnap.data();
            _memCachePut(key, data);
            await storage.setItem(key, data);
            void sbSaveChapterData(key, data);
            return data;
        }
    } catch (e) {
        console.warn("Firestore fetch failed for chapter data:", e);
    }

    return null;
};

// Background-only refresh — never blocks the UI. Checks Supabase first to save Firebase quota,
// falling back to RTDB only when Supabase doesn't have the chapter yet.
const _backgroundRefreshInFlight = new Set<string>();
const _backgroundRefreshChapter = (key: string) => {
    if (_backgroundRefreshInFlight.has(key)) return;
    _backgroundRefreshInFlight.add(key);
    sbGetChapterData(key)
      .then(async (sbData) => {
        if (sbData) {
            _memCachePut(key, sbData);
            storage.setItem(key, sbData).catch(() => {});
            return;
        }
        const snap = await get(ref(rtdb, `content_data/${key}`));
        if (snap.exists()) {
            const data = snap.val();
            _memCachePut(key, data);
            storage.setItem(key, data).catch(() => {});
            void sbSaveChapterData(key, data);
        }
      })
      .catch(() => {})
      .finally(() => { _backgroundRefreshInFlight.delete(key); });
};

// Public helper — pre-warm the cache for a list of chapter keys when the user
// is about to need them (e.g., when they open a subject, prefetch the first
// few chapters). Runs entirely in the background, never blocks.
export const prefetchChapterData = (keys: string[]) => {
    for (const k of keys) {
        if (!k || CHAPTER_MEM_CACHE.has(k)) continue;
        // Use storage as the warmer first, then network refresh.
        storage.getItem(k).then(stored => {
            if (stored) _memCachePut(k, stored);
            _backgroundRefreshChapter(k);
        }).catch(() => {
            _backgroundRefreshChapter(k);
        });
    }
};

// Used by client to listen for realtime changes to a specific chapter
export const subscribeToChapterData = (key: string, callback: (data: any) => void) => {
    const loadFromFirestoreFallback = () => {
        getDoc(doc(db, "content_data", key))
            .then(docSnap => {
                if (docSnap.exists()) {
                    const data = docSnap.data();
                    set(ref(rtdb, `content_data/${key}`), data).catch(() => {});
                    callback(data);
                }
            })
            .catch(e => {
                if (!isPermissionDeniedError(e)) {
                    console.warn(`[IIC] subscribeToChapterData Firestore fallback notice for "${key}":`, e);
                }
                import('firebase/auth').then(({ signInAnonymously: _signIn }) =>
                    _signIn(auth)
                        .then(() => getDoc(doc(db, "content_data", key)))
                        .then(docSnap => { if (docSnap.exists()) callback(docSnap.data()); })
                        .catch(e2 => {
                            if (!isPermissionDeniedError(e2)) {
                                console.warn('[IIC] Auth retry notice:', e2);
                            }
                        })
                );
            });
    };

    const rtdbRef = ref(rtdb, `content_data/${key}`);
    return onValue(rtdbRef, (snapshot) => {
        if (snapshot.exists()) {
            callback(snapshot.val());
        } else {
            loadFromFirestoreFallback();
        }
    }, (error) => {
        if (!isPermissionDeniedError(error)) {
            console.warn(`[IIC] subscribeToChapterData RTDB notice for "${key}":`, error);
        }
        loadFromFirestoreFallback();
    });
};

export const getApiUsage = async () => {
    try {
        const date = new Date().toISOString().split('T')[0];
        const docSnap = await getDoc(doc(db, "admin_stats", `api_usage_${date}`));
        return docSnap.exists() ? docSnap.data() : null;
    } catch (e) {
        return null;
    }
};

export const subscribeToDrafts = (callback: (drafts: any[]) => void) => {
    const q = query(collection(db, "content_data"), where("isDraft", "==", true));
    return onSnapshot(
        q,
        (snapshot) => {
            const items = snapshot.docs.map(doc => ({ ...doc.data(), key: doc.id }));
            callback(items);
        },
        (err) => {
            console.warn('[firebase] subscribeToDrafts error:', err?.code || err);
            callback([]);
        }
    );
};

export const saveTestResult = async (userId: string, attempt: any) => {
    if (!userId) return;
    const testIdentifier = attempt?.id || attempt?.testId || `test_${Date.now()}`;
    const docId = `${testIdentifier}_${Date.now()}`;
    const sanitizedAttempt = sanitizeForFirestore(attempt);

    // 1. Instant local storage cache first (guaranteed immediate offline persistence)
    try {
        const cacheKey = `nst_test_results_${userId}`;
        const existing = JSON.parse(localStorage.getItem(cacheKey) || '[]');
        const updated = [sanitizedAttempt, ...existing.filter((x: any) => (x.id || x.docId) !== docId)].slice(0, 50);
        localStorage.setItem(cacheKey, JSON.stringify(updated));
    } catch (_) {}

    // 2. Mirror to Realtime Database
    try {
        if (rtdb) {
            await update(ref(rtdb, `users/${userId}/test_results/${docId}`), sanitizedAttempt);
            await update(ref(rtdb, `users/${userId}/lastMcqPerformance`), {
                testId: testIdentifier,
                score: attempt?.score ?? attempt?.correctCount ?? 0,
                total: attempt?.totalQuestions ?? attempt?.total ?? 0,
                testName: attempt?.testName || attempt?.chapterTitle || attempt?.title || 'Revision MCQ',
                topic: attempt?.topic || attempt?.chapterTitle || 'MCQ Practice',
                date: attempt?.date || new Date().toISOString(),
                timestamp: Date.now(),
            });
        }
    } catch (e) {
        console.warn("[IIC] RTDB saveTestResult mirror failed:", e);
    }

    // 3. Primary durable write to Supabase (falls back to Firestore only if Supabase unavailable)
    const savedToSupabase = await sbSaveTestResult(userId, docId, sanitizedAttempt);
    if (!savedToSupabase) {
        try {
            if (db) {
                await setDoc(doc(db, "users", userId, "test_results", docId), sanitizedAttempt);
            }
        } catch (e) {
            console.warn("[IIC] Firestore saveTestResult failed:", e);
        }
    }
};

export const saveUserHistory = async (userId: string, historyItem: any) => {
    if (!userId) return;
    const docId = `history_${historyItem?.id || Date.now()}`;
    const sanitized = sanitizeForFirestore(historyItem);

    // 1. LocalStorage cache first
    try {
        const cacheKey = `nst_user_history_${userId}`;
        const existing = JSON.parse(localStorage.getItem(cacheKey) || '[]');
        const updated = [sanitized, ...existing.filter((x: any) => (x.id || x.docId) !== docId)].slice(0, 50);
        localStorage.setItem(cacheKey, JSON.stringify(updated));
    } catch (_) {}

    // 2. Realtime Database mirror
    try {
        if (rtdb) {
            await update(ref(rtdb, `users/${userId}/history/${docId}`), sanitized);
            await update(ref(rtdb, `users/${userId}/lastHistoryItem`), {
                id: docId,
                title: historyItem?.title || historyItem?.name || historyItem?.chapterTitle || 'Revision Practice',
                type: historyItem?.type || 'revision',
                date: historyItem?.date || new Date().toISOString(),
                timestamp: Date.now(),
            });
        }
    } catch (e) {
        console.warn("[IIC] RTDB saveUserHistory mirror failed:", e);
    }

    // 3. Primary durable write to Supabase (falls back to Firestore only if Supabase unavailable)
    const savedToSupabase = await sbSaveUserHistory(userId, docId, sanitized);
    if (!savedToSupabase) {
        try {
            if (db) {
                await setDoc(doc(db, "users", userId, "history", docId), sanitized);
            }
        } catch (e) {
            console.warn("[IIC] Firestore saveUserHistory failed:", e);
        }
    }
};

export const getUserSavedNotes = async (userId: string) => {
    if (!userId || userId === 'guest') return [];
    // Check Supabase first to avoid Firestore reads
    try {
        const sbHistory = await sbGetUserHistory(userId, 100);
        if (sbHistory && sbHistory.length > 0) return sbHistory;
    } catch (_) {}

    if (!auth?.currentUser) return [];
    try {
        const q = query(collection(db, "users", userId, "history"));
        const snapshot = await getDocs(q);
        if (!snapshot.empty) {
            return snapshot.docs.map(doc => doc.data());
        }
        return [];
    } catch(e: any) {
        if (e?.code === 'permission-denied' || e?.message?.includes('Missing or insufficient permissions')) {
            console.warn("[IIC] User saved notes history skipped (insufficient permissions).");
        } else {
            console.warn("Notice fetching user saved notes history:", e?.message || e);
        }
        return [];
    }
};

const _lastFirestoreStatusWrite = new Map<string, number>();
const FIRESTORE_STATUS_THROTTLE_MS = 10 * 60 * 1000; // Max 1 Firestore heartbeat write per 10 min

export const updateUserStatus = async (userId: string, time?: number, activity?: string) => {
     try {
        const nowIso = new Date().toISOString();
        const userRef = ref(rtdb, `users/${userId}`);

        const payload: any = { lastActiveTime: nowIso };
        if (activity) payload.currentActivity = activity;
        if (typeof time === "number") payload.dailyStudySeconds = time;

        // 1. Update RTDB for real-time listeners
        update(userRef, payload).catch(() => {});

        // 2. Offload status heartbeat to Supabase
        void sbSaveUserStatus(userId, payload);

        // 3. Throttle Firestore user doc heartbeat write (once every 10 minutes instead of every tick)
        const lastWrite = _lastFirestoreStatusWrite.get(userId) || 0;
        if (Date.now() - lastWrite >= FIRESTORE_STATUS_THROTTLE_MS) {
            _lastFirestoreStatusWrite.set(userId, Date.now());
            const docRef = doc(db, 'users', userId);
            setDoc(docRef, payload, { merge: true }).catch(() => {});
        }
    } catch (error: any) {
        const msg = String(error?.message || error || '');
        if (msg.includes('PERMISSION_DENIED') || msg.includes('Permission denied')) {
            return;
        }
        console.error("Error updating user status:", error);
    }
};

// 5. Custom Syllabus Sync (Supabase primary + RTDB/Firestore fallback)
export const saveCustomSyllabus = async (key: string, chapters: any[]) => {
    try {
        const sanitizedData = sanitizeForFirestore(chapters);
        const savedToSupabase = await sbSaveCustomSyllabus(key, sanitizedData);
        const promises: Promise<any>[] = [
            set(ref(rtdb, `custom_syllabus/${key}`), sanitizedData),
        ];
        if (savedToSupabase) {
            promises.push(Promise.resolve(true));
        } else {
            promises.push(setDoc(doc(db, "custom_syllabus", key), { chapters: sanitizedData }));
        }

        const results = await Promise.allSettled(promises);
        const anySuccess = results.some(r => r.status === 'fulfilled');
        const errors = results.filter(r => r.status === 'rejected').map((r: any) => r.reason);

        if (!anySuccess) {
            throw new Error(errors.map(e => e.message).join(' | ') || "All syllabus saves failed");
        } else if (errors.length > 0) {
            console.warn("Partial Syllabus Save Warning:", errors);
        }
    } catch (error) {
        console.error("Error saving syllabus:", error);
        throw error;
    }
};

export const deleteCustomSyllabus = async (key: string) => {
    try {
        const promises = [
            sbDeleteCustomSyllabus(key),
            remove(ref(rtdb, `custom_syllabus/${key}`)),
            deleteDoc(doc(db, "custom_syllabus", key))
        ];

        const results = await Promise.allSettled(promises);
        const anySuccess = results.some(r => r.status === 'fulfilled');
        const errors = results.filter(r => r.status === 'rejected').map((r: any) => r.reason);

        if (!anySuccess) {
            throw new Error(errors.map(e => e.message).join(' | ') || "All syllabus deletes failed");
        } else if (errors.length > 0) {
            console.warn("Partial Syllabus Delete Warning:", errors);
        }
    } catch(e) {
        console.error("Error deleting syllabus", e);
        throw e;
    }
};

export const getCustomSyllabus = async (key: string) => {
    try {
        const sbSyllabus = await sbGetCustomSyllabus(key);
        if (sbSyllabus) return sbSyllabus;
    } catch (_) {}

    try {
        // Try RTDB
        const snap = await get(ref(rtdb, `custom_syllabus/${key}`));
        if (snap.exists()) {
            const val = snap.val();
            if (Array.isArray(val)) void sbSaveCustomSyllabus(key, val);
            return val;
        }
    } catch(e) { console.warn("RTDB getCustomSyllabus failed:", e); }

    try {
        // Try Firestore
        const docSnap = await getDoc(doc(db, "custom_syllabus", key));
        if (docSnap.exists()) {
            const chapters = docSnap.data().chapters;
            if (Array.isArray(chapters)) void sbSaveCustomSyllabus(key, chapters);
            return chapters;
        }
    } catch(e) { console.error("Firestore getCustomSyllabus failed:", e); }

    return null;
};

// 6. Public Activity Feed (Live Results)
export const savePublicActivity = async (activity: any) => {
    try {
        const sanitized = sanitizeForFirestore(activity);
        const docId = `act_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;

        await set(ref(rtdb, `public_activity/${docId}`), sanitized);
        const savedToSupabase = await sbSavePublicActivity(docId, sanitized);
        if (!savedToSupabase) {
            await setDoc(doc(db, "public_activity", docId), sanitized);
        }
    } catch (e) { console.error("Error saving public activity:", e); }
};

export const subscribeToPublicActivity = (callback: (activities: any[]) => void) => {
    // Switch to RTDB for true realtime performance
    const q = rtdbQuery(ref(rtdb, "public_activity"), rtdbLimitToLast(50));
    return onValue(q, (snapshot) => {
        const data = snapshot.val();
        if (data) {
            const items = Object.values(data);
            // Sort by timestamp desc
            items.sort((a: any, b: any) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
            callback(items);
        } else {
            callback([]);
        }
    });
};

// 7. Universal Analysis Logs
export const saveUniversalAnalysis = async (log: any) => {
    try {
        const sanitized = sanitizeForFirestore(log);
        await set(ref(rtdb, `universal_analysis_logs/${log.id}`), sanitized);
        const savedToSupabase = await sbSaveUniversalAnalysis(log.id, sanitized);
        if (!savedToSupabase) {
            await setDoc(doc(db, "universal_analysis_logs", log.id), sanitized);
        }
    } catch (e) { console.error("Error saving analysis log:", e); }
};

export const subscribeToUniversalAnalysis = (callback: (logs: any[]) => void) => {
    const q = rtdbQuery(ref(rtdb, "universal_analysis_logs"), rtdbLimitToLast(100));
    return onValue(q, (snapshot) => {
        const data = snapshot.val();
        if (data) {
            const items = Object.values(data);
            items.sort((a: any, b: any) => new Date(b.date).getTime() - new Date(a.date).getTime());
            callback(items);
        } else {
            callback([]);
        }
    });
};

// 8b. Compare Analytics — tracks which topics students compare most
export const saveCompareAnalytic = async (query: string, hitCount: number) => {
    if (!query?.trim()) return;
    try {
        const docId = `cmp_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`;
        const entry = {
            id: docId,
            query: query.trim().toLowerCase(),
            displayQuery: query.trim(),
            hitCount,
            timestamp: new Date().toISOString(),
            ts: Date.now(),
        };
        await set(ref(rtdb, `compare_analytics/${docId}`), entry);
    } catch (e) { console.error("Error saving compare analytic:", e); }
};

export const subscribeToCompareAnalytics = (callback: (entries: any[]) => void) => {
    const q = rtdbQuery(ref(rtdb, "compare_analytics"), rtdbLimitToLast(200));
    return onValue(q, (snapshot) => {
        const data = snapshot.val();
        if (data) {
            callback(Object.values(data));
        } else {
            callback([]);
        }
    });
};

export const deleteCompareAnalyticsByQuery = async (queryKey: string) => {
    try {
        const snapshot = await get(ref(rtdb, 'compare_analytics'));
        if (!snapshot.exists()) return;
        const data = snapshot.val() as Record<string, any>;
        const deleteOps = Object.entries(data)
            .filter(([, entry]) => (entry.query || '').trim().toLowerCase() === queryKey)
            .map(([key]) => remove(ref(rtdb, `compare_analytics/${key}`)));
        await Promise.all(deleteOps);
    } catch (e) { console.error('Error deleting compare analytics:', e); }
};

// 8. AI Interactions Log (Supabase primary + RTDB user mirror)
export const saveAiInteraction = async (data: any) => {
    try {
        const sanitized = sanitizeForFirestore(data);
        const path = `ai_interactions/${data.userId}/${data.id}`;
        await set(ref(rtdb, path), sanitized);
        const savedToSupabase = await sbSaveAiInteraction(data.id, data.userId, sanitized);
        if (!savedToSupabase) {
            await setDoc(doc(db, "ai_interactions", data.id), sanitized);
        }
    } catch (e) { console.error("Error saving AI interaction:", e); }
};

export const subscribeToAiHistory = (userId: string, callback: (data: any[]) => void) => {
    const q = rtdbQuery(ref(rtdb, `ai_interactions/${userId}`), rtdbLimitToLast(100));
    return onValue(q, (snapshot) => {
        const data = snapshot.val();
        if (data) {
            const items = Object.values(data);
            items.sort((a: any, b: any) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
            callback(items);
        } else {
            callback([]);
        }
    });
};

export const subscribeToAllAiInteractions = (callback: (data: any[]) => void) => {
    let active = true;
    let firestoreUnsub: (() => void) | null = null;

    sbGetAllAiInteractions(50)
      .then((sbItems) => {
        if (!active) return;
        if (sbItems && sbItems.length > 0) {
            callback(sbItems);
            return;
        }
        const q = query(collection(db, "ai_interactions"), orderBy("timestamp", "desc"), limitToLast(50));
        firestoreUnsub = onSnapshot(
            q,
            (snapshot) => {
                if (!active) return;
                const items = snapshot.docs.map(doc => doc.data());
                callback(items);
            },
            (err) => {
                console.warn('[firebase] subscribeToAllAiInteractions error:', err?.code || err);
                if (active) callback([]);
            }
        );
      })
      .catch(() => {
        if (active) callback([]);
      });

    return () => {
        active = false;
        if (firestoreUnsub) firestoreUnsub();
    };
};

// 9. Secure Key Management
export const saveSecureKeys = async (keys: string[]) => {
    try {
        const sanitized = sanitizeForFirestore({ keys });
        // Firestore only (Secure)
        await setDoc(doc(db, "admin_secure", "apiKeys"), sanitized);
    } catch (e) { console.warn("Notice saving secure keys:", e); }
};

export const getSecureKeys = async () => {
    try {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            return [];
        }
        const docSnap = await getDoc(doc(db, "admin_secure", "apiKeys"));
        if (docSnap && docSnap.exists()) {
            return docSnap.data().keys || [];
        }
        return [];
    } catch (e: any) {
        const msg = String(e?.message || '');
        if (e?.code === 'unavailable' || msg.includes('offline') || msg.includes('client is offline')) {
            // Graceful fallback for offline mode without triggering console error alerts
            console.warn("Firestore offline while fetching secure keys (fallback active)");
        } else {
            console.warn("Could not fetch secure keys:", e);
        }
        return [];
    }
};

export const incrementApiUsage = async (keyIndex: number, type: 'PILOT' | 'STUDENT') => {
    try {
        const date = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
        const docRef = doc(db, "admin_stats", `api_usage_${date}`);
        
        const updates: any = {
            [`key_${keyIndex}`]: increment(1),
            total: increment(1)
        };
        
        if (type === 'PILOT') {
            updates.pilotCount = increment(1);
        } else {
            updates.studentCount = increment(1);
        }
        
        await setDoc(docRef, updates, { merge: true });
    } catch (e) {
        console.error("Error tracking API usage:", e);
    }
};

export const subscribeToApiUsage = (callback: (data: any) => void) => {
    const date = new Date().toISOString().split('T')[0];
    return onSnapshot(
        doc(db, "admin_stats", `api_usage_${date}`),
        (docSnap) => {
            if (docSnap.exists()) {
                callback(docSnap.data());
            } else {
                callback(null);
            }
        },
        (err) => {
            console.warn('[firebase] subscribeToApiUsage error:', err?.code || err);
            callback(null);
        }
    );
};

// 10. Demand Requests
export const saveDemand = async (userId: string, details: string) => {
    try {
        const id = `dem_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
        const request = {
            id,
            userId,
            details,
            timestamp: new Date().toISOString(),
            status: 'PENDING'
        };
        const sanitized = sanitizeForFirestore(request);
        await set(ref(rtdb, `demand_requests/${id}`), sanitized);
    } catch (e) { console.error("Error saving demand:", e); }
};

export const saveDemandRequest = async (request: any) => {
    try {
        const sanitized = sanitizeForFirestore(request);
        await set(ref(rtdb, `demand_requests/${request.id}`), sanitized);
        await setDoc(doc(db, "demand_requests", request.id), sanitized);
    } catch (e) { console.error("Error saving demand:", e); }
};

export const updateDemandStatus = async (demandId: string, status: string) => {
    try {
        await update(ref(rtdb, `demand_requests/${demandId}`), { status });
        await setDoc(doc(db, "demand_requests", demandId), { status }, { merge: true });
    } catch (e) { console.error("Error updating demand status:", e); }
};

// Check how many demands a user has submitted today
export const getUserTodayDemandCount = async (userId: string): Promise<number> => {
    try {
        const snapshot = await get(ref(rtdb, "demand_requests"));
        if (!snapshot.exists()) return 0;
        const todayStr = new Date().toISOString().slice(0, 10); // "YYYY-MM-DD"
        let count = 0;
        snapshot.forEach((child) => {
            const d = child.val();
            if (d.userId === userId && d.timestamp && d.timestamp.startsWith(todayStr)) {
                count++;
            }
        });
        return count;
    } catch (e) { console.error("Error counting demands:", e); return 0; }
};

// Find an existing PENDING demand with same subject+chapter (case-insensitive)
export const findDuplicateDemand = async (subjectName: string, chapterName: string): Promise<any | null> => {
    try {
        const snapshot = await get(ref(rtdb, "demand_requests"));
        if (!snapshot.exists()) return null;
        const subjectLower = subjectName.trim().toLowerCase();
        const chapterLower = chapterName.trim().toLowerCase();
        let match: any = null;
        snapshot.forEach((child) => {
            const d = child.val();
            if (
                (!d.status || d.status === 'PENDING') &&
                d.subjectName?.trim().toLowerCase() === subjectLower &&
                d.chapterName?.trim().toLowerCase() === chapterLower
            ) {
                match = d;
            }
        });
        return match;
    } catch (e) { console.error("Error finding duplicate demand:", e); return null; }
};

// Increment the report count on an existing duplicate demand
export const incrementDemandReportCount = async (demandId: string): Promise<void> => {
    try {
        await update(ref(rtdb, `demand_requests/${demandId}`), {
            reportCount: increment(1),
            lastReportedAt: new Date().toISOString(),
        });
        await setDoc(doc(db, "demand_requests", demandId), {
            reportCount: increment(1),
            lastReportedAt: new Date().toISOString(),
        }, { merge: true });
    } catch (e) { console.error("Error incrementing demand count:", e); }
};

export const subscribeToDemands = (callback: (requests: any[]) => void) => {
    const q = rtdbQuery(ref(rtdb, "demand_requests"), rtdbLimitToLast(200));
    return onValue(q, (snapshot) => {
        const data = snapshot.val();
        if (data) {
            const items = Object.values(data);
            items.sort((a: any, b: any) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
            callback(items);
        } else {
            callback([]);
        }
    });
};

// 11. Support Chat (per-user private)
export const sendSupportMessage = async (msg: any) => {
    try {
        const sanitized = sanitizeForFirestore(msg);
        await set(ref(rtdb, `chat/dm/${msg.userId}/${msg.id}`), sanitized);
    } catch (e) { console.error("Error sending support message:", e); }
};

export const subscribeSupportChat = (userId: string, callback: (msgs: any[]) => void) => {
    const q = rtdbQuery(ref(rtdb, `chat/dm/${userId}`), rtdbLimitToLast(100));
    return onValue(q, (snapshot) => {
        const data = snapshot.val();
        if (data) {
            const items = Object.entries(data).map(([k, v]: any) => ({ id: k, ...v }));
            items.sort((a: any, b: any) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
            callback(items);
        } else {
            callback([]);
        }
    });
};

// 12. Global Chat
export const sendGlobalMessage = async (msg: any) => {
    try {
        const sanitized = sanitizeForFirestore(msg);
        await set(ref(rtdb, `chat/universal/${msg.id}`), sanitized);
    } catch (e) { console.error("Error sending global message:", e); }
};

export const subscribeGlobalChat = (callback: (msgs: any[]) => void) => {
    const q = rtdbQuery(ref(rtdb, "chat/universal"), rtdbLimitToLast(100));
    return onValue(q, (snapshot) => {
        const data = snapshot.val();
        if (data) {
            const items = Object.entries(data).map(([k, v]: any) => ({ id: k, ...v }));
            items.sort((a: any, b: any) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
            callback(items);
        } else {
            callback([]);
        }
    });
};

export const deleteGlobalMessage = async (msgId: string) => {
    try {
        await remove(ref(rtdb, `chat/universal/${msgId}`));
    } catch (e) { console.error("Error deleting global message:", e); }
};

export const deleteSupportMessage = async (userId: string, msgId: string) => {
    try {
        await remove(ref(rtdb, `chat/dm/${userId}/${msgId}`));
    } catch (e) { console.error("Error deleting support message:", e); }
};

// Admin: get all support threads (list of user IDs who have DMs)
export const subscribeAllSupportThreads = (callback: (threads: any[]) => void) => {
    return onValue(ref(rtdb, "chat/dm"), (snapshot) => {
        const data = snapshot.val();
        if (data) {
            const threads = Object.entries(data).map(([userId, msgs]: any) => {
                const msgList = Object.values(msgs || {}) as any[];
                msgList.sort((a: any, b: any) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
                const last = msgList[0];
                return { userId, lastMessage: last, unreadCount: msgList.filter((m: any) => !m.readByAdmin).length };
            });
            threads.sort((a, b) => new Date((b.lastMessage?.timestamp) || 0).getTime() - new Date((a.lastMessage?.timestamp) || 0).getTime());
            callback(threads);
        } else {
            callback([]);
        }
    });
};

// ── THEME & ANIMATION BUILDER ────────────────────────────────────────────────

export const saveUserTheme = async (userId: string, theme: any) => {
    try {
        await setDoc(doc(db, 'user_themes', userId), sanitizeForFirestore({ ...theme, userId, updatedAt: new Date().toISOString() }), { merge: true });
    } catch (e) { console.error('saveUserTheme error:', e); }
};

export const saveUserAnimation = async (userId: string, anim: any) => {
    try {
        await setDoc(doc(db, 'user_animations', userId), sanitizeForFirestore({ ...anim, userId, updatedAt: new Date().toISOString() }), { merge: true });
    } catch (e) { console.error('saveUserAnimation error:', e); }
};

export const publishTheme = async (theme: any) => {
    try {
        await setDoc(doc(db, 'published_themes', theme.id), sanitizeForFirestore({ ...theme, publishedAt: new Date().toISOString() }), { merge: true });
    } catch (e) { console.error('publishTheme error:', e); }
};

export const publishAnimation = async (anim: any) => {
    try {
        await setDoc(doc(db, 'published_animations', anim.id), sanitizeForFirestore({ ...anim, publishedAt: new Date().toISOString() }), { merge: true });
    } catch (e) { console.error('publishAnimation error:', e); }
};

export const subscribePublishedThemes = (callback: (items: any[]) => void) => {
    return onSnapshot(
        collection(db, 'published_themes'),
        (snap) => {
            const items = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            items.sort((a: any, b: any) => (b.likes || 0) - (a.likes || 0));
            callback(items);
        },
        (err) => {
            console.warn('[firebase] subscribePublishedThemes error:', err?.code || err);
            callback([]);
        }
    );
};

export const subscribePublishedAnimations = (callback: (items: any[]) => void) => {
    return onSnapshot(
        collection(db, 'published_animations'),
        (snap) => {
            const items = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            items.sort((a: any, b: any) => (b.likes || 0) - (a.likes || 0));
            callback(items);
        },
        (err) => {
            console.warn('[firebase] subscribePublishedAnimations error:', err?.code || err);
            callback([]);
        }
    );
};

export const likePublishedTheme = async (themeId: string, userId: string) => {
    try {
        const ref2 = doc(db, 'published_themes', themeId);
        const snap = await getDoc(ref2);
        if (!snap.exists()) return;
        const data = snap.data();
        const likedBy: string[] = data.likedBy || [];
        if (likedBy.includes(userId)) return;
        await updateDoc(ref2, { likes: (data.likes || 0) + 1, likedBy: [...likedBy, userId] });
    } catch (e) { console.error('likePublishedTheme error:', e); }
};

export const likePublishedAnimation = async (animId: string, userId: string) => {
    try {
        const ref2 = doc(db, 'published_animations', animId);
        const snap = await getDoc(ref2);
        if (!snap.exists()) return;
        const data = snap.data();
        const likedBy: string[] = data.likedBy || [];
        if (likedBy.includes(userId)) return;
        await updateDoc(ref2, { likes: (data.likes || 0) + 1, likedBy: [...likedBy, userId] });
    } catch (e) { console.error('likePublishedAnimation error:', e); }
};

// ─────────────────────────────────────────────────────────────────
// COMPRE BOOK NOTES  (separate Firestore docs per book, auto-chunks
// when a document approaches the 1 MB Firestore limit)
// ─────────────────────────────────────────────────────────────────
const COMPRE_NOTES_MAX_BYTES = 900 * 1024; // 900 KB safety margin

export interface CompreNote {
  id: string;
  pageNumber: string;
  notes: string;
  chunkNotes?: string;
  htmlNotes?: string;
  topicName?: string;
  groupId?: string;
  subject?: string;
  mcqs?: { question: string; options: string[]; answer: number }[];
  videoUrl?: string;
  audioUrl?: string;
  createdAt: string;
}

interface CompreBookNotesDoc {
  bookId: string;
  bookName: string;
  notes: CompreNote[];
  chunkCount: number;
  updatedAt: string;
}

function makeBookDocId(bookId: string, chunk: number): string {
  return chunk <= 1 ? bookId : `${bookId}_${chunk}`;
}

export const getCompreBookNotes = async (bookId: string): Promise<CompreNote[]> => {
  try {
    const baseSnap = await getDoc(doc(db, 'compre_notes', bookId));
    if (baseSnap.exists()) {
      const base = baseSnap.data() as CompreBookNotesDoc;
      const all: CompreNote[] = [...(base.notes || [])];
      const chunks = base.chunkCount || 1;
      for (let i = 2; i <= chunks; i++) {
        const chSnap = await getDoc(doc(db, 'compre_notes', makeBookDocId(bookId, i)));
        if (chSnap.exists()) all.push(...((chSnap.data() as CompreBookNotesDoc).notes || []));
      }
      return all.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    }
  } catch (e) { console.warn('[getCompreBookNotes] Firestore failed, trying RTDB:', e); }
  try {
    const snap = await get(ref(rtdb, `compre_notes/${bookId}`));
    if (snap.exists()) {
      const data = snap.val();
      return ((data.notes || []) as CompreNote[]).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    }
  } catch (e) { console.error('[getCompreBookNotes] RTDB also failed:', e); }
  return [];
};

export const addCompreBookNote = async (bookId: string, bookName: string, note: CompreNote): Promise<void> => {
  const now = new Date().toISOString();
  let firestoreOk = false;
  try {
    const baseRef = doc(db, 'compre_notes', bookId);
    const baseSnap = await getDoc(baseRef);
    let base: CompreBookNotesDoc = baseSnap.exists()
      ? (baseSnap.data() as CompreBookNotesDoc)
      : { bookId, bookName, notes: [], chunkCount: 1, updatedAt: '' };

    const chunks = base.chunkCount || 1;
    const lastChunkId = makeBookDocId(bookId, chunks);
    const lastRef = chunks === 1 ? baseRef : doc(db, 'compre_notes', lastChunkId);
    const lastSnap = chunks === 1 ? baseSnap : await getDoc(lastRef);
    const lastData: CompreBookNotesDoc = (lastSnap.exists() ? lastSnap.data() : { bookId, bookName, notes: [], chunkCount: chunks, updatedAt: '' }) as CompreBookNotesDoc;

    const testNotes = [...(lastData.notes || []), note];
    const estimatedSize = new Blob([JSON.stringify({ ...lastData, notes: testNotes })]).size;

    if (estimatedSize > COMPRE_NOTES_MAX_BYTES) {
      const newChunk = chunks + 1;
      const newRef = doc(db, 'compre_notes', makeBookDocId(bookId, newChunk));
      await setDoc(newRef, sanitizeForFirestore({ bookId, bookName, notes: [note], chunkCount: newChunk, updatedAt: now }));
      await setDoc(baseRef, sanitizeForFirestore({ ...base, chunkCount: newChunk, updatedAt: now }));
    } else {
      await setDoc(lastRef, sanitizeForFirestore({ ...lastData, notes: testNotes, updatedAt: now }));
      if (chunks > 1) await setDoc(baseRef, sanitizeForFirestore({ ...base, updatedAt: now }), { merge: true });
    }
    firestoreOk = true;
  } catch (e: any) {
    console.warn('[addCompreBookNote] Firestore failed, trying RTDB fallback:', e?.message || e?.code || e);
  }
  try {
    const snap = await get(ref(rtdb, `compre_notes/${bookId}`));
    const existing = snap.exists() ? (snap.val() as { bookId: string; bookName: string; notes: CompreNote[]; updatedAt: string }) : { bookId, bookName, notes: [], updatedAt: '' };
    const updatedNotes = [...(existing.notes || []).filter((n: CompreNote) => n.id !== note.id), note];
    await set(ref(rtdb, `compre_notes/${bookId}`), { bookId, bookName, notes: updatedNotes, updatedAt: now });
  } catch (rtdbErr: any) {
    console.error('[addCompreBookNote] RTDB also failed:', rtdbErr?.message || rtdbErr?.code);
    if (!firestoreOk) throw new Error(rtdbErr?.message || rtdbErr?.code || 'Save failed on all backends');
  }
};

export const deleteCompreBookNote = async (bookId: string, noteId: string): Promise<void> => {
  const now = new Date().toISOString();
  let firestoreOk = false;
  try {
    const baseRef = doc(db, 'compre_notes', bookId);
    const baseSnap = await getDoc(baseRef);
    if (baseSnap.exists()) {
      const base = baseSnap.data() as CompreBookNotesDoc;
      const chunks = base.chunkCount || 1;
      const baseNotes = base.notes || [];
      if (baseNotes.some((n: CompreNote) => n.id === noteId)) {
        await setDoc(baseRef, sanitizeForFirestore({ ...base, notes: baseNotes.filter((n: CompreNote) => n.id !== noteId), updatedAt: now }));
        firestoreOk = true;
      } else {
        for (let i = 2; i <= chunks; i++) {
          const cRef = doc(db, 'compre_notes', makeBookDocId(bookId, i));
          const cSnap = await getDoc(cRef);
          if (cSnap.exists()) {
            const cData = cSnap.data() as CompreBookNotesDoc;
            if ((cData.notes || []).some((n: CompreNote) => n.id === noteId)) {
              await setDoc(cRef, sanitizeForFirestore({ ...cData, notes: (cData.notes || []).filter((n: CompreNote) => n.id !== noteId), updatedAt: now }));
              firestoreOk = true;
              break;
            }
          }
        }
      }
    }
  } catch (e) { console.warn('[deleteCompreBookNote] Firestore failed, trying RTDB:', e); }
  try {
    const snap = await get(ref(rtdb, `compre_notes/${bookId}`));
    if (snap.exists()) {
      const data = snap.val();
      const updatedNotes = (data.notes || []).filter((n: CompreNote) => n.id !== noteId);
      await set(ref(rtdb, `compre_notes/${bookId}`), { ...data, notes: updatedNotes, updatedAt: now });
    }
  } catch (rtdbErr) {
    console.error('[deleteCompreBookNote] RTDB also failed:', rtdbErr);
    if (!firestoreOk) throw rtdbErr;
  }
};

export const updateCompreBookNote = async (bookId: string, noteId: string, updatedNote: CompreNote): Promise<void> => {
  const now = new Date().toISOString();
  let firestoreOk = false;
  try {
    const baseRef = doc(db, 'compre_notes', bookId);
    const baseSnap = await getDoc(baseRef);
    if (baseSnap.exists()) {
      const base = baseSnap.data() as CompreBookNotesDoc;
      const chunks = base.chunkCount || 1;
      const baseNotes = base.notes || [];
      if (baseNotes.some((n: CompreNote) => n.id === noteId)) {
        await setDoc(baseRef, sanitizeForFirestore({ ...base, notes: baseNotes.map((n: CompreNote) => n.id === noteId ? updatedNote : n), updatedAt: now }));
        firestoreOk = true;
      } else {
        for (let i = 2; i <= chunks; i++) {
          const cRef = doc(db, 'compre_notes', makeBookDocId(bookId, i));
          const cSnap = await getDoc(cRef);
          if (cSnap.exists()) {
            const cData = cSnap.data() as CompreBookNotesDoc;
            if ((cData.notes || []).some((n: CompreNote) => n.id === noteId)) {
              await setDoc(cRef, sanitizeForFirestore({ ...cData, notes: (cData.notes || []).map((n: CompreNote) => n.id === noteId ? updatedNote : n), updatedAt: now }));
              firestoreOk = true;
              break;
            }
          }
        }
      }
    }
  } catch (e) { console.warn('[updateCompreBookNote] Firestore failed, trying RTDB:', e); }
  try {
    const snap = await get(ref(rtdb, `compre_notes/${bookId}`));
    if (snap.exists()) {
      const data = snap.val();
      const updatedNotes = (data.notes || []).map((n: CompreNote) => n.id === noteId ? updatedNote : n);
      await set(ref(rtdb, `compre_notes/${bookId}`), { ...data, notes: updatedNotes, updatedAt: now });
    } else if (!firestoreOk) {
      throw new Error('Note not found in any backend');
    }
  } catch (rtdbErr: any) {
    console.error('[updateCompreBookNote] RTDB also failed:', rtdbErr);
    if (!firestoreOk) throw new Error(rtdbErr?.message || 'Update failed on all backends');
  }
};

// ── APP FEEDBACK ──────────────────────────────────────────────────────────
import type { AppFeedbackEntry } from './types';

export const saveAppFeedback = async (entry: AppFeedbackEntry): Promise<void> => {
  try {
    await setDoc(doc(db, 'app_feedback', entry.id), entry);
  } catch (e) {
    console.error('[saveAppFeedback] Firestore failed:', e);
    throw e;
  }
};

export const getAppFeedbacks = async (): Promise<AppFeedbackEntry[]> => {
  try {
    const q = query(collection(db, 'app_feedback'), orderBy('submittedAt', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data() as AppFeedbackEntry);
  } catch (e) {
    console.error('[getAppFeedbacks] failed:', e);
    return [];
  }
};

// ─── Daily Challenge Leaderboard ─────────────────────────────────────────────

export interface DailyChallengeEntry {
    userId: string;
    userName: string;
    classLevel: string;
    score: number;          // correct answers
    totalQuestions: number;
    percentage: number;     // 0-100
    timeTakenSeconds: number;
    submittedAt: string;    // ISO
    date: string;           // YYYY-MM-DD
}

/** Save (or overwrite) a user's daily challenge score for a given date. */
export const saveDailyChallengeScore = async (entry: DailyChallengeEntry): Promise<void> => {
    try {
        const dateKey = `${entry.date}_${entry.classLevel}`;
        await setDoc(
            doc(db, 'daily_challenge_leaderboard', dateKey, 'scores', entry.userId),
            sanitizeForFirestore(entry)
        );
    } catch (e) { console.error('saveDailyChallengeScore error:', e); }
};

/** Fetch all entries for a date + class, sorted by percentage desc.
 *  Returns the full sorted list so the caller can find any user's rank. */
export const getDailyChallengeLeaderboard = async (
    date: string,
    classLevel: string
): Promise<DailyChallengeEntry[]> => {
    try {
        const dateKey = `${date}_${classLevel}`;
        const snap = await getDocs(collection(db, 'daily_challenge_leaderboard', dateKey, 'scores'));
        if (snap.empty) return [];
        const entries = snap.docs.map(d => d.data() as DailyChallengeEntry);
        // Primary sort: percentage desc; secondary: timeTaken asc (faster = better)
        entries.sort((a, b) =>
            b.percentage !== a.percentage
                ? b.percentage - a.percentage
                : a.timeTakenSeconds - b.timeTakenSeconds
        );
        return entries;
    } catch (e) {
        console.error('getDailyChallengeLeaderboard error:', e);
        return [];
    }
};

export { app, db, rtdb, auth };

export const updateUserUID = async (oldUid: string, newUid: string, userData: any) => {
    try {
        // 1. Copy core to new UID in Firestore
        await setDoc(doc(db, "users", newUid), { ...userData, id: newUid }, { merge: true });

        // 2. Fetch bulky data from old UID
        const bulkySnap = await getDoc(doc(db, "user_data", oldUid)).catch(() => null);
        if (bulkySnap && bulkySnap.exists()) {
            // Copy to new UID
            await setDoc(doc(db, "user_data", newUid), bulkySnap.data(), { merge: true });
            // Delete old bulky data
            await deleteDoc(doc(db, "user_data", oldUid)).catch(() => {});
        }

        // 3. Delete old core
        await deleteDoc(doc(db, "users", oldUid)).catch(() => {});
        await set(ref(rtdb, `users/${oldUid}`), null).catch(() => {});

        // 4. Save to RTDB
        await set(ref(rtdb, `users/${newUid}`), { ...userData, id: newUid }).catch(() => {});

        return true;
    } catch (e) {
        console.error("Error migrating UID:", e);
        return false;
    }
};

// ── Admin Important Highlights — shared, visible to ALL users ────────────────
// Admin stars a topic → saved in Realtime Database (RTDB) → all users see
// an orange background on those points in ChunkedNotesReader in real-time.
// RTDB path: admin_highlights/{noteKey}/topics  (string[])
// Using RTDB instead of Firestore so regular users can read without
// needing special Firestore security-rule grants.

export const saveAdminMark2Topics = async (noteKey: string, topics: string[]): Promise<void> => {
    if (!noteKey) return;
    try {
        const safeKey = noteKey.replace(/[.#$[\]]/g, '_');
        await set(ref(rtdb, `admin_highlights/${safeKey}`), { topics, updatedAt: new Date().toISOString() });
    } catch (e) {
        console.error('[AdminHighlight] Error saving:', e);
    }
};

export const subscribeAdminMark2Topics = (
    noteKey: string,
    callback: (topics: string[]) => void
): (() => void) => {
    if (!noteKey) { callback([]); return () => {}; }
    const safeKey = noteKey.replace(/[.#$[\]]/g, '_');
    const unsubFn = onValue(
        ref(rtdb, `admin_highlights/${safeKey}`),
        (snap) => {
            if (snap.exists()) {
                callback((snap.val()?.topics as string[]) || []);
            } else {
                callback([]);
            }
        },
        () => callback([])
    );
    return unsubFn;
};

// ── Admin control: lock/unlock user Important Mark button ────────────────────
// When userMarkLocked = true, regular users cannot star/mark notes.
// Stored globally in Firestore so all users are affected in real-time.
// Collection: admin_settings / Document: important_mark / Field: userMarkLocked

// ── 12. Global Suggestions & Corrections ──────────────────────────────────

export const saveSuggestion = async (s: { id: string; text: string; imageUrl?: string; uid: string; userName: string; userBoard?: string; createdAt: string; lessonTitle?: string; pageNo?: string; mode?: 'reading' | 'writing' | 'mcq'; subject?: string; classLevel?: string; chapterKey?: string; pointsData?: { index: number; originalText: string }[]; mcqId?: string; mcqQuestion?: string; mcqOptions?: string[]; mcqCurrentAnswer?: number; }): Promise<void> => {
    try {
        const payload: Record<string, unknown> = { ...s, likes: 0, dislikes: 0, likedBy: {}, dislikedBy: {}, status: 'open', adminReply: '', adminReplyAt: '' };
        Object.keys(payload).forEach(k => payload[k] === undefined && delete payload[k]);
        await set(ref(rtdb, `suggestions/${s.id}`), payload);
    } catch (e) {
        console.error('[Suggestions] saveSuggestion error:', e);
        throw e;
    }
};

// Apply admin-approved corrections directly to the note content in chapter data.
// corrections: array of { originalText, correctedText } — each original line in the
// notes string is found and replaced with correctedText.
// Returns the total number of lines that were actually replaced.
export const applyNoteCorrection = async (
    chapterKey: string,
    corrections: { originalText: string; correctedText: string }[]
): Promise<number> => {
    // Guard: reject empty/invalid key
    if (!chapterKey || typeof chapterKey !== 'string' || chapterKey.trim() === '') {
        throw new Error('[applyNoteCorrection] chapterKey is empty or invalid');
    }
    // Guard: reject empty corrections list
    const validCorrections = corrections.filter(c => c.originalText.trim() && c.correctedText.trim());
    if (validCorrections.length === 0) {
        throw new Error('[applyNoteCorrection] No valid corrections provided');
    }

    // Normalize a raw note line for comparison:
    // strips leading bullets (-, •, *, ·), numbered markers (1. / 1) / (1)), and whitespace.
    // Mirrors the cleaning splitIntoTopics does before displaying topic text:
    //   1. Strip markdown bold markers (**...**)
    //   2. Strip one leading bullet / numbered prefix
    //   3. Collapse whitespace
    const normalizeLine = (s: string): string =>
        s.replace(/\*\*([^*]+)\*\*/g, '$1')                       // strip **bold**
         .replace(/^\s*(\d+[.)]\s*|\(\d+\)\s*|[-•*·]\s*)/, '')   // strip leading bullet/number
         .trim()
         .replace(/\s+/g, ' ');

    let totalReplaced = 0;

    // Helper: replace matching lines in a multi-line notes string; returns [newString, replacedCount]
    // ULTRA-FAST: 0 ReDoS regex, deterministic linear O(N) execution in < 1ms on 100KB notes
    const applyToString = (raw: string): [string, number] => {
        if (!raw || typeof raw !== 'string') return [raw, 0];
        let replaced = 0;
        let result = raw;

        // ── Pass 0: Direct exact substring match (instantaneous O(1)) ──────────
        for (const { originalText, correctedText } of validCorrections) {
            const trimmedOrig = originalText.trim();
            if (trimmedOrig && result.includes(trimmedOrig)) {
                result = result.replaceAll(trimmedOrig, correctedText.trim());
                replaced++;
            }
        }
        if (replaced > 0) return [result, replaced];

        // ── Pass 1: Line-by-line normalized match (preserves leading prefix) ──────
        const lines = result.split('\n');
        let lineReplaced = false;
        const updatedLines = lines.map(line => {
            const lineNorm = normalizeLine(line);
            if (!lineNorm) return line;

            for (const { originalText, correctedText } of validCorrections) {
                const origNorm = normalizeLine(originalText);
                if (origNorm && lineNorm === origNorm) {
                    // Preserve any leading prefix (bullets, numbers, whitespace)
                    const prefix = line.match(/^(\s*(?:\*\*)?(?:\d+[.)]\s*|\(\d+\)\s*|[-•*·]\s*)(?:\*\*)?)/)?.[1] ?? '';
                    replaced++;
                    lineReplaced = true;
                    return prefix + correctedText.trim();
                }
            }
            return line;
        });

        if (lineReplaced) return [updatedLines.join('\n'), replaced];

        // ── Pass 2: Fast word-sequence match (safe linear scan, NO ReDoS) ──
        // Matches sentences across differences in whitespace or markdown formatting
        for (const { originalText, correctedText } of validCorrections) {
            const origNorm = normalizeLine(originalText);
            if (!origNorm) continue;

            const words = origNorm.split(' ').filter(w => w.length > 0);
            if (words.length === 0) continue;

            // Safe word pattern: words separated ONLY by whitespace or markdown markers (*, _)
            // NEVER use [\s\S]{0,10} which causes catastrophic exponential backtracking!
            const escapedWords = words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
            const safePattern = new RegExp(escapedWords.join('[\\s*_]+'), 'i');

            const match = safePattern.exec(result);
            if (match) {
                result = result.slice(0, match.index) + correctedText.trim() + result.slice(match.index + match[0].length);
                replaced++;
            }
        }

        return [result, replaced];
    };

    // ── Lucent entry path: key = "lucent_{entryId}_p{pageIndex}"
    //    e.g. "lucent_1781671903663_p0"  →  entryId="1781671903663", pageIndex=0
    //    e.g. "lucent_lucent-1781671903663_p2" → entryId="lucent-1781671903663", pageIndex=2
    //    The suffix is always "_p" followed by digits at the END.
    const lucentMatch = chapterKey.match(/^lucent_(.+)_p(\d+)$/);
    if (lucentMatch) {
        const entryId = lucentMatch[1];         // raw entry.id as stored in Firebase
        const pageIndex = parseInt(lucentMatch[2], 10);  // index into entry.pages[]

        // Fetch entry from RTDB first, fall back to Firestore
        let entryData: any = null;
        try {
            const snap = await get(ref(rtdb, `lucent_entries/${entryId}`));
            if (snap.exists()) entryData = snap.val();
        } catch (e) {
            console.warn('[applyNoteCorrection] RTDB fetch failed for lucent entry:', e);
        }
        if (!entryData) {
            try {
                const snap = await getDoc(doc(db, 'lucent_entries', entryId));
                if (snap.exists()) entryData = snap.data();
            } catch (e) {
                console.warn('[applyNoteCorrection] Firestore fetch failed for lucent entry:', e);
            }
        }
        if (!entryData) throw new Error(`[applyNoteCorrection] Lucent entry not found: ${entryId}`);

        const pages: any[] = Array.isArray(entryData.pages) ? entryData.pages : [];
        if (pageIndex < 0 || pageIndex >= pages.length) {
            throw new Error(`[applyNoteCorrection] Page index ${pageIndex} out of range (entry has ${pages.length} pages)`);
        }

        // Apply corrections to all text fields of the target page
        const page = { ...pages[pageIndex] };
        for (const field of ['content', 'chunkNotes', 'htmlNotes'] as const) {
            if (typeof page[field] === 'string') {
                const [newVal, cnt] = applyToString(page[field]);
                page[field] = newVal;
                totalReplaced += cnt;
            }
        }

        if (totalReplaced === 0) return 0;

        const updatedPages = [...pages];
        updatedPages[pageIndex] = page;
        const updatedEntry = { ...entryData, pages: updatedPages };

        await Promise.allSettled([
            set(ref(rtdb, `lucent_entries/${entryId}`), updatedEntry),
            setDoc(doc(db, 'lucent_entries', entryId), updatedEntry),
        ]);
        return totalReplaced;
    }

    // ── Homework/Competition entry path: key = "hw_{entryId}" ─────────────────
    //    e.g. "hw_abc123" → fetch from homework_entries/abc123
    if (chapterKey.startsWith('hw_')) {
        const entryId = chapterKey.slice(3); // strip "hw_"
        if (!entryId) throw new Error('[applyNoteCorrection] hw_ key has no entryId');

        let entryData: any = null;
        try {
            const snap = await get(ref(rtdb, `homework_entries/${entryId}`));
            if (snap.exists()) entryData = snap.val();
        } catch (e) {
            console.warn('[applyNoteCorrection] RTDB fetch failed for hw entry:', e);
        }
        if (!entryData) {
            try {
                const snap = await getDoc(doc(db, 'homework_entries', entryId));
                if (snap.exists()) entryData = snap.data();
            } catch (e) {
                console.warn('[applyNoteCorrection] Firestore fetch failed for hw entry:', e);
            }
        }
        if (!entryData) throw new Error(`[applyNoteCorrection] Homework entry not found: ${entryId}`);

        const updated = { ...entryData };
        for (const field of ['notes', 'chunkNotes', 'htmlNotes'] as const) {
            if (typeof updated[field] === 'string') {
                const [newVal, cnt] = applyToString(updated[field]);
                updated[field] = newVal;
                totalReplaced += cnt;
            }
        }

        if (totalReplaced === 0) return 0;

        await Promise.allSettled([
            set(ref(rtdb, `homework_entries/${entryId}`), updated),
            setDoc(doc(db, 'homework_entries', entryId), updated),
        ]);
        return totalReplaced;
    }

    // ── Standard chapter key path (Fast Cache & RTDB first) ──────────────────
    let data: any = CHAPTER_MEM_CACHE.get(chapterKey);
    if (!data) {
        try {
            data = await storage.getItem(chapterKey);
            if (data) _memCachePut(chapterKey, data);
        } catch {}
    }
    if (!data) {
        try {
            const snap = await get(ref(rtdb, `content_data/${chapterKey}`));
            if (snap.exists()) {
                data = snap.val();
                _memCachePut(chapterKey, data);
            }
        } catch (e) {
            console.warn('[applyNoteCorrection] RTDB fetch failed, falling back:', e);
        }
    }
    if (!data) {
        data = await getChapterData(chapterKey);
    }
    if (!data) throw new Error(`[applyNoteCorrection] Chapter data not found for key: ${chapterKey}`);

    const updated = { ...data };
    const noteFields = ['freeNotes', 'premiumNotes', 'chunkNotes', 'teachingStrategyNotes', 'content'] as const;
    for (const field of noteFields) {
        if (typeof (updated as any)[field] === 'string') {
            const [newVal, cnt] = applyToString((updated as any)[field]);
            (updated as any)[field] = newVal;
            totalReplaced += cnt;
        }
    }
    // Also handle topicNotes array (array of { notes: string, ... })
    if (Array.isArray(updated.topicNotes)) {
        updated.topicNotes = updated.topicNotes.map((tn: any) => {
            if (tn && typeof tn.notes === 'string') {
                const [newNotes, cnt] = applyToString(tn.notes);
                totalReplaced += cnt;
                return { ...tn, notes: newNotes };
            }
            return tn;
        });
    }

    if (totalReplaced === 0) {
        // Don't save if nothing changed — avoid a no-op write
        return 0;
    }
    await saveChapterData(chapterKey, updated);
    return totalReplaced;
};

// Apply admin-approved MCQ answer correction directly to Lucent or Homework entry in Firebase.
// chapterKey: "lucent_ENTRYID_pPAGEINDEX" or "hw_ENTRYID"
// mcqId: the MCQ's id field (used to find the exact MCQ in the page/entry)
// newCorrectAnswer: 0-based index of the correct option
export const applyMcqCorrection = async (
    chapterKey: string,
    mcqId: string,
    newCorrectAnswer: number,
    mcqQuestion?: string,
): Promise<boolean> => {
    if (!chapterKey || typeof chapterKey !== 'string' || chapterKey.trim() === '') {
        throw new Error('[applyMcqCorrection] chapterKey is empty or invalid');
    }
    if (newCorrectAnswer < 0) {
        throw new Error('[applyMcqCorrection] newCorrectAnswer must be >= 0');
    }

    // ── Lucent entry ──────────────────────────────────────────────────────────
    const lucentMatch = chapterKey.match(/^lucent_(.+)_p(\d+)$/);
    if (lucentMatch) {
        const entryId = lucentMatch[1];
        const pageIndex = parseInt(lucentMatch[2], 10);

        let entryData: any = null;
        try {
            const snap = await get(ref(rtdb, `lucent_entries/${entryId}`));
            if (snap.exists()) entryData = snap.val();
        } catch (e) {
            console.warn('[applyMcqCorrection] RTDB fetch failed for lucent entry:', e);
        }
        if (!entryData) {
            try {
                const d = await getDoc(doc(db, 'lucent_entries', entryId));
                if (d.exists()) entryData = d.data();
            } catch (e) {
                console.warn('[applyMcqCorrection] Firestore fetch failed for lucent entry:', e);
            }
        }
        if (!entryData) throw new Error(`[applyMcqCorrection] Lucent entry not found: ${entryId}`);

        const pages: any[] = Array.isArray(entryData.pages) ? [...entryData.pages] : [];
        if (pageIndex >= pages.length) throw new Error(`[applyMcqCorrection] Page index ${pageIndex} out of bounds`);

        const page = { ...pages[pageIndex] };
        const mcqs: any[] = Array.isArray(page.mcqs) ? [...page.mcqs] : [];
        let mcqIdx = mcqId ? mcqs.findIndex((m: any) => String(m.id) === String(mcqId)) : -1;
        if (mcqIdx === -1 && mcqQuestion) {
            mcqIdx = mcqs.findIndex((m: any) => (m.question || '').trim() === mcqQuestion.trim());
        }
        if (mcqIdx === -1) throw new Error(`[applyMcqCorrection] MCQ not found on page ${pageIndex}`);

        mcqs[mcqIdx] = { ...mcqs[mcqIdx], correctAnswer: newCorrectAnswer };
        pages[pageIndex] = { ...page, mcqs };
        const updated = { ...entryData, pages };

        await set(ref(rtdb, `lucent_entries/${entryId}`), updated);
        try { await setDoc(doc(db, 'lucent_entries', entryId), updated); } catch {}
        return true;
    }

    // ── Homework entry ────────────────────────────────────────────────────────
    const hwMatch = chapterKey.match(/^hw_(.+)$/);
    if (hwMatch) {
        const entryId = hwMatch[1];

        let entryData: any = null;
        try {
            const snap = await get(ref(rtdb, `homework_entries/${entryId}`));
            if (snap.exists()) entryData = snap.val();
        } catch (e) {
            console.warn('[applyMcqCorrection] RTDB fetch failed for hw entry:', e);
        }
        if (!entryData) {
            try {
                const d = await getDoc(doc(db, 'homework_entries', entryId));
                if (d.exists()) entryData = d.data();
            } catch (e) {
                console.warn('[applyMcqCorrection] Firestore fetch failed for hw entry:', e);
            }
        }
        if (!entryData) throw new Error(`[applyMcqCorrection] Homework entry not found: ${entryId}`);

        const mcqs: any[] = Array.isArray(entryData.parsedMcqs) ? [...entryData.parsedMcqs] : [];
        let mcqIdx = mcqId ? mcqs.findIndex((m: any) => String(m.id) === String(mcqId)) : -1;
        if (mcqIdx === -1 && mcqQuestion) {
            mcqIdx = mcqs.findIndex((m: any) => (m.question || '').trim() === mcqQuestion.trim());
        }
        if (mcqIdx === -1) throw new Error(`[applyMcqCorrection] MCQ not found in hw ${entryId}`);

        mcqs[mcqIdx] = { ...mcqs[mcqIdx], correctAnswer: newCorrectAnswer };
        const updated = { ...entryData, parsedMcqs: mcqs };

        await set(ref(rtdb, `homework_entries/${entryId}`), updated);
        try { await setDoc(doc(db, 'homework_entries', entryId), updated); } catch {}
        return true;
    }

    throw new Error(`[applyMcqCorrection] Unrecognized chapterKey format: ${chapterKey}`);
};

export const applyMcqFullEdit = async (
    chapterKey: string,
    mcqId: string,
    newCorrectAnswer: number,
    newQuestion: string,
    newOptions: string[],
    mcqQuestion?: string,
    newStatements?: string[],
): Promise<boolean> => {
    if (!chapterKey || typeof chapterKey !== 'string' || chapterKey.trim() === '') {
        throw new Error('[applyMcqFullEdit] chapterKey is empty or invalid');
    }

    const lucentMatch = chapterKey.match(/^lucent_(.+)_p(\d+)$/);
    if (lucentMatch) {
        const entryId = lucentMatch[1];
        const pageIndex = parseInt(lucentMatch[2], 10);

        let entryData: any = null;
        try {
            const snap = await get(ref(rtdb, `lucent_entries/${entryId}`));
            if (snap.exists()) entryData = snap.val();
        } catch (e) {
            console.warn('[applyMcqFullEdit] RTDB fetch failed for lucent entry:', e);
        }
        if (!entryData) {
            try {
                const d = await getDoc(doc(db, 'lucent_entries', entryId));
                if (d.exists()) entryData = d.data();
            } catch (e) {
                console.warn('[applyMcqFullEdit] Firestore fetch failed for lucent entry:', e);
            }
        }
        if (!entryData) throw new Error(`[applyMcqFullEdit] Lucent entry not found: ${entryId}`);

        const pages: any[] = Array.isArray(entryData.pages) ? [...entryData.pages] : [];
        if (pageIndex >= pages.length) throw new Error(`[applyMcqFullEdit] Page index ${pageIndex} out of bounds`);

        const page = { ...pages[pageIndex] };
        const mcqs: any[] = Array.isArray(page.mcqs) ? [...page.mcqs] : [];
        let mcqIdx = mcqId ? mcqs.findIndex((m: any) => String(m.id) === String(mcqId)) : -1;
        if (mcqIdx === -1 && mcqQuestion) {
            mcqIdx = mcqs.findIndex((m: any) => (m.question || '').trim() === mcqQuestion.trim());
        }
        if (mcqIdx === -1) throw new Error(`[applyMcqFullEdit] MCQ not found on page ${pageIndex}`);

        const updates: any = { correctAnswer: newCorrectAnswer };
        if (newQuestion.trim()) updates.question = newQuestion.trim();
        if (newOptions.length > 0 && newOptions.some(o => o.trim())) updates.options = newOptions.map(o => o.trim());
        if (newStatements !== undefined) updates.statements = newStatements;

        mcqs[mcqIdx] = { ...mcqs[mcqIdx], ...updates };
        pages[pageIndex] = { ...page, mcqs };
        const updated = { ...entryData, pages };

        await set(ref(rtdb, `lucent_entries/${entryId}`), updated);
        try { await setDoc(doc(db, 'lucent_entries', entryId), updated); } catch {}
        return true;
    }

    const hwMatch = chapterKey.match(/^hw_(.+)$/);
    if (hwMatch) {
        const entryId = hwMatch[1];

        let entryData: any = null;
        try {
            const snap = await get(ref(rtdb, `homework_entries/${entryId}`));
            if (snap.exists()) entryData = snap.val();
        } catch (e) {
            console.warn('[applyMcqFullEdit] RTDB fetch failed for hw entry:', e);
        }
        if (!entryData) {
            try {
                const d = await getDoc(doc(db, 'homework_entries', entryId));
                if (d.exists()) entryData = d.data();
            } catch (e) {
                console.warn('[applyMcqFullEdit] Firestore fetch failed for hw entry:', e);
            }
        }
        if (!entryData) throw new Error(`[applyMcqFullEdit] Homework entry not found: ${entryId}`);

        const mcqs: any[] = Array.isArray(entryData.parsedMcqs) ? [...entryData.parsedMcqs] : [];
        let mcqIdx = mcqId ? mcqs.findIndex((m: any) => String(m.id) === String(mcqId)) : -1;
        if (mcqIdx === -1 && mcqQuestion) {
            mcqIdx = mcqs.findIndex((m: any) => (m.question || '').trim() === mcqQuestion.trim());
        }
        if (mcqIdx === -1) throw new Error(`[applyMcqFullEdit] MCQ not found in hw ${entryId}`);

        const updates: any = { correctAnswer: newCorrectAnswer };
        if (newQuestion.trim()) updates.question = newQuestion.trim();
        if (newOptions.length > 0 && newOptions.some(o => o.trim())) updates.options = newOptions.map(o => o.trim());
        if (newStatements !== undefined) updates.statements = newStatements;

        mcqs[mcqIdx] = { ...mcqs[mcqIdx], ...updates };
        const updated = { ...entryData, parsedMcqs: mcqs };

        await set(ref(rtdb, `homework_entries/${entryId}`), updated);
        try { await setDoc(doc(db, 'homework_entries', entryId), updated); } catch {}
        return true;
    }

    throw new Error(`[applyMcqFullEdit] Unrecognized chapterKey format: ${chapterKey}`);
};

export const subscribeSuggestions = (callback: (items: any[]) => void): (() => void) => {
    const q = rtdbQuery(ref(rtdb, 'suggestions'), rtdbLimitToLast(100));
    return onValue(q, (snap) => {
        if (!snap.exists()) { callback([]); return; }
        const items: any[] = Object.values(snap.val());
        items.sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        callback(items);
    }, () => callback([]));
};

export const reactToSuggestion = async (suggestionId: string, uid: string, reaction: 'like' | 'dislike'): Promise<void> => {
    try {
        const r = ref(rtdb, `suggestions/${suggestionId}`);
        const snap = await get(r);
        if (!snap.exists()) return;
        const d = snap.val();
        const likedBy: Record<string, boolean> = { ...(d.likedBy || {}) };
        const dislikedBy: Record<string, boolean> = { ...(d.dislikedBy || {}) };
        if (reaction === 'like') {
            if (likedBy[uid]) { delete likedBy[uid]; } else { likedBy[uid] = true; delete dislikedBy[uid]; }
        } else {
            if (dislikedBy[uid]) { delete dislikedBy[uid]; } else { dislikedBy[uid] = true; delete likedBy[uid]; }
        }
        await update(r, { likedBy, dislikedBy, likes: Object.keys(likedBy).length, dislikes: Object.keys(dislikedBy).length });
    } catch (e) { console.error('[Suggestions] reactToSuggestion error:', e); }
};

/** Atomically claim a reward slot for a suggestion using RTDB transaction.
 *  Returns the suggestion data if the claim succeeded (not already claimed),
 *  null if already claimed or not applicable. */
const claimSuggestionReward = async (
    suggestionId: string,
    rewardKey: 'reply' | 'resolve'
): Promise<{ uid: string; userName: string; isVip: boolean } | null> => {
    const r = ref(rtdb, `suggestions/${suggestionId}/rewardedFor/${rewardKey}`);
    let claimed = false;
    let ownerUid = '';
    let ownerName = '';
    await runTransaction(r, (current) => {
        if (current === true || current === false && current) return; // already claimed
        if (current) return; // already set
        claimed = true;
        return true; // atomically set to true
    });
    if (!claimed) return null;
    // After claiming the slot, read the owner
    const snap = await get(ref(rtdb, `suggestions/${suggestionId}`));
    if (!snap.exists()) return null;
    const d = snap.val();
    ownerUid = d.uid || '';
    ownerName = d.userName || 'Student';
    const isVip = Boolean(d.isVip || d.tier === 'VIP');
    if (!ownerUid || ownerUid === 'anonymous') return null;
    return { uid: ownerUid, userName: ownerName, isVip };
};

export const adminReplySuggestion = async (suggestionId: string, reply: string, tag?: string, status?: 'open' | 'replied' | 'resolved'): Promise<void> => {
    try {
        const r = ref(rtdb, `suggestions/${suggestionId}`);
        const computedStatus = status ?? (reply.trim() ? 'replied' : 'open');
        await update(r, {
            adminReply: reply,
            adminReplyAt: new Date().toISOString(),
            status: computedStatus,
            ...(tag !== undefined ? { adminTag: tag } : {}),
        });
        // Award coins for reply — VIP users get 3x reward (15 coins vs 5 coins)
        const replyOwner = await claimSuggestionReward(suggestionId, 'reply');
        if (replyOwner) {
            const coins = replyOwner.isVip ? 15 : 5;
            await awardSuggestionCoins(replyOwner.uid, replyOwner.userName, coins, 'admin_replied', suggestionId);
            await updateSuggestionLeaderboard(replyOwner.uid, replyOwner.userName, 'replied');
        }
        // Award coins if marked resolved — VIP users get 50 coins vs 20 coins
        if (computedStatus === 'resolved') {
            const resolveOwner = await claimSuggestionReward(suggestionId, 'resolve');
            if (resolveOwner) {
                const coins = resolveOwner.isVip ? 50 : 20;
                await awardSuggestionCoins(resolveOwner.uid, resolveOwner.userName, coins, 'galti_resolved', suggestionId);
                await updateSuggestionLeaderboard(resolveOwner.uid, resolveOwner.userName, 'resolved');
            }
        }
    } catch (e) { console.error('[Suggestions] adminReply error:', e); }
};

export const resolvesuggestion = async (suggestionId: string): Promise<void> => {
    try {
        // 1. Immediately update status in RTDB (< 30ms)
        await update(ref(rtdb, `suggestions/${suggestionId}`), { status: 'resolved' });

        // 2. Process coin reward and leaderboard updates asynchronously in background
        (async () => {
            try {
                const owner = await claimSuggestionReward(suggestionId, 'resolve');
                if (owner) {
                    await awardSuggestionCoins(owner.uid, owner.userName, 20, 'galti_resolved', suggestionId);
                    await updateSuggestionLeaderboard(owner.uid, owner.userName, 'resolved');
                }
            } catch (bgErr) {
                console.warn('[Suggestions] Background resolve reward processing:', bgErr);
            }
        })();
    } catch (e) { console.error('[Suggestions] resolve error:', e); }
};

export const markSuggestionOpenedByAdmin = async (suggestionId: string): Promise<void> => {
    try {
        await update(ref(rtdb, `suggestions/${suggestionId}`), {
            adminOpened: true,
            adminOpenedAt: new Date().toISOString()
        });
    } catch (e) { console.error('[Suggestions] markOpened error:', e); }
};

export const deleteSuggestion = async (suggestionId: string): Promise<void> => {
    try { await set(ref(rtdb, `suggestions/${suggestionId}`), null); }
    catch (e) { console.error('[Suggestions] delete error:', e); }
};

// Find an existing OPEN suggestion for the same note point (same chapterKey + pointIndex).
// Returns { id, reportCount } if found, null otherwise.
export const findDuplicateSuggestionByPoint = async (
    chapterKey: string,
    pointIndex: number
): Promise<{ id: string; reportCount: number } | null> => {
    try {
        const snap = await get(ref(rtdb, 'suggestions'));
        if (!snap.exists()) return null;
        let match: { id: string; reportCount: number } | null = null;
        snap.forEach((child) => {
            const d = child.val();
            if (
                d.status === 'open' &&
                d.chapterKey === chapterKey &&
                Array.isArray(d.pointsData) &&
                d.pointsData.length > 0 &&
                d.pointsData[0].index === pointIndex
            ) {
                match = { id: child.key as string, reportCount: d.reportCount ?? 1 };
            }
        });
        return match;
    } catch (e) { console.error('[Suggestions] findDuplicate error:', e); return null; }
};

// Increment the reportCount on an existing suggestion (duplicate detection).
export const incrementSuggestionReportCount = async (suggestionId: string): Promise<void> => {
    try {
        const r = ref(rtdb, `suggestions/${suggestionId}`);
        const snap = await get(r);
        if (!snap.exists()) return;
        const current = snap.val().reportCount ?? 1;
        await update(r, { reportCount: current + 1 });
    } catch (e) { console.error('[Suggestions] incrementReportCount error:', e); }
};

// Admin utility: find all duplicate suggestion groups (same chapterKey+pointIndex OR same text),
// keep the oldest entry per group (with merged reportCount), delete the rest.
// Returns number of duplicates removed.
export const mergeDuplicateSuggestions = async (): Promise<number> => {
    try {
        const snap = await get(ref(rtdb, 'suggestions'));
        if (!snap.exists()) return 0;
        const all: Array<{ id: string; val: Record<string, any> }> = [];
        snap.forEach((child) => { all.push({ id: child.key as string, val: child.val() }); });

        // Group by chapterKey+pointIndex (for inline corrections) OR normalized text (for text-only)
        const groups = new Map<string, typeof all>();
        for (const item of all) {
            const d = item.val;
            let key: string;
            if (d.chapterKey && Array.isArray(d.pointsData) && d.pointsData.length > 0) {
                key = `cp::${d.chapterKey}::${d.pointsData[0].index}`;
            } else {
                // Normalize text: lowercase, collapse whitespace, first 80 chars
                key = `tx::${(d.text || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 80)}`;
            }
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key)!.push(item);
        }

        let removed = 0;
        for (const group of groups.values()) {
            if (group.length < 2) continue;
            // Sort oldest first (by createdAt)
            group.sort((a, b) => (a.val.createdAt || '').localeCompare(b.val.createdAt || ''));
            const [keeper, ...dupes] = group;
            const totalCount = group.reduce((s, i) => s + (i.val.reportCount ?? 1), 0);
            // Update keeper with merged count
            await update(ref(rtdb, `suggestions/${keeper.id}`), { reportCount: totalCount });
            // Delete all duplicates
            for (const dupe of dupes) {
                await set(ref(rtdb, `suggestions/${dupe.id}`), null);
                removed++;
            }
        }
        return removed;
    } catch (e) { console.error('[Suggestions] mergeDuplicates error:', e); return 0; }
};

// ── Mark lock ──────────────────────────────────────────────────────────────
export const saveUserMarkLock = async (locked: boolean): Promise<void> => {
    try {
        await setDoc(doc(db, 'admin_settings', 'important_mark'), { userMarkLocked: locked, updatedAt: new Date().toISOString() }, { merge: true });
    } catch (e) {
        console.error('[MarkLock] Error saving:', e);
    }
};

export const subscribeUserMarkLock = (
    callback: (locked: boolean) => void
): (() => void) => {
    const unsub = onSnapshot(
        doc(db, 'admin_settings', 'important_mark'),
        (snap) => callback(snap.exists() ? (snap.data()?.userMarkLocked as boolean) ?? false : false),
        () => callback(false)
    );
    return unsub;
};

// ── 13. Suggestion Leaderboard & Coin Rewards ────────────────────────────────
// Firestore: suggestion_leaderboard/{uid}  — permanent record even after RTDB
// suggestion is auto-deleted after 7 days.
// Firestore: user_coins/{uid}              — coin wallet per user.

export interface SuggLeaderboardEntry {
    uid: string;
    userName: string;
    totalReported: number;
    totalResolved: number;
    totalReplied: number;
    totalCoins: number;
    lastActivity: string;
}

/** Increment leaderboard counters when user reports / gets reply / gets resolved. */
export const updateSuggestionLeaderboard = async (
    uid: string,
    userName: string,
    action: 'reported' | 'resolved' | 'replied'
): Promise<void> => {
    if (!uid || uid === 'anonymous') return;
    try {
        const lbRef = doc(db, 'suggestion_leaderboard', uid);
        const updateData: Record<string, any> = {
            uid,
            userName,
            lastActivity: new Date().toISOString(),
        };
        if (action === 'reported') updateData.totalReported = increment(1);
        if (action === 'resolved') updateData.totalResolved = increment(1);
        if (action === 'replied')  updateData.totalReplied  = increment(1);
        await setDoc(lbRef, updateData, { merge: true });
    } catch (e) { console.error('[Leaderboard] update error:', e); }
};

/** Award coins to a user for suggestion activity. Deduplication is handled
 *  in the calling code via RTDB rewardedFor flags. */
export const awardSuggestionCoins = async (
    uid: string,
    userName: string,
    amount: number,
    reason: string,
    suggestionId: string
): Promise<void> => {
    if (!uid || uid === 'anonymous') return;
    try {
        const historyEntry = { amount, reason, date: new Date().toISOString(), suggestionId };
        await setDoc(doc(db, 'user_coins', uid), {
            uid,
            userName,
            coins: increment(amount),
            history: arrayUnion(historyEntry),
        }, { merge: true });
        // Mirror totalCoins into the leaderboard so ranking works
        await setDoc(doc(db, 'suggestion_leaderboard', uid), {
            uid,
            userName,
            totalCoins: increment(amount),
            lastActivity: new Date().toISOString(),
        }, { merge: true });
    } catch (e) {
        console.error('[Coins] award error:', e);
        throw e; // propagate so callers can detect failure
    }
};

/** Real-time top-20 leaderboard sorted by totalCoins desc. */
export const subscribeLeaderboard = (
    callback: (entries: SuggLeaderboardEntry[]) => void
): (() => void) => {
    const q = query(
        collection(db, 'suggestion_leaderboard'),
        orderBy('totalCoins', 'desc'),
        limit(20)
    );
    return onSnapshot(q,
        (snap) => callback(snap.docs.map(d => d.data() as SuggLeaderboardEntry)),
        () => callback([])
    );
};

/** Real-time coin balance + history for a single user. */
export const subscribeUserCoins = (
    uid: string,
    callback: (coins: number, history: Array<{ amount: number; reason: string; date: string; suggestionId: string }>) => void
): (() => void) => {
    if (!uid || uid === 'anonymous') { callback(0, []); return () => {}; }
    return onSnapshot(
        doc(db, 'user_coins', uid),
        (snap) => {
            if (snap.exists()) {
                const d = snap.data();
                callback(d.coins ?? 0, (d.history ?? []).slice(-50).reverse());
            } else {
                callback(0, []);
            }
        },
        () => callback(0, [])
    );
};

// Auth Providers
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Global Auth Helpers
export const loginWithGoogle = async () => {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    return result.user;
  } catch (error) {
    console.error("NSTA Auth Login Error:", error);
    throw error;
  }
};

export const logoutUser = async (): Promise<void> => {
  try {
    await signOut(auth);
    localStorage.removeItem('nsta_cached_user');
  } catch (error) {
    console.error("NSTA Logout Error:", error);
    throw error;
  }
};

// Safe User Sync Helper (Prevents QuotaExceededError on localStorage)
export const syncUserProfileToCloud = async (userId: string, userData: any) => {
  try {
    const userRef = doc(db, 'users', userId);
    await setDoc(userRef, userData, { merge: true });

    const sessionLite = {
      uid: userId,
      name: userData.name || '',
      email: userData.email || '',
      tier: userData.tier || 'free',
      xp: userData.xp || 0
    };
    localStorage.setItem('nsta_session_token', JSON.stringify(sessionLite));
  } catch (err) {
    console.error("Cloud Profile Sync Error:", err);
  }
};

// Live MCQ Room Helpers (Realtime Database for Instant Sync)
export const liveRoomManager = {
  createRoom: async (roomId: string, roomData: any) => {
    const roomRef = ref(rtdb, `live_mcq_rooms/${roomId}`);
    return set(roomRef, {
      ...roomData,
      createdAt: serverTimestamp(),
      status: 'waiting'
    });
  },

  subscribeToRoom: (roomId: string, callback: (data: any) => void) => {
    const roomRef = ref(rtdb, `live_mcq_rooms/${roomId}`);
    return onValue(roomRef, (snapshot) => {
      callback(snapshot.val());
    });
  },

  submitAnswer: async (roomId: string, userId: string, questionIndex: number, answerData: any) => {
    const answerRef = ref(rtdb, `live_mcq_rooms/${roomId}/responses/${questionIndex}/${userId}`);
    return set(answerRef, {
      ...answerData,
      timestamp: serverTimestamp()
    });
  }
};

export default app;
