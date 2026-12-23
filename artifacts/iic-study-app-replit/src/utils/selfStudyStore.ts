import { sbGetChapterData, sbSaveChapterData } from '../supabase';
import type { RevisionConfig } from '../types';
import type { SelfStudyLesson, SelfStudyTopic } from './selfStudyParser';

export interface SelfStudySubject {
  id: string;
  name: string;
  createdAt: string;
}

export interface SelfStudyLessonMeta {
  id: string;
  subjectId: string;
  subjectName: string;
  title: string;
  topicCount: number;
  topicsSummary: { id: string; title: string; mcqCount: number; hasNote: boolean }[];
  totalMcqs: number;
  hasNotes: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SelfStudyConfig {
  thresholds: {
    weakMax: number;     // 0..weakMax% => WEAK (default 40)
    strongMin: number;   // strongMin..masteryMin-1 => STRONG, (weakMax+1)..(strongMin-1) => AVERAGE (default 80)
    masteryMin: number;  // >= masteryMin% earns +1 masteryCount (default 90)
  };
  masteryRequiredCount: number; // default 2 (must hit >= masteryMin twice to become MASTER)
  intervalsDays: {
    weak: { noteDays: number; mcqDays: number };
    average: { noteDays: number; mcqDays: number };
    strong: { noteDays: number; mcqDays: number };
    mastered: { noteDays: number; mcqDays: number };
  };
}

export const DEFAULT_SELF_STUDY_CONFIG: SelfStudyConfig = {
  thresholds: {
    weakMax: 40,
    strongMin: 80,
    masteryMin: 90,
  },
  masteryRequiredCount: 2,
  intervalsDays: {
    weak: { noteDays: 1, mcqDays: 3 },
    average: { noteDays: 3, mcqDays: 5 },
    strong: { noteDays: 7, mcqDays: 10 },
    mastered: { noteDays: 30, mcqDays: 10 },
  },
};

export interface SelfStudyIndex {
  enabled: boolean;
  subjects: SelfStudySubject[];
  lessons: SelfStudyLessonMeta[];
  config?: SelfStudyConfig;
  updatedAt: string;
}

export type SelfStudyTopicStatus = 'NEW' | 'WEAK' | 'AVERAGE' | 'STRONG' | 'MASTER';

export interface SelfStudyTopicProgress {
  key: string; // `${lessonId}::${topicId}`
  lessonId: string;
  lessonTitle: string;
  subjectId: string;
  subjectName: string;
  topicId: string;
  topicTitle: string;
  hasNote: boolean;
  attempts: number;
  correct: number;
  accuracy: number; // latest session % (0..100)
  masteryCount?: number; // number of times scored >= masteryMin (default 90%)
  stage: number; // 0..6
  status: SelfStudyTopicStatus;
  nextAction: 'NOTE' | 'MCQ';
  lastAttemptAt: number;
  lastNoteReadAt: number;
  nextDueAt: number;
  wrongMcqIds: string[];
}

const INDEX_KEY = '__nsta_self_study_index__';
const LESSON_KEY_PREFIX = '__nsta_self_study_lesson__';
const LOCAL_INDEX_KEY = 'nsta_self_study_index_v1';
const LOCAL_LESSON_PREFIX = 'nsta_self_study_lesson_v1_';
const LOCAL_PROGRESS_PREFIX = 'nsta_self_study_progress_v1_';
const LOCAL_RESET_AT_PREFIX = 'nsta_self_study_reset_at_v1_';

const DEFAULT_INDEX: SelfStudyIndex = {
  enabled: false, // Default OFF: Admin only until turned ON for students/friends
  subjects: [],
  lessons: [],
  config: DEFAULT_SELF_STUDY_CONFIG,
  updatedAt: new Date(0).toISOString(),
};

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function normalizeSelfStudyConfig(raw?: Partial<SelfStudyConfig> | null): SelfStudyConfig {
  const clamp = (val: unknown, fallback: number, min: number, max: number) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  };
  const weakMax = clamp(raw?.thresholds?.weakMax, DEFAULT_SELF_STUDY_CONFIG.thresholds.weakMax, 10, 80);
  const strongMinRaw = clamp(raw?.thresholds?.strongMin, DEFAULT_SELF_STUDY_CONFIG.thresholds.strongMin, weakMax + 5, 95);
  const masteryMin = clamp(raw?.thresholds?.masteryMin, DEFAULT_SELF_STUDY_CONFIG.thresholds.masteryMin, strongMinRaw, 100);
  const masteryRequiredCount = clamp(raw?.masteryRequiredCount, DEFAULT_SELF_STUDY_CONFIG.masteryRequiredCount, 1, 10);

