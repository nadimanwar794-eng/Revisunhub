import localforage from 'localforage';
import JSZip from 'jszip';
import type { Board, LucentNoteEntry, MCQItem, SystemSettings } from '../types';
import { FULL_SYLLABUS } from '../utils/full_syllabus_data';
import { sbUploadMedia } from '../supabase';

export type QuestionBankBoard = 'cbse' | 'bseb';

// Tuple format used by /data/mcq-bank/*.json:
// [id, questionText, [optA, optB, optC, optD], correctIndex, explanation, tag, topicEn, topicHi]
export type CompactQuestionTuple = [
  string,
  string,
  string[],
  number,
  string?,
  string?,
  string?,
  string?,
];

export interface SubjectQuestionBankPayload {
  v?: number;
  board: QuestionBankBoard;
  classLevel: number;
  subjectId: string;
  lessons: Record<string, CompactQuestionTuple[]>;
}

export interface QuestionBankManifest {
  v: number;
  files: string[];
  counts?: Record<string, number>;
}

export interface CustomZipBankStore {
  v: number;
  updatedAt: string;
  files: Record<string, SubjectQuestionBankPayload>;
  importedBundleIds?: string[];
}

export interface DefaultBankLessonSummary {
  id: string;
  lessonTitle: string;
  classLevel: string;
  board: 'CBSE' | 'BSEB';
  bankBoard: QuestionBankBoard;
  subjectId: string; // normalized app subject id e.g. 'physics', 'math', 'science'
  rawSubjectId: string; // e.g. 'mathematics', 'physics', 'polity'
  subjectLabel: string;
  questions: MCQItem[];
  mcqCount: number;
  isDefaultBank: true;
  isCustomZip?: boolean;
}

export interface ZipImportSummary {
  totalFilesProcessed: number;
  totalFilesMatched: number;
  totalLessonsImported: number;
  totalQuestionsImported: number;
  totalQuestionsAdded: number;
  boards: string[];
  classes: string[];
  subjects: string[];
  skippedFiles: string[];
  cloudUrl?: string;
}

const CUSTOM_ZIP_BANK_STORAGE_KEY = 'nsta_custom_zip_mcq_bank_v1';
const CUSTOM_ZIP_META_KEY = 'nsta_custom_zip_mcq_meta_v1';
export const DEFAULT_BANK_UPDATED_EVENT = 'nsta-default-bank-updated';

const SUBJECT_NAMES_EN: Record<string, string> = {
  physics: 'Physics',
  chemistry: 'Chemistry',
  biology: 'Biology',
  mathematics: 'Mathematics',
  math: 'Mathematics',
  history: 'History',
  geography: 'Geography',
  polity: 'Political Science',
  economics: 'Economics',
  science: 'Science',
  sst: 'Social Science',
  social_science: 'Social Science',
};

const SUBJECT_NAMES_HI: Record<string, string> = {
  physics: 'भौतिकी',
  chemistry: 'रसायन शास्त्र',
  biology: 'जीव विज्ञान',
  mathematics: 'गणित',
  math: 'गणित',
  history: 'इतिहास',
  geography: 'भूगोल',
  polity: 'राजनीति विज्ञान',
  economics: 'अर्थशास्त्र',
  science: 'विज्ञान',
  sst: 'सामाजिक विज्ञान',
  social_science: 'सामाजिक विज्ञान',
};

const SUBJECT_SHORT_TO_RAW: Record<string, string> = {
  phy: 'physics',
  physics: 'physics',
  che: 'chemistry',
  chem: 'chemistry',
  chemistry: 'chemistry',
  bio: 'biology',
  biology: 'biology',
  math: 'mathematics',
  maths: 'mathematics',
  mathematics: 'mathematics',
  his: 'history',
  hist: 'history',
  history: 'history',
  geo: 'geography',
  geog: 'geography',
  geography: 'geography',
  pol: 'polity',
  polity: 'polity',
  civics: 'polity',
  political: 'polity',
  eco: 'economics',
  econ: 'economics',
  economics: 'economics',
};

// Memory caches bounded via LRU so RAM never balloons on 3-4 GB devices
const MAX_BUILT_IN_FILES_IN_RAM = 10;
let _manifestPromise: Promise<QuestionBankManifest | null> | null = null;
let _manifestCache: QuestionBankManifest | null = null;
const _builtInFileCache = new Map<string, SubjectQuestionBankPayload>();
const _builtInFilePromises = new Map<string, Promise<SubjectQuestionBankPayload | null>>();
let _customZipCache: CustomZipBankStore | null = null;
let _customZipLoaded = false;
let _customZipLoadPromise: Promise<CustomZipBankStore> | null = null;
const _classPreloadPromises = new Map<string, Promise<void>>();
const _subjectPreloadPromises = new Map<string, Promise<void>>();
const _hydratedBundleIds = new Set<string>();

function setBoundedBuiltInCache(key: string, payload: SubjectQuestionBankPayload): void {
  if (_builtInFileCache.has(key)) {
    _builtInFileCache.delete(key);
  } else if (_builtInFileCache.size >= MAX_BUILT_IN_FILES_IN_RAM) {
    const oldestKey = _builtInFileCache.keys().next().value;
    if (oldestKey) _builtInFileCache.delete(oldestKey);
  }
  _builtInFileCache.set(key, payload);
}

export function clearDefaultBankMemoryCache(): void {
  _builtInFileCache.clear();
  _builtInFilePromises.clear();
  _classPreloadPromises.clear();
  _subjectPreloadPromises.clear();
  _customZipCache = null;
  _customZipLoaded = false;
}

export function normalizeAppBoardToBankBoards(board?: Board | string | null): QuestionBankBoard[] {
  const b = String(board || '').trim().toUpperCase();
  if (b === 'BSEB') return ['bseb'];
  if (b === 'CBSE' || b === 'NCERT_EN' || b === 'NCERT_HI' || b === 'NCERT') return ['cbse'];
  return ['cbse', 'bseb'];
}

