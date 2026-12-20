import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// Public browser credentials for NSTA Supabase project (env vars take priority)
const SUPABASE_URL =
  (import.meta.env.VITE_SUPABASE_URL || '').trim() ||
  'https://ovdwfamvgkacixpkdcnn.supabase.co';

const SUPABASE_ANON_KEY =
  (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim() ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im92ZHdmYW12Z2thY2l4cGtkY25uIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY3NjU2NTMsImV4cCI6MjExMjM0MTY1M30.DjP-N4KT5at1E8V79ec8ae1yCZoygEUAV9soeZ4-Xnc';

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    })
  : null;

// Per-table cooldown when a table hasn't been created yet (prevents console/network spam
// before the user runs supabase/schema.sql, while auto-recovering after 2 minutes).
const _missingTableCooldown = new Map<string, number>();
const MISSING_TABLE_TTL_MS = 2 * 60 * 1000;

function isTableTemporarilySkipped(table: string): boolean {
  const until = _missingTableCooldown.get(table);
  if (!until) return false;
  if (Date.now() > until) {
    _missingTableCooldown.delete(table);
    return false;
  }
  return true;
}

function handleSupabaseError(table: string, error: any): void {
  if (!error) return;
  const code = String(error?.code || error?.status || '');
  const msg = String(error?.message || error || '');
  const lower = msg.toLowerCase();
  if (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === 'PGRST301' ||
    code === '401' ||
    code === '403' ||
    lower.includes('does not exist') ||
    lower.includes('could not find the table') ||
    lower.includes('schema cache') ||
    lower.includes('unauthorized') ||
    lower.includes('invalid api key') ||
    lower.includes('jwt')
  ) {
    if (!_missingTableCooldown.has(table)) {
      console.warn(`[NSTA Supabase] Table "${table}" unavailable (${code || msg}) — using Firebase fallback.`);
    }
    _missingTableCooldown.set(table, Date.now() + MISSING_TABLE_TTL_MS);
  }
}

// ── 1. Chapters / Study Content (nsta_content_data) ──────────────────────────
export async function sbGetChapterData(key: string): Promise<any | null> {
  if (!supabase || !key || isTableTemporarilySkipped('nsta_content_data')) return null;
  try {
    const { data, error } = await supabase
      .from('nsta_content_data')
      .select('payload')
      .eq('id', key)
      .maybeSingle();
    if (error) {
      handleSupabaseError('nsta_content_data', error);
      return null;
    }
    return data?.payload ?? null;
  } catch {
    return null;
  }
}

