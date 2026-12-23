import { sbGetChapterData, sbSaveChapterData } from '../supabase';
import type { SelfStudyMcq } from './selfStudyParser';

export type PaperSection = 'A' | 'B' | 'C' | 'D' | 'E';

export type ExamCategoryType =
  | 'MOCK_TEST'
  | 'UNIT_TEST'
  | 'HALF_YEARLY'
  | 'PRE_BOARD'
  | 'ANNUAL'
  | 'ENTRANCE'
  | 'GENERAL';

export interface QuestionPaperItem {
  id: string;
  section: PaperSection;
  qNo: number;
  subject?: string;
  question: string;
  options?: string[]; // 4 options for MCQs
  correctIndex?: number; // 0..3
  explanation?: string;
  orQuestion?: string;
  modelAnswer?: string;
  marks: number;
}

export interface QuestionPaperHeaderConfig {
  fullFormTitle: string;
  shortBrand: string;
  tagline: string;
  addressLine: string;
  contactLine: string;
  logoUrl: string;
  logoPosition: 'left' | 'center';
  grayscaleLogo: boolean;
  setCode: string;
  showWatermark: boolean;
  showStudentStrip: boolean;
  showInvigilatorSign: boolean;
}

export interface QuestionPaperVersionSnapshot {
  version: number;
  savedAt: string;
  note?: string;
  paperTitle: string;
  sessionLabel: string;
  fullMarks: number;
  durationMinutes: number;
  questions: QuestionPaperItem[];
}

export interface SavedQuestionPaper {
  id: string;
  paperIdCode: string;
  paperTitle: string;
  examCategory: ExamCategoryType;
  sessionLabel: string;
  classLabel: string;
  subjectLabel: string;
  chapterNote?: string;
  examDate: string;
  durationMinutes: number;
  fullMarks: number;
  setCode: string;
  header: QuestionPaperHeaderConfig;
  instructions: string[];
  generalInstructionLine: string;
  twoColumnObjective: boolean;
  fontSizePx: number;
  density: 'ultra' | 'compact' | 'standard';
  questions: QuestionPaperItem[];
  version: number;
  versionHistory: QuestionPaperVersionSnapshot[];
  createdAt: string;
  updatedAt: string;
}

export interface QuestionPaperMeta {
  id: string;
  paperIdCode: string;
  paperTitle: string;
  examCategory: ExamCategoryType;
  sessionLabel: string;
  classLabel: string;
  subjectLabel: string;
  setCode: string;
  durationMinutes: number;
  fullMarks: number;
  totalQuestions: number;
  objectiveCount: number;
  subjectiveCount: number;
  version: number;
  updatedAt: string;
  createdAt: string;
}

export interface QuestionPaperIndex {
  papers: QuestionPaperMeta[];
  updatedAt: string;
}

const INDEX_KEY = '__nsta_question_paper_index__';
const PAPER_KEY_PREFIX = '__nsta_question_paper__';
const LOCAL_INDEX_KEY = 'nsta_qp_index_v1';
const LOCAL_PAPER_PREFIX = 'nsta_qp_item_v1_';

const DEFAULT_INDEX: QuestionPaperIndex = {
  papers: [],
  updatedAt: new Date(0).toISOString(),
};

function safeParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function makeId(prefix = 'qp'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function buildPaperIdCode(
  shortBrand: string,
  classLabel: string,
  subjectLabel: string,
  sequenceNum: number,
): string {
  const brand = (shortBrand || 'NSTA').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6) || 'NSTA';
  const clsDigits = classLabel.match(/\d+/)?.[0];
  const cls = clsDigits ? clsDigits : classLabel.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 4) || 'GEN';
  const sub = (subjectLabel || 'MIX').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 3) || 'MIX';
  return `${brand}-${cls}-${sub}-${String(Math.max(1, sequenceNum)).padStart(3, '0')}`;
}

