import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FileJson,
  FileText,
  Printer,
  Layers,
  Loader2,
  Search,
  Sparkles,
  Square,
  Star,
  Target,
  Volume2,
  X,
} from 'lucide-react';
import type { MCQResult, User } from '../types';
import { getMistakeBank, type MistakeEntry } from '../utils/mistakeBank';
import {
  loadSelfStudyIndex,
  loadSelfStudyLesson,
} from '../utils/selfStudyStore';
import {
  loadQuestionPaper,
  loadQuestionPaperIndex,
} from '../utils/questionPaperStore';
import {
  formatSelfStudyQuestionHtml,
  repairLegacySelfStudyMcq,
} from '../utils/selfStudyParser';
import { renderMathInText } from '../utils/mathUtils';
import type { BrandedCardItem } from '../utils/brandedPdfGenerator';
import { A4DocumentPreviewModal } from './A4DocumentPreviewModal';
import { speakText, stopSpeech } from '../utils/textToSpeech';
import {
  deriveCleanLessonTitle,
  type CompactQuestionTuple,
  type QuestionBankBoard,
  type SubjectQuestionBankPayload,
} from '../services/defaultQuestionBank';

export type ExplanationSource =
  | 'ALL'
  | 'SELF_STUDY'
  | 'QUESTION_PAPER'
  | 'MISTAKE'
  | 'HISTORY'
  | 'DEFAULT_BANK'
  | 'BOOKMARKED';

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

const BOOKMARK_KEY_PREFIX = 'nsta_explanation_bookmarks_v1_';
const PAGE_SIZE = 25;

