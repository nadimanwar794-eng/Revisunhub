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

export interface SelfStudyIndex {
  enabled: boolean;
  subjects: SelfStudySubject[];
  lessons: SelfStudyLessonMeta[];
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
  accuracy: number; // 0..100
  stage: number; // 0..5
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

const DEFAULT_INDEX: SelfStudyIndex = {
  enabled: false, // Default OFF: Admin only until turned ON for students/friends
  subjects: [],
  lessons: [],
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

export function getCachedSelfStudyIndex(): SelfStudyIndex {
  try {
    const cached = safeParse<SelfStudyIndex | null>(localStorage.getItem(LOCAL_INDEX_KEY), null);
    if (cached && Array.isArray(cached.subjects) && Array.isArray(cached.lessons)) {
      return cached;
    }
  } catch {}
  return { ...DEFAULT_INDEX };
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

// ── Revision Hub Pro–style Spaced Repetition Progress Tracker ────────────────

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

const DEFAULT_THRESHOLDS = { average: 50, strong: 65, mastery: 80 };
const DEFAULT_INTERVALS = {
  weak: { revision: 1 * 24 * 3600, mcq: 3 * 24 * 3600 },
  average: { revision: 3 * 24 * 3600, mcq: 5 * 24 * 3600 },
  strong: { revision: 7 * 24 * 3600, mcq: 10 * 24 * 3600 },
  mastered: { revision: 30 * 24 * 3600, mcq: 10 * 24 * 3600 },
};

export function makeSelfStudyTopicKey(lessonId: string, topicId: string): string {
  return `${lessonId}::${topicId}`;
}

function getProgressStorageKey(userId?: string | null): string {
  return `${LOCAL_PROGRESS_PREFIX}${userId || 'local'}`;
}

export function getSelfStudyProgressMap(
  userId?: string | null,
  revisionConfig?: RevisionConfig,
): Record<string, SelfStudyTopicProgress> {
  try {
    const raw = safeParse<Record<string, SelfStudyTopicProgress>>(
      localStorage.getItem(getProgressStorageKey(userId)),
      {},
    );
    const normalized: Record<string, SelfStudyTopicProgress> = {};
    for (const [k, entry] of Object.entries(raw)) {
      if (!entry || typeof entry !== 'object') continue;
      if ((entry.attempts || 0) > 0) {
        normalized[k] = {
          ...entry,
          status: classifySelfStudyStatus(entry.attempts, entry.accuracy || 0, revisionConfig),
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

export function classifySelfStudyStatus(
  attempts: number,
  accuracy: number,
  revisionConfig?: RevisionConfig,
): SelfStudyTopicStatus {
  if (attempts <= 0) return 'NEW';
  const th = revisionConfig?.thresholds || DEFAULT_THRESHOLDS;
  if (accuracy < th.average) return 'WEAK';
  if (accuracy < th.strong) return 'AVERAGE';
  if (accuracy < th.mastery) return 'STRONG';
  return 'MASTER';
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
    revisionConfig?: RevisionConfig;
  },
): SelfStudyTopicProgress {
  const map = getSelfStudyProgressMap(userId, params.revisionConfig);
  const key = makeSelfStudyTopicKey(params.lessonId, params.topicId);
  const now = Date.now();
  const prev = map[key];

  const attempts = (prev?.attempts || 0) + params.sessionTotal;
  const correct = (prev?.correct || 0) + params.sessionCorrect;
  const sessionAcc = params.sessionTotal > 0 ? Math.round((params.sessionCorrect / params.sessionTotal) * 100) : 0;
  // Blend recent performance (70%) + overall (30%) so improving topics genuinely move to Average/Strong/Master
  const overallAcc = attempts > 0 ? Math.round((correct / attempts) * 100) : 0;
  const accuracy = prev ? Math.round(sessionAcc * 0.7 + overallAcc * 0.3) : sessionAcc;
  const status = classifySelfStudyStatus(attempts, accuracy, params.revisionConfig);

  const intervals = params.revisionConfig?.intervals || DEFAULT_INTERVALS;
  const getScaledMs = (baseSeconds: number, streak: number) => {
    const safeSec = Math.max(60, Number(baseSeconds) || 0);
    if (streak <= 1) return safeSec * 1000;
    const multiplier = Math.pow(1.5, Math.min(streak - 1, 5));
    return Math.floor(safeSec * multiplier) * 1000;
  };

  let stage = prev?.stage || 0;
  let nextDueAt = now + DAY_MS;
  let nextAction: 'NOTE' | 'MCQ' = 'MCQ';

  if (status === 'WEAK') {
    stage = 0;
    const baseSec = params.hasNote ? intervals.weak.revision : intervals.weak.mcq;
    nextDueAt = now + getScaledMs(baseSec, 0);
    nextAction = params.hasNote ? 'NOTE' : 'MCQ';
  } else if (status === 'AVERAGE') {
    stage = Math.min(stage + 1, 3);
    nextDueAt = now + getScaledMs(intervals.average.mcq, stage);
    nextAction = 'MCQ';
  } else if (status === 'STRONG') {
    stage = Math.min(stage + 1, 5);
    nextDueAt = now + getScaledMs(intervals.strong.mcq, stage);
    nextAction = 'MCQ';
  } else {
    // MASTER uses Revision Hub's mastered interval (with exponential streak scaling)
    stage = Math.min(stage + 1, 6);
    const baseSec = intervals.mastered?.revision || intervals.mastered?.mcq || DEFAULT_INTERVALS.mastered.revision;
    nextDueAt = now + getScaledMs(baseSec, stage);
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
): SelfStudyTopicProgress {
  const map = getSelfStudyProgressMap(userId);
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
