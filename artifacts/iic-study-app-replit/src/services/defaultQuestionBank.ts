import localforage from 'localforage';
import JSZip from 'jszip';
import type { Board, LucentNoteEntry, MCQItem, SystemSettings } from '../types';
import { FULL_SYLLABUS } from '../utils/full_syllabus_data';
import { sbUploadMedia } from '../supabase';

export type QuestionBankBoard = 'cbse' | 'bseb' | 'competition';

// Tuple format used by /data/mcq-bank/*.json:
// [id, questionText, [optA, optB, optC, optD], correctIndex, explanation, tag, topicEn, topicHi, meta?]
export type CompactQuestionTuple = [
  string,
  string,
  string[],
  number,
  string?,
  string?,
  string?,
  string?,
  Record<string, any>?,
];

export interface SubjectQuestionBankPayload {
  v?: number;
  board: QuestionBankBoard;
  classLevel: number | string;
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
  board: 'CBSE' | 'BSEB' | 'COMPETITION';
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
  accountancy: 'Accountancy',
  accounts: 'Accountancy',
  business_studies: 'Business Studies',
  business: 'Business Studies',
  hindi: 'Hindi',
  english: 'English',
  sanskrit: 'Sanskrit',
  computer: 'Computer Science',
  computer_science: 'Computer Science',
  world_history: 'World History',
  world_geography: 'World Geography',
  environment_ecology: 'Environment & Ecology',
  science_technology: 'Science & Technology',
  art_culture: 'Art & Culture',
  sports: 'Sports',
  miscellaneous: 'Miscellaneous GK',
  bihar_special: 'Bihar Special',
  hindi_grammar: 'Hindi Grammar',
  aptitude_math: 'Aptitude Maths',
  reasoning: 'Reasoning',
  ancient_india: 'Ancient India',
  medieval_india: 'Medieval India',
  modern_india: 'Modern India',
  india_geography: 'India Geography',
  indian_constitution: 'Indian Constitution',
  indian_economy: 'Indian Economy',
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
  accountancy: 'लेखाशास्त्र',
  accounts: 'लेखाशास्त्र',
  business_studies: 'व्यवसाय अध्ययन',
  business: 'व्यवसाय अध्ययन',
  hindi: 'हिन्दी',
  english: 'अंग्रेजी',
  sanskrit: 'संस्कृत',
  computer: 'कंप्यूटर विज्ञान',
  computer_science: 'कंप्यूटर विज्ञान',
  world_history: 'विश्व इतिहास',
  world_geography: 'विश्व का भूगोल',
  environment_ecology: 'पर्यावरण एवं पारिस्थितिकी',
  science_technology: 'विज्ञान एवं प्रौद्योगिकी',
  art_culture: 'कला एवं संस्कृति',
  sports: 'खेल-कूद',
  miscellaneous: 'विविध (Static GK)',
  bihar_special: 'बिहार विशेष (Bihar Police/BSSC)',
  hindi_grammar: 'सामान्य हिन्दी (व्याकरण)',
  aptitude_math: 'अंकगणित (Competition Maths)',
  reasoning: 'तर्कशक्ति (Reasoning)',
  ancient_india: 'प्राचीन भारत',
  medieval_india: 'मध्यकालीन भारत',
  modern_india: 'आधुनिक भारत',
  india_geography: 'भारत का भूगोल',
  indian_constitution: 'भारतीय संविधान',
  indian_economy: 'भारतीय अर्थव्यवस्था',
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
  acc: 'accountancy',
  accounts: 'accountancy',
  accountancy: 'accountancy',
  bst: 'business_studies',
  business: 'business_studies',
  business_studies: 'business_studies',
  hin: 'hindi',
  hindi: 'hindi',
  eng: 'english',
  english: 'english',
  san: 'sanskrit',
  sanskrit: 'sanskrit',
  comp: 'computer',
  cs: 'computer',
  computer: 'computer',
  computer_science: 'computer',
  wh: 'world_history',
  world_history: 'world_history',
  wg: 'world_geography',
  world_geography: 'world_geography',
  env: 'environment_ecology',
  environment: 'environment_ecology',
  environment_ecology: 'environment_ecology',
  st: 'science_technology',
  science_tech: 'science_technology',
  science_technology: 'science_technology',
  art: 'art_culture',
  art_culture: 'art_culture',
  sp: 'sports',
  sports: 'sports',
  misc: 'miscellaneous',
  miscellaneous: 'miscellaneous',
  bih: 'bihar_special',
  bihar: 'bihar_special',
  bihar_special: 'bihar_special',
  hg: 'hindi_grammar',
  hindi_grammar: 'hindi_grammar',
  am: 'aptitude_math',
  aptitude_math: 'aptitude_math',
  reas: 'reasoning',
  reasoning: 'reasoning',
};

const ALL_BANK_RAW_SUBJECTS = [
  'physics',
  'chemistry',
  'biology',
  'mathematics',
  'history',
  'geography',
  'polity',
  'economics',
  'accountancy',
  'business_studies',
  'hindi',
  'english',
  'sanskrit',
  'computer',
];

const COMPETITION_RAW_SUBJECTS = [
  'physics',
  'chemistry',
  'biology',
  'history',
  'geography',
  'polity',
  'economics',
  'world_history',
  'world_geography',
  'environment_ecology',
  'science_technology',
  'computer',
  'art_culture',
  'sports',
  'miscellaneous',
  'bihar_special',
  'hindi_grammar',
  'aptitude_math',
  'reasoning',
];

/**
 * Strict board-language guard:
 * - BSEB & Competition => Hindi (Devanagari) ONLY (except English subject)
 * - CBSE / NCERT_EN    => English ONLY (except Hindi/Sanskrit subjects)
 * Pure math/formula stems (no prose, e.g. "15.5 + 5.5 = ?", "tan(A+B) = ?") are always allowed.
 */
export function matchesBoardLanguage(
  text: string | null | undefined,
  board?: Board | string | null,
  subjectId?: string | null
): boolean {
  const b = String(board || '').trim().toUpperCase();
  if (!b || b === 'ALL') return true;
  const sub = String(subjectId || '').trim().toLowerCase();
  const str = String(text || '').trim();
  if (!str) return false;

  const devCount = (str.match(/[\u0900-\u097F]/g) || []).length;
  const latCount = (str.match(/[A-Za-z]/g) || []).length;
  const totalAlpha = devCount + latCount;

  // Allow pure numeric/symbol/short formula items (e.g. "0.5 + 0.25 = ?", "tan(A+B) = ?")
  if (devCount === 0 && latCount <= 12) return true;

  const isHindiBoard = b === 'BSEB' || b === 'COMPETITION' || b === 'COMP';
  const isEnglishBoard = b === 'CBSE' || b === 'NCERT_EN' || b === 'NCERT';

  if (isHindiBoard) {
    if (sub === 'english' || sub === 'eng') return true;
    if (devCount === 0) return false;
    return totalAlpha === 0 ? true : latCount / totalAlpha <= 0.72;
  }

  if (isEnglishBoard) {
    if (sub === 'hindi' || sub === 'hin' || sub === 'hindi_grammar' || sub === 'hg' || sub === 'sanskrit' || sub === 'san') {
      return true;
    }
    if (devCount >= 6 && devCount > latCount) return false;
    if (totalAlpha > 0 && devCount / totalAlpha >= 0.45) return false;
    return true;
  }

  return true;
}