export const ExplanationBankView: React.FC<ExplanationBankViewProps> = ({
  user,
  mcqHistory,
  mistakes: initialMistakes,
}) => {
  const isAdmin = user?.role === 'ADMIN' || user?.role === 'SUB_ADMIN';
  const bookmarkKey = `${BOOKMARK_KEY_PREFIX}${user?.id || 'guest'}`;

  const [sourceFilter, setSourceFilter] = useState<ExplanationSource>('ALL');
  const [search, setSearch] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('ALL');
  const [chapterFilter, setChapterFilter] = useState('ALL');
  const [onlyWithExplanation, setOnlyWithExplanation] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [expandAll, setExpandAll] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);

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
        // Keep the richer explanation if existing one was empty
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

    // 1. Self Study lessons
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

    // 2. Saved Question Papers
    try {
      const qpIndex = await loadQuestionPaperIndex();
      if (qpIndex && Array.isArray(qpIndex.papers)) {
        const papers = await Promise.all(
          qpIndex.papers.slice(0, 40).map((meta) => loadQuestionPaper(meta.id).catch(() => null)),
        );
        papers.forEach((paper) => {
          if (!paper || !Array.isArray(paper.questions)) return;
          paper.questions.forEach((q, idx) => {
            const opts = Array.isArray(q.options) ? q.options.map((o) => String(o ?? '').trim()) : [];
            if (!q.question || opts.length < 2) return;
            pushUnique({
              id: `qp_${paper.id}_${q.id || idx}`,
              source: 'QUESTION_PAPER',
              sourceLabel: 'Question Paper',
              subject: q.subject || paper.subjectLabel || 'Question Paper',
              chapter: paper.paperTitle || paper.classLabel || 'Paper',
              topic: paper.classLabel || '',
              question: String(q.question).trim(),
              options: opts,
              correctIndex: Math.max(0, Math.min(opts.length - 1, Number(q.correctIndex) || 0)),
              explanation: String(q.explanation || q.modelAnswer || '').trim(),
            });
          });
        });
      }
    } catch {}

    // 3. Mistake Bank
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

    // 4. Attempted MCQ / Test History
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
    void loadAllSavedSources();
  }, [loadAllSavedSources]);

  useEffect(() => {
    return () => {
      try { stopSpeech(); } catch {}
    };
  }, []);

  // Load Default Bank manifest when user selects DEFAULT_BANK tab
  useEffect(() => {
    if (sourceFilter !== 'DEFAULT_BANK' || bankFiles.length > 0) return;
    setBankLoading(true);
    setBankError(null);
    fetch('/data/mcq-bank/manifest.json')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data: { files?: string[] }) => {
        setBankFiles(Array.isArray(data?.files) ? data.files : []);
      })
      .catch(() => {
        setBankError('Default question bank load nahi ho paya.');
      })
      .finally(() => setBankLoading(false));
  }, [sourceFilter, bankFiles.length]);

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
    if (sourceFilter !== 'DEFAULT_BANK' || bankFiles.length === 0) return;
    if (bankBoard !== 'competition' && bankAvailableClasses.length > 0 && !bankAvailableClasses.includes(bankClass)) {
      setBankClass(bankAvailableClasses.includes('10') ? '10' : bankAvailableClasses[0]);
      return;
    }
    if (!bankAvailableSubjects.some((s) => s.file === bankSubjectFile)) {
      setBankSubjectFile(bankAvailableSubjects[0]?.file || '');
    }
  }, [sourceFilter, bankFiles, bankBoard, bankClass, bankAvailableClasses, bankAvailableSubjects, bankSubjectFile]);

  useEffect(() => {
    if (sourceFilter !== 'DEFAULT_BANK' || !bankSubjectFile) return;
    setBankLoading(true);
    setBankError(null);
    fetch(`/data/mcq-bank/${encodeURIComponent(bankSubjectFile)}.json`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((payload: SubjectQuestionBankPayload) => {
        const meta = parseBankFileMeta(bankSubjectFile);
        const effBoard: QuestionBankBoard = payload.board || meta?.board || bankBoard;
        const effClass = String(payload.classLevel || meta?.classLevel || bankClass);
        const effSubject = payload.subjectId || meta?.subject || 'general';
        const subjLabel = formatBankSubject(effSubject);
        const items: ExplanationItem[] = [];
        Object.entries(payload.lessons || {}).forEach(([lessonKey, tuples]) => {
          const validTuples = Array.isArray(tuples) ? (tuples as CompactQuestionTuple[]) : [];
          let chapterTitle = lessonKey;
          try {
            chapterTitle = deriveCleanLessonTitle(lessonKey, effBoard, effClass, effSubject, validTuples) || lessonKey;
          } catch {
            chapterTitle = lessonKey.replace(/_/g, ' ');
          }
          validTuples.forEach((t, idx) => {
            if (!Array.isArray(t) || !t[1] || !Array.isArray(t[2]) || t[2].length < 2) return;
            const opts = t[2].slice(0, 4).map((o) => String(o ?? '').trim());
            const ansIdx = typeof t[3] === 'number' && t[3] >= 0 && t[3] < opts.length ? t[3] : 0;
            items.push({
              id: `db_${bankSubjectFile}_${lessonKey}_${idx}`,
              source: 'DEFAULT_BANK',
              sourceLabel: effBoard === 'competition' ? 'Competition' : `${effBoard.toUpperCase()} C${effClass}`,
              subject: subjLabel,
              chapter: chapterTitle,
              topic: String(t[7] || t[6] || '').trim(),
              question: String(t[1]).trim(),
              options: opts,
              correctIndex: ansIdx,
              explanation: String(t[4] || '').trim(),
            });
          });
        });
        setBankItems(items);
        setChapterFilter('ALL');
        setVisibleCount(PAGE_SIZE);
      })
      .catch(() => {
        setBankError('Is subject ke questions load nahi hue.');
        setBankItems([]);
      })
      .finally(() => setBankLoading(false));
  }, [sourceFilter, bankSubjectFile, bankBoard, bankClass]);

  const activePool = useMemo(() => {
    if (sourceFilter === 'DEFAULT_BANK') return bankItems;
    if (sourceFilter === 'BOOKMARKED') {
      const bmSet = new Set(bookmarks);
      return [...savedItems, ...bankItems].filter((x) => bmSet.has(x.id));
    }
    if (sourceFilter === 'ALL') return savedItems;
    return savedItems.filter((x) => x.source === sourceFilter);
  }, [sourceFilter, savedItems, bankItems, bookmarks]);

  const availableSubjects = useMemo(() => {
    const s = new Set<string>();
    activePool.forEach((x) => {
      if (x.subject) s.add(x.subject);
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [activePool]);

  const availableChapters = useMemo(() => {
    const s = new Set<string>();
    activePool.forEach((x) => {
      if (subjectFilter !== 'ALL' && x.subject !== subjectFilter) return;
      if (x.chapter) s.add(x.chapter);
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [activePool, subjectFilter]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activePool.filter((item) => {
      if (sourceFilter !== 'DEFAULT_BANK' && subjectFilter !== 'ALL' && item.subject !== subjectFilter) return false;
      if (chapterFilter !== 'ALL' && item.chapter !== chapterFilter) return false;
      if (onlyWithExplanation && !item.explanation) return false;
      if (!q) return true;
      return (
        stripHtmlTags(item.question).toLowerCase().includes(q) ||
        stripHtmlTags(item.explanation).toLowerCase().includes(q) ||
        item.options.some((o) => o.toLowerCase().includes(q)) ||
        item.subject.toLowerCase().includes(q) ||
        item.chapter.toLowerCase().includes(q) ||
        (item.topic || '').toLowerCase().includes(q)
      );
    });
  }, [activePool, sourceFilter, subjectFilter, chapterFilter, onlyWithExplanation, search]);

  const counts = useMemo(() => {
    const map = {
      ALL: savedItems.length,
      SELF_STUDY: 0,
      QUESTION_PAPER: 0,
      MISTAKE: 0,
      HISTORY: 0,
      BOOKMARKED: bookmarks.length,
    };
    savedItems.forEach((x) => {
      if (x.source === 'SELF_STUDY') map.SELF_STUDY += 1;
      else if (x.source === 'QUESTION_PAPER') map.QUESTION_PAPER += 1;
      else if (x.source === 'MISTAKE') map.MISTAKE += 1;
      else if (x.source === 'HISTORY') map.HISTORY += 1;
    });
    return map;
  }, [savedItems, bookmarks.length]);

  const withExplanationCount = useMemo(
    () => activePool.filter((x) => Boolean(x.explanation)).length,
    [activePool],
  );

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
      try { stopSpeech(); } catch {}
      setSpeakingId(null);
      return;
    }
    try { stopSpeech(); } catch {}
    const ansLetter = String.fromCharCode(65 + item.correctIndex);
    const text = `${stripHtmlTags(item.question)}. Correct answer is ${ansLetter}, ${stripHtmlTags(item.options[item.correctIndex] || '')}. ${stripHtmlTags(item.explanation)}`;
    setSpeakingId(item.id);
    try {
      void speakText(text, null, 1.0, 'hi-IN', undefined, () => setSpeakingId(null));
    } catch {
      setSpeakingId(null);
    }
  };

  const isExpanded = (id: string) => (expandedIds[id] !== undefined ? expandedIds[id] : expandAll);

  const visibleItems = filteredItems.slice(0, visibleCount);
  const bmSet = useMemo(() => new Set(bookmarks), [bookmarks]);
  const [showA4Preview, setShowA4Preview] = useState(false);

  const exportMeta = useMemo(
    () => ({
      title:
        sourceFilter === 'BOOKMARKED'
          ? 'BOOKMARKED EXPLANATIONS'
          : sourceFilter === 'ALL'
          ? 'EXPLANATION BANK'
          : `${sourceFilter.replace(/_/g, ' ')} EXPLANATIONS`,
      subtitle: `${filteredItems.length} MCQs with Answers & Explanations`,
      appFullForm: 'NATIONAL STUDY & TRACKING APP',
      shortBrand: 'NSTA',
      logoUrl: '/branding/nsta-logo.png',
      showWatermark: true,
      watermarkText: 'NSTA',
    }),
    [sourceFilter, filteredItems.length],
  );

  const previewCards = useMemo<BrandedCardItem[]>(
    () =>
      filteredItems.map((it) => ({
        question: it.question,
        options: it.options,
        correctIndex: it.correctIndex,
        explanation: it.explanation,
        subject: it.subject,
        chapter: it.chapter,
        source: it.source,
      })),
    [filteredItems],
  );

  return (
    <div className="animate-in fade-in duration-300 space-y-4">
      {/* Hero Banner */}
      <div className="rounded-3xl bg-gradient-to-br from-indigo-600 via-blue-600 to-teal-600 p-5 text-white shadow-lg">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur flex items-center justify-center shrink-0">
              <Sparkles size={24} />
            </div>
            <div>
              <h4 className="text-lg font-black leading-tight">Explanation Bank</h4>
              <p className="text-xs text-white/90 mt-0.5">
                Saare banaye gaye MCQs, sahi answer aur full explanation ek hi jagah — subject aur chapter wise.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
            <button
              type="button"
              disabled={filteredItems.length === 0}
              onClick={() => setShowA4Preview(true)}
              className="px-3 py-1.5 rounded-xl bg-white text-slate-900 hover:bg-slate-100 text-[11px] font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-sm"
            >
              <Printer size={13} />
              <span>Make A4 PDF</span>
            </button>
            <button
              type="button"
              onClick={() => void loadAllSavedSources()}
              className="px-2.5 py-1.5 rounded-xl bg-white/20 hover:bg-white/30 text-[11px] font-bold cursor-pointer"
            >
              Refresh
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 mt-4">
          <div className="bg-white/15 backdrop-blur rounded-2xl p-2.5 text-center">
            <div className="text-lg font-black tabular-nums">{activePool.length}</div>
            <div className="text-[10px] font-bold text-white/85">Total MCQs</div>
          </div>
          <div className="bg-white/15 backdrop-blur rounded-2xl p-2.5 text-center">
            <div className="text-lg font-black tabular-nums">{withExplanationCount}</div>
            <div className="text-[10px] font-bold text-white/85">With Explanation</div>
          </div>
          <div className="bg-white/15 backdrop-blur rounded-2xl p-2.5 text-center">
            <div className="text-lg font-black tabular-nums">{bookmarks.length}</div>
            <div className="text-[10px] font-bold text-white/85">Bookmarked</div>
          </div>
        </div>
      </div>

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

      {/* Default Bank Selector (only when DEFAULT_BANK selected) */}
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

      {/* Results List */}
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
            {sourceFilter === 'ALL' && savedItems.length === 0
              ? 'Self Study, Question Paper Maker ya MCQ Test se questions banayein — ya upar "Default Bank (CBSE/BSEB)" chip dabayein.'
              : 'Search ya filters badal kar dekhein.'}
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
                {/* Card Top Meta */}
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
                      title="Listen"
                    >
                      {speakingId === item.id ? <Square size={12} /> : <Volume2 size={12} />}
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

                {/* Question Text */}
                <div className="px-3.5 py-3">
                  <div
                    className="text-xs sm:text-sm font-bold text-slate-900 leading-relaxed"
                    dangerouslySetInnerHTML={{
                      __html: formatSelfStudyQuestionHtml(item.question),
                    }}
                  />

                  {/* Options */}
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

                      {/* Explanation Box */}
                      <div className="mt-3 rounded-xl bg-amber-50/80 border border-amber-200 p-3">
                        <div className="text-[10px] font-black uppercase tracking-wider text-amber-800 mb-1 flex items-center gap-1">
                          <Sparkles size={11} /> Explanation · Correct Answer ({ansLetter})
                        </div>
                        {item.explanation ? (
                          <div
                            className="text-xs text-slate-800 leading-relaxed"
                            dangerouslySetInnerHTML={{
                              __html: renderMathInText(item.explanation),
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

      <A4DocumentPreviewModal
        isOpen={showA4Preview}
        onClose={() => setShowA4Preview(false)}
        title={exportMeta.title}
        items={previewCards}
        meta={exportMeta}
        initialFontSizePx={9.0}
        initialDensity="compact"
        initialTwoColumn={false}
      />
    </div>
  );
};

export default ExplanationBankView;