export function normalizeRawSubjectToAppId(rawSubject: string): string {
  const s = String(rawSubject || '').trim().toLowerCase();
  if (s === 'mathematics' || s === 'maths') return 'math';
  return SUBJECT_SHORT_TO_RAW[s] === 'mathematics' ? 'math' : (SUBJECT_SHORT_TO_RAW[s] || s);
}

export function rawSubjectAliasesForAppSubject(appSubjectId: string, classLevel?: string): string[] {
  const s = String(appSubjectId || '').trim().toLowerCase();
  const cls = String(classLevel || '').trim();
  if (s === 'math' || s === 'mathematics') return ['mathematics'];
  if (s === 'science') return ['physics', 'chemistry', 'biology'];
  if (s === 'sst' || s === 'social_science' || s === 'social science') {
    return ['history', 'geography', 'polity', 'economics'];
  }
  if (s === 'political science' || s === 'civics') return ['polity'];
  const mapped = SUBJECT_SHORT_TO_RAW[s];
  if (mapped) return [mapped];
  if (['6', '7', '8'].includes(cls) && s === 'science') {
    return ['physics', 'chemistry', 'biology'];
  }
  return [s];
}

function getSyllabusLookupKey(bankBoard: QuestionBankBoard, classLevel: string, rawSubject: string): string {
  const bPrefix = bankBoard === 'bseb' ? 'BSEB' : 'CBSE';
  const subTitle = SUBJECT_NAMES_EN[rawSubject] || rawSubject;
  return `${bPrefix}-${classLevel}-${subTitle}`;
}

export function deriveCleanLessonTitle(
  lessonId: string,
  bankBoard: QuestionBankBoard,
  classLevel: string,
  rawSubject: string,
  tuples: CompactQuestionTuple[]
): string {
  // Parse lesson ID patterns like c10_phy_1, bseb_c10_math_10b, c6_bio_2
  const idMatch = lessonId.match(/(?:^|_)(\d+)([a-z])?$/i);
  const chNum = idMatch ? parseInt(idMatch[1], 10) : null;
  const partSuffix = idMatch?.[2] ? ` (Part ${idMatch[2].toUpperCase()})` : '';

  // Find dominant topic string from tuples
  const topicCounts = new Map<string, number>();
  for (const t of tuples) {
    const rawTopic = bankBoard === 'bseb' ? (t[7] || t[6] || '') : (t[6] || t[7] || '');
    const clean = String(rawTopic || '').trim();
    if (clean) {
      topicCounts.set(clean, (topicCounts.get(clean) || 0) + 1);
    }
  }
  let topTopic = '';
  let maxC = 0;
  topicCounts.forEach((count, key) => {
    if (count > maxC) {
      maxC = count;
      topTopic = key;
    }
  });

  // Check FULL_SYLLABUS for exact chapter name
  let syllabusChapter = '';
  if (chNum && chNum >= 1) {
    const directKey = getSyllabusLookupKey(bankBoard, classLevel, rawSubject);
    const listDirect = FULL_SYLLABUS[directKey];
    if (Array.isArray(listDirect) && listDirect[chNum - 1]) {
      syllabusChapter = listDirect[chNum - 1];
    } else if (['physics', 'chemistry', 'biology'].includes(rawSubject)) {
      const sciKey = `${bankBoard === 'bseb' ? 'BSEB' : 'CBSE'}-${classLevel}-Science`;
      const listSci = FULL_SYLLABUS[sciKey];
      if (Array.isArray(listSci) && listSci[chNum - 1]) {
        syllabusChapter = listSci[chNum - 1];
      }
    }
  }

  const chPrefix = chNum ? `Ch ${chNum}${partSuffix}` : lessonId.replace(/^(bseb_|cbse_)?c\d+_/i, '');
  if (syllabusChapter) {
    return `${chPrefix}: ${syllabusChapter}`;
  }
  if (topTopic) {
    const subLabel = bankBoard === 'bseb'
      ? (SUBJECT_NAMES_HI[rawSubject] || SUBJECT_NAMES_EN[rawSubject] || rawSubject)
      : (SUBJECT_NAMES_EN[rawSubject] || rawSubject);
    return `${chPrefix}: ${topTopic} (${subLabel})`;
  }
  return `${chPrefix} — ${SUBJECT_NAMES_EN[rawSubject] || rawSubject}`;
}

export function tupleToMcqItem(
  tuple: CompactQuestionTuple,
  lessonId: string,
  bankBoard: QuestionBankBoard,
  classLevel: string,
  rawSubject: string,
  idx: number
): MCQItem | null {
  if (!Array.isArray(tuple) || !tuple[1]) return null;
  const question = String(tuple[1] || '').trim();
  const rawOpts = Array.isArray(tuple[2]) ? tuple[2] : [];
  const options = rawOpts.map((o) => String(o ?? '').trim()).filter(Boolean);
  if (!question || options.length < 2) return null;
  while (options.length < 4) {
    options.push(`Option ${String.fromCharCode(65 + options.length)}`);
  }
  const ansIdx = typeof tuple[3] === 'number' && tuple[3] >= 0 && tuple[3] < 4 ? tuple[3] : 0;
  const topicText = String(
    (bankBoard === 'bseb' ? (tuple[7] || tuple[6]) : (tuple[6] || tuple[7])) ||
    SUBJECT_NAMES_EN[rawSubject] ||
    rawSubject
  ).trim();

  return {
    id: String(tuple[0] || `def_${bankBoard}_c${classLevel}_${lessonId}_${idx}`),
    question,
    options: options.slice(0, 4),
    correctAnswer: ansIdx,
    explanation: String(tuple[4] || '').trim(),
    topic: topicText,
    subject: SUBJECT_NAMES_EN[rawSubject] || rawSubject,
    classLevel: String(classLevel),
    board: bankBoard.toUpperCase(),
    difficultyLevel: 'Medium',
  } as MCQItem & { subject?: string; classLevel?: string; board?: string };
}