// Matching GS/GK/Science/Computer subjects from BSEB Class 6–12 (Hindi) that boost Competition prep
export const COMPETITION_NCERT_GS_GK_SUBJECTS = [
  'history',
  'geography',
  'polity',
  'economics',
  'physics',
  'chemistry',
  'biology',
  'computer',
] as const;

const COMP_NCERT_MIX_STORAGE_KEY = 'nst_comp_ncert_mix_enabled_v1';

export function isCompetitionNcertMixEnabled(): boolean {
  try {
    if (typeof window === 'undefined') return true;
    const raw = window.localStorage.getItem(COMP_NCERT_MIX_STORAGE_KEY);
    if (raw === null) return true; // Enabled by default per Smart Hybrid Mix
    return raw !== '0' && raw !== 'false';
  } catch {
    return true;
  }
}

export function setCompetitionNcertMixEnabled(enabled: boolean): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(COMP_NCERT_MIX_STORAGE_KEY, enabled ? '1' : '0');
      window.dispatchEvent(new CustomEvent(DEFAULT_BANK_UPDATED_EVENT));
    }
  } catch {}
}

/**
 * Day-rotated Class (6–12) so Competition Smart Mix only preloads 8 matching
 * BSEB Hindi GS/GK files at a time (19 Core + 8 = 27 files, ultra-light on mobile RAM).
 */
export function getCompetitionNcertMixRotationClass(dateStr?: string): number {
  let dayOffset = 0;
  try {
    const baseEpoch = new Date(2026, 0, 1).getTime();
    if (dateStr) {
      const [yr, mo, dy] = dateStr.split('-').map(Number);
      const dt = new Date(yr || 2026, (mo || 1) - 1, dy || 1).getTime();
      dayOffset = Math.max(0, Math.floor((dt - baseEpoch) / (1000 * 60 * 60 * 24)));
    } else {
      dayOffset = Math.max(0, Math.floor((Date.now() - baseEpoch) / (1000 * 60 * 60 * 24)));
    }
  } catch {
    dayOffset = 0;
  }
  return 6 + (dayOffset % 7);
}

// Memory caches bounded via LRU so active class + all 19 Competition subjects + rotated GS/GK stay loaded in RAM
const MAX_BUILT_IN_FILES_IN_RAM = 40;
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
let _builtInReachable: boolean | null = null;
let _remoteBaseUrlHint = '';

export function getBuiltInBankAvailability(): boolean | null {
  return _builtInReachable;
}

export function setRemoteMcqBankBaseUrl(url?: string | null): void {
  const clean = String(url || '').trim().replace(/\/+$/, '');
  if (clean !== _remoteBaseUrlHint) {
    _remoteBaseUrlHint = clean;
    if (clean) _builtInReachable = null;
  }
}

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
  _manifestCache = null;
  _manifestPromise = null;
  _builtInFileCache.clear();
  _builtInFilePromises.clear();
  _classPreloadPromises.clear();
  _subjectPreloadPromises.clear();
  _builtInReachable = null;
  _customZipCache = null;
  _customZipLoaded = false;
}

export function normalizeAppBoardToBankBoards(board?: Board | string | null): QuestionBankBoard[] {
  const b = String(board || '').trim().toUpperCase();
  if (b === 'COMPETITION' || b === 'COMP') return ['competition'];
  if (b === 'BSEB') return ['bseb'];
  if (b === 'CBSE' || b === 'NCERT_EN' || b === 'NCERT_HI' || b === 'NCERT') return ['cbse'];
  return ['cbse', 'bseb'];
}

export function normalizeRawSubjectToAppId(rawSubject: string): string {
  const s = String(rawSubject || '').trim().toLowerCase();
  const mapped = SUBJECT_SHORT_TO_RAW[s] || s;
  if (mapped === 'mathematics') return 'math';
  if (mapped === 'accountancy') return 'accounts';
  if (mapped === 'business_studies') return 'business';
  return mapped;
}

export function rawSubjectAliasesForAppSubject(appSubjectId: string, classLevel?: string): string[] {
  const s = String(appSubjectId || '').trim().toLowerCase();
  const cls = String(classLevel || '').trim().toUpperCase();
  if (cls === 'COMPETITION' || cls === 'COMP') {
    if (s === 'lucent' || s === 'lucent book' || s === 'sarsangrah' || s === 'sar sangrah' || s === 'sar_sangrah' || s === 'all') {
      return COMPETITION_RAW_SUBJECTS;
    }
    if (s === 'speedyscience' || s === 'speedy science' || s === 'speedy_science' || s === 'science') {
      return ['physics', 'chemistry', 'biology'];
    }
    if (s === 'speedysocialscience' || s === 'speedy social science' || s === 'speedy_social_science' || s === 'sst' || s === 'social_science' || s === 'social science') {
      return ['history', 'geography', 'polity', 'economics'];
    }
    if (s === 'ancient_india' || s === 'medieval_india' || s === 'modern_india' || s === 'प्राचीन भारत' || s === 'मध्यकालीन भारत' || s === 'आधुनिक भारत') {
      return ['history'];
    }
    if (s === 'world_history' || s === 'विश्व इतिहास') return ['world_history'];
    if (s === 'world_geography' || s === 'विश्व का भूगोल') return ['world_geography'];
    if (s === 'india_geography' || s === 'भारत का भूगोल') return ['geography'];
    if (s === 'environment_ecology' || s === 'पर्यावरण एवं पारिस्थितिकी') return ['environment_ecology'];
    if (s === 'science_technology' || s === 'विज्ञान एवं प्रौद्योगिकी') return ['science_technology'];
    if (s === 'computer' || s === 'कंप्यूटर') return ['computer'];
    if (s === 'art_culture' || s === 'कला एवं संस्कृति') return ['art_culture'];
    if (s === 'sports' || s === 'खेल-कूद') return ['sports'];
    if (s === 'miscellaneous' || s === 'विविध' || s === 'विविध (static gk)') return ['miscellaneous'];
    if (s === 'bihar_special' || s === 'बिहार विशेष' || s === 'बिहार विशेष (bihar police/bssc)') return ['bihar_special'];
    if (s === 'hindi_grammar' || s === 'hindi' || s === 'हिन्दी' || s === 'सामान्य हिन्दी (व्याकरण)') return ['hindi_grammar'];
    if (s === 'aptitude_math' || s === 'math' || s === 'mathematics' || s === 'अंकगणित (competition maths)') return ['aptitude_math'];
    if (s === 'reasoning' || s === 'तर्कशक्ति (reasoning)') return ['reasoning'];
    if (s === 'indian_constitution' || s === 'भारतीय संविधान' || s === 'राजनीति विज्ञान') {
      return ['polity'];
    }
    if (s === 'indian_economy' || s === 'भारतीय अर्थव्यवस्था' || s === 'अर्थशास्त्र') {
      return ['economics'];
    }
    if (s === 'भौतिक विज्ञान') return ['physics'];
    if (s === 'रसायन विज्ञान') return ['chemistry'];
    if (s === 'जीव विज्ञान') return ['biology'];
  }
  if (s === 'math' || s === 'mathematics') return ['mathematics'];
  if (s === 'science') return ['physics', 'chemistry', 'biology'];
  if (s === 'sst' || s === 'social_science' || s === 'social science') {
    return ['history', 'geography', 'polity', 'economics'];
  }
  if (s === 'political science' || s === 'civics') return ['polity'];
  if (s === 'accounts' || s === 'accountancy') return ['accountancy', 'accounts'];
  if (s === 'business' || s === 'business studies' || s === 'business_studies') return ['business_studies', 'business'];
  if (s === 'computer science' || s === 'computer' || s === 'computer_science') return ['computer', 'computer_science'];
  const mapped = SUBJECT_SHORT_TO_RAW[s];
  if (mapped) return [mapped];
  if (['6', '7', '8'].includes(cls) && s === 'science') {
    return ['physics', 'chemistry', 'biology'];
  }
  return [s];
}