  const d = raw?.intervalsDays;
  const def = DEFAULT_SELF_STUDY_CONFIG.intervalsDays;
  return {
    thresholds: {
      weakMax,
      strongMin: strongMinRaw,
      masteryMin,
    },
    masteryRequiredCount,
    intervalsDays: {
      weak: {
        noteDays: clamp(d?.weak?.noteDays, def.weak.noteDays, 1, 30),
        mcqDays: clamp(d?.weak?.mcqDays, def.weak.mcqDays, 1, 60),
      },
      average: {
        noteDays: clamp(d?.average?.noteDays, def.average.noteDays, 1, 60),
        mcqDays: clamp(d?.average?.mcqDays, def.average.mcqDays, 1, 90),
      },
      strong: {
        noteDays: clamp(d?.strong?.noteDays, def.strong.noteDays, 1, 120),
        mcqDays: clamp(d?.strong?.mcqDays, def.strong.mcqDays, 1, 120),
      },
      mastered: {
        noteDays: clamp(d?.mastered?.noteDays, def.mastered.noteDays, 1, 365),
        mcqDays: clamp(d?.mastered?.mcqDays, def.mastered.mcqDays, 1, 365),
      },
    },
  };
}

export function getCachedSelfStudyIndex(): SelfStudyIndex {
  try {
    const cached = safeParse<SelfStudyIndex | null>(localStorage.getItem(LOCAL_INDEX_KEY), null);
    if (cached && Array.isArray(cached.subjects) && Array.isArray(cached.lessons)) {
      return {
        ...cached,
        config: normalizeSelfStudyConfig(cached.config),
      };
    }
  } catch {}
  return { ...DEFAULT_INDEX, config: DEFAULT_SELF_STUDY_CONFIG };
}

export async function loadSelfStudyIndex(): Promise<SelfStudyIndex> {
  const local = getCachedSelfStudyIndex();
  try {
    const cloud = await sbGetChapterData(INDEX_KEY);
    if (cloud && typeof cloud === 'object' && Array.isArray(cloud.subjects) && Array.isArray(cloud.lessons)) {
      const normalized: SelfStudyIndex = {
        enabled: Boolean(cloud.enabled),
        subjects: cloud.subjects,
        lessons: cloud.lessons,
        config: normalizeSelfStudyConfig(cloud.config),
        updatedAt: typeof cloud.updatedAt === 'string' ? cloud.updatedAt : new Date().toISOString(),
      };
      try {
        localStorage.setItem(LOCAL_INDEX_KEY, JSON.stringify(normalized));
      } catch {}
      return normalized;
    }
  } catch {}
  return local;
}

export async function saveSelfStudyIndex(index: SelfStudyIndex): Promise<boolean> {
  const next: SelfStudyIndex = {
    ...index,
    config: normalizeSelfStudyConfig(index.config),
    updatedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(LOCAL_INDEX_KEY, JSON.stringify(next));
  } catch {}
  return sbSaveChapterData(INDEX_KEY, next);
}