export async function sbSaveChapterData(key: string, payload: any): Promise<boolean> {
  if (!supabase || !key || !payload || isTableTemporarilySkipped('nsta_content_data')) return false;
  try {
    const meta = payload?._meta || {};
    const { error } = await supabase.from('nsta_content_data').upsert(
      {
        id: key,
        board: meta.board || null,
        class_level: meta.class || null,
        subject: meta.subject || null,
        lesson: meta.lesson || null,
        payload,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
    if (error) {
      handleSupabaseError('nsta_content_data', error);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

// ── 2. MCQ Lessons (nsta_mcq_lessons) ────────────────────────────────────────
export async function sbGetMcqLesson(id: string): Promise<any | null> {
  if (!supabase || !id || isTableTemporarilySkipped('nsta_mcq_lessons')) return null;
  try {
    const { data, error } = await supabase
      .from('nsta_mcq_lessons')
      .select('payload')
      .eq('id', id)
      .maybeSingle();
    if (error) {
      handleSupabaseError('nsta_mcq_lessons', error);
      return null;
    }
    return data?.payload ?? null;
  } catch {
    return null;
  }
}

export async function sbSaveMcqLesson(id: string, payload: any): Promise<boolean> {
  if (!supabase || !id || !payload || isTableTemporarilySkipped('nsta_mcq_lessons')) return false;
  try {
    const { error } = await supabase.from('nsta_mcq_lessons').upsert(
      {
        id,
        title: payload?.title || null,
        subject: payload?.subject || null,
        class_level: payload?.classLevel || payload?.class || null,
        payload,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
    if (error) {
      handleSupabaseError('nsta_mcq_lessons', error);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function sbDeleteMcqLesson(id: string): Promise<boolean> {
  if (!supabase || !id || isTableTemporarilySkipped('nsta_mcq_lessons')) return false;
  try {
    const { error } = await supabase.from('nsta_mcq_lessons').delete().eq('id', id);
    if (error) {
      handleSupabaseError('nsta_mcq_lessons', error);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

// ── 3. Custom Syllabus (nsta_custom_syllabus) ────────────────────────────────
export async function sbGetCustomSyllabus(key: string): Promise<any[] | null> {
  if (!supabase || !key || isTableTemporarilySkipped('nsta_custom_syllabus')) return null;
  try {
    const { data, error } = await supabase
      .from('nsta_custom_syllabus')
      .select('chapters')
      .eq('id', key)
      .maybeSingle();
    if (error) {
      handleSupabaseError('nsta_custom_syllabus', error);
      return null;
    }
    return Array.isArray(data?.chapters) ? data.chapters : null;
  } catch {
    return null;
  }
}

export async function sbSaveCustomSyllabus(key: string, chapters: any[]): Promise<boolean> {
  if (!supabase || !key || isTableTemporarilySkipped('nsta_custom_syllabus')) return false;
  try {
    const { error } = await supabase.from('nsta_custom_syllabus').upsert(
      {
        id: key,
        chapters,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
    if (error) {
      handleSupabaseError('nsta_custom_syllabus', error);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function sbDeleteCustomSyllabus(key: string): Promise<boolean> {
  if (!supabase || !key || isTableTemporarilySkipped('nsta_custom_syllabus')) return false;
  try {
    const { error } = await supabase.from('nsta_custom_syllabus').delete().eq('id', key);
    if (error) {
      handleSupabaseError('nsta_custom_syllabus', error);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

// ── 4. User Test Results (nsta_test_results) ─────────────────────────────────
export async function sbSaveTestResult(userId: string, docId: string, payload: any): Promise<boolean> {
  if (!supabase || !userId || !docId || isTableTemporarilySkipped('nsta_test_results')) return false;
  try {
    const { error } = await supabase.from('nsta_test_results').upsert(
      {
        id: docId,
        user_id: userId,
        score: Number(payload?.score ?? payload?.correctCount ?? 0),
        total: Number(payload?.totalQuestions ?? payload?.total ?? 0),
        payload,
        created_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
    if (error) {
      handleSupabaseError('nsta_test_results', error);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

// ── 5. User History / Saved Notes (nsta_user_history) ────────────────────────
export async function sbSaveUserHistory(userId: string, docId: string, payload: any): Promise<boolean> {
  if (!supabase || !userId || !docId || isTableTemporarilySkipped('nsta_user_history')) return false;
  try {
    const { error } = await supabase.from('nsta_user_history').upsert(
      {
        id: docId,
        user_id: userId,
        item_type: payload?.type || 'revision',
        payload,
        created_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
    if (error) {
      handleSupabaseError('nsta_user_history', error);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function sbGetUserHistory(userId: string, limitCount = 100): Promise<any[] | null> {
  if (!supabase || !userId || isTableTemporarilySkipped('nsta_user_history')) return null;
  try {
    const { data, error } = await supabase
      .from('nsta_user_history')
      .select('payload')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limitCount);
    if (error) {
      handleSupabaseError('nsta_user_history', error);
      return null;
    }
    if (!data || data.length === 0) return null;
    return data.map((row: any) => row.payload);
  } catch {
    return null;
  }
}

// ── 6. Score Logs (nsta_score_logs) ──────────────────────────────────────────
export async function sbSaveScoreLog(userId: string, log: any[]): Promise<boolean> {
  if (!supabase || !userId || !Array.isArray(log) || isTableTemporarilySkipped('nsta_score_logs')) return false;
  try {
    const { error } = await supabase.from('nsta_score_logs').upsert(
      {
        user_id: userId,
        log,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    );
    if (error) {
      handleSupabaseError('nsta_score_logs', error);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function sbGetScoreLog(userId: string): Promise<any[] | null> {
  if (!supabase || !userId || isTableTemporarilySkipped('nsta_score_logs')) return null;
  try {
    const { data, error } = await supabase
      .from('nsta_score_logs')
      .select('log')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) {
      handleSupabaseError('nsta_score_logs', error);
      return null;
    }
    return Array.isArray(data?.log) ? data.log : null;
  } catch {
    return null;
  }
}

// ── 7. User Activity Heartbeat (nsta_user_status) ────────────────────────────
export async function sbSaveUserStatus(
  userId: string,
  payload: { lastActiveTime: string; currentActivity?: string; dailyStudySeconds?: number }
): Promise<boolean> {
  if (!supabase || !userId || isTableTemporarilySkipped('nsta_user_status')) return false;
  try {
    const { error } = await supabase.from('nsta_user_status').upsert(
      {
        user_id: userId,
        last_active_time: payload.lastActiveTime,
        current_activity: payload.currentActivity || null,
        daily_study_seconds: typeof payload.dailyStudySeconds === 'number' ? payload.dailyStudySeconds : null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    );
    if (error) {
      handleSupabaseError('nsta_user_status', error);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

// ── 8. Public Activity Feed (nsta_public_activity) ───────────────────────────
export async function sbSavePublicActivity(id: string, payload: any): Promise<boolean> {
  if (!supabase || !id || isTableTemporarilySkipped('nsta_public_activity')) return false;
  try {
    const { error } = await supabase.from('nsta_public_activity').upsert(
      {
        id,
        payload,
        created_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
    if (error) {
      handleSupabaseError('nsta_public_activity', error);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

// ── 9. Universal Analysis & Analytics (nsta_universal_analysis) ──────────────
export async function sbSaveUniversalAnalysis(id: string, payload: any): Promise<boolean> {
  if (!supabase || !id || isTableTemporarilySkipped('nsta_universal_analysis')) return false;
  try {
    const { error } = await supabase.from('nsta_universal_analysis').upsert(
      {
        id,
        payload,
        created_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
    if (error) {
      handleSupabaseError('nsta_universal_analysis', error);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

// ── 10. AI Interactions Log (nsta_ai_interactions) ───────────────────────────
export async function sbSaveAiInteraction(id: string, userId: string, payload: any): Promise<boolean> {
  if (!supabase || !id || isTableTemporarilySkipped('nsta_ai_interactions')) return false;
  try {
    const { error } = await supabase.from('nsta_ai_interactions').upsert(
      {
        id,
        user_id: userId || payload?.userId || 'unknown',
        payload,
        created_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
    if (error) {
      handleSupabaseError('nsta_ai_interactions', error);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function sbGetAllAiInteractions(limitCount = 50): Promise<any[] | null> {
  if (!supabase || isTableTemporarilySkipped('nsta_ai_interactions')) return null;
  try {
    const { data, error } = await supabase
      .from('nsta_ai_interactions')
      .select('payload')
      .order('created_at', { ascending: false })
      .limit(limitCount);
    if (error) {
      handleSupabaseError('nsta_ai_interactions', error);
      return null;
    }
    if (!data || data.length === 0) return null;
    return data.map((row: any) => row.payload);
  } catch {
    return null;
  }
}

// ── 11. Messenger Audio / Video Call Sessions & Logs ────────────────────────
export interface SbCallRecord {
  id: string;
  room_name: string;
  caller_id: string;
  caller_name?: string | null;
  caller_photo?: string | null;
  callee_id?: string | null;
  callee_name?: string | null;
  group_id?: string | null;
  group_name?: string | null;
  call_type: 'audio' | 'video';
  status: string;
  duration_sec?: number;
  created_at?: string;
  ended_at?: string | null;
}

export async function sbSaveCallSession(session: SbCallRecord): Promise<boolean> {
  if (!supabase || !session?.id || isTableTemporarilySkipped('nsta_call_sessions')) return false;
  try {
    const { error } = await supabase.from('nsta_call_sessions').upsert(
      {
        id: session.id,
        room_name: session.room_name,
        caller_id: session.caller_id,
        caller_name: session.caller_name || null,
        caller_photo: session.caller_photo || null,
        callee_id: session.callee_id || null,
        callee_name: session.callee_name || null,
        group_id: session.group_id || null,
        group_name: session.group_name || null,
        call_type: session.call_type === 'video' ? 'video' : 'audio',
        status: session.status || 'ringing',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
    if (error) {
      handleSupabaseError('nsta_call_sessions', error);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function sbSaveCallLog(entry: SbCallRecord): Promise<boolean> {
  if (!supabase || !entry?.id || isTableTemporarilySkipped('nsta_call_logs')) return false;
  try {
    const { error } = await supabase.from('nsta_call_logs').upsert(
      {
        id: entry.id,
        room_name: entry.room_name,
        caller_id: entry.caller_id,
        caller_name: entry.caller_name || null,
        callee_id: entry.callee_id || null,
        callee_name: entry.callee_name || null,
        group_id: entry.group_id || null,
        group_name: entry.group_name || null,
        call_type: entry.call_type === 'video' ? 'video' : 'audio',
        status: entry.status || 'ended',
        duration_sec: Math.max(0, Math.floor(Number(entry.duration_sec || 0))),
        created_at: entry.created_at || new Date().toISOString(),
        ended_at: entry.ended_at || new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
    if (error) {
      handleSupabaseError('nsta_call_logs', error);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function sbGetCallLogsForUser(userIds: string[], limitCount = 40): Promise<SbCallRecord[] | null> {
  if (!supabase || !userIds.length || isTableTemporarilySkipped('nsta_call_logs')) return null;
  const cleanIds = Array.from(new Set(userIds.map((id) => String(id || '').trim()).filter(Boolean))).slice(0, 6);
  if (cleanIds.length === 0) return null;
  try {
    const [asCallerRes, asCalleeRes] = await Promise.all([
      supabase
        .from('nsta_call_logs')
        .select('*')
        .in('caller_id', cleanIds)
        .order('created_at', { ascending: false })
        .limit(limitCount),
      supabase
        .from('nsta_call_logs')
        .select('*')
        .in('callee_id', cleanIds)
        .order('created_at', { ascending: false })
        .limit(limitCount),
    ]);
    if (asCallerRes.error) {
      handleSupabaseError('nsta_call_logs', asCallerRes.error);
      return null;
    }
    if (asCalleeRes.error) {
      handleSupabaseError('nsta_call_logs', asCalleeRes.error);
      return null;
    }
    const merged = new Map<string, SbCallRecord>();
    for (const row of [...(asCallerRes.data || []), ...(asCalleeRes.data || [])]) {
      if (row && row.id) merged.set(String(row.id), row as SbCallRecord);
    }
    return Array.from(merged.values())
      .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())
      .slice(0, limitCount);
  } catch {
    return null;
  }
}

let _sbStorageUnavailableUntil = 0;

export async function sbUploadMedia(
  blob: Blob,
  fileName: string,
  contentType?: string,
  onProgress?: (percent: number) => void
): Promise<{ url: string; path: string } | null> {
  if (!supabase || Date.now() < _sbStorageUnavailableUntil) return null;
  try {
    const cleanName = (fileName || `media_${Date.now()}`)
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .slice(-80);
    const folder = (contentType || blob.type || '').startsWith('video/')
      ? 'videos'
      : (contentType || blob.type || '').startsWith('image/')
      ? 'images'
      : 'files';
    const objectPath = `${folder}/${Date.now()}_${Math.random().toString(36).slice(2, 7)}_${cleanName}`;

    if (onProgress) onProgress(25);
    const { data, error } = await supabase.storage
      .from('nsta-media')
      .upload(objectPath, blob, {
        contentType: contentType || blob.type || 'application/octet-stream',
        cacheControl: '31536000',
        upsert: false,
      });

    if (error || !data?.path) {
      const msg = String(error?.message || '').toLowerCase();
      if (
        msg.includes('bucket') ||
        msg.includes('not found') ||
        msg.includes('policy') ||
        msg.includes('unauthorized') ||
        msg.includes('row-level security')
      ) {
        _sbStorageUnavailableUntil = Date.now() + 5 * 60 * 1000;
      }
      return null;
    }

    const { data: pub } = supabase.storage.from('nsta-media').getPublicUrl(data.path);
    if (!pub?.publicUrl) return null;
    if (onProgress) onProgress(100);
    return { url: pub.publicUrl, path: data.path };
  } catch {
    return null;
  }
}

// ── 14. Public Website Config (readable without Firebase login) ──────────────
const PUBLIC_WEBSITE_CONFIG_ID = '__nsta_public_website_config__';

export interface PublicWebsiteConfig {
  appName?: string;
  appLogo?: string;
  apkDownloadUrl?: string;
  apkDownloadPopupEnabled?: boolean;
  websiteDemoVideoUrl?: string;
  websiteShowcaseEnabled?: boolean;
  updatedAt?: string;
}

function sanitizePublicHttpUrl(raw?: string): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return '';
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export async function sbSavePublicWebsiteConfig(settings: any): Promise<boolean> {
  if (!settings || typeof settings !== 'object') return false;
  const payload: PublicWebsiteConfig = {
    appName: typeof settings.appName === 'string' && settings.appName.trim() ? settings.appName.trim() : 'NSTA',
    appLogo: sanitizePublicHttpUrl(settings.appLogo) || undefined,
    apkDownloadUrl: sanitizePublicHttpUrl(settings.apkDownloadUrl),
    apkDownloadPopupEnabled: settings.apkDownloadPopupEnabled !== false,
    websiteDemoVideoUrl: sanitizePublicHttpUrl(settings.websiteDemoVideoUrl),
    websiteShowcaseEnabled: settings.websiteShowcaseEnabled !== false,
    updatedAt: new Date().toISOString(),
  };
  return sbSaveChapterData(PUBLIC_WEBSITE_CONFIG_ID, payload);
}

export async function sbGetPublicWebsiteConfig(): Promise<PublicWebsiteConfig | null> {
  const data = await sbGetChapterData(PUBLIC_WEBSITE_CONFIG_ID);
  if (!data || typeof data !== 'object') return null;
  return {
    appName: typeof data.appName === 'string' && data.appName.trim() ? data.appName.trim() : undefined,
    appLogo: sanitizePublicHttpUrl(data.appLogo) || undefined,
    apkDownloadUrl: sanitizePublicHttpUrl(data.apkDownloadUrl),
    apkDownloadPopupEnabled: typeof data.apkDownloadPopupEnabled === 'boolean' ? data.apkDownloadPopupEnabled : undefined,
    websiteDemoVideoUrl: sanitizePublicHttpUrl(data.websiteDemoVideoUrl),
    websiteShowcaseEnabled: typeof data.websiteShowcaseEnabled === 'boolean' ? data.websiteShowcaseEnabled : undefined,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
  };
}