function getSyllabusLookupKey(bankBoard: QuestionBankBoard, classLevel: string, rawSubject: string): string {
  if (bankBoard === 'competition' || String(classLevel).toUpperCase() === 'COMPETITION') {
    if (rawSubject === 'computer') return 'COMPETITION-COMPETITION-Computer';
    const subTitle = SUBJECT_NAMES_EN[rawSubject] || rawSubject;
    return `COMPETITION-COMPETITION-${subTitle}`;
  }
  const subTitle = SUBJECT_NAMES_EN[rawSubject] || rawSubject;
  const bPrefix = bankBoard === 'bseb' ? 'BSEB' : 'CBSE';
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

  const chPrefix = chNum ? `Ch ${chNum}${partSuffix}` : lessonId.replace(/^(bseb_|cbse_|comp_)?(c\d+_)?/i, '');
  if (syllabusChapter) {
    const cleanSyllabus = chNum ? syllabusChapter.replace(/^\d+\.\s*/, '') : syllabusChapter;
    return `${chPrefix}: ${cleanSyllabus}`;
  }
  if (topTopic) {
    const subLabel = bankBoard === 'bseb' || bankBoard === 'competition'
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

  const extraMeta = tuple[8] && typeof tuple[8] === 'object' ? tuple[8] : {};

  return {
    ...extraMeta,
    id: String(tuple[0] || `def_${bankBoard}_c${classLevel}_${lessonId}_${idx}`),
    question,
    options: options.slice(0, 4),
    correctAnswer: ansIdx,
    explanation: String(tuple[4] || '').trim(),
    topic: topicText,
    subject: SUBJECT_NAMES_EN[rawSubject] || rawSubject,
    classLevel: String(classLevel),
    board: bankBoard.toUpperCase(),
    difficultyLevel: extraMeta.difficultyLevel || 'Medium',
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

const MCQ_BANK_OFFLINE_CACHE = 'nsta-mcq-bank-v1';
const NATIVE_BANK_FALLBACK_BASE = 'https://nsta20-xi.vercel.app';

async function fetchWithTimeout(url: string, timeoutMs = 12000): Promise<Response> {
  const controller = new AbortController();
  const timer = typeof window !== 'undefined' ? window.setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }
}

async function readJsonFromOfflineCache<T>(path: string): Promise<T | null> {
  if (typeof window === 'undefined' || !('caches' in window)) return null;
  try {
    const cache = await caches.open(MCQ_BANK_OFFLINE_CACHE);
    const hit = await cache.match(path);
    if (!hit) return null;
    const ct = (hit.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html')) return null;
    return (await hit.json()) as T;
  } catch {
    return null;
  }
}

function getCandidateBankUrls(path: string): string[] {
  const urls = [path];
  if (typeof window !== 'undefined') {
    const origin = window.location.origin || '';
    const isLocalShell = origin.startsWith('https://localhost') || origin.startsWith('capacitor://') || origin.startsWith('file://');
    if (isLocalShell && !urls.includes(`${NATIVE_BANK_FALLBACK_BASE}${path}`)) {
      urls.push(`${NATIVE_BANK_FALLBACK_BASE}${path}`);
    }
  }
  return urls;
}

// ─── Static Built-in Bank Loaders (/data/mcq-bank/) ──────────────────────────
export async function loadBankManifest(): Promise<QuestionBankManifest | null> {
  if (_manifestCache) return _manifestCache;
  if (_manifestPromise) return _manifestPromise;

  _manifestPromise = (async () => {
    const manifestPath = '/data/mcq-bank/manifest.json';

    // 1. Instant hit from offline cache if already saved
    const cached = await readJsonFromOfflineCache<QuestionBankManifest>(manifestPath);
    if (cached && Array.isArray(cached.files)) {
      _manifestCache = cached;
      // Quietly refresh cache in background when online
      if (typeof navigator === 'undefined' || navigator.onLine) {
        void fetchWithTimeout(manifestPath, 10000)
          .then(async (res) => {
            if (!res.ok) return;
            const ct = (res.headers.get('content-type') || '').toLowerCase();
            if (ct.includes('text/html')) return;
            if ('caches' in window) {
              const cache = await caches.open(MCQ_BANK_OFFLINE_CACHE);
              await cache.put(manifestPath, res.clone());
            }
            const fresh = (await res.json()) as QuestionBankManifest;
            if (fresh && Array.isArray(fresh.files)) _manifestCache = fresh;
          })
          .catch(() => {});
      }
      return cached;
    }

    // 2. Network with timeout + localhost APK fallback
    for (const url of getCandidateBankUrls(manifestPath)) {
      try {
        const res = await fetchWithTimeout(url, 12000);
        if (!res.ok) continue;
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('text/html')) continue;
        const data = (await res.clone().json()) as QuestionBankManifest;
        if (data && Array.isArray(data.files)) {
          _manifestCache = data;
          if (typeof window !== 'undefined' && 'caches' in window) {
            void caches.open(MCQ_BANK_OFFLINE_CACHE).then((c) => c.put(manifestPath, res.clone())).catch(() => {});
          }
          return data;
        }
      } catch (e) {
        console.warn('[DefaultBank] Failed to load manifest.json:', e);
      }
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

async function fetchJsonPayloadFromUrl(url: string): Promise<SubjectQuestionBankPayload | null> {
  const isRelativeBankPath = url.startsWith('/data/mcq-bank/');

  if (isRelativeBankPath) {
    const cached = await readJsonFromOfflineCache<SubjectQuestionBankPayload>(url);
    if (cached && cached.lessons && typeof cached.lessons === 'object') {
      return cached;
    }
  }

  const candidates = isRelativeBankPath ? getCandidateBankUrls(url) : [url];
  for (const candidate of candidates) {
    try {
      const res = await fetchWithTimeout(candidate, 15000);
      if (!res.ok) continue;
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      // Guard against Vite / SPA fallback returning index.html with 200 OK
      if (ct.includes('text/html')) continue;
      const payload = (await res.clone().json()) as SubjectQuestionBankPayload;
      if (payload && payload.lessons && typeof payload.lessons === 'object') {
        if (isRelativeBankPath && typeof window !== 'undefined' && 'caches' in window) {
          void caches.open(MCQ_BANK_OFFLINE_CACHE).then((c) => c.put(url, res.clone())).catch(() => {});
        }
        return payload;
      }
    } catch {
      // Ignore invalid JSON or network failures
    }
  }
  return null;
}

async function fetchBuiltInFile(
  fileKey: string,
  settings?: Partial<SystemSettings> | null
): Promise<SubjectQuestionBankPayload | null> {
  if (settings?.mcqBankBaseUrl) {
    setRemoteMcqBankBaseUrl(settings.mcqBankBaseUrl);
  }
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

  const remoteBase = String(settings?.mcqBankBaseUrl || _remoteBaseUrlHint || '')
    .trim()
    .replace(/\/+$/, '');

  const p = (async () => {
    try {
      // 1. Try local built-in file first (/data/mcq-bank/*.json)
      const localPayload = await fetchJsonPayloadFromUrl(`/data/mcq-bank/${fileKey}.json`);
      if (localPayload) {
        _builtInReachable = true;
        setBoundedBuiltInCache(fileKey, localPayload);
        return localPayload;
      }

      // 2. Fallback to Remote MCQ Bank Base URL (e.g. Cloudflare R2 / GitHub Raw / CDN)
      if (remoteBase) {
        const remotePayload = await fetchJsonPayloadFromUrl(`${remoteBase}/${fileKey}.json`);
        if (remotePayload) {
          _builtInReachable = true;
          setBoundedBuiltInCache(fileKey, remotePayload);
          return remotePayload;
        }
      }

      if (_builtInReachable === null) {
        _builtInReachable = false;
      }
    } catch (e) {
      console.warn(`[DefaultBank] Failed fetching ${fileKey}.json:`, e);
      if (_builtInReachable === null) _builtInReachable = false;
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

export async function probeBuiltInBankAvailability(settings?: Partial<SystemSettings> | null): Promise<boolean> {
  if (settings?.mcqBankBaseUrl !== undefined) {
    setRemoteMcqBankBaseUrl(settings.mcqBankBaseUrl);
  }
  if (_builtInFileCache.size > 0) {
    _builtInReachable = true;
    return true;
  }
  const manifest = await loadBankManifest();
  const candidates = [
    manifest?.files?.includes('cbse_c10_physics') ? 'cbse_c10_physics' : null,
    manifest?.files?.includes('cbse_c10_hindi') ? 'cbse_c10_hindi' : null,
    manifest?.files?.includes('cbse_c11_accountancy') ? 'cbse_c11_accountancy' : null,
    manifest?.files?.[0] || null,
  ].filter((x, i, arr): x is string => Boolean(x) && arr.indexOf(x) === i);

  for (const sampleKey of candidates) {
    const payload = await fetchBuiltInFile(sampleKey, settings);
    if (payload && payload.lessons) {
      _builtInReachable = true;
      return true;
    }
  }
  _builtInReachable = false;
  return false;
}

function normalizeMcqStem(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isNearDuplicateStem(
  candNorm: string,
  candTokens: Set<string>,
  existingNorms: string[],
  existingTokenSets: Set<string>[]
): boolean {
  if (!candNorm) return true;
  for (let i = 0; i < existingNorms.length; i++) {
    const exNorm = existingNorms[i];
    if (candNorm === exNorm) return true;
    if (candNorm.length > 24 && exNorm.length > 24) {
      if (candNorm.includes(exNorm) || exNorm.includes(candNorm)) return true;
    }
    const exTokens = existingTokenSets[i];
    if (candTokens.size >= 5 && exTokens.size >= 5) {
      let inter = 0;
      candTokens.forEach((t) => {
        if (exTokens.has(t)) inter++;
      });
      const union = candTokens.size + exTokens.size - inter;
      if (union > 0 && inter / union >= 0.8) return true;
    }
  }
  return false;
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
      const seenNorms: string[] = [];
      const seenTokens: Set<string>[] = [];
      const combined: CompactQuestionTuple[] = [];
      for (const item of [...customArr, ...baseArr]) {
        const norm = normalizeMcqStem(String(item?.[1] || ''));
        if (!norm) continue;
        const tok = new Set(norm.split(' ').filter((w) => w.length >= 2));
        if (isNearDuplicateStem(norm, tok, seenNorms, seenTokens)) continue;
        seenNorms.push(norm);
        seenTokens.push(tok);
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
  const normClass = String(classLevel || '').trim().toUpperCase();
  const isComp = normClass === 'COMPETITION' || normClass === 'COMP';
  const clsNum = parseInt(normClass, 10);
  if (!isComp && (isNaN(clsNum) || clsNum < 6 || clsNum > 12)) {
    await loadCustomZipBank();
    return;
  }

  const remoteKeyPart = String(settings?.mcqBankBaseUrl || '').trim();
  const bankBoards = isComp ? (['competition'] as QuestionBankBoard[]) : normalizeAppBoardToBankBoards(board);
  const mixEnabled = isComp && isCompetitionNcertMixEnabled();
  const mixClass = mixEnabled ? getCompetitionNcertMixRotationClass() : 0;
  const cacheKey = `${isComp ? `COMPETITION${mixEnabled ? `_MIX${mixClass}` : ''}` : clsNum}_${bankBoards.join('_')}_${remoteKeyPart}`;
  if (_classPreloadPromises.has(cacheKey)) {
    return _classPreloadPromises.get(cacheKey);
  }

  const job = (async () => {
    if (settings?.mcqBankBaseUrl) {
      setRemoteMcqBankBaseUrl(settings.mcqBankBaseUrl);
    }
    await Promise.all([
      loadBankManifest(),
      loadCustomZipBank(),
      syncRemoteZipBundlesFromSettings(settings),
    ]);

    const manifest = _manifestCache;
    const subjects = isComp ? COMPETITION_RAW_SUBJECTS : ALL_BANK_RAW_SUBJECTS;
    const keysToFetch: string[] = [];

    if (isComp) {
      for (const s of subjects) {
        const key = `competition_${s}`;
        if (!manifest || manifest.files.includes(key)) {
          keysToFetch.push(key);
        }
      }
      // Smart Hybrid Mix: preload ONLY 8 day-rotated BSEB (Hindi) Class 6–12 GS/GK files
      if (mixEnabled && mixClass >= 6 && mixClass <= 12) {
        for (const s of COMPETITION_NCERT_GS_GK_SUBJECTS) {
          const key = `bseb_c${mixClass}_${s}`;
          if (!manifest || manifest.files.includes(key)) {
            keysToFetch.push(key);
          }
        }
      }
    } else {
      for (const b of bankBoards) {
        for (const s of subjects) {
          const key = `${b}_c${clsNum}_${s}`;
          if (!manifest || manifest.files.includes(key)) {
            keysToFetch.push(key);
          }
        }
      }
    }

    await Promise.all(keysToFetch.map((k) => fetchBuiltInFile(k, settings)));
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

  const normClass = String(classLevel || '').trim().toUpperCase();
  const isComp = normClass === 'COMPETITION' || normClass === 'COMP';
  const clsNum = parseInt(normClass, 10);
  if (!isComp && (isNaN(clsNum) || clsNum < 6 || clsNum > 12)) {
    await loadCustomZipBank();
    return;
  }

  const bankBoards = isComp ? (['competition'] as QuestionBankBoard[]) : normalizeAppBoardToBankBoards(board);
  const rawSubjects = rawSubjectAliasesForAppSubject(cleanSub, isComp ? 'COMPETITION' : String(clsNum));
  const remoteKeyPart = String(settings?.mcqBankBaseUrl || '').trim();
  const cacheKey = `${isComp ? 'COMPETITION' : clsNum}_${bankBoards.join('_')}_${rawSubjects.join('_')}_${remoteKeyPart}`;
  if (_subjectPreloadPromises.has(cacheKey)) {
    return _subjectPreloadPromises.get(cacheKey);
  }

  const job = (async () => {
    if (settings?.mcqBankBaseUrl) {
      setRemoteMcqBankBaseUrl(settings.mcqBankBaseUrl);
    }
    await Promise.all([
      loadBankManifest(),
      loadCustomZipBank(),
      syncRemoteZipBundlesFromSettings(settings),
    ]);

    const manifest = _manifestCache;
    const keysToFetch: string[] = [];
    if (isComp) {
      for (const s of rawSubjects) {
        const key = `competition_${s}`;
        if (!manifest || manifest.files.includes(key)) {
          keysToFetch.push(key);
        }
      }
      if (isCompetitionNcertMixEnabled()) {
        const mixClass = getCompetitionNcertMixRotationClass();
        const gsSet = new Set<string>(COMPETITION_NCERT_GS_GK_SUBJECTS);
        for (const s of rawSubjects) {
          if (!gsSet.has(s)) continue;
          const key = `bseb_c${mixClass}_${s}`;
          if (!manifest || manifest.files.includes(key)) {
            keysToFetch.push(key);
          }
        }
      }
    } else {
      for (const b of bankBoards) {
        for (const s of rawSubjects) {
          const key = `${b}_c${clsNum}_${s}`;
          if (!manifest || manifest.files.includes(key)) {
            keysToFetch.push(key);
          }
        }
      }
    }

    await Promise.all(keysToFetch.map((k) => fetchBuiltInFile(k, settings)));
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
  const normClass = String(classLevel || '').trim().toUpperCase();
  const isComp = normClass === 'COMPETITION' || normClass === 'COMP';
  const clsNum = parseInt(normClass, 10);
  if (!isComp && (isNaN(clsNum) || clsNum < 6 || clsNum > 12)) return [];

  const bankBoards = isComp ? (['competition'] as QuestionBankBoard[]) : normalizeAppBoardToBankBoards(board);
  const rawSubjects = subjectId
    ? rawSubjectAliasesForAppSubject(subjectId, isComp ? 'COMPETITION' : String(clsNum))
    : (isComp ? COMPETITION_RAW_SUBJECTS : ALL_BANK_RAW_SUBJECTS);

  const results: MCQItem[] = [];
  const seen = new Set<string>();

  // Gather matching custom keys as well (in case custom ZIP added extra subjects)
  const keys = new Set<string>();
  if (isComp) {
    for (const s of rawSubjects) {
      keys.add(`competition_${s}`);
    }
    if (!subjectId && _customZipCache?.files) {
      Object.keys(_customZipCache.files).forEach((k) => {
        const f = _customZipCache!.files[k];
        if (f && (f.board === 'competition' || String(f.classLevel).toUpperCase() === 'COMPETITION')) {
          keys.add(k);
        }
      });
    }
  } else {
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
  }

  keys.forEach((key) => {
    const payload = getMergedCachedPayloadForKey(key);
    if (!payload || !payload.lessons) return;
    Object.entries(payload.lessons).forEach(([lessonId, tuples]) => {
      if (!Array.isArray(tuples)) return;
      tuples.forEach((t, idx) => {
        const item = tupleToMcqItem(t, lessonId, payload.board, String(payload.classLevel), payload.subjectId, idx);
        if (!item) return;
        const effBoardCheck = payload.board === 'competition' ? 'COMPETITION' : payload.board;
        if (!matchesBoardLanguage(item.question, effBoardCheck, payload.subjectId)) return;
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

/**
 * Returns currently cached matching BSEB (Hindi ONLY) Class 6–12 GS/GK/Science/Computer MCQs
 * for the Competition Smart Hybrid Mix (70% Core + 30% BSEB 6–12 Hindi).
 */
export function getCachedCompetitionNcertMixMcqs(
  subjectId?: string,
  dateStr?: string
): MCQItem[] {
  const gsSet = new Set<string>(COMPETITION_NCERT_GS_GK_SUBJECTS);
  const targetSubjects = subjectId
    ? rawSubjectAliasesForAppSubject(subjectId, 'COMPETITION').filter((s) => gsSet.has(s))
    : Array.from(gsSet);
  if (targetSubjects.length === 0) return [];

  const rotClass = getCompetitionNcertMixRotationClass(dateStr);
  const classesToCheck = [rotClass, 6, 7, 8, 9, 10, 11, 12];
  const seenClasses = new Set<number>();
  const results: MCQItem[] = [];
  const seenQ = new Set<string>();

  for (const cls of classesToCheck) {
    if (seenClasses.has(cls)) continue;
    seenClasses.add(cls);
    for (const s of targetSubjects) {
      const key = `bseb_c${cls}_${s}`;
      const payload = getMergedCachedPayloadForKey(key);
      if (!payload || !payload.lessons) continue;
      Object.entries(payload.lessons).forEach(([lessonId, tuples]) => {
        if (lessonId.startsWith('_') || !Array.isArray(tuples)) return;
        tuples.forEach((t, idx) => {
          const item = tupleToMcqItem(t, lessonId, payload.board, String(cls), payload.subjectId, idx);
          if (!item) return;
          if (!matchesBoardLanguage(item.question, 'COMPETITION', payload.subjectId)) return;
          const dedupeKey = item.question.trim().toLowerCase().replace(/\s+/g, ' ');
          if (!dedupeKey || seenQ.has(dedupeKey)) return;
          seenQ.add(dedupeKey);
          results.push({
            ...item,
            topic: item.topic || `BSEB Class ${cls}`,
          });
        });
      });
    }
  }
  return results;
}

/**
 * Fast manifest-based Competition Smart Mix pool counts (Core 19 Hindi subjects +
 * matching BSEB Class 6–12 Hindi GS/GK/Science/Computer subjects).
 */
export function getCompetitionHybridCounts(settings?: SystemSettings | null): {
  coreMcqs: number;
  coreLessons: number;
  matchingClass612Mcqs: number;
  matchingClass612Lessons: number;
  hybridTotal: number;
  rotationClass: number;
} {
  let coreMcqs = 0;
  let coreLessons = 0;
  let matchingClass612Mcqs = 0;
  let matchingClass612Lessons = 0;

  const subPrefixes: Record<string, string> = {
    bio: 'biology',
    che: 'chemistry',
    eco: 'economics',
    geo: 'geography',
    his: 'history',
    phy: 'physics',
    pol: 'polity',
    comp: 'computer',
  };

  const hasRemoteUrl = Boolean(String(settings?.mcqBankBaseUrl || _remoteBaseUrlHint || '').trim());
  const includeManifestCounts = _builtInReachable === true || (_builtInReachable === null && hasRemoteUrl);

  if (includeManifestCounts && _manifestCache?.counts) {
    Object.entries(_manifestCache.counts).forEach(([lid, count]) => {
      if (lid.startsWith('_')) return;
      const qNum = Number(count || 0);
      if (lid.startsWith('comp_')) {
        coreLessons += 1;
        coreMcqs += qNum;
        return;
      }
      // Strictly Hindi (BSEB only) for Competition Smart Hybrid Mix
      const m = lid.match(/^bseb_c(\d+)_([a-z]+)_/i);
      if (!m) return;
      const cls = parseInt(m[1], 10);
      if (cls < 6 || cls > 12) return;
      const rawSub = subPrefixes[m[2].toLowerCase()];
      if (!rawSub) return;
      matchingClass612Lessons += 1;
      matchingClass612Mcqs += qNum;
    });
  }

  return {
    coreMcqs,
    coreLessons,
    matchingClass612Mcqs,
    matchingClass612Lessons,
    hybridTotal: coreMcqs + matchingClass612Mcqs,
    rotationClass: getCompetitionNcertMixRotationClass(),
  };
}

// Get structured chapter lessons from default + custom ZIP bank for Class 6-12 & Competition
export function getCachedDefaultLessons(
  classLevel?: string | 'ALL',
  board?: Board | string | null,
  appSubjectId?: string,
  options?: { includeCompNcertMix?: boolean }
): DefaultBankLessonSummary[] {
  const normLevel = String(classLevel || '').trim().toUpperCase();
  const includeCompetition = normLevel === 'COMPETITION' || normLevel === 'COMP' || (normLevel === 'ALL' && String(board || '').trim().toUpperCase() === 'COMPETITION');
  const targetClasses: Array<number | 'COMPETITION'> = includeCompetition
    ? ['COMPETITION']
    : (!classLevel || normLevel === 'ALL'
        ? [6, 7, 8, 9, 10, 11, 12]
        : [parseInt(String(classLevel), 10)].filter((n) => !isNaN(n) && n >= 6 && n <= 12));

  if (targetClasses.length === 0) return [];

  const bankBoards = normalizeAppBoardToBankBoards(board);
  const lessons: DefaultBankLessonSummary[] = [];

  for (const clsItem of targetClasses) {
    const isComp = clsItem === 'COMPETITION';
    const rawSubjects = appSubjectId
      ? rawSubjectAliasesForAppSubject(appSubjectId, String(clsItem))
      : (isComp ? COMPETITION_RAW_SUBJECTS : ALL_BANK_RAW_SUBJECTS);

    const candidateKeys = new Set<string>();
    if (isComp) {
      for (const s of rawSubjects) {
        candidateKeys.add(`competition_${s}`);
      }
      if (!appSubjectId && _customZipCache?.files) {
        Object.keys(_customZipCache.files).forEach((k) => {
          const f = _customZipCache!.files[k];
          if (f && (f.board === 'competition' || String(f.classLevel).toUpperCase() === 'COMPETITION')) {
            candidateKeys.add(k);
          }
        });
      }
    } else {
      for (const b of bankBoards) {
        for (const s of rawSubjects) {
          candidateKeys.add(`${b}_c${clsItem}_${s}`);
        }
      }
      if (!appSubjectId && _customZipCache?.files) {
        Object.keys(_customZipCache.files).forEach((k) => {
          const f = _customZipCache!.files[k];
          if (f && Number(f.classLevel) === clsItem && bankBoards.includes(f.board)) {
            candidateKeys.add(k);
          }
        });
      }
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
      const COMP_LUCENT_LABELS: Record<string, string> = {
        physics: 'भौतिक विज्ञान',
        chemistry: 'रसायन विज्ञान',
        biology: 'जीव विज्ञान',
        geography: 'भारत का भूगोल',
        polity: 'भारतीय संविधान',
        economics: 'भारतीय अर्थव्यवस्था',
        computer: 'कंप्यूटर',
      };
      const subjectLabel =
        payload.board === 'competition'
          ? (COMP_LUCENT_LABELS[payload.subjectId] || SUBJECT_NAMES_HI[payload.subjectId] || SUBJECT_NAMES_EN[payload.subjectId] || payload.subjectId)
          : payload.board === 'bseb'
          ? (SUBJECT_NAMES_HI[payload.subjectId] || SUBJECT_NAMES_EN[payload.subjectId] || payload.subjectId)
          : (SUBJECT_NAMES_EN[payload.subjectId] || payload.subjectId);

      const seenQuestionInPayload = new Set<string>();
      sortedLessonEntries.forEach(([lessonId, tuples]) => {
        if (lessonId.startsWith('_')) return;
        if (!Array.isArray(tuples) || tuples.length === 0) return;

        // For Competition History, split into Lucent's 3 eras (Ancient 1-26, Medieval 27-39, Modern 40-61)
        let effNormalizedSub = normalizedSub;
        let effSubjectLabel = subjectLabel;
        if (payload.board === 'competition' && payload.subjectId === 'history') {
          const cm = lessonId.match(/_(\d+)$/);
          const chN = cm ? parseInt(cm[1], 10) : 0;
          const appSubFilter = String(appSubjectId || '').trim().toLowerCase();
          if (chN >= 1 && chN <= 27) {
            effNormalizedSub = 'ancient_india';
            effSubjectLabel = 'प्राचीन भारत';
          } else if (chN >= 28 && chN <= 39) {
            effNormalizedSub = 'medieval_india';
            effSubjectLabel = 'मध्यकालीन भारत';
          } else if (chN >= 40) {
            effNormalizedSub = 'modern_india';
            effSubjectLabel = 'आधुनिक भारत';
          }
          if (
            (appSubFilter === 'ancient_india' || appSubFilter === 'प्राचीन भारत') && effNormalizedSub !== 'ancient_india' ||
            (appSubFilter === 'medieval_india' || appSubFilter === 'मध्यकालीन भारत') && effNormalizedSub !== 'medieval_india' ||
            (appSubFilter === 'modern_india' || appSubFilter === 'आधुनिक भारत') && effNormalizedSub !== 'modern_india'
          ) {
            return;
          }
        }

        const items: MCQItem[] = [];
        const effLangBoard = payload.board === 'competition' ? 'COMPETITION' : payload.board;
        tuples.forEach((t, idx) => {
          const item = tupleToMcqItem(t, lessonId, payload.board, String(clsItem), payload.subjectId, idx);
          if (!item) return;
          if (!matchesBoardLanguage(item.question, effLangBoard, payload.subjectId)) return;
          const qKey = String(item.question || '').trim().toLowerCase().replace(/\s+/g, ' ');
          if (!qKey || seenQuestionInPayload.has(qKey)) return;
          seenQuestionInPayload.add(qKey);
          items.push(item);
        });
        if (items.length === 0) return;

        const cleanTitle = deriveCleanLessonTitle(
          lessonId,
          payload.board,
          String(clsItem),
          payload.subjectId,
          tuples
        );

        lessons.push({
          id: isComp ? `default_competition_${lessonId}` : `default_${payload.board}_c${clsItem}_${lessonId}`,
          lessonTitle: cleanTitle,
          classLevel: String(clsItem),
          board: payload.board === 'competition' ? 'COMPETITION' : payload.board === 'bseb' ? 'BSEB' : 'CBSE',
          bankBoard: payload.board,
          subjectId: effNormalizedSub,
          rawSubjectId: payload.subjectId,
          subjectLabel: effSubjectLabel,
          questions: items,
          mcqCount: items.length,
          isDefaultBank: true,
          isCustomZip: isCustomKey,
        });
      });
    });
  }

  // Optionally append day-rotated BSEB (Hindi ONLY) Class 6–12 matching GS/GK lessons into Competition view
  if (includeCompetition && options?.includeCompNcertMix && isCompetitionNcertMixEnabled()) {
    const rotClass = getCompetitionNcertMixRotationClass();
    const gsSet = new Set<string>(COMPETITION_NCERT_GS_GK_SUBJECTS);
    const matchingSubs = appSubjectId
      ? rawSubjectAliasesForAppSubject(appSubjectId, 'COMPETITION').filter((s) => gsSet.has(s))
      : Array.from(gsSet);

    for (const s of matchingSubs) {
      const key = `bseb_c${rotClass}_${s}`;
      const payload = getMergedCachedPayloadForKey(key);
      if (!payload || !payload.lessons) continue;
      const normalizedSub = normalizeRawSubjectToAppId(payload.subjectId);
      const subjectLabel =
        SUBJECT_NAMES_HI[payload.subjectId] || SUBJECT_NAMES_EN[payload.subjectId] || payload.subjectId;

      Object.entries(payload.lessons).forEach(([lessonId, tuples]) => {
        if (lessonId.startsWith('_') || !Array.isArray(tuples) || tuples.length === 0) return;
        const items: MCQItem[] = [];
        const seenQ = new Set<string>();
        tuples.forEach((t, idx) => {
          const item = tupleToMcqItem(t, lessonId, 'bseb', String(rotClass), payload.subjectId, idx);
          if (!item) return;
          if (!matchesBoardLanguage(item.question, 'COMPETITION', payload.subjectId)) return;
          const qKey = String(item.question || '').trim().toLowerCase().replace(/\s+/g, ' ');
          if (!qKey || seenQ.has(qKey)) return;
          seenQ.add(qKey);
          items.push(item);
        });
        if (items.length === 0) return;
        const cleanTitle = deriveCleanLessonTitle(lessonId, 'bseb', String(rotClass), payload.subjectId, tuples);
        lessons.push({
          id: `default_comp_mix_bseb_c${rotClass}_${lessonId}`,
          lessonTitle: `BSEB Cls ${rotClass} · ${cleanTitle}`,
          classLevel: 'COMPETITION',
          board: 'BSEB',
          bankBoard: 'bseb',
          subjectId: normalizedSub,
          rawSubjectId: payload.subjectId,
          subjectLabel,
          questions: items,
          mcqCount: items.length,
          isDefaultBank: true,
          isCustomZip: Boolean(_customZipCache?.files?.[key]),
        });
      });
    }
  }

  return lessons;
}

// Convert DefaultBankLessonSummary list to LucentNoteEntry[] so Student Class 6-12 Subject View & Study Room can open them seamlessly
export function defaultLessonsToLucentEntries(
  lessons: DefaultBankLessonSummary[],
  boardOverride?: Board | string
): LucentNoteEntry[] {
  return lessons.map((l) => {
    const effectiveBoard = boardOverride || (l.bankBoard === 'competition' ? 'COMPETITION' : l.bankBoard === 'bseb' ? 'BSEB' : 'NCERT_EN');
    const bookName = l.bankBoard === 'competition' ? 'Competition Default Question Bank' : `${l.board} Default Question Bank`;
    return {
      id: l.id,
      subject: l.subjectId,
      bookName,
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
          content: `${l.board} ${l.classLevel === 'COMPETITION' ? 'Competition' : `Class ${l.classLevel}`} ${l.subjectLabel} — ${l.mcqCount} Objective Questions`,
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
  board?: Board | string | null,
  settings?: SystemSettings | null
): { lessonCount: number; mcqCount: number; bySubject: Record<string, { lessons: number; mcqs: number }> } {
  const normClass = String(classLevel || '').trim().toUpperCase();
  const isComp = normClass === 'COMPETITION' || normClass === 'COMP';
  const clsNum = parseInt(normClass, 10);
  const empty = { lessonCount: 0, mcqCount: 0, bySubject: {} as Record<string, { lessons: number; mcqs: number }> };
  if (!isComp && (isNaN(clsNum) || clsNum < 6 || clsNum > 12)) return empty;

  const bankBoards = isComp ? (['competition'] as QuestionBankBoard[]) : normalizeAppBoardToBankBoards(board);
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
    acc: 'accountancy',
    bst: 'business_studies',
    hin: 'hindi',
    eng: 'english',
    san: 'sanskrit',
    comp: 'computer',
    wh: 'world_history',
    wg: 'world_geography',
    env: 'environment_ecology',
    st: 'science_technology',
    art: 'art_culture',
    sp: 'sports',
    misc: 'miscellaneous',
    bih: 'bihar_special',
    hg: 'hindi_grammar',
    am: 'aptitude_math',
    reas: 'reasoning',
  };

  const hasRemoteUrl = Boolean(String(settings?.mcqBankBaseUrl || _remoteBaseUrlHint || '').trim());
  const includeManifestCounts = _builtInReachable === true || (_builtInReachable === null && hasRemoteUrl);

  if (includeManifestCounts && _manifestCache?.counts) {
    Object.entries(_manifestCache.counts).forEach(([lid, count]) => {
      if (lid.startsWith('_')) return;
      if (isComp) {
        const cm = lid.match(/^comp_([a-z]+)_/i);
        if (!cm) return;
        const rawSub = subPrefixes[cm[1].toLowerCase()] || cm[1].toLowerCase();
        const appSub = normalizeRawSubjectToAppId(rawSub);
        const qNum = Number(count || 0);
        lessonCount += 1;
        mcqCount += qNum;
        if (!bySubject[appSub]) bySubject[appSub] = { lessons: 0, mcqs: 0 };
        bySubject[appSub].lessons += 1;
        bySubject[appSub].mcqs += qNum;
        return;
      }
      if (lid.startsWith('comp_')) return;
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

  // Also add custom ZIP counts (count all custom ZIP keys if manifest wasn't counted, otherwise only new keys)
  if (_customZipCache?.files) {
    Object.entries(_customZipCache.files).forEach(([fileKey, payload]) => {
      if (!payload) return;
      const payloadIsComp = payload.board === 'competition' || String(payload.classLevel).toUpperCase() === 'COMPETITION';
      if (isComp ? !payloadIsComp : (payloadIsComp || Number(payload.classLevel) !== clsNum || !bankBoards.includes(payload.board))) {
        return;
      }
      const appSub = normalizeRawSubjectToAppId(payload.subjectId);
      const alreadyInManifest = includeManifestCounts && Boolean(_manifestCache?.files?.includes(fileKey));
      if (!alreadyInManifest) {
        const entries = Object.entries(payload.lessons || {});
        entries.forEach(([lid, arr]) => {
          if (lid.startsWith('_')) return;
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
  classLevel?: number | string;
  subjectId?: string;
} {
  const base = fileName.replace(/^.*\//, '').replace(/\.json$/i, '').toLowerCase();
  const cleanBase = base.replace(/_[0-9a-f]{6,12}$/i, '');
  let board: QuestionBankBoard | undefined;
  if (cleanBase.includes('competition') || cleanBase.startsWith('comp_')) board = 'competition';
  else if (cleanBase.includes('bseb') || cleanBase.includes('bihar')) board = 'bseb';
  else if (cleanBase.includes('cbse') || cleanBase.includes('ncert')) board = 'cbse';

  let classLevel: number | string | undefined;
  if (board === 'competition') {
    classLevel = 'COMPETITION';
  } else {
    const clsMatch = cleanBase.match(/(?:^|[_-])c(?:lass)?[_-]?(\d{1,2})(?:[_-]|$)/i);
    if (clsMatch) {
      const n = parseInt(clsMatch[1], 10);
      if (n >= 6 && n <= 12) classLevel = n;
    }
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
      const tup: CompactQuestionTuple = [
        String(q[0] || fallbackId),
        String(q[1]).trim(),
        q[2].map((o: any) => String(o ?? '').trim()),
        typeof q[3] === 'number' ? q[3] : 0,
        String(q[4] || '').trim(),
        String(q[5] || '').trim(),
        String(q[6] || '').trim(),
        String(q[7] || '').trim(),
      ];
      if (q[8] && typeof q[8] === 'object') tup.push(q[8]);
      return tup;
    }
    return null;
  }
  const qText = String(q.question || q.q || q.questionText || '').trim();
  if (!qText && !(q.assertion && q.reason)) return null;
  const finalQText = qText || 'नीचे दिए गए अभिकथन और कारण पर विचार कीजिए तथा सही विकल्प चुनिए:';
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
    const rawStr = String(q.correctAnswer ?? q.answer ?? q.ans).trim();
    if (/^[0-3]$/.test(rawStr)) ans = parseInt(rawStr, 10);
    else {
      const letter = rawStr.toLowerCase();
      const idx = ['a', 'b', 'c', 'd'].indexOf(letter);
      if (idx >= 0) ans = idx;
    }
  }
  ans = Math.max(0, Math.min(3, ans));

  const richMeta: Record<string, any> = {};
  if (q.questionType || q.type) richMeta.questionType = q.questionType || q.type;
  if (Array.isArray(q.statements) && q.statements.length > 0) richMeta.statements = q.statements;
  if (q.assertion) richMeta.assertion = String(q.assertion).trim();
  if (q.reason) richMeta.reason = String(q.reason).trim();
  if (q.matchColumns) richMeta.matchColumns = q.matchColumns;
  if (q.passage) richMeta.passage = String(q.passage).trim();
  if (Array.isArray(q.sequenceItems) && q.sequenceItems.length > 0) richMeta.sequenceItems = q.sequenceItems;
  if (Array.isArray(q.dataSufficiencyStatements) && q.dataSufficiencyStatements.length > 0) richMeta.dataSufficiencyStatements = q.dataSufficiencyStatements;
  if (q.negativeHighlight) richMeta.negativeHighlight = String(q.negativeHighlight).trim();
  if (q.examYear) richMeta.examYear = String(q.examYear).trim();
  if (q.year) richMeta.year = q.year;
  if (q.difficultyLevel) richMeta.difficultyLevel = q.difficultyLevel;

  const tuple: CompactQuestionTuple = [
    String(q.id || fallbackId),
    finalQText,
    opts.slice(0, 4),
    ans,
    String(q.explanation || q.exp || '').trim(),
    String(q.tag || q.type || '').trim(),
    String(q.topicEn || q.topic || '').trim(),
    String(q.topicHi || '').trim(),
  ];
  if (Object.keys(richMeta).length > 0) {
    tuple.push(richMeta);
  }
  return tuple;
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
    const clsStr = String(parsed.classLevel || inferred.classLevel || '10').trim().toUpperCase();
    const isComp = bRaw.includes('comp') || clsStr === 'COMPETITION';
    const board: QuestionBankBoard = isComp ? 'competition' : bRaw.includes('bseb') ? 'bseb' : 'cbse';
    const classLevel: number | string = isComp ? 'COMPETITION' : Number(parsed.classLevel || inferred.classLevel || 10);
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

    if (Object.keys(cleanLessons).length > 0 && (isComp || (typeof classLevel === 'number' && classLevel >= 6 && classLevel <= 12))) {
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
      const clsRawStr = String(q?.classLevel || parsed?.classLevel || inferred.classLevel || '10').trim().toUpperCase();
      const isComp = bStr.includes('comp') || clsRawStr === 'COMPETITION';
      const board: QuestionBankBoard = isComp ? 'competition' : bStr.includes('bseb') ? 'bseb' : 'cbse';
      const clsRaw = parseInt(clsRawStr, 10);
      const classLevel: number | string = isComp ? 'COMPETITION' : (!isNaN(clsRaw) && clsRaw >= 6 && clsRaw <= 12 ? clsRaw : 10);
      const subStr = String(q?.subjectId || q?.subject || parsed?.subjectId || parsed?.subject || inferred.subjectId || 'science').toLowerCase();
      const subjectId = SUBJECT_SHORT_TO_RAW[subStr] || subStr;
      const lid = String(q?.lessonId || q?.chapterId || q?.chapter || (isComp ? `comp_${subjectId}_1` : `${board}_c${classLevel}_${subjectId}_1`));

      const tup = normalizeGenericQuestionToTuple(q, `${lid}_${idx}`);
      if (!tup) return;

      const fileKey = isComp ? `competition_${subjectId}` : `${board}_c${classLevel}_${subjectId}`;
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
    const fileKey = payload.board === 'competition'
      ? `competition_${payload.subjectId}`
      : `${payload.board}_c${payload.classLevel}_${payload.subjectId}`;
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
      const seenNorms: string[] = [];
      const seenTokens: Set<string>[] = [];
      existingArr.forEach((t) => {
        const n = normalizeMcqStem(String(t?.[1] || ''));
        if (!n) return;
        seenNorms.push(n);
        seenTokens.push(new Set(n.split(' ').filter((w) => w.length >= 2)));
      });
      const merged = [...existingArr];
      for (const t of tuples) {
        const n = normalizeMcqStem(String(t?.[1] || ''));
        if (!n) continue;
        const tok = new Set(n.split(' ').filter((w) => w.length >= 2));
        if (isNearDuplicateStem(n, tok, seenNorms, seenTokens)) continue;
        seenNorms.push(n);
        seenTokens.push(tok);
        merged.push(t);
        totalQuestionsAdded += 1;
      }
      target.lessons[lid] = merged;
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