export async function loadSelfStudyLesson(lessonId: string): Promise<SelfStudyLesson | null> {
  const localKey = `${LOCAL_LESSON_PREFIX}${lessonId}`;
  try {
    const cloud = await sbGetChapterData(`${LESSON_KEY_PREFIX}${lessonId}`);
    if (cloud && typeof cloud === 'object' && Array.isArray(cloud.topics)) {
      try {
        localStorage.setItem(localKey, JSON.stringify(cloud));
      } catch {}
      return cloud as SelfStudyLesson;
    }
  } catch {}
  try {
    const cached = safeParse<SelfStudyLesson | null>(localStorage.getItem(localKey), null);
    if (cached && Array.isArray(cached.topics)) return cached;
  } catch {}
  return null;
}

export async function saveSelfStudyLesson(
  index: SelfStudyIndex,
  lesson: SelfStudyLesson,
): Promise<{ ok: boolean; nextIndex: SelfStudyIndex }> {
  const totalMcqs = lesson.topics.reduce((sum, t) => sum + t.mcqs.length, 0);
  const hasNotes = lesson.topics.some((t) => Boolean(t.noteHtml));
  const fullLesson: SelfStudyLesson = {
    ...lesson,
    totalMcqs,
    hasNotes,
    updatedAt: new Date().toISOString(),
  };

  try {
    localStorage.setItem(`${LOCAL_LESSON_PREFIX}${lesson.id}`, JSON.stringify(fullLesson));
  } catch {}
  const lessonSaved = await sbSaveChapterData(`${LESSON_KEY_PREFIX}${lesson.id}`, fullLesson);

  const meta: SelfStudyLessonMeta = {
    id: fullLesson.id,
    subjectId: fullLesson.subjectId,
    subjectName: fullLesson.subjectName,
    title: fullLesson.title,
    topicCount: fullLesson.topics.length,
    topicsSummary: fullLesson.topics.map((t: SelfStudyTopic) => ({
      id: t.id,
      title: t.title,
      mcqCount: t.mcqs.length,
      hasNote: Boolean(t.noteHtml),
    })),
    totalMcqs,
    hasNotes,
    createdAt: fullLesson.createdAt,
    updatedAt: fullLesson.updatedAt,
  };

  const exists = index.lessons.some((l) => l.id === meta.id);
  const nextIndex: SelfStudyIndex = {
    ...index,
    lessons: exists
      ? index.lessons.map((l) => (l.id === meta.id ? meta : l))
      : [meta, ...index.lessons],
    updatedAt: fullLesson.updatedAt,
  };
  const indexSaved = await saveSelfStudyIndex(nextIndex);
  return { ok: lessonSaved || indexSaved, nextIndex };
}

export async function deleteSelfStudyLesson(
  index: SelfStudyIndex,
  lessonId: string,
): Promise<SelfStudyIndex> {
  try {
    localStorage.removeItem(`${LOCAL_LESSON_PREFIX}${lessonId}`);
  } catch {}
  const nextIndex: SelfStudyIndex = {
    ...index,
    lessons: index.lessons.filter((l) => l.id !== lessonId),
    updatedAt: new Date().toISOString(),
  };
  await saveSelfStudyIndex(nextIndex);
  return nextIndex;
}

// ── Self Study Spaced Repetition Progress Tracker ────────────────────────────

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export function makeSelfStudyTopicKey(lessonId: string, topicId: string): string {
  return `${lessonId}::${topicId}`;
}

function getProgressStorageKey(userId?: string | null): string {
  return `${LOCAL_PROGRESS_PREFIX}${userId || 'local'}`;
}

export function getSelfStudyProgressMap(
  userId?: string | null,
  selfStudyConfig?: SelfStudyConfig | null,
): Record<string, SelfStudyTopicProgress> {
  const cfg = normalizeSelfStudyConfig(selfStudyConfig);
  try {
    const raw = safeParse<Record<string, SelfStudyTopicProgress>>(
      localStorage.getItem(getProgressStorageKey(userId)),
      {},
    );
    const normalized: Record<string, SelfStudyTopicProgress> = {};
    for (const [k, entry] of Object.entries(raw)) {
      if (!entry || typeof entry !== 'object') continue;
      if ((entry.attempts || 0) > 0) {
        const masteryCount = Math.max(0, Number(entry.masteryCount) || 0);
        normalized[k] = {
          ...entry,
          masteryCount,
          status: classifySelfStudyStatus(entry.attempts, entry.accuracy || 0, cfg, masteryCount),
        };
      } else {
        normalized[k] = entry;
      }
    }
    return normalized;
  } catch {
    return {};
  }
}