function toMeta(p: SavedQuestionPaper): QuestionPaperMeta {
  const objectiveCount = p.questions.filter((q) => Array.isArray(q.options) && q.options.length > 0).length;
  const subjectiveCount = p.questions.length - objectiveCount;
  return {
    id: p.id,
    paperIdCode: p.paperIdCode,
    paperTitle: p.paperTitle,
    examCategory: p.examCategory,
    sessionLabel: p.sessionLabel,
    classLabel: p.classLabel,
    subjectLabel: p.subjectLabel,
    setCode: p.setCode,
    durationMinutes: p.durationMinutes,
    fullMarks: p.fullMarks,
    totalQuestions: p.questions.length,
    objectiveCount,
    subjectiveCount,
    version: p.version || 1,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

function writeLocalIndex(idx: QuestionPaperIndex) {
  try {
    localStorage.setItem(LOCAL_INDEX_KEY, JSON.stringify(idx));
  } catch {}
}

function writeLocalPaper(paper: SavedQuestionPaper) {
  try {
    localStorage.setItem(`${LOCAL_PAPER_PREFIX}${paper.id}`, JSON.stringify(paper));
  } catch {}
}

export async function loadQuestionPaperIndex(): Promise<QuestionPaperIndex> {
  const localIdx = safeParse<QuestionPaperIndex>(
    typeof localStorage !== 'undefined' ? localStorage.getItem(LOCAL_INDEX_KEY) : null,
    DEFAULT_INDEX,
  );
  try {
    const remote = (await sbGetChapterData(INDEX_KEY)) as QuestionPaperIndex | null;
    if (remote && Array.isArray(remote.papers)) {
      const localTs = Date.parse(localIdx.updatedAt || '') || 0;
      const remoteTs = Date.parse(remote.updatedAt || '') || 0;
      if (remoteTs >= localTs || localIdx.papers.length === 0) {
        writeLocalIndex(remote);
        return remote;
      }
    }
  } catch {
    // Fallback to local
  }
  return localIdx;
}

export async function loadQuestionPaper(id: string): Promise<SavedQuestionPaper | null> {
  const localPaper = safeParse<SavedQuestionPaper | null>(
    typeof localStorage !== 'undefined' ? localStorage.getItem(`${LOCAL_PAPER_PREFIX}${id}`) : null,
    null,
  );
  try {
    const remote = (await sbGetChapterData(`${PAPER_KEY_PREFIX}${id}`)) as SavedQuestionPaper | null;
    if (remote && Array.isArray(remote.questions)) {
      const localTs = Date.parse(localPaper?.updatedAt || '') || 0;
      const remoteTs = Date.parse(remote.updatedAt || '') || 0;
      if (!localPaper || remoteTs >= localTs) {
        writeLocalPaper(remote);
        return remote;
      }
    }
  } catch {
    // Fallback to local
  }
  return localPaper;
}

export async function saveQuestionPaper(
  paper: SavedQuestionPaper,
  note?: string,
): Promise<{ saved: SavedQuestionPaper; index: QuestionPaperIndex }> {
  const now = new Date().toISOString();
  const idx = await loadQuestionPaperIndex();
  const existing = await loadQuestionPaper(paper.id);

  let nextVersion = existing ? (existing.version || 1) + 1 : paper.version || 1;
  let versionHistory = Array.isArray(paper.versionHistory) ? [...paper.versionHistory] : [];

  if (existing) {
    const snapshot: QuestionPaperVersionSnapshot = {
      version: existing.version || 1,
      savedAt: existing.updatedAt || now,
      note: note || `Saved before v${nextVersion}`,
      paperTitle: existing.paperTitle,
      sessionLabel: existing.sessionLabel,
      fullMarks: existing.fullMarks,
      durationMinutes: existing.durationMinutes,
      questions: existing.questions,
    };
    versionHistory = [snapshot, ...(existing.versionHistory || [])].slice(0, 12);
  }

  const saved: SavedQuestionPaper = {
    ...paper,
    id: paper.id || makeId('qp'),
    paperIdCode:
      paper.paperIdCode ||
      buildPaperIdCode(
        paper.header.shortBrand,
        paper.classLabel,
        paper.subjectLabel,
        idx.papers.length + 1,
      ),
    version: nextVersion,
    versionHistory,
    createdAt: existing?.createdAt || paper.createdAt || now,
    updatedAt: now,
  };

  const meta = toMeta(saved);
  const nextPapers = [meta, ...idx.papers.filter((m) => m.id !== saved.id)].sort((a, b) =>
    (b.updatedAt || '').localeCompare(a.updatedAt || ''),
  );
  const nextIndex: QuestionPaperIndex = { papers: nextPapers, updatedAt: now };

  writeLocalPaper(saved);
  writeLocalIndex(nextIndex);

  try {
    await Promise.all([
      sbSaveChapterData(`${PAPER_KEY_PREFIX}${saved.id}`, saved),
      sbSaveChapterData(INDEX_KEY, nextIndex),
    ]);
  } catch {
    // Local save already succeeded
  }

  return { saved, index: nextIndex };
}

export async function duplicateQuestionPaper(
  source: SavedQuestionPaper,
  overrides: {
    sessionLabel?: string;
    paperTitle?: string;
    setCode?: string;
    examCategory?: ExamCategoryType;
  },
): Promise<{ saved: SavedQuestionPaper; index: QuestionPaperIndex }> {
  const idx = await loadQuestionPaperIndex();
  const now = new Date().toISOString();
  const newId = makeId('qp');
  const cloned: SavedQuestionPaper = {
    ...source,
    id: newId,
    paperIdCode: buildPaperIdCode(
      source.header.shortBrand,
      source.classLabel,
      source.subjectLabel,
      idx.papers.length + 1,
    ),
    paperTitle: overrides.paperTitle?.trim() || source.paperTitle,
    sessionLabel: overrides.sessionLabel?.trim() || source.sessionLabel,
    setCode: overrides.setCode?.trim() || source.setCode,
    examCategory: overrides.examCategory || source.examCategory,
    header: {
      ...source.header,
      setCode: overrides.setCode?.trim() || source.header.setCode,
    },
    version: 1,
    versionHistory: [],
    createdAt: now,
    updatedAt: now,
  };

  const meta = toMeta(cloned);
  const nextIndex: QuestionPaperIndex = {
    papers: [meta, ...idx.papers],
    updatedAt: now,
  };
  writeLocalPaper(cloned);
  writeLocalIndex(nextIndex);
  try {
    await Promise.all([
      sbSaveChapterData(`${PAPER_KEY_PREFIX}${cloned.id}`, cloned),
      sbSaveChapterData(INDEX_KEY, nextIndex),
    ]);
  } catch {}
  return { saved: cloned, index: nextIndex };
}

export async function restoreQuestionPaperVersion(
  paper: SavedQuestionPaper,
  targetVersion: number,
): Promise<{ saved: SavedQuestionPaper; index: QuestionPaperIndex } | null> {
  const snap = (paper.versionHistory || []).find((v) => v.version === targetVersion);
  if (!snap) return null;
  const restored: SavedQuestionPaper = {
    ...paper,
    paperTitle: snap.paperTitle,
    sessionLabel: snap.sessionLabel,
    fullMarks: snap.fullMarks,
    durationMinutes: snap.durationMinutes,
    questions: snap.questions,
  };
  return saveQuestionPaper(restored, `Restored from v${targetVersion}`);
}

export async function deleteQuestionPaper(id: string): Promise<QuestionPaperIndex> {
  const idx = await loadQuestionPaperIndex();
  const now = new Date().toISOString();
  const nextIndex: QuestionPaperIndex = {
    papers: idx.papers.filter((m) => m.id !== id),
    updatedAt: now,
  };
  try {
    localStorage.removeItem(`${LOCAL_PAPER_PREFIX}${id}`);
  } catch {}
  writeLocalIndex(nextIndex);
  try {
    await sbSaveChapterData(INDEX_KEY, nextIndex);
  } catch {}
  return nextIndex;
}

export function selfStudyMcqsToPaperItems(
  mcqs: SelfStudyMcq[],
  subjectName: string,
  startQNo = 1,
  marks = 1,
): QuestionPaperItem[] {
  return mcqs.map((m, i) => ({
    id: makeId('q'),
    section: 'A',
    qNo: startQNo + i,
    subject: subjectName || 'General',
    question: m.question,
    options: [...m.options],
    correctIndex: m.correctAnswer >= 0 && m.correctAnswer <= 3 ? m.correctAnswer : 0,
    explanation: m.explanation || '',
    marks,
  }));
}

export function exportQuestionPaperJson(paper: SavedQuestionPaper): string {
  return JSON.stringify(
    {
      archiveMeta: {
        paperIdCode: paper.paperIdCode,
        brand: paper.header.fullFormTitle,
        session: paper.sessionLabel,
        classLabel: paper.classLabel,
        subject: paper.subjectLabel,
        examCategory: paper.examCategory,
        paperTitle: paper.paperTitle,
        setCode: paper.setCode,
        totalMarks: paper.fullMarks,
        durationMinutes: paper.durationMinutes,
        version: paper.version,
        exportedAt: new Date().toISOString(),
      },
      header: paper.header,
      instructions: paper.instructions,
      generalInstructionLine: paper.generalInstructionLine,
      questions: paper.questions.map((q) => ({
        section: q.section,
        qNo: q.qNo,
        subject: q.subject,
        marks: q.marks,
        question: q.question,
        options: q.options,
        answer:
          typeof q.correctIndex === 'number' && q.correctIndex >= 0 && q.correctIndex <= 3
            ? ['A', 'B', 'C', 'D'][q.correctIndex]
            : undefined,
        explanation: q.explanation,
        orQuestion: q.orQuestion,
        modelAnswer: q.modelAnswer,
      })),
    },
    null,
    2,
  );
}
