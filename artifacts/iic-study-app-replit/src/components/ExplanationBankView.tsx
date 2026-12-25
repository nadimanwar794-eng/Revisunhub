import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  Download,
  FileJson,
  FileText,
  Layers,
  Loader2,
  Search,
  Sparkles,
  Square,
  Star,
  Target,
  Trash2,
  Volume2,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import type { MCQResult, User } from '../types';
import { getMistakeBank, type MistakeEntry } from '../utils/mistakeBank';
import {
  deleteSelfStudyAttempt,
  getSelfStudyAttempts,
  loadSelfStudyIndex,
  loadSelfStudyLesson,
} from '../utils/selfStudyStore';
import {
  loadQuestionPaper,
  loadQuestionPaperIndex,
} from '../utils/questionPaperStore';
import {
  formatSelfStudyExplanationHtml,
  formatSelfStudyQuestionHtml,
  repairLegacySelfStudyMcq,
} from '../utils/selfStudyParser';
import { renderMathInText } from '../utils/mathUtils';
import type { BrandedCardItem } from '../utils/brandedPdfGenerator';
import { A4DocumentPreviewModal } from './A4DocumentPreviewModal';
import { speakText, stopSpeech, stripHtml } from '../utils/textToSpeech';
import {
  deriveCleanLessonTitle,
  type CompactQuestionTuple,
  type QuestionBankBoard,
  type SubjectQuestionBankPayload,
} from '../services/defaultQuestionBank';
import {
  clearOfflineMcqBankCache,
  getOfflineMcqBankStatus,
  saveDefaultMcqBankOffline,
  type OfflineMcqBankStatus,
} from '../utils/offlineMcqSync';

export type ExplanationSource =
  | 'ALL'
  | 'SELF_STUDY'
  | 'QUESTION_PAPER'
  | 'MISTAKE'
  | 'HISTORY'
  | 'DEFAULT_BANK'
  | 'BOOKMARKED';

type MainTab = 'ATTEMPTS' | 'LIBRARY';

interface AttemptQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  chosenIndex: number; // -1 if skipped
  explanation: string;
  topicTitle?: string;
}

interface UnifiedAttemptCard {
  id: string;
  origin: 'SELF_STUDY' | 'HISTORY';
  sourceLabel: string;
  subject: string;
  title: string;
  topicTitle?: string;
  createdAt: number;
  total: number;
  attempted: number;
  correct: number;
  wrong: number;
  skipped: number;
  accuracy: number;
  questions: AttemptQuestion[];
  attemptNumberForQuiz?: number;
}