function saveSelfStudyProgressMap(userId: string | null | undefined, map: Record<string, SelfStudyTopicProgress>) {
  try {
    localStorage.setItem(getProgressStorageKey(userId), JSON.stringify(map));
  } catch {}
}

function getResetAtStorageKey(userId?: string | null): string {
  return `${LOCAL_RESET_AT_PREFIX}${userId || 'local'}`;
}

export function clearSelfStudyProgress(userId?: string | null, resetAt?: number): void {
  try {
    localStorage.removeItem(getProgressStorageKey(userId));
    if (typeof resetAt === 'number' && Number.isFinite(resetAt) && resetAt > 0) {
      localStorage.setItem(getResetAtStorageKey(userId), String(resetAt));
    }
  } catch {}
}

export async function syncSelfStudyResetFromCloud(userId?: string | null): Promise<boolean> {
  if (!userId || userId === 'local' || userId === 'guest' || String(userId).startsWith('guest_')) {
    return false;
  }
  try {
    const [{ db }, { doc, getDoc }] = await Promise.all([
      import('../firebase'),
      import('firebase/firestore'),
    ]);
    const snap = await getDoc(doc(db, 'users', userId, 'self_study_backup', 'reset'));
    if (!snap.exists()) return false;
    const cloudResetAt = Number(snap.data()?.resetAt || 0);
    if (!Number.isFinite(cloudResetAt) || cloudResetAt <= 0) return false;
    const localResetAt = Number(localStorage.getItem(getResetAtStorageKey(userId)) || 0);
    if (cloudResetAt > localResetAt) {
      clearSelfStudyProgress(userId, cloudResetAt);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function classifySelfStudyStatus(
  attempts: number,
  accuracy: number,
  selfStudyConfig?: SelfStudyConfig | null,
  masteryCount = 0,
): SelfStudyTopicStatus {
  if (attempts <= 0) return 'NEW';
  const cfg = normalizeSelfStudyConfig(selfStudyConfig);
  const acc = Number.isFinite(Number(accuracy)) ? Number(accuracy) : 0;
  if (acc <= cfg.thresholds.weakMax) return 'WEAK';
  if (acc < cfg.thresholds.strongMin) return 'AVERAGE';
  if (acc >= cfg.thresholds.masteryMin && masteryCount >= cfg.masteryRequiredCount) return 'MASTER';
  return 'STRONG';
}

export function recordSelfStudyTopicAttempt(
  userId: string | null | undefined,
  params: {
    lessonId: string;
    lessonTitle: string;
    subjectId: string;
    subjectName: string;
    topicId: string;
    topicTitle: string;
    hasNote: boolean;
    sessionCorrect: number;
    sessionTotal: number;
    wrongMcqIds: string[];
    selfStudyConfig?: SelfStudyConfig | null;
    revisionConfig?: RevisionConfig;
  },
): SelfStudyTopicProgress {
  const cfg = normalizeSelfStudyConfig(params.selfStudyConfig);
  const map = getSelfStudyProgressMap(userId, cfg);
  const key = makeSelfStudyTopicKey(params.lessonId, params.topicId);
  const now = Date.now();
  const prev = map[key];

  const attempts = (prev?.attempts || 0) + params.sessionTotal;
  const correct = (prev?.correct || 0) + params.sessionCorrect;
  const sessionAcc = params.sessionTotal > 0 ? Math.round((params.sessionCorrect / params.sessionTotal) * 100) : 0;
  const accuracy = sessionAcc;

  // Master requires hitting >= masteryMin (default 90%) masteryRequiredCount (default 2) times
  const prevMasteryCount = Math.max(0, Number(prev?.masteryCount) || 0);
  let masteryCount = prevMasteryCount;
  if (sessionAcc >= cfg.thresholds.masteryMin) {
    masteryCount = prevMasteryCount + 1;
  } else if (sessionAcc < cfg.thresholds.strongMin) {
    // Weak / Average resets mastery progress
    masteryCount = 0;
  } else {
    // Strong (e.g. 80..89%) keeps existing count capped below unlock requirement
    masteryCount = Math.min(prevMasteryCount, Math.max(0, cfg.masteryRequiredCount - 1));
  }

  const status = classifySelfStudyStatus(attempts, accuracy, cfg, masteryCount);

  const iv = cfg.intervalsDays;
  const getScaledMs = (baseDays: number, streak: number) => {
    const safeSec = Math.max(60, Math.round(baseDays * 86400));
    if (streak <= 1) return safeSec * 1000;
    const multiplier = Math.pow(1.5, Math.min(streak - 1, 5));
    return Math.floor(safeSec * multiplier) * 1000;
  };

  let stage = prev?.stage || 0;
  let nextDueAt = now + DAY_MS;
  let nextAction: 'NOTE' | 'MCQ' = 'MCQ';

  if (status === 'WEAK') {
    stage = 0;
    const baseDays = params.hasNote ? iv.weak.noteDays : iv.weak.mcqDays;
    nextDueAt = now + getScaledMs(baseDays, 0);
    nextAction = params.hasNote ? 'NOTE' : 'MCQ';
  } else if (status === 'AVERAGE') {
    stage = Math.min(stage + 1, 3);
    nextDueAt = now + getScaledMs(iv.average.mcqDays, stage);
    nextAction = 'MCQ';
  } else if (status === 'STRONG') {
    stage = Math.min(stage + 1, 5);
    nextDueAt = now + getScaledMs(iv.strong.mcqDays, stage);
    nextAction = 'MCQ';
  } else {
    stage = Math.min(stage + 1, 6);
    nextDueAt = now + getScaledMs(iv.mastered.noteDays || iv.mastered.mcqDays, stage);
    nextAction = 'MCQ';
  }

  const entry: SelfStudyTopicProgress = {
    key,
    lessonId: params.lessonId,
    lessonTitle: params.lessonTitle,
    subjectId: params.subjectId,
    subjectName: params.subjectName,
    topicId: params.topicId,
    topicTitle: params.topicTitle,
    hasNote: params.hasNote,
    attempts,
    correct,
    accuracy,
    masteryCount,
    stage,
    status,
    nextAction,
    lastAttemptAt: now,
    lastNoteReadAt: prev?.lastNoteReadAt || 0,
    nextDueAt,
    wrongMcqIds: params.wrongMcqIds,
  };

  map[key] = entry;
  saveSelfStudyProgressMap(userId, map);
  return entry;
}

export function markSelfStudyNoteRead(
  userId: string | null | undefined,
  params: {
    lessonId: string;
    lessonTitle: string;
    subjectId: string;
    subjectName: string;
    topicId: string;
    topicTitle: string;
  },
  selfStudyConfig?: SelfStudyConfig | null,
): SelfStudyTopicProgress {
  const map = getSelfStudyProgressMap(userId, selfStudyConfig);
  const key = makeSelfStudyTopicKey(params.lessonId, params.topicId);
  const now = Date.now();
  const prev = map[key];

  const entry: SelfStudyTopicProgress = {
    key,
    lessonId: params.lessonId,
    lessonTitle: params.lessonTitle,
    subjectId: params.subjectId,
    subjectName: params.subjectName,
    topicId: params.topicId,
    topicTitle: params.topicTitle,
    hasNote: true,
    attempts: prev?.attempts || 0,
    correct: prev?.correct || 0,
    accuracy: prev?.accuracy || 0,
    masteryCount: prev?.masteryCount || 0,
    stage: prev?.stage || 0,
    status: prev?.status || 'NEW',
    nextAction: 'MCQ', // After reading the note, prompt MCQ verification right away!
    lastAttemptAt: prev?.lastAttemptAt || 0,
    lastNoteReadAt: now,
    nextDueAt: now,
    wrongMcqIds: prev?.wrongMcqIds || [],
  };

  map[key] = entry;
  saveSelfStudyProgressMap(userId, map);
  return entry;
}

export function formatDueLabel(nextDueAt: number, status: SelfStudyTopicStatus): string {
  if (status === 'NEW') return 'Start now';
  const diff = nextDueAt - Date.now();
  if (diff <= 0) return 'Due now';
  const hours = Math.ceil(diff / HOUR_MS);
  if (hours < 24) return `In ${hours}h`;
  const days = Math.ceil(diff / DAY_MS);
  return `In ${days}d`;
}

// ── Per-Attempt Quiz History (for Explanation Bank Cards) ────────────────────

export interface SelfStudyAttemptQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  chosenIndex: number; // -1 if skipped
  explanation: string;
  topicTitle?: string;
}

export interface SelfStudyAttemptRecord {
  id: string;
  lessonId: string;
  lessonTitle: string;
  subjectId: string;
  subjectName: string;
  topicTitle?: string;
  mode: 'LESSON' | 'TOPIC' | 'SESSION';
  createdAt: number;
  total: number;
  attempted: number;
  correct: number;
  wrong: number;
  skipped: number;
  accuracy: number;
  questions: SelfStudyAttemptQuestion[];
}

const LOCAL_ATTEMPTS_PREFIX = 'nsta_self_study_attempts_v1_';
const MAX_STORED_ATTEMPTS = 150;

function getAttemptsStorageKey(userId?: string | null): string {
  return `${LOCAL_ATTEMPTS_PREFIX}${userId || 'local'}`;
}

export function getSelfStudyAttempts(userId?: string | null): SelfStudyAttemptRecord[] {
  try {
    const raw = safeParse<SelfStudyAttemptRecord[]>(
      localStorage.getItem(getAttemptsStorageKey(userId)),
      [],
    );
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((a) => a && typeof a === 'object' && Array.isArray(a.questions))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  } catch {
    return [];
  }
}

export function recordSelfStudyQuizAttempt(
  userId: string | null | undefined,
  params: Omit<SelfStudyAttemptRecord, 'id' | 'createdAt'>,
): SelfStudyAttemptRecord {
  const now = Date.now();
  const record: SelfStudyAttemptRecord = {
    ...params,
    id: `ss_att_${now}_${Math.random().toString(36).slice(2, 7)}`,
    createdAt: now,
  };
  try {
    const existing = getSelfStudyAttempts(userId);
    const next = [record, ...existing].slice(0, MAX_STORED_ATTEMPTS);
    localStorage.setItem(getAttemptsStorageKey(userId), JSON.stringify(next));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nsta-self-study-attempts-updated', { detail: { userId: userId || 'local' } }));
    }
  } catch {
    // If localStorage is full, prune older attempts and retry once
    try {
      const existing = getSelfStudyAttempts(userId).slice(0, 30);
      localStorage.setItem(getAttemptsStorageKey(userId), JSON.stringify([record, ...existing]));
    } catch {}
  }
  return record;
}

export function deleteSelfStudyAttempt(
  userId: string | null | undefined,
  attemptId: string,
): SelfStudyAttemptRecord[] {
  const next = getSelfStudyAttempts(userId).filter((a) => a.id !== attemptId);
  try {
    localStorage.setItem(getAttemptsStorageKey(userId), JSON.stringify(next));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nsta-self-study-attempts-updated', { detail: { userId: userId || 'local' } }));
    }
  } catch {}
  return next;
}