// ─── Custom ZIP Bank (IndexedDB via localforage) ────────────────────────────
export async function loadCustomZipBank(): Promise<CustomZipBankStore> {
  if (_customZipLoaded && _customZipCache) return _customZipCache;
  if (_customZipLoadPromise) return _customZipLoadPromise;

  _customZipLoadPromise = (async () => {
    try {
      const stored = await localforage.getItem<CustomZipBankStore>(CUSTOM_ZIP_BANK_STORAGE_KEY);
      if (stored && typeof stored === 'object' && stored.files) {
        _customZipCache = stored;
        _customZipLoaded = true;
        return stored;
      }
    } catch (e) {
      console.warn('[DefaultBank] Failed to read custom ZIP bank from IndexedDB:', e);
    }
    const empty: CustomZipBankStore = { v: 1, updatedAt: '', files: {}, importedBundleIds: [] };
    _customZipCache = empty;
    _customZipLoaded = true;
    return empty;
  })();

  try {
    return await _customZipLoadPromise;
  } finally {
    _customZipLoadPromise = null;
  }
}

export function getCustomZipMeta(): {
  totalFiles: number;
  totalQuestions: number;
  updatedAt: string;
  classes: string[];
  boards: string[];
} | null {
  try {
    const raw = localStorage.getItem(CUSTOM_ZIP_META_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function persistCustomZipBank(store: CustomZipBankStore): Promise<void> {
  _customZipCache = store;
  _customZipLoaded = true;
  await localforage.setItem(CUSTOM_ZIP_BANK_STORAGE_KEY, store);

  let totalQuestions = 0;
  const boards = new Set<string>();
  const classes = new Set<string>();
  const fileEntries = Object.values(store.files || {});
  fileEntries.forEach((f) => {
    if (!f) return;
    boards.add(String(f.board || '').toUpperCase());
    classes.add(String(f.classLevel || ''));
    Object.values(f.lessons || {}).forEach((arr) => {
      if (Array.isArray(arr)) totalQuestions += arr.length;
    });
  });

  try {
    localStorage.setItem(
      CUSTOM_ZIP_META_KEY,
      JSON.stringify({
        totalFiles: fileEntries.length,
        totalQuestions,
        updatedAt: store.updatedAt || new Date().toISOString(),
        classes: Array.from(classes).filter(Boolean).sort(),
        boards: Array.from(boards).filter(Boolean).sort(),
      })
    );
  } catch {}

  try {
    window.dispatchEvent(new CustomEvent(DEFAULT_BANK_UPDATED_EVENT));
  } catch {}
}

export async function clearCustomZipBank(): Promise<void> {
  await persistCustomZipBank({
    v: 1,
    updatedAt: new Date().toISOString(),
    files: {},
    importedBundleIds: [],
  });
}

// ─── Static Built-in Bank Loaders (/data/mcq-bank/) ──────────────────────────
export async function loadBankManifest(): Promise<QuestionBankManifest | null> {
  if (_manifestCache) return _manifestCache;
  if (_manifestPromise) return _manifestPromise;

  _manifestPromise = (async () => {
    try {
      const res = await fetch('/data/mcq-bank/manifest.json');
      if (!res.ok) return null;
      const data = (await res.json()) as QuestionBankManifest;
      if (data && Array.isArray(data.files)) {
        _manifestCache = data;
        return data;
      }
    } catch (e) {
      console.warn('[DefaultBank] Failed to load manifest.json:', e);
    }
    return null;
  })();

  try {
    return await _manifestPromise;
  } finally {
    _manifestPromise = null;
  }
}

export function getCachedManifest(): QuestionBankManifest | null {
  return _manifestCache;
}

async function fetchBuiltInFile(fileKey: string): Promise<SubjectQuestionBankPayload | null> {
  if (_builtInFileCache.has(fileKey)) {
    const hit = _builtInFileCache.get(fileKey) || null;
    if (hit) {
      // Refresh LRU recency
      _builtInFileCache.delete(fileKey);
      _builtInFileCache.set(fileKey, hit);
    }
    return hit;
  }
  if (_builtInFilePromises.has(fileKey)) {
    return _builtInFilePromises.get(fileKey) || null;
  }

  const p = (async () => {
    try {
      const res = await fetch(`/data/mcq-bank/${fileKey}.json`);
      if (!res.ok) return null;
      const payload = (await res.json()) as SubjectQuestionBankPayload;
      if (payload && payload.lessons) {
        setBoundedBuiltInCache(fileKey, payload);
        return payload;
      }
    } catch (e) {
      console.warn(`[DefaultBank] Failed fetching ${fileKey}.json:`, e);
    }
    return null;
  })();

  _builtInFilePromises.set(fileKey, p);
  try {
    return await p;
  } finally {
    _builtInFilePromises.delete(fileKey);
  }
}

// Merge built-in payload + custom ZIP payload for a given `<board>_c<class>_<subject>` key
function getMergedCachedPayloadForKey(fileKey: string): SubjectQuestionBankPayload | null {
  const builtIn = _builtInFileCache.get(fileKey) || null;
  const custom = _customZipCache?.files?.[fileKey] || null;
  if (!builtIn && !custom) return null;
  if (!custom) return builtIn;
  if (!builtIn) return custom;

  const mergedLessons: Record<string, CompactQuestionTuple[]> = {};
  const allLessonKeys = new Set([
    ...Object.keys(builtIn.lessons || {}),
    ...Object.keys(custom.lessons || {}),
  ]);

  allLessonKeys.forEach((lid) => {
    const baseArr = builtIn.lessons?.[lid] || [];
    const customArr = custom.lessons?.[lid] || [];
    if (customArr.length === 0) {
      mergedLessons[lid] = baseArr;
    } else if (baseArr.length === 0) {
      mergedLessons[lid] = customArr;
    } else {
      const seenQ = new Set<string>();
      const combined: CompactQuestionTuple[] = [];
      for (const item of [...customArr, ...baseArr]) {
        const key = String(item?.[1] || '').trim().toLowerCase();
        if (!key || seenQ.has(key)) continue;
        seenQ.add(key);
        combined.push(item);
      }
      mergedLessons[lid] = combined;
    }
  });

  return {
    v: custom.v || builtIn.v || 1,
    board: builtIn.board || custom.board,
    classLevel: builtIn.classLevel || custom.classLevel,
    subjectId: builtIn.subjectId || custom.subjectId,
    lessons: mergedLessons,
  };
}

// Hydrate any remote ZIP bundles stored by admin in SystemSettings
export async function syncRemoteZipBundlesFromSettings(settings?: SystemSettings | null): Promise<void> {
  const bundles = settings?.customQuestionBankBundles;
  if (!Array.isArray(bundles) || bundles.length === 0) return;

  const customStore = await loadCustomZipBank();
  const importedSet = new Set(customStore.importedBundleIds || []);

  for (const b of bundles) {
    if (!b || !b.id || !b.url) continue;
    if (importedSet.has(b.id) || _hydratedBundleIds.has(b.id)) continue;
    _hydratedBundleIds.add(b.id);
    try {
      const res = await fetch(b.url);
      if (!res.ok) continue;
      const blob = await res.blob();
      await importQuestionBankFromFile(
        new File([blob], b.fileName || 'question-bank.zip', { type: blob.type || 'application/zip' }),
        b.mode || 'MERGE',
        { skipCloudUpload: true, bundleId: b.id }
      );
    } catch (e) {
      console.warn('[DefaultBank] Remote ZIP bundle sync skipped:', b.fileName, e);
    }
  }
}

export async function preloadDefaultBankForClass(
  classLevel: string,
  board?: Board | string | null,
  settings?: SystemSettings | null
): Promise<void> {
  const clsNum = parseInt(String(classLevel || '').trim(), 10);
  if (isNaN(clsNum) || clsNum < 6 || clsNum > 12) {
    await loadCustomZipBank();
    return;
  }

  const bankBoards = normalizeAppBoardToBankBoards(board);
  const cacheKey = `${clsNum}_${bankBoards.join('_')}`;
  if (_classPreloadPromises.has(cacheKey)) {
    return _classPreloadPromises.get(cacheKey);
  }

  const job = (async () => {
    await Promise.all([
      loadBankManifest(),
      loadCustomZipBank(),
      syncRemoteZipBundlesFromSettings(settings),
    ]);

    const manifest = _manifestCache;
    const subjects = ['physics', 'chemistry', 'biology', 'mathematics', 'history', 'geography', 'polity', 'economics'];
    const keysToFetch: string[] = [];

    for (const b of bankBoards) {
      for (const s of subjects) {
        const key = `${b}_c${clsNum}_${s}`;
        if (!manifest || manifest.files.includes(key)) {
          keysToFetch.push(key);
        }
      }
    }

    await Promise.all(keysToFetch.map((k) => fetchBuiltInFile(k)));
    try {
      window.dispatchEvent(new CustomEvent(DEFAULT_BANK_UPDATED_EVENT));
    } catch {}
  })();

  _classPreloadPromises.set(cacheKey, job);
  try {
    await job;
  } finally {
    _classPreloadPromises.delete(cacheKey);
  }
}

export async function preloadDefaultBankForSubject(
  classLevel: string,
  subjectId?: string | null,
  board?: Board | string | null,
  settings?: SystemSettings | null
): Promise<void> {
  const cleanSub = String(subjectId || '').trim();
  if (!cleanSub || cleanSub.toUpperCase() === 'ALL') {
    return preloadDefaultBankForClass(classLevel, board, settings);
  }

  const clsNum = parseInt(String(classLevel || '').trim(), 10);
  if (isNaN(clsNum) || clsNum < 6 || clsNum > 12) {
    await loadCustomZipBank();
    return;
  }

  const bankBoards = normalizeAppBoardToBankBoards(board);
  const rawSubjects = rawSubjectAliasesForAppSubject(cleanSub, String(clsNum));
  const cacheKey = `${clsNum}_${bankBoards.join('_')}_${rawSubjects.join('_')}`;
  if (_subjectPreloadPromises.has(cacheKey)) {
    return _subjectPreloadPromises.get(cacheKey);
  }

  const job = (async () => {
    await Promise.all([
      loadBankManifest(),
      loadCustomZipBank(),
      syncRemoteZipBundlesFromSettings(settings),
    ]);

    const manifest = _manifestCache;
    const keysToFetch: string[] = [];
    for (const b of bankBoards) {
      for (const s of rawSubjects) {
        const key = `${b}_c${clsNum}_${s}`;
        if (!manifest || manifest.files.includes(key)) {
          keysToFetch.push(key);
        }
      }
    }

    await Promise.all(keysToFetch.map((k) => fetchBuiltInFile(k)));
    try {
      window.dispatchEvent(new CustomEvent(DEFAULT_BANK_UPDATED_EVENT));
    } catch {}
  })();

  _subjectPreloadPromises.set(cacheKey, job);
  try {
    await job;
  } finally {
    _subjectPreloadPromises.delete(cacheKey);
  }
}

export async function preloadAllDefaultBankClasses(settings?: SystemSettings | null): Promise<void> {
  // Never dump all 32 MB (112 files) into RAM at once — load only manifest + default class 10 safely
  await preloadDefaultBankForClass('10', null, settings);
}

// Synchronous read from already-loaded memory caches (returns empty if class not preloaded yet)
export function getCachedDefaultMcqsForClass(
  classLevel: string,
  board?: Board | string | null,
  subjectId?: string
): MCQItem[] {
  const clsNum = parseInt(String(classLevel || '').trim(), 10);
  if (isNaN(clsNum) || clsNum < 6 || clsNum > 12) return [];

  const bankBoards = normalizeAppBoardToBankBoards(board);
  const rawSubjects = subjectId
    ? rawSubjectAliasesForAppSubject(subjectId, String(clsNum))
    : ['physics', 'chemistry', 'biology', 'mathematics', 'history', 'geography', 'polity', 'economics'];

  const results: MCQItem[] = [];
  const seen = new Set<string>();

  // Gather matching custom keys as well (in case custom ZIP added extra subjects)
  const keys = new Set<string>();
  for (const b of bankBoards) {
    for (const s of rawSubjects) {
      keys.add(`${b}_c${clsNum}_${s}`);
    }
  }
  if (!subjectId && _customZipCache?.files) {
    Object.keys(_customZipCache.files).forEach((k) => {
      const f = _customZipCache!.files[k];
      if (f && Number(f.classLevel) === clsNum && bankBoards.includes(f.board)) {
        keys.add(k);
      }
    });
  }

  keys.forEach((key) => {
    const payload = getMergedCachedPayloadForKey(key);
    if (!payload || !payload.lessons) return;
    Object.entries(payload.lessons).forEach(([lessonId, tuples]) => {
      if (!Array.isArray(tuples)) return;
      tuples.forEach((t, idx) => {
        const item = tupleToMcqItem(t, lessonId, payload.board, String(payload.classLevel), payload.subjectId, idx);
        if (!item) return;
        const dedupeKey = item.question.trim().toLowerCase();
        if (seen.has(dedupeKey)) return;
        seen.add(dedupeKey);
        results.push(item);
      });
    });
  });

  return results;
}

export async function loadDefaultMcqsForClass(
  classLevel: string,
  board?: Board | string | null,
  subjectId?: string,
  settings?: SystemSettings | null
): Promise<MCQItem[]> {
  await preloadDefaultBankForClass(classLevel, board, settings);
  return getCachedDefaultMcqsForClass(classLevel, board, subjectId);
}

// Get structured chapter lessons from default + custom ZIP bank for Class 6-12 & Study Room
export function getCachedDefaultLessons(
  classLevel?: string | 'ALL',
  board?: Board | string | null,
  appSubjectId?: string
): DefaultBankLessonSummary[] {
  const targetClasses =
    !classLevel || classLevel === 'ALL'
      ? [6, 7, 8, 9, 10, 11, 12]
      : [parseInt(String(classLevel), 10)].filter((n) => !isNaN(n) && n >= 6 && n <= 12);

  if (targetClasses.length === 0) return [];

  const bankBoards = normalizeAppBoardToBankBoards(board);
  const lessons: DefaultBankLessonSummary[] = [];

  for (const clsNum of targetClasses) {
    const rawSubjects = appSubjectId
      ? rawSubjectAliasesForAppSubject(appSubjectId, String(clsNum))
      : ['physics', 'chemistry', 'biology', 'mathematics', 'history', 'geography', 'polity', 'economics'];

    const candidateKeys = new Set<string>();
    for (const b of bankBoards) {
      for (const s of rawSubjects) {
        candidateKeys.add(`${b}_c${clsNum}_${s}`);
      }
    }
    if (!appSubjectId && _customZipCache?.files) {
      Object.keys(_customZipCache.files).forEach((k) => {
        const f = _customZipCache!.files[k];
        if (f && Number(f.classLevel) === clsNum && bankBoards.includes(f.board)) {
          candidateKeys.add(k);
        }
      });
    }

    candidateKeys.forEach((key) => {
      const payload = getMergedCachedPayloadForKey(key);
      if (!payload || !payload.lessons) return;

      const sortedLessonEntries = Object.entries(payload.lessons).sort(([a], [b]) => {
        const ma = a.match(/(\d+)([a-z])?$/i);
        const mb = b.match(/(\d+)([a-z])?$/i);
        const na = ma ? parseInt(ma[1], 10) : 999;
        const nb = mb ? parseInt(mb[1], 10) : 999;
        if (na !== nb) return na - nb;
        return a.localeCompare(b);
      });

      const isCustomKey = Boolean(_customZipCache?.files?.[key]);
      const normalizedSub = normalizeRawSubjectToAppId(payload.subjectId);
      const subjectLabel =
        payload.board === 'bseb'
          ? (SUBJECT_NAMES_HI[payload.subjectId] || SUBJECT_NAMES_EN[payload.subjectId] || payload.subjectId)
          : (SUBJECT_NAMES_EN[payload.subjectId] || payload.subjectId);

      sortedLessonEntries.forEach(([lessonId, tuples]) => {
        if (!Array.isArray(tuples) || tuples.length === 0) return;
        const items: MCQItem[] = [];
        tuples.forEach((t, idx) => {
          const item = tupleToMcqItem(t, lessonId, payload.board, String(clsNum), payload.subjectId, idx);
          if (item) items.push(item);
        });
        if (items.length === 0) return;

        const cleanTitle = deriveCleanLessonTitle(
          lessonId,
          payload.board,
          String(clsNum),
          payload.subjectId,
          tuples
        );

        lessons.push({
          id: `default_${payload.board}_c${clsNum}_${lessonId}`,
          lessonTitle: cleanTitle,
          classLevel: String(clsNum),
          board: payload.board === 'bseb' ? 'BSEB' : 'CBSE',
          bankBoard: payload.board,
          subjectId: normalizedSub,
          rawSubjectId: payload.subjectId,
          subjectLabel,
          questions: items,
          mcqCount: items.length,
          isDefaultBank: true,
          isCustomZip: isCustomKey,
        });
      });
    });
  }

  return lessons;
}

// Convert DefaultBankLessonSummary list to LucentNoteEntry[] so Student Class 6-12 Subject View & Study Room can open them seamlessly
export function defaultLessonsToLucentEntries(
  lessons: DefaultBankLessonSummary[],
  boardOverride?: Board | string
): LucentNoteEntry[] {
  return lessons.map((l) => {
    const effectiveBoard = boardOverride || (l.bankBoard === 'bseb' ? 'BSEB' : 'NCERT_EN');
    return {
      id: l.id,
      subject: l.subjectId,
      bookName: `${l.board} Default Question Bank`,
      lessonTitle: `[${l.board}] ${l.lessonTitle}`,
      classLevel: l.classLevel as any,
      board: effectiveBoard as any,
      chapterId: l.id,
      mcqOnly: true,
      isSampleLesson: true,
      locked: false,
      pages: [
        {
          id: `${l.id}_p1`,
          pageNo: '1',
          topicName: l.subjectLabel,
          content: `${l.board} Class ${l.classLevel} ${l.subjectLabel} — ${l.mcqCount} Objective Questions`,
          chunkNotes: `${l.lessonTitle} (${l.mcqCount} Objective MCQs)`,
          mcqs: l.questions,
        },
      ],
    } as LucentNoteEntry;
  });
}

// Quick manifest-based counts for Home Class Card & Subject Cards BEFORE fetching every file
export function getManifestStatsForClass(
  classLevel: string,
  board?: Board | string | null
): { lessonCount: number; mcqCount: number; bySubject: Record<string, { lessons: number; mcqs: number }> } {
  const clsNum = parseInt(String(classLevel || '').trim(), 10);
  const empty = { lessonCount: 0, mcqCount: 0, bySubject: {} as Record<string, { lessons: number; mcqs: number }> };
  if (isNaN(clsNum) || clsNum < 6 || clsNum > 12) return empty;

  const bankBoards = normalizeAppBoardToBankBoards(board);
  const bySubject: Record<string, { lessons: number; mcqs: number }> = {};
  let lessonCount = 0;
  let mcqCount = 0;

  const subPrefixes: Record<string, string> = {
    bio: 'biology',
    che: 'chemistry',
    eco: 'economics',
    geo: 'geography',
    his: 'history',
    math: 'mathematics',
    phy: 'physics',
    pol: 'polity',
  };

  if (_manifestCache?.counts) {
    Object.entries(_manifestCache.counts).forEach(([lid, count]) => {
      const isBseb = lid.startsWith('bseb_');
      const lidBoard: QuestionBankBoard = isBseb ? 'bseb' : 'cbse';
      if (!bankBoards.includes(lidBoard)) return;
      const m = lid.match(/^(?:bseb_)?c(\d+)_([a-z]+)_/i);
      if (!m || parseInt(m[1], 10) !== clsNum) return;
      const rawSub = subPrefixes[m[2].toLowerCase()] || m[2].toLowerCase();
      const appSub = normalizeRawSubjectToAppId(rawSub);
      const qNum = Number(count || 0);
      lessonCount += 1;
      mcqCount += qNum;
      if (!bySubject[appSub]) bySubject[appSub] = { lessons: 0, mcqs: 0 };
      bySubject[appSub].lessons += 1;
      bySubject[appSub].mcqs += qNum;
    });
  }

  // Also add custom ZIP counts (for keys not already counted or extra questions)
  if (_customZipCache?.files) {
    Object.entries(_customZipCache.files).forEach(([fileKey, payload]) => {
      if (!payload || Number(payload.classLevel) !== clsNum) return;
      if (!bankBoards.includes(payload.board)) return;
      const appSub = normalizeRawSubjectToAppId(payload.subjectId);
      const alreadyInManifest = Boolean(_manifestCache?.files?.includes(fileKey));
      if (!alreadyInManifest) {
        const entries = Object.entries(payload.lessons || {});
        entries.forEach(([, arr]) => {
          const qLen = Array.isArray(arr) ? arr.length : 0;
          lessonCount += 1;
          mcqCount += qLen;
          if (!bySubject[appSub]) bySubject[appSub] = { lessons: 0, mcqs: 0 };
          bySubject[appSub].lessons += 1;
          bySubject[appSub].mcqs += qLen;
        });
      }
    });
  }

  return { lessonCount, mcqCount, bySubject };
}

// ─── ZIP / JSON Importer (Admin Tool + Remote Hydration) ──────────────────────
function inferMetaFromFileName(fileName: string): {
  board?: QuestionBankBoard;
  classLevel?: number;
  subjectId?: string;
} {
  const base = fileName.replace(/^.*\//, '').replace(/\.json$/i, '').toLowerCase();
  const cleanBase = base.replace(/_[0-9a-f]{6,12}$/i, '');
  let board: QuestionBankBoard | undefined;
  if (cleanBase.includes('bseb') || cleanBase.includes('bihar')) board = 'bseb';
  else if (cleanBase.includes('cbse') || cleanBase.includes('ncert')) board = 'cbse';

  let classLevel: number | undefined;
  const clsMatch = cleanBase.match(/(?:^|[_-])c(?:lass)?[_-]?(\d{1,2})(?:[_-]|$)/i);
  if (clsMatch) {
    const n = parseInt(clsMatch[1], 10);
    if (n >= 6 && n <= 12) classLevel = n;
  }

  let subjectId: string | undefined;
  for (const [alias, canonical] of Object.entries(SUBJECT_SHORT_TO_RAW)) {
    if (new RegExp(`(?:^|[_-])${alias}(?:[_-]|$)`, 'i').test(cleanBase)) {
      subjectId = canonical;
      break;
    }
  }

  return { board, classLevel, subjectId };
}

function normalizeGenericQuestionToTuple(q: any, fallbackId: string): CompactQuestionTuple | null {
  if (!q) return null;
  if (Array.isArray(q)) {
    if (typeof q[1] === 'string' && Array.isArray(q[2]) && q[2].length >= 2) {
      return [
        String(q[0] || fallbackId),
        String(q[1]).trim(),
        q[2].map((o: any) => String(o ?? '').trim()),
        typeof q[3] === 'number' ? q[3] : 0,
        String(q[4] || '').trim(),
        String(q[5] || '').trim(),
        String(q[6] || '').trim(),
        String(q[7] || '').trim(),
      ];
    }
    return null;
  }
  const qText = String(q.question || q.q || q.questionText || '').trim();
  if (!qText) return null;
  const optsRaw = Array.isArray(q.options) ? q.options : Array.isArray(q.opts) ? q.opts : [];
  const opts = optsRaw.map((o: any) => String(o ?? '').trim()).filter(Boolean);
  if (opts.length < 2) return null;
  while (opts.length < 4) opts.push(`Option ${String.fromCharCode(65 + opts.length)}`);

  let ans = 0;
  if (typeof q.correctAnswer === 'number') ans = q.correctAnswer;
  else if (typeof q.answer === 'number') ans = q.answer;
  else if (typeof q.ans === 'number') ans = q.ans;
  else if (typeof q.correctIndex === 'number') ans = q.correctIndex;
  else if (typeof (q.correctAnswer ?? q.answer ?? q.ans) === 'string') {
    const letter = String(q.correctAnswer ?? q.answer ?? q.ans).trim().toLowerCase();
    const idx = ['a', 'b', 'c', 'd'].indexOf(letter);
    if (idx >= 0) ans = idx;
  }
  ans = Math.max(0, Math.min(3, ans));

  return [
    String(q.id || fallbackId),
    qText,
    opts.slice(0, 4),
    ans,
    String(q.explanation || q.exp || '').trim(),
    String(q.tag || q.type || '').trim(),
    String(q.topicEn || q.topic || '').trim(),
    String(q.topicHi || '').trim(),
  ];
}

function parseJsonObjectIntoPayloads(
  parsed: any,
  fileName: string
): SubjectQuestionBankPayload[] {
  const inferred = inferMetaFromFileName(fileName);
  const out: SubjectQuestionBankPayload[] = [];

  if (!parsed) return out;

  // Format 1: Canonical { board, classLevel, subjectId, lessons: { lessonId: Tuple[] | Obj[] } }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.lessons && typeof parsed.lessons === 'object') {
    const bRaw = String(parsed.board || inferred.board || 'cbse').toLowerCase();
    const board: QuestionBankBoard = bRaw.includes('bseb') ? 'bseb' : 'cbse';
    const classLevel = Number(parsed.classLevel || inferred.classLevel || 10);
    const rawSub = String(parsed.subjectId || parsed.subject || inferred.subjectId || 'science').toLowerCase();
    const subjectId = SUBJECT_SHORT_TO_RAW[rawSub] || rawSub;

    const cleanLessons: Record<string, CompactQuestionTuple[]> = {};
    Object.entries(parsed.lessons).forEach(([lid, arr]) => {
      if (!Array.isArray(arr)) return;
      const cleanArr: CompactQuestionTuple[] = [];
      arr.forEach((item, idx) => {
        const tup = normalizeGenericQuestionToTuple(item, `${lid}_${idx}`);
        if (tup) cleanArr.push(tup);
      });
      if (cleanArr.length > 0) cleanLessons[lid] = cleanArr;
    });

    if (Object.keys(cleanLessons).length > 0 && classLevel >= 6 && classLevel <= 12) {
      out.push({ v: Number(parsed.v || 1), board, classLevel, subjectId, lessons: cleanLessons });
    }
    return out;
  }

  // Format 2: Generic array of question objects OR { questions: [...] } / { mcqs: [...] }
  const qList: any[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.questions)
    ? parsed.questions
    : Array.isArray(parsed?.mcqs)
    ? parsed.mcqs
    : [];

  if (qList.length > 0) {
    const grouped = new Map<string, SubjectQuestionBankPayload>();
    qList.forEach((q, idx) => {
      const bStr = String(q?.board || parsed?.board || inferred.board || 'cbse').toLowerCase();
      const board: QuestionBankBoard = bStr.includes('bseb') ? 'bseb' : 'cbse';
      const clsRaw = parseInt(String(q?.classLevel || parsed?.classLevel || inferred.classLevel || '10'), 10);
      const classLevel = !isNaN(clsRaw) && clsRaw >= 6 && clsRaw <= 12 ? clsRaw : 10;
      const subStr = String(q?.subjectId || q?.subject || parsed?.subjectId || parsed?.subject || inferred.subjectId || 'science').toLowerCase();
      const subjectId = SUBJECT_SHORT_TO_RAW[subStr] || subStr;
      const lid = String(q?.lessonId || q?.chapterId || q?.chapter || `${board}_c${classLevel}_${subjectId}_1`);

      const tup = normalizeGenericQuestionToTuple(q, `${lid}_${idx}`);
      if (!tup) return;

      const fileKey = `${board}_c${classLevel}_${subjectId}`;
      let payload = grouped.get(fileKey);
      if (!payload) {
        payload = { v: 1, board, classLevel, subjectId, lessons: {} };
        grouped.set(fileKey, payload);
      }
      if (!payload.lessons[lid]) payload.lessons[lid] = [];
      payload.lessons[lid].push(tup);
    });
    return Array.from(grouped.values());
  }

  return out;
}

export async function importQuestionBankFromFile(
  file: File,
  mode: 'MERGE' | 'REPLACE_CUSTOM' = 'MERGE',
  options?: {
    skipCloudUpload?: boolean;
    bundleId?: string;
    onProgress?: (pct: number, status: string) => void;
  }
): Promise<ZipImportSummary> {
  const onProgress = options?.onProgress;
  onProgress?.(5, 'File padha ja raha hai...');

  const existingStore = await loadCustomZipBank();
  const baseFiles: Record<string, SubjectQuestionBankPayload> =
    mode === 'REPLACE_CUSTOM' ? {} : JSON.parse(JSON.stringify(existingStore.files || {}));

  const parsedPayloads: SubjectQuestionBankPayload[] = [];
  const skippedFiles: string[] = [];
  let totalFilesProcessed = 0;

  const isZip =
    file.name.toLowerCase().endsWith('.zip') ||
    file.type.includes('zip') ||
    file.type.includes('compressed');

  if (isZip) {
    onProgress?.(15, 'ZIP file extract ho rahi hai...');
    const zip = await JSZip.loadAsync(file);
    const jsonEntries = Object.values(zip.files).filter(
      (entry) =>
        !entry.dir &&
        entry.name.toLowerCase().endsWith('.json') &&
        !entry.name.includes('__MACOSX') &&
        !entry.name.split('/').pop()!.toLowerCase().startsWith('manifest')
    );

    totalFilesProcessed = jsonEntries.length;
    for (let i = 0; i < jsonEntries.length; i++) {
      const entry = jsonEntries[i];
      if (i % 8 === 0 || i === jsonEntries.length - 1) {
        const pct = 20 + Math.round(((i + 1) / Math.max(1, jsonEntries.length)) * 55);
        onProgress?.(pct, `JSON files parse ho rahi hain (${i + 1}/${jsonEntries.length})...`);
      }
      try {
        const text = await entry.async('string');
        const parsed = JSON.parse(text);
        const items = parseJsonObjectIntoPayloads(parsed, entry.name);
        if (items.length > 0) {
          parsedPayloads.push(...items);
        } else {
          skippedFiles.push(entry.name);
        }
      } catch {
        skippedFiles.push(entry.name);
      }
    }
  } else {
    // Single .json upload support as well
    totalFilesProcessed = 1;
    onProgress?.(35, 'JSON file parse ho rahi hai...');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const items = parseJsonObjectIntoPayloads(parsed, file.name);
      if (items.length > 0) parsedPayloads.push(...items);
      else skippedFiles.push(file.name);
    } catch {
      skippedFiles.push(file.name);
    }
  }

  if (parsedPayloads.length === 0) {
    throw new Error('Koi valid Class 6-12 CBSE/BSEB objective JSON file nahi mili is archive mein.');
  }

  onProgress?.(80, 'Default bank ke saath merge aur save ho raha hai...');

  let totalQuestionsImported = 0;
  let totalQuestionsAdded = 0;
  let totalLessonsImported = 0;
  const boardsSet = new Set<string>();
  const classesSet = new Set<string>();
  const subjectsSet = new Set<string>();

  for (const payload of parsedPayloads) {
    const fileKey = `${payload.board}_c${payload.classLevel}_${payload.subjectId}`;
    boardsSet.add(payload.board.toUpperCase());
    classesSet.add(String(payload.classLevel));
    subjectsSet.add(SUBJECT_NAMES_EN[payload.subjectId] || payload.subjectId);

    const target = baseFiles[fileKey] || {
      v: payload.v || 1,
      board: payload.board,
      classLevel: payload.classLevel,
      subjectId: payload.subjectId,
      lessons: {},
    };

    Object.entries(payload.lessons).forEach(([lid, tuples]) => {
      if (!Array.isArray(tuples) || tuples.length === 0) return;
      totalLessonsImported += 1;
      totalQuestionsImported += tuples.length;

      const existingArr = target.lessons[lid] || [];
      if (existingArr.length === 0) {
        target.lessons[lid] = tuples;
        totalQuestionsAdded += tuples.length;
      } else {
        const seenQ = new Set(existingArr.map((t) => String(t?.[1] || '').trim().toLowerCase()));
        const merged = [...existingArr];
        for (const t of tuples) {
          const k = String(t?.[1] || '').trim().toLowerCase();
          if (!k || seenQ.has(k)) continue;
          seenQ.add(k);
          merged.push(t);
          totalQuestionsAdded += 1;
        }
        target.lessons[lid] = merged;
      }
    });

    baseFiles[fileKey] = target;
  }

  const importedBundleIds = Array.from(
    new Set([
      ...(mode === 'REPLACE_CUSTOM' ? [] : existingStore.importedBundleIds || []),
      ...(options?.bundleId ? [options.bundleId] : []),
    ])
  );

  await persistCustomZipBank({
    v: 1,
    updatedAt: new Date().toISOString(),
    files: baseFiles,
    importedBundleIds,
  });

  // Best-effort cloud upload so other student devices auto-hydrate this ZIP bundle too
  let cloudUrl: string | undefined;
  if (!options?.skipCloudUpload && isZip) {
    try {
      onProgress?.(92, 'Sabhi devices par sync ke liye cloud backup ho raha hai...');
      const uploaded = await sbUploadMedia(
        file,
        `qbank_${Date.now()}_${file.name}`,
        'application/zip'
      );
      if (uploaded?.url) {
        cloudUrl = uploaded.url;
      }
    } catch (e) {
      console.warn('[DefaultBank] Cloud ZIP backup skipped:', e);
    }
  }

  onProgress?.(100, 'Import complete!');

  return {
    totalFilesProcessed,
    totalFilesMatched: parsedPayloads.length,
    totalLessonsImported,
    totalQuestionsImported,
    totalQuestionsAdded,
    boards: Array.from(boardsSet).sort(),
    classes: Array.from(classesSet).sort((a, b) => Number(a) - Number(b)),
    subjects: Array.from(subjectsSet).sort(),
    skippedFiles,
    cloudUrl,
  };
}