interface ExplanationItem {
  id: string;
  source: Exclude<ExplanationSource, 'ALL' | 'BOOKMARKED'>;
  sourceLabel: string;
  subject: string;
  chapter: string;
  topic?: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

interface ExplanationBankViewProps {
  user: User;
  mcqHistory: MCQResult[];
  mistakes?: MistakeEntry[];
}

const SOURCE_BADGE: Record<
  Exclude<ExplanationSource, 'ALL' | 'BOOKMARKED'>,
  { label: string; cls: string }
> = {
  SELF_STUDY: { label: 'Self Study', cls: 'bg-teal-100 text-teal-800 border-teal-200' },
  QUESTION_PAPER: { label: 'Question Paper', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  MISTAKE: { label: 'Mistake', cls: 'bg-rose-100 text-rose-800 border-rose-200' },
  HISTORY: { label: 'Test History', cls: 'bg-indigo-100 text-indigo-800 border-indigo-200' },
  DEFAULT_BANK: { label: 'Default Bank', cls: 'bg-blue-100 text-blue-800 border-blue-200' },
};

const BANK_SUBJECT_NAMES: Record<string, string> = {
  physics: 'Physics (भौतिकी)',
  chemistry: 'Chemistry (रसायन शास्त्र)',
  biology: 'Biology (जीव विज्ञान)',
  mathematics: 'Mathematics (गणित)',
  math: 'Mathematics (गणित)',
  science: 'Science (विज्ञान)',
  sst: 'Social Science (सामाजिक विज्ञान)',
  social_science: 'Social Science (सामाजिक विज्ञान)',
  history: 'History (इतिहास)',
  geography: 'Geography (भूगोल)',
  polity: 'Political Science',
  economics: 'Economics (अर्थशास्त्र)',
  hindi: 'Hindi (हिन्दी)',
  english: 'English',
  sanskrit: 'Sanskrit',
  computer: 'Computer Science',
  computer_science: 'Computer Science',
  accountancy: 'Accountancy',
  accounts: 'Accountancy',
  business_studies: 'Business Studies',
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

function parseBankFileMeta(fileName: string): { board: QuestionBankBoard; classLevel: string; subject: string } | null {
  const compMatch = fileName.match(/^competition_(.+)$/);
  if (compMatch) return { board: 'competition', classLevel: 'COMP', subject: compMatch[1] };
  const boardMatch = fileName.match(/^(cbse|bseb)_c(\d+)_(.+)$/);
  if (boardMatch) {
    return {
      board: boardMatch[1] as QuestionBankBoard,
      classLevel: boardMatch[2],
      subject: boardMatch[3],
    };
  }
  return null;
}

function formatBankSubject(raw: string): string {
  return BANK_SUBJECT_NAMES[raw] || raw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function stripHtmlTags(raw: string): string {
  return String(raw || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function normKey(q: string): string {
  return stripHtmlTags(q).toLowerCase().slice(0, 120);
}

function formatAttemptDate(ts: number): string {
  if (!ts || !Number.isFinite(ts)) return 'Recent';
  try {
    return new Date(ts).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return new Date(ts).toLocaleDateString();
  }
}

function buildQuestionSpeechText(q: { question: string; options: string[]; correctIndex: number; explanation?: string }): string {
  const ansIdx = Math.max(0, Math.min(Math.max(0, q.options.length - 1), Number(q.correctIndex) || 0));
  const ansLetter = String.fromCharCode(65 + ansIdx);
  const ansText = stripHtml(q.options[ansIdx] || '');
  const qText = stripHtml(formatSelfStudyQuestionHtml(q.question));
  const expText = q.explanation ? stripHtml(formatSelfStudyExplanationHtml(q.explanation)) : '';
  return [
    `प्रश्न: ${qText}.`,
    `सही उत्तर विकल्प ${ansLetter}: ${ansText}.`,
    expText ? `व्याख्या: ${expText}` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

function parseTimestamp(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const num = Number(raw);
    if (Number.isFinite(num) && num > 1e11) return num;
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return Date.now();
}

const BOOKMARK_KEY_PREFIX = 'nsta_explanation_bookmarks_v1_';
const PAGE_SIZE = 25;

export const ExplanationBankView: React.FC<ExplanationBankViewProps> = ({
  user,
  mcqHistory,
  mistakes: initialMistakes,
}) => {
  const isAdmin = user?.role === 'ADMIN' || user?.role === 'SUB_ADMIN';
  const userId = user?.id || 'local';
  const bookmarkKey = `${BOOKMARK_KEY_PREFIX}${user?.id || 'guest'}`;

  const [mainTab, setMainTab] = useState<MainTab>('ATTEMPTS');
  const [attemptSubjectFilter, setAttemptSubjectFilter] = useState('ALL');
  const [attemptSearch, setAttemptSearch] = useState('');
  const [selectedAttemptId, setSelectedAttemptId] = useState<string | null>(null);
  const [attemptsVersion, setAttemptsVersion] = useState(0);

  // Per-card PDF modal state (no top global PDF button)
  const [pdfAttempt, setPdfAttempt] = useState<UnifiedAttemptCard | null>(null);
  const [pdfLibraryItem, setPdfLibraryItem] = useState<ExplanationItem | null>(null);

  // TTS state (single question + sequential Read All)
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [isReadingAll, setIsReadingAll] = useState(false);
  const [readingAllIndex, setReadingAllIndex] = useState<number | null>(null);
  const readAllRef = useRef<{ active: boolean; token: number }>({ active: false, token: 0 });

  const stopAllTts = useCallback(() => {
    readAllRef.current.active = false;
    readAllRef.current.token += 1;
    try { stopSpeech(); } catch {}
    setSpeakingId(null);
    setIsReadingAll(false);
    setReadingAllIndex(null);
  }, []);

  useEffect(() => {
    return () => {
      stopAllTts();
    };
  }, [stopAllTts]);

  // Listen for freshly submitted Self Study quiz attempts
  useEffect(() => {
    const onUpdated = () => setAttemptsVersion((v) => v + 1);
    window.addEventListener('nsta-self-study-attempts-updated', onUpdated);
    return () => window.removeEventListener('nsta-self-study-attempts-updated', onUpdated);
  }, []);

  // Build unified attempt cards list (EVERY attempt = its own separate card, newest first)
  const allAttempts = useMemo<UnifiedAttemptCard[]>(() => {
    const list: UnifiedAttemptCard[] = [];

    // 1. Self Study per-attempt history
    const ssAttempts = getSelfStudyAttempts(userId);
    ssAttempts.forEach((a) => {
      const qs: AttemptQuestion[] = (a.questions || []).map((q, idx) => {
        const rawOpts = Array.isArray(q.options) ? q.options.map((o) => String(o ?? '').trim()) : [];
        const opts4: [string, string, string, string] = [
          rawOpts[0] || '',
          rawOpts[1] || '',
          rawOpts[2] || '',
          rawOpts[3] || '',
        ];
        const repaired = repairLegacySelfStudyMcq({
          id: q.id || `q_${idx}`,
          question: q.question,
          options: opts4,
          correctAnswer: q.correctIndex,
          explanation: q.explanation,
        });
        const opts = Array.isArray(repaired.options)
          ? repaired.options.map((o) => String(o ?? '').trim()).filter((o, i) => i < 4 || Boolean(o))
          : [];
        return {
          id: repaired.id || `q_${idx}`,
          question: String(repaired.question || '').trim(),
          options: opts,
          correctIndex: Math.max(0, Math.min(Math.max(0, opts.length - 1), Number(repaired.correctAnswer) || 0)),
          chosenIndex: typeof q.chosenIndex === 'number' ? q.chosenIndex : -1,
          explanation: String(repaired.explanation || '').trim(),
          topicTitle: q.topicTitle || '',
        };
      });
      const total = a.total || qs.length;
      const attempted = typeof a.attempted === 'number' ? a.attempted : qs.filter((q) => q.chosenIndex >= 0).length;
      const correct = typeof a.correct === 'number' ? a.correct : qs.filter((q) => q.chosenIndex === q.correctIndex).length;
      const wrong = typeof a.wrong === 'number' ? a.wrong : Math.max(0, attempted - correct);
      const skipped = typeof a.skipped === 'number' ? a.skipped : Math.max(0, total - attempted);
      const accuracy = total > 0 ? Math.round((correct / total) * 100) : 0;

      list.push({
        id: a.id,
        origin: 'SELF_STUDY',
        sourceLabel: 'Self Study',
        subject: a.subjectName || 'Self Study',
        title: a.topicTitle ? `${a.lessonTitle} · ${a.topicTitle}` : a.lessonTitle || 'MCQ Test',
        topicTitle: a.topicTitle,
        createdAt: a.createdAt || 0,
        total,
        attempted,
        correct,
        wrong,
        skipped,
        accuracy,
        questions: qs,
      });
    });

    // 2. General MCQ Test History (each entry stays its own card, even if repeated!)
    (Array.isArray(mcqHistory) ? mcqHistory : []).forEach((res, resIdx) => {
      const anyRes = res as any;
      const rawQs: any[] = Array.isArray(anyRes?.questions) ? anyRes.questions : [];
      const qs: AttemptQuestion[] = rawQs
        .map((q, idx) => {
          const opts = Array.isArray(q?.options) ? q.options.map((o: any) => String(o ?? '').trim()) : [];
          if (!q?.question || opts.length < 2) return null;
          const correctIndex =
            typeof q.correctAnswer === 'number'
              ? q.correctAnswer
              : typeof q.correctIndex === 'number'
                ? q.correctIndex
                : 0;
          const rawChosen =
            typeof q.chosenIndex === 'number'
              ? q.chosenIndex
              : typeof q.userAnswer === 'number'
                ? q.userAnswer
                : typeof q.selectedOption === 'number'
                  ? q.selectedOption
                  : typeof anyRes?.omrAnswers?.[idx] === 'number'
                    ? anyRes.omrAnswers[idx]
                    : -1;
          return {
            id: q.id || `hq_${res.id || resIdx}_${idx}`,
            question: String(q.question).trim(),
            options: opts,
            correctIndex: Math.max(0, Math.min(opts.length - 1, correctIndex)),
            chosenIndex: rawChosen,
            explanation: String(q.explanation || '').trim(),
            topicTitle: q.topic || '',
          } as AttemptQuestion;
        })
        .filter((x): x is AttemptQuestion => Boolean(x));

      const total = Number(anyRes?.totalQuestions ?? qs.length) || qs.length;
      if (total <= 0 && qs.length === 0) return;
      const correct = Number(
        anyRes?.score ??
          anyRes?.correctCount ??
          (qs.length > 0 ? qs.filter((q) => q.chosenIndex === q.correctIndex).length : 0),
      );
      const wrong = Number(
        anyRes?.wrongCount ??
          (qs.length > 0 ? qs.filter((q) => q.chosenIndex >= 0 && q.chosenIndex !== q.correctIndex).length : Math.max(0, total - correct)),
      );
      const attempted = qs.length > 0
        ? Math.max(correct + wrong, qs.filter((q) => q.chosenIndex >= 0).length)
        : Math.min(total, correct + wrong);
      const skipped = Math.max(0, total - attempted);
      const accuracy = total > 0 ? Math.round((correct / total) * 100) : 0;

      list.push({
        id: `hist_att_${res.id || resIdx}_${resIdx}`,
        origin: 'HISTORY',
        sourceLabel: 'Test History',
        subject: anyRes?.subjectName || anyRes?.subject || 'MCQ Test',
        title: anyRes?.chapterTitle || anyRes?.title || 'Attempted Quiz',
        createdAt: parseTimestamp(anyRes?.timestamp ?? anyRes?.createdAt ?? anyRes?.date),
        total,
        attempted,
        correct,
        wrong,
        skipped,
        accuracy,
        questions: qs,
      });
    });

    // Sort newest first
    list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    // Label repeated attempts of the same Subject+Title as Attempt #1, #2, #3... (chronologically)
    const countTotals = new Map<string, number>();
    list.forEach((item) => {
      const key = `${item.subject.toLowerCase()}||${item.title.toLowerCase()}`;
      countTotals.set(key, (countTotals.get(key) || 0) + 1);
    });
    const seenCounts = new Map<string, number>();
    return list.map((item) => {
      const key = `${item.subject.toLowerCase()}||${item.title.toLowerCase()}`;
      const totalForQuiz = countTotals.get(key) || 1;
      const seenSoFar = seenCounts.get(key) || 0;
      seenCounts.set(key, seenSoFar + 1);
      // Since list is newest-first, newest attempt gets the highest number (e.g., Attempt #10)
      return {
        ...item,
        attemptNumberForQuiz: totalForQuiz - seenSoFar,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, mcqHistory, attemptsVersion]);

  const attemptSubjects = useMemo(() => {
    const s = new Set<string>();
    allAttempts.forEach((a) => {
      if (a.subject) s.add(a.subject);
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [allAttempts]);

  const filteredAttempts = useMemo(() => {
    const q = attemptSearch.trim().toLowerCase();
    return allAttempts.filter((a) => {
      if (attemptSubjectFilter !== 'ALL' && a.subject !== attemptSubjectFilter) return false;
      if (!q) return true;
      return `${a.subject} ${a.title} ${a.topicTitle || ''}`.toLowerCase().includes(q);
    });
  }, [allAttempts, attemptSubjectFilter, attemptSearch]);

  const selectedAttempt = useMemo(
    () => (selectedAttemptId ? allAttempts.find((a) => a.id === selectedAttemptId) || null : null),
    [allAttempts, selectedAttemptId],
  );

  // If the selected attempt is deleted or cleared, return to list
  useEffect(() => {
    if (selectedAttemptId && !selectedAttempt) {
      setSelectedAttemptId(null);
      stopAllTts();
    }
  }, [selectedAttemptId, selectedAttempt, stopAllTts]);

  const handleDeleteAttempt = (e: React.MouseEvent, attempt: UnifiedAttemptCard) => {
    e.stopPropagation();
    if (attempt.origin !== 'SELF_STUDY') return;
    if (selectedAttemptId === attempt.id) {
      setSelectedAttemptId(null);
      stopAllTts();
    }
    deleteSelfStudyAttempt(userId, attempt.id);
    setAttemptsVersion((v) => v + 1);
  };

  const handleToggleAttemptQuestionTts = (q: AttemptQuestion, key: string) => {
    if (speakingId === key && !isReadingAll) {
      stopAllTts();
      return;
    }
    stopAllTts();
    const speech = buildQuestionSpeechText(q);
    setSpeakingId(key);
    try {
      void speakText(speech, null, 1.0, 'hi-IN', undefined, () => {
        setSpeakingId((curr) => (curr === key ? null : curr));
      });
    } catch {
      setSpeakingId(null);
    }
  };

  const handleToggleReadAllAttempt = (attempt: UnifiedAttemptCard) => {
    if (isReadingAll) {
      stopAllTts();
      return;
    }
    if (attempt.questions.length === 0) return;

    stopAllTts();
    const myToken = readAllRef.current.token + 1;
    readAllRef.current = { active: true, token: myToken };
    setIsReadingAll(true);

    const playAt = (idx: number) => {
      if (!readAllRef.current.active || readAllRef.current.token !== myToken) return;
      if (idx >= attempt.questions.length) {
        readAllRef.current.active = false;
        setIsReadingAll(false);
        setReadingAllIndex(null);
        setSpeakingId(null);
        return;
      }
      const q = attempt.questions[idx];
      const key = `${attempt.id}_q_${idx}`;
      setReadingAllIndex(idx);
      setSpeakingId(key);
      try {
        document.getElementById(`eb-att-q-${idx}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch {}
      const speech = `सवाल नंबर ${idx + 1}. ${buildQuestionSpeechText(q)}`;
      try {
        void speakText(speech, null, 1.0, 'hi-IN', undefined, () => {
          if (readAllRef.current.active && readAllRef.current.token === myToken) {
            window.setTimeout(() => playAt(idx + 1), 350);
          }
        });
      } catch {
        if (readAllRef.current.active && readAllRef.current.token === myToken) {
          window.setTimeout(() => playAt(idx + 1), 200);
        }
      }
    };

    playAt(0);
  };

  // ── Secondary Tab: Question Library / Default Bank ────────────────────────
  const [sourceFilter, setSourceFilter] = useState<ExplanationSource>('ALL');
  const [search, setSearch] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('ALL');
  const [chapterFilter, setChapterFilter] = useState('ALL');
  const [onlyWithExplanation, setOnlyWithExplanation] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [expandAll, setExpandAll] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [bookmarks, setBookmarks] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(bookmarkKey) || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(bookmarkKey, JSON.stringify(bookmarks));
    } catch {}
  }, [bookmarkKey, bookmarks]);

  const [loading, setLoading] = useState(true);
  const [savedItems, setSavedItems] = useState<ExplanationItem[]>([]);

  // On-demand Default Question Bank (CBSE / BSEB / Competition)
  const [bankFiles, setBankFiles] = useState<string[]>([]);
  const [bankLoading, setBankLoading] = useState(false);
  const [bankBoard, setBankBoard] = useState<QuestionBankBoard>('bseb');
  const [offlineBankStatus, setOfflineBankStatus] = useState<OfflineMcqBankStatus>({
    cachedCount: 0,
    totalCount: 0,
    isComplete: false,
  });
  const [offlineSyncing, setOfflineSyncing] = useState(false);
  const [offlineSyncProgress, setOfflineSyncProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });
  const [offlineSyncMessage, setOfflineSyncMessage] = useState<string | null>(null);
  const offlineAbortRef = useRef<AbortController | null>(null);
  const [bankClass, setBankClass] = useState<string>('10');
  const [bankSubjectFile, setBankSubjectFile] = useState<string>('');
  const [bankItems, setBankItems] = useState<ExplanationItem[]>([]);
  const [bankError, setBankError] = useState<string | null>(null);

  const loadAllSavedSources = useCallback(async () => {
    setLoading(true);
    const collected: ExplanationItem[] = [];
    const seen = new Set<string>();

    const pushUnique = (item: ExplanationItem) => {
      const q = (item.question || '').trim();
      if (!q) return;
      const k = `${normKey(q)}__${item.correctIndex}`;
      if (seen.has(k)) {
        if (item.explanation) {
          const existing = collected.find((x) => `${normKey(x.question)}__${x.correctIndex}` === k);
          if (existing && !existing.explanation) {
            existing.explanation = item.explanation;
          }
        }
        return;
      }
      seen.add(k);
      collected.push(item);
    };

    try {
      const ssIndex = await loadSelfStudyIndex();
      if (ssIndex && (ssIndex.enabled || isAdmin) && Array.isArray(ssIndex.lessons)) {
        const lessonResults = await Promise.all(
          ssIndex.lessons.map((meta) => loadSelfStudyLesson(meta.id).catch(() => null)),
        );
        lessonResults.forEach((lesson) => {
          if (!lesson || !Array.isArray(lesson.topics)) return;
          lesson.topics.forEach((topic) => {
            if (!Array.isArray(topic.mcqs)) return;
            topic.mcqs.forEach((rawMcq, idx) => {
              const repaired = repairLegacySelfStudyMcq(rawMcq);
              const opts = Array.isArray(repaired.options)
                ? repaired.options.map((o) => String(o ?? '').trim())
                : [];
              if (!repaired.question || opts.length < 2) return;
              pushUnique({
                id: `ss_${lesson.id}_${topic.id}_${repaired.id || idx}`,
                source: 'SELF_STUDY',
                sourceLabel: 'Self Study',
                subject: lesson.subjectName || 'Self Study',
                chapter: lesson.title || 'Lesson',
                topic: topic.title || '',
                question: String(repaired.question).trim(),
                options: opts,
                correctIndex: Math.max(0, Math.min(opts.length - 1, Number(repaired.correctAnswer) || 0)),
                explanation: String(repaired.explanation || '').trim(),
              });
            });
          });
        });
      }
    } catch {}

    try {
      const qpIndex = await loadQuestionPaperIndex();
      if (qpIndex && Array.isArray(qpIndex.papers)) {
        const papers = await Promise.all(
          qpIndex.papers.slice(0, 40).map((meta) => loadQuestionPaper(meta.id).catch(() => null)),
        );
        papers.forEach((paper) => {
          if (!paper || !Array.isArray(paper.questions)) return;
          paper.questions.forEach((q: any, idx: number) => {
            const opts = Array.isArray(q.options) ? q.options.map((o: any) => String(o ?? '').trim()) : [];
            if (!q.question || opts.length < 2) return;
            pushUnique({
              id: `qp_${paper.id}_${q.id || idx}`,
              source: 'QUESTION_PAPER',
              sourceLabel: 'Question Paper',
              subject: q.subject || paper.subjectLabel || 'Question Paper',
              chapter: paper.paperTitle || 'Saved Paper',
              question: String(q.question).trim(),
              options: opts,
              correctIndex: Math.max(0, Math.min(opts.length - 1, Number(q.correctIndex) || 0)),
              explanation: String(q.explanation || q.modelAnswer || '').trim(),
            });
          });
        });
      }
    } catch {}

    try {
      const mstList = Array.isArray(initialMistakes) && initialMistakes.length > 0
        ? initialMistakes
        : await getMistakeBank().catch(() => []);
      mstList.forEach((m, idx) => {
        const opts = Array.isArray(m.options) ? m.options.map((o) => String(o ?? '').trim()) : [];
        if (!m.question || opts.length < 2) return;
        pushUnique({
          id: `mst_${m.id || idx}`,
          source: 'MISTAKE',
          sourceLabel: 'Mistake',
          subject: m.subjectName || 'General',
          chapter: m.chapterTitle || 'Mistake Bank',
          topic: m.topic || '',
          question: String(m.question).trim(),
          options: opts,
          correctIndex: Math.max(0, Math.min(opts.length - 1, Number(m.correctAnswer) || 0)),
          explanation: String(m.explanation || '').trim(),
        });
      });
    } catch {}

    try {
      (Array.isArray(mcqHistory) ? mcqHistory : []).forEach((res) => {
        const qs: any[] = Array.isArray((res as any)?.questions) ? (res as any).questions : [];
        qs.forEach((q, idx) => {
          const opts = Array.isArray(q?.options) ? q.options.map((o: any) => String(o ?? '').trim()) : [];
          if (!q?.question || opts.length < 2) return;
          const correctIdx =
            typeof q.correctAnswer === 'number'
              ? q.correctAnswer
              : typeof q.correctIndex === 'number'
                ? q.correctIndex
                : 0;
          pushUnique({
            id: `hist_${res.id}_${idx}`,
            source: 'HISTORY',
            sourceLabel: 'Test History',
            subject: (res as any).subjectName || (res as any).subject || 'MCQ Test',
            chapter: (res as any).chapterTitle || (res as any).title || 'Attempted Quiz',
            topic: q.topic || '',
            question: String(q.question).trim(),
            options: opts,
            correctIndex: Math.max(0, Math.min(opts.length - 1, correctIdx)),
            explanation: String(q.explanation || '').trim(),
          });
        });
      });
    } catch {}

    setSavedItems(collected);
    setLoading(false);
  }, [initialMistakes, isAdmin, mcqHistory]);

  useEffect(() => {
    if (mainTab !== 'LIBRARY' || savedItems.length > 0) return;
    void loadAllSavedSources();
  }, [mainTab, savedItems.length, loadAllSavedSources]);

  // Load Default Bank manifest when user selects DEFAULT_BANK tab (instant offline cache + network timeout)
  useEffect(() => {
    if (mainTab !== 'LIBRARY' || sourceFilter !== 'DEFAULT_BANK' || bankFiles.length > 0) return;
    let active = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 12000);
    setBankLoading(true);
    setBankError(null);

    const loadManifest = async () => {
      try {
        if ('caches' in window) {
          const cache = await caches.open('nsta-mcq-bank-v1');
          const cached = await cache.match('/data/mcq-bank/manifest.json');
          if (cached) {
            const cachedData = (await cached.json()) as { files?: string[] };
            if (Array.isArray(cachedData?.files) && cachedData.files.length > 0) {
              if (active) setBankFiles(cachedData.files);
              return;
            }
          }
        }
      } catch {}

      const res = await fetch('/data/mcq-bank/manifest.json', { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html')) throw new Error('Invalid manifest response');
      const data = (await res.clone().json()) as { files?: string[] };
      if ('caches' in window) {
        void caches.open('nsta-mcq-bank-v1').then((c) => c.put('/data/mcq-bank/manifest.json', res.clone())).catch(() => {});
      }
      if (active) setBankFiles(Array.isArray(data?.files) ? data.files : []);
    };

    void loadManifest()
      .catch(() => {
        if (active) setBankError('Default question bank load nahi ho paya — internet check karein ya pehle "Save Offline" dabayein.');
      })
      .finally(() => {
        window.clearTimeout(timer);
        if (active) setBankLoading(false);
      });

    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [mainTab, sourceFilter, bankFiles.length]);

  // Check how many Default MCQ Bank files are already saved offline
  useEffect(() => {
    if (mainTab !== 'LIBRARY' || sourceFilter !== 'DEFAULT_BANK') return;
    let active = true;
    void getOfflineMcqBankStatus().then((status) => {
      if (active) setOfflineBankStatus(status);
    });
    return () => {
      active = false;
    };
  }, [mainTab, sourceFilter, bankFiles.length]);

  useEffect(() => {
    return () => {
      offlineAbortRef.current?.abort();
    };
  }, []);

  const handleSaveOfflineBank = async () => {
    if (offlineSyncing) {
      offlineAbortRef.current?.abort();
      setOfflineSyncing(false);
      setOfflineSyncMessage('Download roka gaya.');
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setOfflineSyncMessage('Offline save karne ke liye pehle internet on karein.');
      return;
    }
    const ctrl = new AbortController();
    offlineAbortRef.current = ctrl;
    setOfflineSyncing(true);
    setOfflineSyncMessage(null);
    setOfflineSyncProgress({ done: 0, total: bankFiles.length || 192 });
    try {
      const next = await saveDefaultMcqBankOffline((done, total) => {
        setOfflineSyncProgress({ done, total });
      }, ctrl.signal);
      setOfflineBankStatus(next);
      if (ctrl.signal.aborted) {
        setOfflineSyncMessage(`Paused: ${next.cachedCount}/${next.totalCount} saved.`);
      } else if (next.isComplete) {
        setOfflineSyncMessage('All MCQs offline ready ✓');
      } else {
        setOfflineSyncMessage(`Saved ${next.cachedCount}/${next.totalCount} files.`);
      }
    } catch {
      setOfflineSyncMessage('Download failed. Internet check karke dubara try karein.');
    } finally {
      setOfflineSyncing(false);
      offlineAbortRef.current = null;
    }
  };

  const handleClearOfflineBank = async () => {
    if (offlineSyncing) return;
    await clearOfflineMcqBankCache();
    setOfflineBankStatus((prev) => ({ ...prev, cachedCount: 0, isComplete: false }));
    setOfflineSyncMessage('Offline MCQ cache saaf kar diya gaya.');
  };

  const bankAvailableClasses = useMemo(() => {
    if (bankBoard === 'competition') return [];
    const set = new Set<string>();
    bankFiles.forEach((f) => {
      const m = parseBankFileMeta(f);
      if (m && m.board === bankBoard) set.add(m.classLevel);
    });
    return Array.from(set).sort((a, b) => Number(a) - Number(b));
  }, [bankFiles, bankBoard]);

  const bankAvailableSubjects = useMemo(() => {
    const out: Array<{ file: string; label: string }> = [];
    bankFiles.forEach((f) => {
      const m = parseBankFileMeta(f);
      if (!m || m.board !== bankBoard) return;
      if (bankBoard !== 'competition' && m.classLevel !== bankClass) return;
      out.push({ file: f, label: formatBankSubject(m.subject) });
    });
    return out.sort((a, b) => a.label.localeCompare(b.label));
  }, [bankFiles, bankBoard, bankClass]);

  useEffect(() => {
    if (bankBoard !== 'competition' && bankAvailableClasses.length > 0 && !bankAvailableClasses.includes(bankClass)) {
      setBankClass(bankAvailableClasses.includes('10') ? '10' : bankAvailableClasses[0]);
    }
  }, [bankBoard, bankAvailableClasses, bankClass]);

  useEffect(() => {
    if (bankAvailableSubjects.length > 0 && !bankAvailableSubjects.some((s) => s.file === bankSubjectFile)) {
      setBankSubjectFile(bankAvailableSubjects[0].file);
    }
  }, [bankAvailableSubjects, bankSubjectFile]);

  useEffect(() => {
    if (mainTab !== 'LIBRARY' || sourceFilter !== 'DEFAULT_BANK' || !bankSubjectFile) return;
    let active = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 15000);
    setBankLoading(true);
    setBankError(null);
    const jsonPath = `/data/mcq-bank/${bankSubjectFile}.json`;

    const applyPayload = (payload: SubjectQuestionBankPayload) => {
      if (!active) return;
      const meta = parseBankFileMeta(bankSubjectFile);
      const subjectId = payload.subjectId || meta?.subject || bankSubjectFile;
      const subjectLabel = formatBankSubject(subjectId);
      const classStr = String(payload.classLevel || meta?.classLevel || '');
      const lessonsObj = payload?.lessons && typeof payload.lessons === 'object' ? payload.lessons : {};
      const mapped: ExplanationItem[] = [];
      Object.entries(lessonsObj).forEach(([lessonId, tuples]) => {
        if (!Array.isArray(tuples)) return;
        const chapter = deriveCleanLessonTitle(lessonId, payload.board || meta?.board || 'bseb', classStr, subjectId, tuples);
        tuples.forEach((tuple, idx) => {
          const [, qText, rawOpts, ansIdx, rawExp, rawTopic] = tuple;
          const opts = Array.isArray(rawOpts) ? rawOpts.map((x) => String(x ?? '').trim()) : [];
          if (!qText || opts.length < 2) return;
          mapped.push({
            id: `db_${bankSubjectFile}_${lessonId}_${idx}`,
            source: 'DEFAULT_BANK',
            sourceLabel:
              payload.board === 'competition'
                ? 'Competition'
                : `${(payload.board || 'BSEB').toUpperCase()} C${classStr}`,
            subject: subjectLabel,
            chapter,
            topic: String(rawTopic || '').trim(),
            question: String(qText || '').trim(),
            options: opts,
            correctIndex: Math.max(0, Math.min(opts.length - 1, Number(ansIdx) || 0)),
            explanation: String(rawExp || '').trim(),
          });
        });
      });
      setBankItems(mapped);
      setVisibleCount(PAGE_SIZE);
    };

    const loadSubject = async () => {
      try {
        if ('caches' in window) {
          const cache = await caches.open('nsta-mcq-bank-v1');
          const cached = await cache.match(jsonPath);
          if (cached) {
            const payload = (await cached.json()) as SubjectQuestionBankPayload;
            if (payload?.lessons) {
              applyPayload(payload);
              return;
            }
          }
        }
      } catch {}

      const res = await fetch(jsonPath, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html')) throw new Error('Invalid JSON response');
      const payload = (await res.clone().json()) as SubjectQuestionBankPayload;
      if ('caches' in window) {
        void caches.open('nsta-mcq-bank-v1').then((c) => c.put(jsonPath, res.clone())).catch(() => {});
      }
      applyPayload(payload);
    };

    void loadSubject()
      .catch(() => {
        if (!active) return;
        setBankError('Selected subject load nahi ho paya — internet slow/off hai ya cache nahi hua.');
        setBankItems([]);
      })
      .finally(() => {
        window.clearTimeout(timer);
        if (active) setBankLoading(false);
      });

    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [mainTab, sourceFilter, bankSubjectFile]);

  const activePool = sourceFilter === 'DEFAULT_BANK' ? bankItems : savedItems;

  const availableSubjects = useMemo(() => {
    const s = new Set<string>();
    activePool.forEach((x) => {
      if (sourceFilter !== 'ALL' && sourceFilter !== 'BOOKMARKED' && sourceFilter !== 'DEFAULT_BANK' && x.source !== sourceFilter) return;
      if (x.subject) s.add(x.subject);
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [activePool, sourceFilter]);

  const availableChapters = useMemo(() => {
    const s = new Set<string>();
    activePool.forEach((x) => {
      if (sourceFilter !== 'ALL' && sourceFilter !== 'BOOKMARKED' && sourceFilter !== 'DEFAULT_BANK' && x.source !== sourceFilter) return;
      if (subjectFilter !== 'ALL' && x.subject !== subjectFilter) return;
      if (x.chapter) s.add(x.chapter);
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [activePool, sourceFilter, subjectFilter]);

  const filteredItems = useMemo(() => {
    const bmSetLocal = new Set(bookmarks);
    const q = search.trim().toLowerCase();
    return activePool.filter((x) => {
      if (sourceFilter === 'BOOKMARKED' && !bmSetLocal.has(x.id)) return false;
      if (sourceFilter !== 'ALL' && sourceFilter !== 'BOOKMARKED' && sourceFilter !== 'DEFAULT_BANK' && x.source !== sourceFilter) return false;
      if (subjectFilter !== 'ALL' && x.subject !== subjectFilter) return false;
      if (chapterFilter !== 'ALL' && x.chapter !== chapterFilter) return false;
      if (onlyWithExplanation && !x.explanation) return false;
      if (!q) return true;
      return `${x.question} ${x.options.join(' ')} ${x.explanation} ${x.subject} ${x.chapter} ${x.topic || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [activePool, bookmarks, sourceFilter, subjectFilter, chapterFilter, onlyWithExplanation, search]);

  const counts = useMemo(() => {
    const map = { ALL: savedItems.length, SELF_STUDY: 0, QUESTION_PAPER: 0, MISTAKE: 0, HISTORY: 0, BOOKMARKED: bookmarks.length };
    savedItems.forEach((x) => {
      if (x.source === 'SELF_STUDY') map.SELF_STUDY += 1;
      else if (x.source === 'QUESTION_PAPER') map.QUESTION_PAPER += 1;
      else if (x.source === 'MISTAKE') map.MISTAKE += 1;
      else if (x.source === 'HISTORY') map.HISTORY += 1;
    });
    return map;
  }, [savedItems, bookmarks.length]);

  const toggleBookmark = (id: string) => {
    setBookmarks((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleCopyItem = async (item: ExplanationItem) => {
    const ansLetter = String.fromCharCode(65 + item.correctIndex);
    const ansText = item.options[item.correctIndex] || '';
    const text = [
      `Q: ${stripHtmlTags(item.question)}`,
      ...item.options.map((o, i) => `${String.fromCharCode(65 + i)}) ${stripHtmlTags(o)}`),
      `Answer: (${ansLetter}) ${stripHtmlTags(ansText)}`,
      item.explanation ? `Explanation: ${stripHtmlTags(item.explanation)}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId((p) => (p === item.id ? null : p)), 1600);
    } catch {}
  };

  const handleSpeakToggle = (item: ExplanationItem) => {
    if (speakingId === item.id) {
      stopAllTts();
      return;
    }
    stopAllTts();
    const speech = buildQuestionSpeechText(item);
    setSpeakingId(item.id);
    try {
      void speakText(speech, null, 1.0, 'hi-IN', undefined, () => setSpeakingId(null));
    } catch {
      setSpeakingId(null);
    }
  };

  const isExpanded = (id: string) => (expandedIds[id] !== undefined ? expandedIds[id] : expandAll);
  const visibleItems = filteredItems.slice(0, visibleCount);
  const bmSet = useMemo(() => new Set(bookmarks), [bookmarks]);

  // PDF Preview meta & items strictly derived from the clicked CARD (attempt or single library card)
  const pdfModalMeta = useMemo(() => {
    if (pdfAttempt) {
      return {
        title: `${pdfAttempt.subject} · ${pdfAttempt.title}`,
        subtitle: `Attempt #${pdfAttempt.attemptNumberForQuiz || 1} · ${formatAttemptDate(pdfAttempt.createdAt)}`,
        summaryLine: `Score: ${pdfAttempt.correct}/${pdfAttempt.total} (${pdfAttempt.accuracy}%) · Banaya: ${pdfAttempt.attempted} · Sahi: ${pdfAttempt.correct} · Galat: ${pdfAttempt.wrong}`,
        appFullForm: 'NATIONAL STUDY & TRACKING APP',
        shortBrand: 'NSTA',
        logoUrl: '/branding/nsta-logo.png',
        showWatermark: true,
        watermarkText: 'NSTA',
      };
    }
    if (pdfLibraryItem) {
      return {
        title: `${pdfLibraryItem.subject} · ${pdfLibraryItem.chapter || 'Explanation'}`,
        subtitle: `Question with Answer & Explanation`,
        appFullForm: 'NATIONAL STUDY & TRACKING APP',
        shortBrand: 'NSTA',
        logoUrl: '/branding/nsta-logo.png',
        showWatermark: true,
        watermarkText: 'NSTA',
      };
    }
    return undefined;
  }, [pdfAttempt, pdfLibraryItem]);

  const pdfModalCards = useMemo<BrandedCardItem[]>(() => {
    if (pdfAttempt) {
      return pdfAttempt.questions.map((q) => ({
        question: q.question,
        options: q.options,
        correctIndex: q.correctIndex,
        chosenIndex: q.chosenIndex,
        explanation: q.explanation,
        subject: pdfAttempt.subject,
        chapter: q.topicTitle || pdfAttempt.title,
      }));
    }
    if (pdfLibraryItem) {
      return [
        {
          question: pdfLibraryItem.question,
          options: pdfLibraryItem.options,
          correctIndex: pdfLibraryItem.correctIndex,
          explanation: pdfLibraryItem.explanation,
          subject: pdfLibraryItem.subject,
          chapter: pdfLibraryItem.chapter,
          source: pdfLibraryItem.source,
        },
      ];
    }
    return [];
  }, [pdfAttempt, pdfLibraryItem]);

  const totalAttemptStats = useMemo(() => {
    const totalAttempts = allAttempts.length;
    const totalQuestions = allAttempts.reduce((acc, a) => acc + a.total, 0);
    const avgScore =
      totalAttempts > 0
        ? Math.round(allAttempts.reduce((acc, a) => acc + a.accuracy, 0) / totalAttempts)
        : 0;
    return { totalAttempts, totalQuestions, avgScore };
  }, [allAttempts]);

  return (
    <div className="animate-in fade-in duration-300 space-y-4">
      {/* Hero Banner — NO top PDF download button (PDF option lives inside each card only) */}
      <div className="rounded-3xl bg-gradient-to-br from-indigo-600 via-blue-600 to-teal-600 p-5 text-white shadow-lg">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur flex items-center justify-center shrink-0">
              <Sparkles size={24} />
            </div>
            <div>
              <h4 className="text-lg font-black leading-tight">Explanation Bank</h4>
              <p className="text-xs text-white/90 mt-0.5">
                Har MCQ attempt ka alag card — score, sahi/galat, full explanation, TTS audio aur PDF har card ke andar.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 mt-4">
          <div className="bg-white/15 backdrop-blur rounded-2xl p-2.5 text-center">
            <div className="text-lg font-black tabular-nums">{totalAttemptStats.totalAttempts}</div>
            <div className="text-[10px] font-bold text-white/85">Total Attempts</div>
          </div>
          <div className="bg-white/15 backdrop-blur rounded-2xl p-2.5 text-center">
            <div className="text-lg font-black tabular-nums">{totalAttemptStats.avgScore}%</div>
            <div className="text-[10px] font-bold text-white/85">Avg Score</div>
          </div>
          <div className="bg-white/15 backdrop-blur rounded-2xl p-2.5 text-center">
            <div className="text-lg font-black tabular-nums">{totalAttemptStats.totalQuestions}</div>
            <div className="text-[10px] font-bold text-white/85">MCQs Solved</div>
          </div>
        </div>
      </div>

      {/* Main View Switcher */}
      <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1 rounded-2xl">
        <button
          type="button"
          onClick={() => {
            stopAllTts();
            setMainTab('ATTEMPTS');
          }}
          className={`py-2 rounded-xl text-xs font-black transition cursor-pointer ${
            mainTab === 'ATTEMPTS'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          My Attempts ({allAttempts.length})
        </button>
        <button
          type="button"
          onClick={() => {
            stopAllTts();
            setSelectedAttemptId(null);
            setMainTab('LIBRARY');
          }}
          className={`py-2 rounded-xl text-xs font-black transition cursor-pointer ${
            mainTab === 'LIBRARY'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Question Bank / Saved
        </button>
      </div>

      {/* ═══════════════════ ATTEMPTS VIEW (DEFAULT) ═══════════════════ */}
      {mainTab === 'ATTEMPTS' && !selectedAttempt && (
        <div className="space-y-3">
          {/* Subject Filter & Search */}
          <div className="bg-white border border-slate-200 rounded-2xl p-3 space-y-2.5 shadow-sm">
            <div className="relative">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={attemptSearch}
                onChange={(e) => setAttemptSearch(e.target.value)}
                placeholder="Subject, lesson ya topic search karein..."
                className="w-full pl-9 pr-8 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:bg-white"
              />
              {attemptSearch && (
                <button
                  type="button"
                  onClick={() => setAttemptSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X size={15} />
                </button>
              )}
            </div>

            {attemptSubjects.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                <button
                  type="button"
                  onClick={() => setAttemptSubjectFilter('ALL')}
                  className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-black border cursor-pointer transition ${
                    attemptSubjectFilter === 'ALL'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  All Subjects ({allAttempts.length})
                </button>
                {attemptSubjects.map((subj) => {
                  const cnt = allAttempts.filter((a) => a.subject === subj).length;
                  const active = attemptSubjectFilter === subj;
                  return (
                    <button
                      key={subj}
                      type="button"
                      onClick={() => setAttemptSubjectFilter(subj)}
                      className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-black border cursor-pointer transition ${
                        active
                          ? 'bg-teal-600 text-white border-teal-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {subj} ({cnt})
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Attempt Cards List */}
          {filteredAttempts.length === 0 ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-8 text-center">
              <BookOpen size={30} className="mx-auto text-slate-300 mb-2" />
              <p className="text-sm font-black text-slate-700">Abhi koi MCQ attempt record nahi hai</p>
              <p className="text-xs text-slate-500 mt-1">
                {allAttempts.length === 0
                  ? 'Self Study ya MCQ Test submit karein — jitni baar banayenge utne alag score & explanation cards yahan dikhenge.'
                  : 'Filter ya search badal kar dekhein.'}
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="text-[11px] font-bold text-slate-500 px-1">
                {filteredAttempts.length} attempt card{filteredAttempts.length === 1 ? '' : 's'} (latest pehle)
              </div>
              {filteredAttempts.map((attempt) => {
                const scoreColor =
                  attempt.accuracy >= 80
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : attempt.accuracy >= 50
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200';

                return (
                  <div
                    key={attempt.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      stopAllTts();
                      setSelectedAttemptId(attempt.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        stopAllTts();
                        setSelectedAttemptId(attempt.id);
                      }
                    }}
                    className="bg-white border border-slate-200 hover:border-teal-400 rounded-2xl p-3.5 shadow-sm transition cursor-pointer active:scale-[0.99]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                              attempt.origin === 'SELF_STUDY'
                                ? 'bg-teal-50 text-teal-800 border-teal-200'
                                : 'bg-indigo-50 text-indigo-800 border-indigo-200'
                            }`}
                          >
                            {attempt.subject}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">
                            Attempt #{attempt.attemptNumberForQuiz || 1}
                          </span>
                        </div>
                        <h5 className="text-sm font-black text-slate-900 mt-1.5 leading-snug">
                          {attempt.title}
                        </h5>
                        <p className="text-[11px] font-medium text-slate-500 flex items-center gap-1 mt-0.5">
                          <Clock size={11} />
                          <span>{formatAttemptDate(attempt.createdAt)}</span>
                        </p>
                      </div>

                      <div className={`shrink-0 px-2.5 py-1.5 rounded-xl border text-center min-w-[66px] ${scoreColor}`}>
                        <div className="text-sm font-black tabular-nums leading-none">
                          {attempt.accuracy}%
                        </div>
                        <div className="text-[10px] font-bold mt-0.5 tabular-nums">
                          {attempt.correct}/{attempt.total}
                        </div>
                      </div>
                    </div>

                    {/* Attempt stats strip */}
                    <div className="grid grid-cols-3 gap-2 mt-3">
                      <div className="rounded-xl bg-slate-50 border border-slate-100 px-2 py-1.5 text-center">
                        <div className="text-xs font-black text-slate-900 tabular-nums">{attempt.attempted}/{attempt.total}</div>
                        <div className="text-[10px] font-bold text-slate-500">Banaya</div>
                      </div>
                      <div className="rounded-xl bg-emerald-50 border border-emerald-100 px-2 py-1.5 text-center">
                        <div className="text-xs font-black text-emerald-700 tabular-nums">{attempt.correct}</div>
                        <div className="text-[10px] font-bold text-emerald-600">Sahi</div>
                      </div>
                      <div className="rounded-xl bg-rose-50 border border-rose-100 px-2 py-1.5 text-center">
                        <div className="text-xs font-black text-rose-700 tabular-nums">{attempt.wrong}</div>
                        <div className="text-[10px] font-bold text-rose-600">Galat</div>
                      </div>
                    </div>

                    {/* Per-card Actions: Open Explanation + PDF Download (inside card only!) */}
                    <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-[11px] font-black text-teal-700">
                        <span>Explanation Dekhein</span>
                        <ChevronRight size={14} />
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={attempt.questions.length === 0}
                          onClick={(e) => {
                            e.stopPropagation();
                            setPdfLibraryItem(null);
                            setPdfAttempt(attempt);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-black cursor-pointer disabled:opacity-40"
                        >
                          <Download size={12} />
                          <span>PDF</span>
                        </button>
                        {attempt.origin === 'SELF_STUDY' && (
                          <button
                            type="button"
                            onClick={(e) => handleDeleteAttempt(e, attempt)}
                            title="Delete attempt card"
                            className="p-1.5 rounded-xl border border-slate-200 bg-white text-slate-400 hover:text-rose-600 hover:border-rose-200 cursor-pointer"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ═══════════════════ SELECTED ATTEMPT DETAIL VIEW ═══════════════════ */}
      {mainTab === 'ATTEMPTS' && selectedAttempt && (
        <div className="space-y-3">
          {/* Top Bar */}
          <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-sm space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    stopAllTts();
                    setSelectedAttemptId(null);
                  }}
                  className="h-9 w-9 shrink-0 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer"
                >
                  <ArrowLeft size={17} />
                </button>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                      {selectedAttempt.subject}
                    </span>
                    <span className="text-[10px] font-bold text-slate-500">
                      Attempt #{selectedAttempt.attemptNumberForQuiz || 1}
                    </span>
                  </div>
                  <h4 className="text-sm font-black text-slate-900 mt-1 leading-snug">
                    {selectedAttempt.title}
                  </h4>
                  <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                    {formatAttemptDate(selectedAttempt.createdAt)}
                  </p>
                </div>
              </div>
            </div>

            {/* Attempt Summary Stats */}
            <div className="grid grid-cols-4 gap-2">
              <div className="rounded-xl bg-blue-50 border border-blue-100 p-2 text-center">
                <div className="text-sm font-black text-blue-800 tabular-nums">{selectedAttempt.accuracy}%</div>
                <div className="text-[10px] font-bold text-blue-600">Score</div>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-2 text-center">
                <div className="text-sm font-black text-slate-900 tabular-nums">{selectedAttempt.attempted}/{selectedAttempt.total}</div>
                <div className="text-[10px] font-bold text-slate-500">Banaya</div>
              </div>
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2 text-center">
                <div className="text-sm font-black text-emerald-700 tabular-nums">{selectedAttempt.correct}</div>
                <div className="text-[10px] font-bold text-emerald-600">Sahi</div>
              </div>
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-2 text-center">
                <div className="text-sm font-black text-rose-700 tabular-nums">{selectedAttempt.wrong}</div>
                <div className="text-[10px] font-bold text-rose-600">Galat</div>
              </div>
            </div>

            {/* Action Buttons: Read All TTS + Download PDF for this card */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={selectedAttempt.questions.length === 0}
                onClick={() => handleToggleReadAllAttempt(selectedAttempt)}
                className={`flex-1 min-w-[160px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-black transition cursor-pointer disabled:opacity-40 ${
                  isReadingAll
                    ? 'bg-rose-600 hover:bg-rose-700 text-white'
                    : 'bg-teal-600 hover:bg-teal-700 text-white'
                }`}
              >
                {isReadingAll ? (
                  <>
                    <Square size={14} fill="currentColor" />
                    <span>
                      Stop ({(readingAllIndex ?? 0) + 1}/{selectedAttempt.questions.length})
                    </span>
                  </>
                ) : (
                  <>
                    <Volume2 size={15} />
                    <span>Sab Padho (Q + Ans + Exp)</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={selectedAttempt.questions.length === 0}
                onClick={() => {
                  setPdfLibraryItem(null);
                  setPdfAttempt(selectedAttempt);
                }}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black cursor-pointer disabled:opacity-40"
              >
                <Download size={14} />
                <span>Download PDF</span>
              </button>
            </div>
          </div>

          {/* Questions List with Per-Question TTS & Formatted Explanations */}
          {selectedAttempt.questions.length === 0 ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-6 text-center text-xs font-semibold text-slate-500">
              Is purane attempt ke individual questions save nahi hue hain.
            </div>
          ) : (
            <div className="space-y-3">
              {selectedAttempt.questions.map((q, idx) => {
                const key = `${selectedAttempt.id}_q_${idx}`;
                const isSpeaking = speakingId === key;
                const isSkipped = q.chosenIndex < 0;
                const isRight = q.chosenIndex === q.correctIndex;
                const ansLetter = String.fromCharCode(65 + q.correctIndex);

                return (
                  <div
                    id={`eb-att-q-${idx}`}
                    key={key}
                    className={`bg-white border rounded-2xl overflow-hidden shadow-sm transition ${
                      isSpeaking ? 'border-teal-500 ring-2 ring-teal-500/20' : 'border-slate-200'
                    }`}
                  >
                    <div className="px-3.5 py-2 bg-slate-50/90 border-b border-slate-100 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] font-black text-slate-600 tabular-nums">
                          Q{idx + 1}
                        </span>
                        {isSkipped ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-200">
                            Skipped
                          </span>
                        ) : isRight ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200">
                            <CheckCircle2 size={10} /> Sahi
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800 border border-rose-200">
                            <XCircle size={10} /> Galat
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleToggleAttemptQuestionTts(q, key)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-black cursor-pointer transition ${
                          isSpeaking
                            ? 'bg-teal-600 text-white border-teal-600'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                        title="Read Question, Answer & Explanation"
                      >
                        {isSpeaking ? <Square size={11} fill="currentColor" /> : <Volume2 size={12} />}
                        <span>{isSpeaking ? 'Stop' : 'Listen'}</span>
                      </button>
                    </div>

                    <div className="p-3.5 space-y-3">
                      <div
                        className="text-xs sm:text-sm font-bold text-slate-900 leading-relaxed"
                        dangerouslySetInnerHTML={{
                          __html: formatSelfStudyQuestionHtml(q.question),
                        }}
                      />

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {q.options.map((opt, optIdx) => {
                          const isCorrect = optIdx === q.correctIndex;
                          const isWrongChosen = !isSkipped && q.chosenIndex === optIdx && !isCorrect;
                          return (
                            <div
                              key={optIdx}
                              className={`px-2.5 py-2 rounded-xl border text-xs flex items-start gap-2 ${
                                isCorrect
                                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-bold'
                                  : isWrongChosen
                                    ? 'bg-rose-50 border-rose-300 text-rose-900 font-bold'
                                    : 'bg-slate-50 border-slate-200 text-slate-700'
                              }`}
                            >
                              <span
                                className={`shrink-0 w-5 h-5 rounded-md text-[10px] font-black flex items-center justify-center ${
                                  isCorrect
                                    ? 'bg-emerald-600 text-white'
                                    : isWrongChosen
                                      ? 'bg-rose-600 text-white'
                                      : 'bg-slate-200 text-slate-600'
                                }`}
                              >
                                {String.fromCharCode(65 + optIdx)}
                              </span>
                              <span
                                className="flex-1 min-w-0 leading-snug"
                                dangerouslySetInnerHTML={{ __html: renderMathInText(opt) }}
                              />
                              {isCorrect && <CheckCircle2 size={14} className="text-emerald-600 shrink-0 mt-0.5" />}
                              {isWrongChosen && <XCircle size={14} className="text-rose-600 shrink-0 mt-0.5" />}
                            </div>
                          );
                        })}
                      </div>

                      <div className="rounded-xl bg-amber-50/80 border border-amber-200 p-3">
                        <div className="text-[10px] font-black uppercase tracking-wider text-amber-800 mb-1 flex items-center gap-1">
                          <Sparkles size={11} /> Explanation · Correct Answer ({ansLetter})
                        </div>
                        {q.explanation ? (
                          <div
                            className="text-xs text-slate-800 leading-relaxed space-y-0.5"
                            dangerouslySetInnerHTML={{
                              __html: formatSelfStudyExplanationHtml(q.explanation),
                            }}
                          />
                        ) : (
                          <p className="text-xs text-slate-500 italic">
                            Is question ke liye alag explanation save nahi hai.
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ═══════════════════ SECONDARY TAB: SAVED QUESTION LIBRARY ═══════════════════ */}
      {mainTab === 'LIBRARY' && (
        <div className="space-y-3">
          {/* Source Filter Chips */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {([
              { id: 'ALL', label: `All Saved (${counts.ALL})`, icon: <Layers size={12} /> },
              { id: 'SELF_STUDY', label: `Self Study (${counts.SELF_STUDY})`, icon: <BookOpen size={12} /> },
              { id: 'QUESTION_PAPER', label: `Question Papers (${counts.QUESTION_PAPER})`, icon: <FileJson size={12} /> },
              { id: 'MISTAKE', label: `Mistakes (${counts.MISTAKE})`, icon: <Target size={12} /> },
              { id: 'HISTORY', label: `Test History (${counts.HISTORY})`, icon: <FileText size={12} /> },
              { id: 'DEFAULT_BANK', label: 'Default Bank (CBSE/BSEB)', icon: <Sparkles size={12} /> },
              { id: 'BOOKMARKED', label: `Saved (${counts.BOOKMARKED})`, icon: <Star size={12} /> },
            ] as Array<{ id: ExplanationSource; label: string; icon: React.ReactNode }>).map((chip) => {
              const active = sourceFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => {
                    setSourceFilter(chip.id);
                    setSubjectFilter('ALL');
                    setChapterFilter('ALL');
                    setVisibleCount(PAGE_SIZE);
                  }}
                  className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-black border flex items-center gap-1.5 cursor-pointer transition ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {chip.icon}
                  <span>{chip.label}</span>
                </button>
              );
            })}
          </div>

          {sourceFilter === 'DEFAULT_BANK' && (
            <div className="bg-blue-50/70 border border-blue-200 rounded-2xl p-3 space-y-2.5 text-xs">
              <div className="grid grid-cols-3 gap-1.5">
                {([
                  ['bseb', 'BSEB (Bihar)'],
                  ['cbse', 'CBSE (NCERT)'],
                  ['competition', 'Competition'],
                ] as const).map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      setBankBoard(val);
                      setBankSubjectFile('');
                    }}
                    className={`py-1.5 rounded-xl font-black text-[11px] border cursor-pointer ${
                      bankBoard === val
                        ? 'bg-slate-900 text-amber-300 border-slate-900'
                        : 'bg-white text-slate-700 border-blue-200'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <div className={`grid gap-2 ${bankBoard === 'competition' ? 'grid-cols-1' : 'grid-cols-2'}`}>
                {bankBoard !== 'competition' && (
                  <select
                    value={bankClass}
                    onChange={(e) => {
                      setBankClass(e.target.value);
                      setBankSubjectFile('');
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-blue-200 bg-white font-bold text-xs"
                  >
                    {bankAvailableClasses.map((cls) => (
                      <option key={cls} value={cls}>
                        Class {cls}
                      </option>
                    ))}
                  </select>
                )}
                <select
                  value={bankSubjectFile}
                  onChange={(e) => setBankSubjectFile(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-blue-200 bg-white font-bold text-xs"
                >
                  {bankAvailableSubjects.map((s) => (
                    <option key={s.file} value={s.file}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
              {bankError && <p className="text-rose-700 font-bold">{bankError}</p>}

              {/* Compact 1-tap Offline MCQ Bank Sync (~8 MB compressed, zero APK rebuild needed) */}
              <div className="pt-2 border-t border-blue-200/80 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
                  {offlineBankStatus.isComplete ? (
                    <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                  ) : (
                    <WifiOff size={14} className="text-blue-600 shrink-0" />
                  )}
                  <span className="truncate">
                    {offlineSyncing
                      ? `Saving ${offlineSyncProgress.done}/${offlineSyncProgress.total || 192}...`
                      : offlineBankStatus.isComplete
                        ? `Offline Ready (${offlineBankStatus.cachedCount}/${offlineBankStatus.totalCount})`
                        : offlineBankStatus.totalCount > 0
                          ? `Offline: ${offlineBankStatus.cachedCount}/${offlineBankStatus.totalCount} (~8 MB)`
                          : 'Save all MCQs offline (~8 MB)'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleSaveOfflineBank()}
                    className={`px-2.5 py-1 rounded-lg font-black text-[11px] flex items-center gap-1 border cursor-pointer ${
                      offlineSyncing
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : offlineBankStatus.isComplete
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-blue-600 text-white border-blue-700'
                    }`}
                  >
                    {offlineSyncing ? (
                      <>
                        <Square size={10} />
                        <span>Stop</span>
                      </>
                    ) : (
                      <>
                        <Download size={12} />
                        <span>{offlineBankStatus.isComplete ? 'Update Bank' : 'Save Offline'}</span>
                      </>
                    )}
                  </button>
                  {offlineBankStatus.cachedCount > 0 && !offlineSyncing && (
                    <button
                      type="button"
                      onClick={() => void handleClearOfflineBank()}
                      title="Clear offline MCQ cache"
                      className="p-1.5 rounded-lg bg-white text-slate-500 border border-slate-200 hover:text-rose-600 hover:border-rose-200 cursor-pointer"
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
                {offlineSyncing && offlineSyncProgress.total > 0 && (
                  <div className="w-full h-1.5 bg-blue-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-600 transition-all duration-150"
                      style={{
                        width: `${Math.min(100, Math.round((offlineSyncProgress.done / offlineSyncProgress.total) * 100))}%`,
                      }}
                    />
                  </div>
                )}
                {offlineSyncMessage && (
                  <p className="w-full text-[10px] font-bold text-slate-600">{offlineSyncMessage}</p>
                )}
              </div>
            </div>
          )}

          {/* Search & Subject / Chapter Filters */}
          <div className="bg-white border border-slate-200 rounded-2xl p-3 space-y-2.5 shadow-sm">
            <div className="relative">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setVisibleCount(PAGE_SIZE);
                }}
                placeholder="Question, answer, explanation, chapter search karein..."
                className="w-full pl-9 pr-8 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:bg-white"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X size={15} />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {sourceFilter !== 'DEFAULT_BANK' && availableSubjects.length > 0 && (
                <select
                  value={subjectFilter}
                  onChange={(e) => {
                    setSubjectFilter(e.target.value);
                    setChapterFilter('ALL');
                    setVisibleCount(PAGE_SIZE);
                  }}
                  className="flex-1 min-w-[130px] px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-700"
                >
                  <option value="ALL">All Subjects</option>
                  {availableSubjects.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              )}

              {availableChapters.length > 0 && (
                <select
                  value={chapterFilter}
                  onChange={(e) => {
                    setChapterFilter(e.target.value);
                    setVisibleCount(PAGE_SIZE);
                  }}
                  className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-700"
                >
                  <option value="ALL">All Chapters ({availableChapters.length})</option>
                  {availableChapters.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              )}

              <label className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-bold text-slate-700 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={onlyWithExplanation}
                  onChange={(e) => setOnlyWithExplanation(e.target.checked)}
                  className="accent-blue-600"
                />
                <span>Sirf Explanation wale</span>
              </label>

              <button
                type="button"
                onClick={() => {
                  setExpandedIds({});
                  setExpandAll((v) => !v);
                }}
                className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700 cursor-pointer shrink-0"
              >
                {expandAll ? 'Collapse All' : 'Expand All'}
              </button>
            </div>
          </div>

          {(loading && sourceFilter !== 'DEFAULT_BANK') || (bankLoading && sourceFilter === 'DEFAULT_BANK') ? (
            <div className="py-12 text-center text-slate-500 flex flex-col items-center gap-2">
              <Loader2 size={24} className="animate-spin text-blue-600" />
              <span className="text-xs font-bold">Explanations load ho rahe hain...</span>
            </div>
          ) : visibleItems.length === 0 ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-8 text-center">
              <BookOpen size={30} className="mx-auto text-slate-300 mb-2" />
              <p className="text-sm font-black text-slate-700">Koi matching question nahi mila</p>
              <p className="text-xs text-slate-500 mt-1">
                Search ya filters badal kar dekhein.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="text-[11px] font-bold text-slate-500 px-1">
                Showing {visibleItems.length} of {filteredItems.length} questions
              </div>

              {visibleItems.map((item, idx) => {
                const open = isExpanded(item.id);
                const badge = SOURCE_BADGE[item.source];
                const bookmarked = bmSet.has(item.id);
                const ansLetter = String.fromCharCode(65 + item.correctIndex);

                return (
                  <div
                    key={item.id}
                    className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm"
                  >
                    <div className="px-3.5 py-2 bg-slate-50/90 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                        <span className="text-[10px] font-black text-slate-500 tabular-nums">
                          #{idx + 1}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${badge.cls}`}>
                          {item.sourceLabel}
                        </span>
                        <span className="text-[10px] font-bold text-slate-600 truncate max-w-[180px]">
                          {item.subject}
                          {item.chapter ? ` · ${item.chapter}` : ''}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleSpeakToggle(item)}
                          className={`p-1.5 rounded-lg border cursor-pointer transition ${
                            speakingId === item.id
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                          title="Listen (Q + Answer + Explanation)"
                        >
                          {speakingId === item.id ? <Square size={12} /> : <Volume2 size={12} />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPdfAttempt(null);
                            setPdfLibraryItem(item);
                          }}
                          className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                          title="Download PDF"
                        >
                          <Download size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleCopyItem(item)}
                          className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                          title="Copy question & explanation"
                        >
                          {copiedId === item.id ? (
                            <Check size={12} className="text-emerald-600" />
                          ) : (
                            <Copy size={12} />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleBookmark(item.id)}
                          className={`p-1.5 rounded-lg border cursor-pointer transition ${
                            bookmarked
                              ? 'bg-amber-50 text-amber-500 border-amber-200'
                              : 'bg-white text-slate-400 border-slate-200 hover:text-amber-500'
                          }`}
                          title="Bookmark"
                        >
                          <Star size={12} fill={bookmarked ? 'currentColor' : 'none'} />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedIds((prev) => ({
                              ...prev,
                              [item.id]: !open,
                            }))
                          }
                          className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                          title={open ? 'Hide details' : 'Show details'}
                        >
                          {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        </button>
                      </div>
                    </div>

                    <div className="px-3.5 py-3">
                      <div
                        className="text-xs sm:text-sm font-bold text-slate-900 leading-relaxed"
                        dangerouslySetInnerHTML={{
                          __html: formatSelfStudyQuestionHtml(item.question),
                        }}
                      />

                      {open && (
                        <>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 mt-3">
                            {item.options.map((opt, optIdx) => {
                              const isCorrect = optIdx === item.correctIndex;
                              return (
                                <div
                                  key={optIdx}
                                  className={`px-2.5 py-2 rounded-xl border text-xs flex items-start gap-2 ${
                                    isCorrect
                                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-bold'
                                      : 'bg-slate-50 border-slate-200 text-slate-700'
                                  }`}
                                >
                                  <span
                                    className={`shrink-0 w-5 h-5 rounded-md text-[10px] font-black flex items-center justify-center ${
                                      isCorrect
                                        ? 'bg-emerald-600 text-white'
                                        : 'bg-slate-200 text-slate-600'
                                    }`}
                                  >
                                    {String.fromCharCode(65 + optIdx)}
                                  </span>
                                  <span
                                    className="flex-1 min-w-0 leading-snug"
                                    dangerouslySetInnerHTML={{
                                      __html: renderMathInText(opt),
                                    }}
                                  />
                                  {isCorrect && (
                                    <CheckCircle2 size={14} className="text-emerald-600 shrink-0 mt-0.5" />
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          <div className="mt-3 rounded-xl bg-amber-50/80 border border-amber-200 p-3">
                            <div className="text-[10px] font-black uppercase tracking-wider text-amber-800 mb-1 flex items-center gap-1">
                              <Sparkles size={11} /> Explanation · Correct Answer ({ansLetter})
                            </div>
                            {item.explanation ? (
                              <div
                                className="text-xs text-slate-800 leading-relaxed space-y-0.5"
                                dangerouslySetInnerHTML={{
                                  __html: formatSelfStudyExplanationHtml(item.explanation),
                                }}
                              />
                            ) : (
                              <p className="text-xs text-slate-500 italic">
                                Is question ke liye abhi alag explanation save nahi hai.
                              </p>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}

              {visibleCount < filteredItems.length && (
                <button
                  type="button"
                  onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                  className="w-full py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black cursor-pointer"
                >
                  Load More ({filteredItems.length - visibleCount} remaining)
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <A4DocumentPreviewModal
        isOpen={Boolean(pdfAttempt || pdfLibraryItem)}
        onClose={() => {
          setPdfAttempt(null);
          setPdfLibraryItem(null);
        }}
        title={pdfModalMeta?.title || 'EXPLANATION BANK'}
        items={pdfModalCards}
        meta={pdfModalMeta}
        initialFontSizePx={9.0}
        initialDensity="compact"
        initialTwoColumn={false}
      />
    </div>
  );
};

export default ExplanationBankView;
