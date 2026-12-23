import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  FileText,
  Layers,
  LayoutGrid,
  Loader2,
  Play,
  Printer,
  RotateCw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { A4DocumentPreviewModal } from './A4DocumentPreviewModal';
import type { BrandedCardItem } from '../utils/brandedPdfGenerator';
import { RevisionDonutChart } from './RevisionDonutChart';
import type { RevisionConfig } from '../types';
import {
  formatSelfStudyQuestionHtml,
  repairLegacySelfStudyMcq,
  sanitizeSelfStudyHtml,
  type SelfStudyLesson,
  type SelfStudyMcq,
  type SelfStudyTopic,
} from '../utils/selfStudyParser';
import { renderMathInHtml, renderMathInText } from '../utils/mathUtils';
import {
  classifySelfStudyStatus,
  formatDueLabel,
  getSelfStudyProgressMap,
  loadSelfStudyIndex,
  loadSelfStudyLesson,
  makeSelfStudyTopicKey,
  markSelfStudyNoteRead,
  normalizeSelfStudyConfig,
  recordSelfStudyQuizAttempt,
  recordSelfStudyTopicAttempt,
  syncSelfStudyResetFromCloud,
  type SelfStudyConfig,
  type SelfStudyIndex,
  type SelfStudyLessonMeta,
  type SelfStudyTopicProgress,
  type SelfStudyTopicStatus,
} from '../utils/selfStudyStore';
import { speakText, stopSpeech, stripHtml } from '../utils/textToSpeech';

interface SelfStudyScreenProps {
  userId?: string;
  isAdmin?: boolean;
  revisionConfig?: RevisionConfig;
  onBack: () => void;
}

type HubTab = 'SUBJECTS' | 'TODAY' | 'STATS';
type AttemptedStatus = Exclude<SelfStudyTopicStatus, 'NEW'>;
type StatFilter = 'ALL' | AttemptedStatus;

interface TopicRowItem {
  key: string;
  lessonId: string;
  lessonTitle: string;
  subjectId: string;
  subjectName: string;
  topicId: string;
  topicTitle: string;
  mcqCount: number;
  hasNote: boolean;
  progress?: SelfStudyTopicProgress;
  attempted: boolean;
  status: SelfStudyTopicStatus;
  isDue: boolean;
}

const STATUS_STYLE: Record<
  SelfStudyTopicStatus,
  { label: string; text: string; bg: string; bar: string; border: string }
> = {
  NEW: { label: 'New', text: 'text-slate-600', bg: 'bg-slate-100', bar: 'bg-slate-400', border: 'border-slate-200' },
  WEAK: { label: 'Weak', text: 'text-rose-700', bg: 'bg-rose-50', bar: 'bg-rose-500', border: 'border-rose-200' },
  AVERAGE: { label: 'Average', text: 'text-amber-700', bg: 'bg-amber-50', bar: 'bg-amber-500', border: 'border-amber-200' },
  STRONG: { label: 'Strong', text: 'text-emerald-700', bg: 'bg-emerald-50', bar: 'bg-emerald-500', border: 'border-emerald-200' },
  MASTER: { label: 'Master', text: 'text-blue-700', bg: 'bg-blue-50', bar: 'bg-blue-500', border: 'border-blue-200' },
};

interface QuizQuestionItem {
  mcq: SelfStudyMcq;
  topic: SelfStudyTopic;
  lesson: SelfStudyLesson;
}

interface TopicResultBreakdown {
  topicId: string;
  topicTitle: string;
  correct: number;
  total: number;
  updated: SelfStudyTopicProgress;
}

export const SelfStudyScreen: React.FC<SelfStudyScreenProps> = ({
  userId,
  isAdmin = false,
  revisionConfig,
  onBack,
}) => {
  const [index, setIndex] = useState<SelfStudyIndex | null>(null);
  const [progressMap, setProgressMap] = useState<Record<string, SelfStudyTopicProgress>>(() =>
    getSelfStudyProgressMap(userId, null),
  );
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<HubTab>('SUBJECTS');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(null);
  const [statFilter, setStatFilter] = useState<StatFilter>('ALL');

  const [expandedNoteKey, setExpandedNoteKey] = useState<string | null>(null);
  const [noteHtmlCache, setNoteHtmlCache] = useState<Record<string, string>>({});
  const [showCompletedToday, setShowCompletedToday] = useState(false);
  const [showYesterday, setShowYesterday] = useState(false);
  const [showUpcoming, setShowUpcoming] = useState(true);

  // Active reader / quiz states
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [activeNote, setActiveNote] = useState<{
    lesson: SelfStudyLesson;
    topic: SelfStudyTopic;
    queue?: { lesson: SelfStudyLesson; topic: SelfStudyTopic }[];
    queueIndex?: number;
  } | null>(null);
  const [activeQuiz, setActiveQuiz] = useState<{
    mode: 'LESSON' | 'TOPIC' | 'SESSION';
    lesson: SelfStudyLesson;
    topic?: SelfStudyTopic;
    items: QuizQuestionItem[];
  } | null>(null);
  const [qIndex, setQIndex] = useState(0);
  const [selectedOptions, setSelectedOptions] = useState<Record<number, number>>({});
  const [showQuestionGrid, setShowQuestionGrid] = useState(false);
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const quizScrollRef = useRef<HTMLDivElement | null>(null);
  const [quizResult, setQuizResult] = useState<{
    correct: number;
    total: number;
    accuracy: number;
    overallStatus: SelfStudyTopicStatus;
    topicResults: TopicResultBreakdown[];
    wrongItems: (QuizQuestionItem & { chosenOpt?: number })[];
  } | null>(null);
  const [resultPdfScope, setResultPdfScope] = useState<'WRONG' | 'ALL' | null>(null);
  const [showPdfScopePicker, setShowPdfScopePicker] = useState(false);
  const [speakerAutoRead, setSpeakerAutoRead] = useState(false);
  const lastSpokenKeyRef = useRef<string | null>(null);

  // Live quiz Speaker Auto-Read: reads ONLY the current question and cancels the old one immediately on navigation
  useEffect(() => {
    if (!speakerAutoRead || !activeQuiz || quizResult) {
      lastSpokenKeyRef.current = null;
      stopSpeech();
      return;
    }
    const currentItem = activeQuiz.items[qIndex];
    if (!currentItem) return;
    const key = `${activeQuiz.lesson.id}::${qIndex}::${currentItem.mcq.id || ''}`;
    if (lastSpokenKeyRef.current === key) return;
    lastSpokenKeyRef.current = key;
    stopSpeech();
    const currentQ = repairLegacySelfStudyMcq(currentItem.mcq);
    const questionOnly = stripHtml(formatSelfStudyQuestionHtml(currentQ.question));
    if (!questionOnly) return;
    void speakText(questionOnly, null, 1.0, 'hi-IN');
    return () => {
      stopSpeech();
    };
  }, [speakerAutoRead, activeQuiz, quizResult, qIndex]);

  useEffect(() => {
    return () => {
      stopSpeech();
    };
  }, []);

  const resultPdfMeta = useMemo(() => {
    if (!activeQuiz || !quizResult || !resultPdfScope) return undefined;
    const isWrongOnly = resultPdfScope === 'WRONG';
    return {
      title: `${activeQuiz.lesson.subjectName || 'NSTA'} · ${activeQuiz.lesson.title || 'Quiz'} (${isWrongOnly ? 'Wrong Questions Review' : 'Full Result Review'})`,
      subtitle: `${isWrongOnly ? `${quizResult.wrongItems.length} Wrong / Skipped MCQs` : `${activeQuiz.items.length} Total MCQs`} with Your Answer, Correct Answer & Explanation`,
      summaryLine: `Score: ${quizResult.correct}/${quizResult.total} (${quizResult.accuracy}%)`,
      appFullForm: 'NATIONAL STUDY & TRACKING APP',
      shortBrand: 'NSTA',
      logoUrl: '/branding/nsta-logo.png',
      showWatermark: true,
      watermarkText: 'NSTA',
    };
  }, [activeQuiz, quizResult, resultPdfScope]);

  const resultPdfItems = useMemo<BrandedCardItem[]>(() => {
    if (!activeQuiz || !quizResult || !resultPdfScope) return [];
    if (resultPdfScope === 'WRONG') {
      return quizResult.wrongItems.map(({ mcq: rawWq, chosenOpt, topic }) => {
        const wq = repairLegacySelfStudyMcq(rawWq);
        return {
          question: wq.question,
          options: wq.options,
          correctIndex: wq.correctAnswer,
          chosenIndex: chosenOpt !== undefined ? chosenOpt : -1,
          explanation: wq.explanation || '',
          subject: activeQuiz.lesson.subjectName || '',
          chapter: topic?.title || activeQuiz.topic?.title || activeQuiz.lesson.title || '',
        };
      });
    }
    return activeQuiz.items.map((item, idx) => {
      const wq = repairLegacySelfStudyMcq(item.mcq);
      const chosen = selectedOptions[idx];
      return {
        question: wq.question,
        options: wq.options,
        correctIndex: wq.correctAnswer,
        chosenIndex: chosen !== undefined ? chosen : -1,
        explanation: wq.explanation || '',
        subject: activeQuiz.lesson.subjectName || '',
        chapter: item.topic?.title || activeQuiz.topic?.title || activeQuiz.lesson.title || '',
      };
    });
  }, [activeQuiz, quizResult, resultPdfScope, selectedOptions]);

  const selfStudyConfig: SelfStudyConfig = useMemo(
    () => normalizeSelfStudyConfig(index?.config),
    [index?.config],
  );

  useEffect(() => {
    let active = true;
    Promise.all([
      loadSelfStudyIndex(),
      syncSelfStudyResetFromCloud(userId).catch(() => false),
    ])
      .then(([idx]) => {
        if (!active) return;
        setIndex(idx);
        setProgressMap(getSelfStudyProgressMap(userId, normalizeSelfStudyConfig(idx.config)));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId]);

  useEffect(() => {
    const handleReset = (ev: Event) => {
      const detail = (ev as CustomEvent<{ userId?: string }>).detail;
      const targetId = detail?.userId;
      const currentId = userId || 'local';
      if (!targetId || targetId === currentId || targetId === userId) {
        setProgressMap({});
      }
    };
    window.addEventListener('nsta-self-study-reset', handleReset);
    return () => window.removeEventListener('nsta-self-study-reset', handleReset);
  }, [userId]);

  const allTopicRows = useMemo<TopicRowItem[]>(() => {
    if (!index) return [];
    const now = Date.now();
    const rows: TopicRowItem[] = [];
    for (const les of index.lessons) {
      for (const ts of les.topicsSummary || []) {
        const key = makeSelfStudyTopicKey(les.id, ts.id);
        const progress = progressMap[key];
        const attempted = Boolean(progress && progress.attempts > 0);
        const status: SelfStudyTopicStatus = attempted && progress ? progress.status : 'NEW';
        const isDue = attempted && progress ? progress.nextDueAt <= now : false;
        rows.push({
          key,
          lessonId: les.id,
          lessonTitle: les.title,
          subjectId: les.subjectId,
          subjectName: les.subjectName,
          topicId: ts.id,
          topicTitle: ts.title,
          mcqCount: ts.mcqCount,
          hasNote: ts.hasNote,
          progress: attempted ? progress : undefined,
          attempted,
          status,
          isDue,
        });
      }
    }
    return rows;
  }, [index, progressMap]);

  const attemptedTopicRows = useMemo<TopicRowItem[]>(
    () => allTopicRows.filter((r) => r.attempted),
    [allTopicRows],
  );

  // Revision Hub Pro–style Today queues
  const { pendingNotes, pendingMcqs, upcomingRows, completedTodayRows, yesterdayRows } = useMemo(() => {
    const now = Date.now();
    const todayStr = new Date(now).toDateString();
    const yest = new Date(now);
    yest.setDate(yest.getDate() - 1);
    const yesterdayStr = yest.toDateString();

    const pNotes: TopicRowItem[] = [];
    const pMcqs: TopicRowItem[] = [];
    const upcoming: TopicRowItem[] = [];
    const compToday: TopicRowItem[] = [];
    const compYest: TopicRowItem[] = [];

    for (const r of attemptedTopicRows) {
      const p = r.progress!;
      const noteNeedsRead =
        r.hasNote && p.nextAction === 'NOTE' && p.lastNoteReadAt <= p.lastAttemptAt;
      const dueNow = p.nextDueAt <= now;

      if (noteNeedsRead) {
        pNotes.push(r);
      } else if (dueNow && r.mcqCount > 0) {
        pMcqs.push(r);
      } else {
        upcoming.push(r);
      }

      const lastActivity = Math.max(p.lastAttemptAt || 0, p.lastNoteReadAt || 0);
      if (lastActivity > 0) {
        const dStr = new Date(lastActivity).toDateString();
        if (dStr === todayStr) compToday.push(r);
        else if (dStr === yesterdayStr) compYest.push(r);
      }
    }

    const byAcc = (a: TopicRowItem, b: TopicRowItem) => (a.progress?.accuracy ?? 0) - (b.progress?.accuracy ?? 0);
    const byDue = (a: TopicRowItem, b: TopicRowItem) => (a.progress?.nextDueAt ?? 0) - (b.progress?.nextDueAt ?? 0);

    return {
      pendingNotes: pNotes.sort(byAcc),
      pendingMcqs: pMcqs.sort(byAcc),
      upcomingRows: upcoming.sort(byDue),
      completedTodayRows: compToday.sort((a, b) => (b.progress?.lastAttemptAt ?? 0) - (a.progress?.lastAttemptAt ?? 0)),
      yesterdayRows: compYest.sort((a, b) => (b.progress?.lastAttemptAt ?? 0) - (a.progress?.lastAttemptAt ?? 0)),
    };
  }, [attemptedTopicRows]);

  const stats = useMemo(() => {
    let weak = 0;
    let avg = 0;
    let strong = 0;
    let master = 0;
    for (const r of attemptedTopicRows) {
      if (r.status === 'WEAK') weak++;
      else if (r.status === 'AVERAGE') avg++;
      else if (r.status === 'STRONG') strong++;
      else if (r.status === 'MASTER') master++;
    }
    const due = pendingNotes.length + pendingMcqs.length;
    return { weak, avg, strong, master, due, attempted: attemptedTopicRows.length, total: allTopicRows.length };
  }, [attemptedTopicRows, allTopicRows.length, pendingNotes.length, pendingMcqs.length]);

  const donutChartData = useMemo(
    () => [
      { name: 'Weak', value: stats.weak, color: '#ef4444', filterId: 'WEAK' as const },
      { name: 'Average', value: stats.avg, color: '#f97316', filterId: 'AVERAGE' as const },
      { name: 'Strong', value: stats.strong, color: '#22c55e', filterId: 'STRONG' as const },
      { name: 'Mastery', value: stats.master, color: '#3b82f6', filterId: 'EXCELLENT' as const },
    ],
    [stats.weak, stats.avg, stats.strong, stats.master],
  );

  const filteredStatRows = useMemo(() => {
    const base = statFilter === 'ALL' ? attemptedTopicRows : attemptedTopicRows.filter((r) => r.status === statFilter);
    return [...base].sort((a, b) => (a.progress?.accuracy ?? 0) - (b.progress?.accuracy ?? 0));
  }, [attemptedTopicRows, statFilter]);

  const selectedSubject = useMemo(
    () => (index && selectedSubjectId ? index.subjects.find((s) => s.id === selectedSubjectId) || null : null),
    [index, selectedSubjectId],
  );

  const subjectCards = useMemo(() => {
    if (!index) return [];
    const seen = new Set<string>();
    const list: { id: string; name: string; lessonCount: number; totalMcqs: number; topicCount: number; practicedCount: number }[] = [];

    const addSubject = (id: string, name: string) => {
      if (seen.has(id)) return;
      seen.add(id);
      const lessons = index.lessons.filter((l) => l.subjectId === id);
      const totalMcqs = lessons.reduce((sum, l) => sum + (l.totalMcqs || 0), 0);
      const topicCount = lessons.reduce((sum, l) => sum + (l.topicsSummary?.length || 0), 0);
      const practicedCount = attemptedTopicRows.filter((r) => r.subjectId === id).length;
      list.push({ id, name, lessonCount: lessons.length, totalMcqs, topicCount, practicedCount });
    };

    for (const s of index.subjects) addSubject(s.id, s.name);
    for (const l of index.lessons) addSubject(l.subjectId, l.subjectName);
    return list;
  }, [index, attemptedTopicRows]);

  const subjectLessons = useMemo<SelfStudyLessonMeta[]>(() => {
    if (!index || !selectedSubjectId) return [];
    return index.lessons.filter((l) => l.subjectId === selectedSubjectId);
  }, [index, selectedSubjectId]);

  const openTopicNote = async (lessonId: string, topicId: string) => {
    setBusyKey(`${lessonId}::${topicId}::note`);
    try {
      const lesson = await loadSelfStudyLesson(lessonId);
      const topic = lesson?.topics.find((t) => t.id === topicId);
      if (lesson && topic && topic.noteHtml) {
        setActiveNote({ lesson, topic });
      }
    } finally {
      setBusyKey(null);
    }
  };

  const toggleInlineNote = async (row: TopicRowItem) => {
    if (expandedNoteKey === row.key) {
      setExpandedNoteKey(null);
      return;
    }
    setExpandedNoteKey(row.key);
    if (noteHtmlCache[row.key] !== undefined) return;
    setBusyKey(`${row.key}::inline`);
    try {
      const lesson = await loadSelfStudyLesson(row.lessonId);
      const topic = lesson?.topics.find((t) => t.id === row.topicId);
      setNoteHtmlCache((prev) => ({
        ...prev,
        [row.key]: topic?.noteHtml || '',
      }));
    } finally {
      setBusyKey(null);
    }
  };

  const openAllPendingNotes = async () => {
    if (pendingNotes.length === 0) return;
    setBusyKey('all_notes');
    try {
      const lessonMap = new Map<string, SelfStudyLesson>();
      const queue: { lesson: SelfStudyLesson; topic: SelfStudyTopic }[] = [];
      for (const row of pendingNotes) {
        let lesson = lessonMap.get(row.lessonId);
        if (!lesson) {
          const loaded = await loadSelfStudyLesson(row.lessonId);
          if (!loaded) continue;
          lesson = loaded;
          lessonMap.set(row.lessonId, lesson);
        }
        const topic = lesson.topics.find((t) => t.id === row.topicId);
        if (topic && topic.noteHtml) {
          queue.push({ lesson, topic });
        }
      }
      if (queue.length > 0) {
        setActiveNote({ lesson: queue[0].lesson, topic: queue[0].topic, queue, queueIndex: 0 });
      }
    } finally {
      setBusyKey(null);
    }
  };

  const beginQuizSession = (
    mode: 'LESSON' | 'TOPIC' | 'SESSION',
    lesson: SelfStudyLesson,
    items: QuizQuestionItem[],
    topic?: SelfStudyTopic,
  ) => {
    if (items.length === 0) return;
    setActiveNote(null);
    setQuizResult(null);
    setQIndex(0);
    setSelectedOptions({});
    setShowQuestionGrid(false);
    setShowSubmitConfirm(false);
    setSubmitError(null);
    setActiveQuiz({ mode, lesson, topic, items });
    requestAnimationFrame(() => {
      quizScrollRef.current?.scrollTo({ top: 0 });
    });
  };

  const startLessonQuiz = async (lessonId: string) => {
    setBusyKey(`${lessonId}::lesson::mcq`);
    try {
      const lesson = await loadSelfStudyLesson(lessonId);
      if (!lesson) return;
      const items: QuizQuestionItem[] = [];
      for (const topic of lesson.topics) {
        for (const mcq of topic.mcqs) {
          items.push({ mcq, topic, lesson });
        }
      }
      beginQuizSession('LESSON', lesson, items);
    } finally {
      setBusyKey(null);
    }
  };

  const startPendingMcqSession = async () => {
    if (pendingMcqs.length === 0) return;
    setBusyKey('pending_mcq_session');
    try {
      const lessonMap = new Map<string, SelfStudyLesson>();
      const items: QuizQuestionItem[] = [];
      for (const row of pendingMcqs) {
        let lesson = lessonMap.get(row.lessonId);
        if (!lesson) {
          const loaded = await loadSelfStudyLesson(row.lessonId);
          if (!loaded) continue;
          lesson = loaded;
          lessonMap.set(row.lessonId, lesson);
        }
        const topic = lesson.topics.find((t) => t.id === row.topicId);
        if (topic) {
          for (const mcq of topic.mcqs) {
            items.push({ mcq, topic, lesson });
          }
        }
      }
      if (items.length > 0) {
        beginQuizSession('SESSION', items[0].lesson, items);
      }
    } finally {
      setBusyKey(null);
    }
  };

  const startTopicQuiz = async (lessonId: string, topicId: string, onlyMcqIds?: string[]) => {
    setBusyKey(`${lessonId}::${topicId}::mcq`);
    try {
      const lesson = await loadSelfStudyLesson(lessonId);
      const topic = lesson?.topics.find((t) => t.id === topicId);
      if (!lesson || !topic || topic.mcqs.length === 0) return;
      const questions =
        onlyMcqIds && onlyMcqIds.length > 0
          ? topic.mcqs.filter((q) => onlyMcqIds.includes(q.id))
          : topic.mcqs;
      beginQuizSession(
        'TOPIC',
        lesson,
        questions.map((mcq) => ({ mcq, topic, lesson })),
        topic,
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleMarkNoteReadAndStart = () => {
    if (!activeNote) return;
    markSelfStudyNoteRead(
      userId,
      {
        lessonId: activeNote.lesson.id,
        lessonTitle: activeNote.lesson.title,
        subjectId: activeNote.lesson.subjectId,
        subjectName: activeNote.lesson.subjectName,
        topicId: activeNote.topic.id,
        topicTitle: activeNote.topic.title,
      },
      selfStudyConfig,
    );
    setProgressMap(getSelfStudyProgressMap(userId, selfStudyConfig));

    // Guided "Read All Notes" session advances through the queue
    if (activeNote.queue && activeNote.queueIndex !== undefined) {
      const nextIdx = activeNote.queueIndex + 1;
      if (nextIdx < activeNote.queue.length) {
        const nextItem = activeNote.queue[nextIdx];
        setActiveNote({
          lesson: nextItem.lesson,
          topic: nextItem.topic,
          queue: activeNote.queue,
          queueIndex: nextIdx,
        });
        return;
      }
      setActiveNote(null);
      return;
    }

    if (activeNote.topic.mcqs.length > 0) {
      startTopicQuiz(activeNote.lesson.id, activeNote.topic.id);
    } else {
      setActiveNote(null);
    }
  };

  const handleSelectOption = (optionIndex: number) => {
    if (!activeQuiz || quizResult) return;
    setSubmitError(null);
    setSelectedOptions((prev) => ({ ...prev, [qIndex]: optionIndex }));
  };

  const handleSubmitTest = () => {
    if (!activeQuiz) return;

    try {
      setSubmitError(null);
      // Group answers by lesson+topic so multi-lesson Revision Sessions & full-lesson quizzes classify every topic accurately
      const grouped = new Map<
        string,
        { lesson: SelfStudyLesson; topic: SelfStudyTopic; correct: number; total: number; wrongMcqIds: string[] }
      >();
      const wrongItems: (QuizQuestionItem & { chosenOpt?: number })[] = [];
      let totalCorrect = 0;

      activeQuiz.items.forEach((item, idx) => {
        const chosen = selectedOptions[idx];
        const wasCorrect = chosen !== undefined && chosen === item.mcq.correctAnswer;
        const gKey = makeSelfStudyTopicKey(item.lesson.id, item.topic.id);
        let bucket = grouped.get(gKey);
        if (!bucket) {
          bucket = { lesson: item.lesson, topic: item.topic, correct: 0, total: 0, wrongMcqIds: [] };
          grouped.set(gKey, bucket);
        }
        bucket.total += 1;
        if (wasCorrect) {
          bucket.correct += 1;
          totalCorrect += 1;
        } else {
          bucket.wrongMcqIds.push(item.mcq.id);
          wrongItems.push({ ...item, chosenOpt: chosen });
        }
      });

      const topicResults: TopicResultBreakdown[] = [];
      for (const bucket of grouped.values()) {
        const updated = recordSelfStudyTopicAttempt(userId, {
          lessonId: bucket.lesson.id,
          lessonTitle: bucket.lesson.title,
          subjectId: bucket.lesson.subjectId,
          subjectName: bucket.lesson.subjectName,
          topicId: bucket.topic.id,
          topicTitle: bucket.topic.title,
          hasNote: Boolean(bucket.topic.noteHtml),
          sessionCorrect: bucket.correct,
          sessionTotal: bucket.total,
          wrongMcqIds: bucket.wrongMcqIds,
          selfStudyConfig,
          revisionConfig,
        });
        topicResults.push({
          topicId: makeSelfStudyTopicKey(bucket.lesson.id, bucket.topic.id),
          topicTitle: bucket.topic.title,
          correct: bucket.correct,
          total: bucket.total,
          updated,
        });
      }

      setProgressMap(getSelfStudyProgressMap(userId, selfStudyConfig));
      setShowQuestionGrid(false);
      setShowSubmitConfirm(false);
      const total = activeQuiz.items.length;
      const accuracy = total > 0 ? Math.round((totalCorrect / total) * 100) : 0;
      const overallMasteryCount =
        topicResults.length === 1 ? topicResults[0].updated.masteryCount || 0 : 0;
      const overallStatus = classifySelfStudyStatus(
        total,
        accuracy,
        selfStudyConfig,
        overallMasteryCount,
      );

      const attemptQuestions = activeQuiz.items.map((item, idx) => {
        const repaired = repairLegacySelfStudyMcq(item.mcq);
        const chosen = selectedOptions[idx];
        return {
          id: repaired.id || `q_${idx}`,
          question: repaired.question,
          options: repaired.options,
          correctIndex: repaired.correctAnswer,
          chosenIndex: chosen !== undefined ? chosen : -1,
          explanation: repaired.explanation || '',
          topicTitle: item.topic?.title || activeQuiz.topic?.title || '',
        };
      });
      const attemptedCount = attemptQuestions.filter((aq) => aq.chosenIndex >= 0).length;
      const skippedCount = total - attemptedCount;
      const wrongCount = attemptedCount - totalCorrect;
      recordSelfStudyQuizAttempt(userId, {
        lessonId: activeQuiz.lesson.id,
        lessonTitle: activeQuiz.lesson.title,
        subjectId: activeQuiz.lesson.subjectId,
        subjectName: activeQuiz.lesson.subjectName,
        topicTitle: activeQuiz.mode === 'TOPIC' ? activeQuiz.topic?.title : undefined,
        mode: activeQuiz.mode,
        total,
        attempted: attemptedCount,
        correct: totalCorrect,
        wrong: Math.max(0, wrongCount),
        skipped: Math.max(0, skippedCount),
        accuracy,
        questions: attemptQuestions,
      });

      stopSpeech();
      setQuizResult({
        correct: totalCorrect,
        total,
        accuracy,
        overallStatus,
        topicResults,
        wrongItems,
      });
      requestAnimationFrame(() => {
        quizScrollRef.current?.scrollTo({ top: 0 });
      });
    } catch (err) {
      console.error('[SelfStudy] Submit failed:', err);
      setShowSubmitConfirm(false);
      setSubmitError('Submit karne me error aaya. Please dubara try karein.');
    }
  };

  const requestSubmitTest = () => {
    if (!activeQuiz) return;
    const total = activeQuiz.items.length;
    const answered = activeQuiz.items.reduce(
      (acc, _, idx) => (selectedOptions[idx] !== undefined ? acc + 1 : acc),
      0,
    );
    if (answered < total) {
      const remaining = total - answered;
      const firstMissing = activeQuiz.items.findIndex((_, idx) => selectedOptions[idx] === undefined);
      setShowQuestionGrid(false);
      setShowSubmitConfirm(false);
      setSubmitError(
        `Submit karne ke liye sabhi sawal solve karein (${answered}/${total}) — ${remaining} sawal baaki hain.`,
      );
      if (firstMissing !== -1) {
        setQIndex(firstMissing);
        requestAnimationFrame(() => {
          quizScrollRef.current?.scrollTo({ top: 0 });
        });
      }
      return;
    }
    handleSubmitTest();
  };

  // ── Full-screen Note Reader Overlay ────────────────────────────────────────
  if (activeNote) {
    const safeHtml = sanitizeSelfStudyHtml(activeNote.topic.noteHtml || '');
    return (
      <div className="fixed inset-0 z-[700] flex flex-col bg-slate-50 text-slate-900">
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setActiveNote(null)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            >
              <ArrowLeft size={18} />
            </button>
            <div className="min-w-0">
              <p className="truncate text-[11px] font-semibold text-teal-700">
                {activeNote.lesson.subjectName} · {activeNote.lesson.title}
              </p>
              <h2 className="truncate text-sm font-bold text-slate-900">
                {activeNote.topic.title}
              </h2>
            </div>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-5">
          <article
            className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 text-sm leading-relaxed text-slate-800 space-y-3 [&_h3]:text-base [&_h3]:font-bold [&_h3]:text-slate-950 [&_h3]:mt-4 [&_h3]:first:mt-0 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_b]:font-semibold [&_b]:text-slate-950 [&_strong]:font-semibold [&_strong]:text-slate-950"
            dangerouslySetInnerHTML={{ __html: renderMathInHtml(safeHtml) }}
          />
        </div>

        <footer className="shrink-0 border-t border-slate-200 bg-white p-4">
          <div className="mx-auto flex max-w-2xl items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setActiveNote(null)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleMarkNoteReadAndStart}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-teal-700"
            >
              <Play size={14} />
              <span>
                {activeNote.queue && activeNote.queueIndex !== undefined
                  ? activeNote.queueIndex < activeNote.queue.length - 1
                    ? `Mark Read & Next (${activeNote.queueIndex + 1}/${activeNote.queue.length})`
                    : `Finish Notes (${activeNote.queue.length}/${activeNote.queue.length})`
                  : activeNote.topic.mcqs.length > 0
                    ? `Mark Read & Start MCQ (${activeNote.topic.mcqs.length})`
                    : 'Mark Read'}
              </span>
            </button>
          </div>
        </footer>
      </div>
    );
  }

  // ── Full-screen Interactive MCQ Runner ─────────────────────────────────────
  if (activeQuiz) {
    const currentItem = activeQuiz.items[qIndex];
    const q = repairLegacySelfStudyMcq(currentItem.mcq);
    const headerSubtitle =
      activeQuiz.mode === 'LESSON'
        ? `${activeQuiz.lesson.subjectName} · ${activeQuiz.lesson.title}`
        : activeQuiz.mode === 'SESSION'
          ? 'Revision Hub · Pending MCQ Session'
          : `${activeQuiz.lesson.subjectName} · ${activeQuiz.topic?.title || activeQuiz.lesson.title}`;
    const totalQuestions = activeQuiz.items.length;
    const answeredCount = activeQuiz.items.reduce(
      (acc, _, idx) => (selectedOptions[idx] !== undefined ? acc + 1 : acc),
      0,
    );
    const allAnswered = answeredCount === totalQuestions && totalQuestions > 0;
    const firstUnansweredIndex = activeQuiz.items.findIndex((_, idx) => selectedOptions[idx] === undefined);
    const currentSelected = selectedOptions[qIndex];
    const isLastQuestion = qIndex === totalQuestions - 1;
    const singleTopicResult = quizResult && quizResult.topicResults.length === 1 ? quizResult.topicResults[0] : null;
    return (
      <div className="fixed inset-0 z-[700] flex flex-col bg-slate-50 text-slate-900">
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setActiveQuiz(null);
                setQuizResult(null);
                setShowQuestionGrid(false);
                setShowSubmitConfirm(false);
                setSubmitError(null);
              }}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            >
              <ArrowLeft size={18} />
            </button>
            <div className="min-w-0">
              <p className="truncate text-[11px] font-semibold text-teal-700">{headerSubtitle}</p>
              <p className="text-xs font-semibold text-slate-500 tabular-nums">
                {quizResult
                  ? 'Result Summary'
                  : `Q ${qIndex + 1} / ${totalQuestions} · Answered ${answeredCount}/${totalQuestions}`}
              </p>
            </div>
          </div>
          {!quizResult && (
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  if (speakerAutoRead) {
                    lastSpokenKeyRef.current = null;
                    stopSpeech();
                    setSpeakerAutoRead(false);
                  } else {
                    const key = `${activeQuiz.lesson.id}::${qIndex}::${currentItem.mcq.id || ''}`;
                    lastSpokenKeyRef.current = key;
                    const questionOnly = stripHtml(formatSelfStudyQuestionHtml(q.question));
                    stopSpeech();
                    if (questionOnly) {
                      void speakText(questionOnly, null, 1.0, 'hi-IN');
                    }
                    setSpeakerAutoRead(true);
                  }
                }}
                aria-label={speakerAutoRead ? 'Turn off auto-read question speaker' : 'Turn on auto-read question speaker'}
                title={speakerAutoRead ? 'Speaker ON: Sirf question padhega (click to OFF)' : 'Speaker OFF: On karne par question automatically padhega'}
                className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
                  speakerAutoRead
                    ? 'border-teal-600 bg-teal-600 text-white shadow-sm'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {speakerAutoRead ? <Volume2 size={16} /> : <VolumeX size={16} />}
              </button>
              <button
                type="button"
                onClick={() => setShowQuestionGrid((v) => !v)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition tabular-nums ${
                  showQuestionGrid
                    ? 'border-teal-600 bg-teal-600 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <LayoutGrid size={14} />
                <span>{answeredCount}/{totalQuestions}</span>
              </button>
            </div>
          )}
        </header>

        {/* Question Jump Grid Overlay */}
        {!quizResult && showQuestionGrid && (
          <div className="fixed inset-0 z-[720] flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4">
            <div className="flex max-h-[80dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl sm:rounded-2xl">
              <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">Questions Grid</h3>
                  <p className="text-[11px] font-medium text-slate-500 tabular-nums">
                    {answeredCount} answered · {totalQuestions - answeredCount} left
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowQuestionGrid(false)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="flex shrink-0 items-center gap-4 border-b border-slate-100 bg-slate-50 px-4 py-2 text-[11px] font-semibold text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded bg-teal-600" />
                  Answered
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded border border-slate-300 bg-white" />
                  Unanswered
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded border-2 border-slate-900 bg-white" />
                  Current
                </span>
              </div>

              <div className="flex-1 overflow-y-auto p-4">
                <div className="grid grid-cols-5 gap-2 sm:grid-cols-8">
                  {activeQuiz.items.map((item, idx) => {
                    const isAnswered = selectedOptions[idx] !== undefined;
                    const isCurrent = idx === qIndex;
                    return (
                      <button
                        key={`${item.mcq.id}_grid_${idx}`}
                        type="button"
                        onClick={() => {
                          setQIndex(idx);
                          setShowQuestionGrid(false);
                          requestAnimationFrame(() => {
                            quizScrollRef.current?.scrollTo({ top: 0 });
                          });
                        }}
                        className={`flex h-10 items-center justify-center rounded-lg text-xs font-bold tabular-nums transition ${
                          isAnswered
                            ? 'bg-teal-600 text-white'
                            : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        } ${isCurrent ? 'ring-2 ring-slate-900 ring-offset-1' : ''}`}
                      >
                        {idx + 1}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="shrink-0 border-t border-slate-200 bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  disabled={!allAnswered}
                  onClick={requestSubmitTest}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 py-3 text-sm font-bold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
                >
                  <Check size={16} />
                  <span>
                    {allAnswered
                      ? `Submit Test (${answeredCount}/${totalQuestions})`
                      : `${totalQuestions - answeredCount} Sawal Baaki (${answeredCount}/${totalQuestions})`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Inline Confirm Submit Overlay (when some questions are unanswered) */}
        {!quizResult && showSubmitConfirm && (
          <div className="fixed inset-0 z-[730] flex items-center justify-center bg-slate-900/45 p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
              <h3 className="text-base font-extrabold text-slate-900">Test Submit Karein?</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600 tabular-nums">
                Aapne <span className="font-bold text-slate-900">{answeredCount}/{totalQuestions}</span> sawal solve kiye hain.{' '}
                <span className="font-bold text-rose-700">{totalQuestions - answeredCount}</span> sawal abhi baaki hain (ye galat count honge).
              </p>
              <div className="mt-4 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={handleSubmitTest}
                  className="w-full rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
                >
                  Haan, Submit Karein
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowSubmitConfirm(false);
                    if (firstUnansweredIndex !== -1) {
                      setQIndex(firstUnansweredIndex);
                      requestAnimationFrame(() => {
                        quizScrollRef.current?.scrollTo({ top: 0 });
                      });
                    }
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 text-sm font-bold text-teal-700 hover:bg-slate-50"
                >
                  {firstUnansweredIndex !== -1
                    ? `Q${firstUnansweredIndex + 1} Dekhein`
                    : 'Wapas Jayein'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowSubmitConfirm(false)}
                  className="w-full rounded-xl py-2 text-xs font-semibold text-slate-500 hover:text-slate-700"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        <div ref={quizScrollRef} className="flex-1 overflow-y-auto px-4 py-5 pb-8">
          {quizResult ? (
            <div className="mx-auto max-w-xl space-y-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
                <p
                  className={`inline-block rounded-lg px-2.5 py-1 text-xs font-bold ${STATUS_STYLE[quizResult.overallStatus].bg} ${STATUS_STYLE[quizResult.overallStatus].text}`}
                >
                  {STATUS_STYLE[quizResult.overallStatus].label}{' '}
                  {activeQuiz.mode === 'LESSON' ? 'Lesson' : 'Topic'}
                  {singleTopicResult &&
                  singleTopicResult.updated.status !== 'MASTER' &&
                  (singleTopicResult.updated.masteryCount || 0) > 0
                    ? ` · Master ${singleTopicResult.updated.masteryCount}/${selfStudyConfig.masteryRequiredCount}`
                    : ''}
                </p>
                <h2 className="mt-3 text-3xl font-extrabold text-slate-950 tabular-nums">
                  {quizResult.correct} / {quizResult.total}
                </h2>
                <p className="mt-1 text-sm font-medium text-slate-600 tabular-nums">
                  Accuracy: {quizResult.accuracy}%
                  {singleTopicResult ? (
                    <>
                      {' '}
                      · Next Revision:{' '}
                      <span className="font-semibold text-teal-700">
                        {formatDueLabel(
                          singleTopicResult.updated.nextDueAt,
                          singleTopicResult.updated.status,
                        )}
                        {singleTopicResult.updated.nextAction === 'NOTE' ? ' (Note + MCQ)' : ' (MCQ)'}
                      </span>
                    </>
                  ) : null}
                </p>

                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {activeQuiz.mode === 'TOPIC' && activeQuiz.topic?.noteHtml && (
                    <button
                      type="button"
                      onClick={() => {
                        const { lesson, topic } = activeQuiz;
                        if (!topic) return;
                        setActiveQuiz(null);
                        setQuizResult(null);
                        setActiveNote({ lesson, topic });
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      <FileText size={14} />
                      <span>Read Note</span>
                    </button>
                  )}
                  {quizResult.wrongItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        beginQuizSession(
                          activeQuiz.mode,
                          activeQuiz.lesson,
                          quizResult.wrongItems,
                          activeQuiz.topic,
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-teal-700"
                    >
                      <RotateCw size={14} />
                      <span>Retry Wrong ({quizResult.wrongItems.length})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (quizResult.wrongItems.length === 0) {
                        setResultPdfScope('ALL');
                      } else {
                        setShowPdfScopePicker((v) => !v);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-bold text-indigo-800 hover:bg-indigo-100 cursor-pointer"
                  >
                    <Printer size={14} />
                    <span>Make A4 PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowPdfScopePicker(false);
                      setResultPdfScope(null);
                      setActiveQuiz(null);
                      setQuizResult(null);
                    }}
                    className="rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-slate-800 cursor-pointer"
                  >
                    Done
                  </button>
                </div>

                {showPdfScopePicker && quizResult.wrongItems.length > 0 && (
                  <div className="mt-3 inline-flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-indigo-200 bg-indigo-50/70 px-3 py-2">
                    <span className="text-[11px] font-bold text-indigo-900">A4 HTML Ready:</span>
                    <button
                      type="button"
                      onClick={() => {
                        setShowPdfScopePicker(false);
                        setResultPdfScope('WRONG');
                      }}
                      className="rounded-xl bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700 cursor-pointer"
                    >
                      Wrong ({quizResult.wrongItems.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowPdfScopePicker(false);
                        setResultPdfScope('ALL');
                      }}
                      className="rounded-xl border border-indigo-300 bg-white px-3 py-1.5 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100 cursor-pointer"
                    >
                      All ({activeQuiz.items.length})
                    </button>
                  </div>
                )}
              </div>

              {quizResult.topicResults.length > 1 && (
                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  <h3 className="text-sm font-bold text-slate-900">
                    Topic-wise Strength ({quizResult.topicResults.length})
                  </h3>
                  <div className="mt-3 divide-y divide-slate-100">
                    {quizResult.topicResults.map((tr) => {
                      const st = STATUS_STYLE[tr.updated.status];
                      return (
                        <div key={tr.topicId} className="flex items-center justify-between gap-3 py-2.5">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-slate-900">{tr.topicTitle}</p>
                            <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                              {tr.correct}/{tr.total} · {tr.updated.accuracy}% · Next:{' '}
                              {formatDueLabel(tr.updated.nextDueAt, tr.updated.status)}
                              {tr.updated.status !== 'MASTER' && (tr.updated.masteryCount || 0) > 0
                                ? ` · Master ${tr.updated.masteryCount}/${selfStudyConfig.masteryRequiredCount}`
                                : ''}
                            </p>
                          </div>
                          <span className={`shrink-0 rounded px-2 py-0.5 text-[11px] font-bold ${st.bg} ${st.text}`}>
                            {st.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {quizResult.wrongItems.length > 0 && (
                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  <h3 className="text-sm font-bold text-slate-900">
                    Wrong Questions Review ({quizResult.wrongItems.length})
                  </h3>
                  <div className="mt-3 space-y-3">
                    {quizResult.wrongItems.map(({ mcq: rawWq, chosenOpt }, idx) => {
                      const wq = repairLegacySelfStudyMcq(rawWq);
                      return (
                      <div key={`${wq.id}_${idx}`} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <div
                          className="text-xs font-bold text-slate-900"
                          dangerouslySetInnerHTML={{ __html: formatSelfStudyQuestionHtml(wq.question) }}
                        />
                        {chosenOpt !== undefined ? (
                          <p className="mt-1.5 text-xs font-semibold text-rose-700">
                            Your answer: {String.fromCharCode(65 + chosenOpt)}){' '}
                            <span dangerouslySetInnerHTML={{ __html: renderMathInText(wq.options[chosenOpt]) }} />
                          </p>
                        ) : (
                          <p className="mt-1.5 text-xs font-semibold text-amber-700">
                            Not answered
                          </p>
                        )}
                        <p className="mt-1 text-xs font-semibold text-emerald-700">
                          Correct: {String.fromCharCode(65 + wq.correctAnswer)}){' '}
                          <span dangerouslySetInnerHTML={{ __html: renderMathInText(wq.options[wq.correctAnswer]) }} />
                        </p>
                        {wq.explanation && (
                          <div
                            className="mt-1.5 border-t border-slate-200/70 pt-1.5 text-xs leading-relaxed text-slate-600"
                            dangerouslySetInnerHTML={{ __html: renderMathInText(wq.explanation).replace(/\n/g, '<br />') }}
                          />
                        )}
                      </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-5">
              <div className="mb-4 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full bg-teal-600 transition-all"
                  style={{ width: `${(answeredCount / totalQuestions) * 100}%` }}
                />
              </div>

              <div
                className="text-[15px] font-bold leading-relaxed text-slate-950"
                dangerouslySetInnerHTML={{ __html: formatSelfStudyQuestionHtml(q.question) }}
              />

              <div className="mt-4 space-y-2.5">
                {q.options.map((opt, idx) => {
                  const isSel = currentSelected === idx;
                  const cls = isSel
                    ? 'border-teal-600 bg-teal-50 text-teal-950 font-semibold'
                    : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300';

                  return (
                    <button
                      key={`${q.id}_${idx}`}
                      type="button"
                      onClick={() => handleSelectOption(idx)}
                      className={`flex w-full items-start justify-between gap-2 rounded-xl border px-3.5 py-3 text-left text-sm transition ${cls}`}
                    >
                      <span className="flex items-start gap-2.5 min-w-0">
                        <span className={`shrink-0 font-bold ${isSel ? 'text-teal-700' : 'text-slate-500'}`}>
                          {String.fromCharCode(65 + idx)}.
                        </span>
                        <span
                          className="min-w-0 break-words leading-snug"
                          dangerouslySetInnerHTML={{ __html: renderMathInText(opt) }}
                        />
                      </span>
                      {isSel && <Check size={16} className="mt-0.5 shrink-0 text-teal-600" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Fixed Bottom Navigation Bar — constant height, never shifts position across questions */}
        {!quizResult && (
          <footer className="shrink-0 border-t border-slate-200 bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="mx-auto max-w-xl space-y-2">
              {submitError && (
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-center text-xs font-semibold text-rose-700">
                  {submitError}
                </p>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={qIndex === 0}
                  onClick={() => {
                    setQIndex((i) => Math.max(0, i - 1));
                    requestAnimationFrame(() => {
                      quizScrollRef.current?.scrollTo({ top: 0 });
                    });
                  }}
                  className="inline-flex w-28 shrink-0 items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white py-3 text-sm font-bold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ArrowLeft size={16} />
                  <span>Previous</span>
                </button>

                {!isLastQuestion && !allAnswered ? (
                  <button
                    type="button"
                    onClick={() => {
                      setQIndex((i) => Math.min(totalQuestions - 1, i + 1));
                      requestAnimationFrame(() => {
                        quizScrollRef.current?.scrollTo({ top: 0 });
                      });
                    }}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-600 py-3 text-sm font-bold text-white transition hover:bg-teal-700"
                  >
                    <span>Next Question</span>
                    <ChevronRight size={16} />
                  </button>
                ) : !isLastQuestion && allAnswered ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setQIndex((i) => Math.min(totalQuestions - 1, i + 1));
                        requestAnimationFrame(() => {
                          quizScrollRef.current?.scrollTo({ top: 0 });
                        });
                      }}
                      className="inline-flex w-20 shrink-0 items-center justify-center gap-1 rounded-xl bg-teal-600 py-3 text-sm font-bold text-white transition hover:bg-teal-700"
                    >
                      <span>Next</span>
                      <ChevronRight size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={requestSubmitTest}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 py-3 text-sm font-bold text-white transition hover:bg-slate-800"
                    >
                      <Check size={16} />
                      <span>Submit Test</span>
                    </button>
                  </>
                ) : allAnswered ? (
                  <button
                    type="button"
                    onClick={requestSubmitTest}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 py-3 text-sm font-bold text-white transition hover:bg-slate-800"
                  >
                    <Check size={16} />
                    <span>Submit Test</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowQuestionGrid(true)}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-slate-200 py-3 text-xs font-bold text-slate-700 transition hover:bg-slate-300 tabular-nums"
                    >
                      <LayoutGrid size={14} />
                      <span>{answeredCount}/{totalQuestions} Done</span>
                    </button>
                    {firstUnansweredIndex !== -1 && (
                      <button
                        type="button"
                        onClick={() => {
                          setQIndex(firstUnansweredIndex);
                          requestAnimationFrame(() => {
                            quizScrollRef.current?.scrollTo({ top: 0 });
                          });
                        }}
                        className="inline-flex shrink-0 items-center justify-center gap-1 rounded-xl bg-amber-500 px-3.5 py-3 text-xs font-bold text-white transition hover:bg-amber-600"
                      >
                        <span>Q{firstUnansweredIndex + 1} Baaki</span>
                        <ChevronRight size={14} />
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </footer>
        )}
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[110] flex flex-col bg-slate-50 pb-[68px] text-slate-900">
      {/* Header */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onBack}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
          >
            <ArrowLeft size={18} />
          </button>
          <div>
            <h1 className="text-base font-extrabold tracking-tight text-slate-900">Self Study</h1>
            <p className="text-[11px] font-medium text-slate-500">
              {isAdmin && index && !index.enabled
                ? 'Private Mode (OFF · Sirf Admin ko dikh raha hai)'
                : 'Weak · Average · Strong · Master'}
            </p>
          </div>
        </div>
      </header>

      {loading ? (
        <div className="flex flex-1 items-center justify-center">
          <Loader2 className="animate-spin text-teal-600" size={28} />
        </div>
      ) : !index || (!index.enabled && !isAdmin) ? (
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center">
            <BookOpen size={28} className="mx-auto text-slate-400" />
            <h2 className="mt-3 text-base font-bold text-slate-900">Self Study abhi band hai</h2>
            <p className="mt-1 text-xs text-slate-500">Admin jab ON karenge, sabhi topics aur MCQs yahan dikhenge.</p>
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto px-4 py-4">
          <div className="mx-auto max-w-3xl space-y-4 pb-28">
            {/* Compact Summary Metrics — Attempted topics only (tabular-nums) */}
            <div className="grid grid-cols-5 gap-1.5">
              {([
                { label: 'Due', value: stats.due, color: 'text-teal-700', onClick: () => setTab('TODAY') },
                { label: 'Weak', value: stats.weak, color: 'text-rose-700', onClick: () => { setTab('STATS'); setStatFilter('WEAK'); } },
                { label: 'Average', value: stats.avg, color: 'text-amber-700', onClick: () => { setTab('STATS'); setStatFilter('AVERAGE'); } },
                { label: 'Strong', value: stats.strong, color: 'text-emerald-700', onClick: () => { setTab('STATS'); setStatFilter('STRONG'); } },
                { label: 'Master', value: stats.master, color: 'text-blue-700', onClick: () => { setTab('STATS'); setStatFilter('MASTER'); } },
              ] as const).map((m) => (
                <button
                  key={m.label}
                  type="button"
                  onClick={m.onClick}
                  className="rounded-xl border border-slate-200 bg-white px-1.5 py-2.5 text-center transition hover:border-slate-300"
                >
                  <p className={`text-lg font-extrabold tabular-nums ${m.color}`}>{m.value}</p>
                  <p className="mt-0.5 text-[10px] font-semibold text-slate-500">{m.label}</p>
                </button>
              ))}
            </div>

            {/* Segmented Tab Bar */}
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-200/70 p-1">
              {([
                { id: 'SUBJECTS', label: 'Subjects' },
                { id: 'TODAY', label: stats.due > 0 ? `Revision (${stats.due})` : 'Revision' },
                { id: 'STATS', label: 'Strength' },
              ] as { id: HubTab; label: string }[]).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`rounded-lg py-2 text-xs font-bold transition ${
                    tab === t.id ? 'bg-white text-teal-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Empty Content Notice */}
            {index.lessons.length === 0 && subjectCards.length === 0 && (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center">
                <Layers size={26} className="mx-auto text-slate-400" />
                <p className="mt-2 text-sm font-bold text-slate-800">Abhi koi lesson add nahi hai</p>
                <p className="mt-1 text-xs text-slate-500">
                  Admin Panel → Self Study me Subject banakar MCQs paste karein.
                </p>
              </div>
            )}

            {/* Tab 1: Subjects -> Lessons (tapping a lesson directly starts ALL MCQs together) */}
            {tab === 'SUBJECTS' && subjectCards.length > 0 && (
              <div className="space-y-3">
                {/* Step 1: Subject Cards only */}
                {!selectedSubjectId && (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {subjectCards.map((sub) => (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => setSelectedSubjectId(sub.id)}
                        className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-teal-400 hover:bg-teal-50/30"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                            <BookOpen size={18} />
                          </div>
                          <div className="min-w-0">
                            <h3 className="truncate text-sm font-bold text-slate-900">{sub.name}</h3>
                            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                              {sub.lessonCount} {sub.lessonCount === 1 ? 'Lesson' : 'Lessons'} · {sub.totalMcqs} MCQs
                              {sub.practicedCount > 0 ? ` · ${sub.practicedCount}/${sub.topicCount} done` : ''}
                            </p>
                          </div>
                        </div>
                        <ChevronRight size={18} className="shrink-0 text-slate-400" />
                      </button>
                    ))}
                  </div>
                )}

                {/* Step 2: Lesson Cards — tapping launches ALL MCQs of the lesson directly */}
                {selectedSubjectId && (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedSubjectId(null)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <ArrowLeft size={14} />
                        <span>Subjects</span>
                      </button>
                      <h2 className="truncate text-sm font-extrabold text-slate-900">
                        {selectedSubject?.name || subjectCards.find((c) => c.id === selectedSubjectId)?.name || 'Subject'}
                      </h2>
                    </div>

                    {subjectLessons.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
                        Is subject me abhi koi lesson add nahi hua hai.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {subjectLessons.map((les) => {
                          const practicedInLesson = attemptedTopicRows.filter((r) => r.lessonId === les.id).length;
                          const totalTopics = les.topicsSummary?.length || 0;
                          const isBusy = busyKey === `${les.id}::lesson::mcq`;
                          return (
                            <button
                              key={les.id}
                              type="button"
                              disabled={isBusy || les.totalMcqs === 0}
                              onClick={() => startLessonQuiz(les.id)}
                              className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-teal-400 hover:bg-teal-50/30 disabled:opacity-60"
                            >
                              <div className="min-w-0">
                                <h3 className="text-sm font-bold text-slate-900">{les.title}</h3>
                                <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                                  {les.totalMcqs} MCQs
                                  {practicedInLesson > 0 ? ` · ${practicedInLesson}/${totalTopics} topics done` : ''}
                                </p>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5 rounded-xl bg-teal-600 px-3 py-2 text-xs font-bold text-white">
                                {isBusy ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
                                <span>{practicedInLesson > 0 ? 'Re-practice' : 'Start'}</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Tab 2: Today's Revision Hub (Pending Notes, Pending MCQs, Completed Today, Upcoming) */}
            {tab === 'TODAY' && (
              <div className="space-y-4">
                {stats.attempted === 0 ? (
                  <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
                    <BookOpen size={28} className="mx-auto text-teal-600" />
                    <p className="mt-2 text-sm font-bold text-slate-900">Abhi koi MCQ attempt nahi hua hai</p>
                    <p className="mt-1 text-xs text-slate-500">
                      Pehle Subjects me jaakar lesson select karein aur MCQ test submit karein. Uske baad aaj ke Notes aur Pending MCQs yahan aayenge.
                    </p>
                    <button
                      type="button"
                      onClick={() => setTab('SUBJECTS')}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white hover:bg-teal-700"
                    >
                      <span>Go to Subjects</span>
                      <ChevronRight size={14} />
                    </button>
                  </div>
                ) : (
                  <>
                    {/* 1. Pending Notes (Weak topics with notes to read first) */}
                    <section className="rounded-2xl border border-slate-200 bg-white p-4">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                          <BookOpen size={17} className="text-blue-600" />
                          <span>Pending Notes ({pendingNotes.length})</span>
                        </h3>
                      </div>

                      {pendingNotes.length === 0 ? (
                        <p className="py-5 text-center text-xs font-semibold text-slate-400">
                          No notes due right now.
                        </p>
                      ) : (
                        <div className="mt-3 space-y-2.5">
                          {pendingNotes.map((row) => {
                            const isExp = expandedNoteKey === row.key;
                            const html = noteHtmlCache[row.key];
                            const isLoadingHtml = isExp && html === undefined;
                            return (
                              <div key={row.key} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                                <button
                                  type="button"
                                  onClick={() => toggleInlineNote(row)}
                                  className="flex w-full items-start justify-between gap-2 text-left"
                                >
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold text-slate-900">{row.topicTitle}</p>
                                    <p className="mt-0.5 text-[11px] text-slate-500">
                                      {row.subjectName} · {row.lessonTitle} · {row.progress?.accuracy ?? 0}%
                                    </p>
                                  </div>
                                  <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-bold text-teal-700">
                                    {isLoadingHtml ? (
                                      <Loader2 size={13} className="animate-spin" />
                                    ) : isExp ? (
                                      <>
                                        <span>Hide</span>
                                        <ChevronUp size={14} />
                                      </>
                                    ) : (
                                      <>
                                        <span>Read</span>
                                        <ChevronDown size={14} />
                                      </>
                                    )}
                                  </span>
                                </button>
                                {isExp && html && (
                                  <div className="mt-3 border-t border-slate-200 pt-3">
                                    <div
                                      className="rounded-xl bg-white p-3.5 text-xs leading-relaxed text-slate-800 space-y-2 [&_h3]:text-sm [&_h3]:font-bold [&_ul]:list-disc [&_ul]:pl-4 [&_b]:font-semibold"
                                      dangerouslySetInnerHTML={{ __html: renderMathInHtml(sanitizeSelfStudyHtml(html)) }}
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        markSelfStudyNoteRead(
                                          userId,
                                          {
                                            lessonId: row.lessonId,
                                            lessonTitle: row.lessonTitle,
                                            subjectId: row.subjectId,
                                            subjectName: row.subjectName,
                                            topicId: row.topicId,
                                            topicTitle: row.topicTitle,
                                          },
                                          selfStudyConfig,
                                        );
                                        setExpandedNoteKey(null);
                                        setProgressMap(getSelfStudyProgressMap(userId, selfStudyConfig));
                                      }}
                                      className="mt-2.5 w-full rounded-xl bg-blue-600 py-2 text-xs font-bold text-white hover:bg-blue-700"
                                    >
                                      Mark Read → Move to Pending MCQs
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}

                          <button
                            type="button"
                            disabled={busyKey === 'all_notes'}
                            onClick={openAllPendingNotes}
                            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 text-xs font-bold text-white transition hover:bg-blue-700 disabled:opacity-60"
                          >
                            {busyKey === 'all_notes' ? (
                              <Loader2 size={15} className="animate-spin" />
                            ) : (
                              <BookOpen size={15} />
                            )}
                            <span>Read All Notes ({pendingNotes.length})</span>
                          </button>
                        </div>
                      )}
                    </section>

                    {/* 2. Pending MCQs (Due now + notes marked read) */}
                    <section className="rounded-2xl border border-slate-200 bg-white p-4">
                      <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                        <FileText size={17} className="text-purple-600" />
                        <span>Pending MCQs ({pendingMcqs.length})</span>
                      </h3>

                      {pendingMcqs.length === 0 ? (
                        <p className="py-5 text-center text-xs font-semibold text-slate-400">
                          No MCQs due right now. Niche Upcoming schedule dekhein.
                        </p>
                      ) : (
                        <div className="mt-3 space-y-2.5">
                          <div className="space-y-2">
                            {pendingMcqs.map((row) => {
                              const st = STATUS_STYLE[row.status];
                              return (
                                <div
                                  key={row.key}
                                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3"
                                >
                                  <div className="min-w-0">
                                    <p className="truncate text-xs font-bold text-slate-900">{row.topicTitle}</p>
                                    <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 tabular-nums">
                                      <span className={`rounded px-1.5 py-0.5 font-bold ${st.bg} ${st.text}`}>
                                        {st.label}
                                      </span>
                                      <span>{row.subjectName}</span>
                                      <span>· {row.mcqCount} MCQs</span>
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => startTopicQuiz(row.lessonId, row.topicId)}
                                    className="shrink-0 rounded-lg border border-purple-200 bg-purple-50 px-2.5 py-1 text-[11px] font-bold text-purple-700"
                                  >
                                    Start
                                  </button>
                                </div>
                              );
                            })}
                          </div>

                          <button
                            type="button"
                            disabled={busyKey === 'pending_mcq_session'}
                            onClick={startPendingMcqSession}
                            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-purple-600 py-3 text-xs font-bold text-white transition hover:bg-purple-700 disabled:opacity-60"
                          >
                            {busyKey === 'pending_mcq_session' ? (
                              <Loader2 size={15} className="animate-spin" />
                            ) : (
                              <Play size={15} />
                            )}
                            <span>
                              Start MCQ Session ({pendingMcqs.reduce((s, r) => s + r.mcqCount, 0)} MCQs)
                            </span>
                          </button>
                        </div>
                      )}
                    </section>

                    {/* 3. Completed Today (collapsible) */}
                    <section className="rounded-2xl border border-slate-200 bg-slate-100/70 p-4">
                      <button
                        type="button"
                        onClick={() => completedTodayRows.length > 0 && setShowCompletedToday((v) => !v)}
                        className="flex w-full items-center justify-between text-left"
                      >
                        <span className="flex items-center gap-2 text-xs font-extrabold text-slate-700">
                          <CheckCircle2
                            size={16}
                            className={completedTodayRows.length > 0 ? 'text-emerald-600' : 'text-slate-400'}
                          />
                          Completed Today ({completedTodayRows.length})
                        </span>
                        {completedTodayRows.length > 0 &&
                          (showCompletedToday ? <ChevronUp size={16} /> : <ChevronDown size={16} />)}
                      </button>

                      {completedTodayRows.length === 0 ? (
                        <p className="pt-3 text-center text-[11px] font-semibold text-slate-400">
                          Aaj koi task complete nahi hua hai
                        </p>
                      ) : (
                        showCompletedToday && (
                          <div className="mt-3 space-y-1.5">
                            {completedTodayRows.map((row) => {
                              const st = STATUS_STYLE[row.status];
                              return (
                                <div
                                  key={row.key}
                                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2"
                                >
                                  <div className="min-w-0">
                                    <p className="truncate text-xs font-bold text-slate-800">{row.topicTitle}</p>
                                    <p className="text-[11px] text-slate-500 tabular-nums">
                                      {row.progress?.correct}/{row.progress?.attempts} · {row.progress?.accuracy}%
                                    </p>
                                  </div>
                                  <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${st.bg} ${st.text}`}>
                                    {st.label}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )
                      )}
                    </section>

                    {/* 4. Yesterday's Report (shown if activity exists) */}
                    {yesterdayRows.length > 0 && (
                      <section className="rounded-2xl border border-slate-200 bg-slate-100/70 p-4">
                        <button
                          type="button"
                          onClick={() => setShowYesterday((v) => !v)}
                          className="flex w-full items-center justify-between text-left"
                        >
                          <span className="flex items-center gap-2 text-xs font-extrabold text-slate-700">
                            <Clock size={15} className="text-amber-600" />
                            Yesterday&apos;s Report ({yesterdayRows.length})
                          </span>
                          {showYesterday ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                        </button>
                        {showYesterday && (
                          <div className="mt-3 space-y-1.5">
                            {yesterdayRows.map((row) => (
                              <div
                                key={row.key}
                                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2"
                              >
                                <p className="truncate text-xs font-bold text-slate-800">{row.topicTitle}</p>
                                <span className="rounded bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                  Done
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </section>
                    )}

                    {/* 5. Upcoming Schedule (shows exact return time like In 4h / In 1d / In 7d) */}
                    {upcomingRows.length > 0 && (
                      <section className="rounded-2xl border border-slate-200 bg-white p-4">
                        <button
                          type="button"
                          onClick={() => setShowUpcoming((v) => !v)}
                          className="flex w-full items-center justify-between text-left"
                        >
                          <span className="flex items-center gap-2 text-xs font-extrabold text-slate-700">
                            <Clock size={15} className="text-teal-700" />
                            Upcoming Revision ({upcomingRows.length})
                          </span>
                          {showUpcoming ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                        </button>
                        {showUpcoming && (
                          <div className="mt-3 divide-y divide-slate-100">
                            {upcomingRows.map((row) => {
                              const st = STATUS_STYLE[row.status];
                              return (
                                <div key={row.key} className="flex items-center justify-between gap-3 py-2.5">
                                  <div className="min-w-0">
                                    <p className="truncate text-xs font-bold text-slate-900">{row.topicTitle}</p>
                                    <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 tabular-nums">
                                      <span className={`rounded px-1.5 py-0.5 font-bold ${st.bg} ${st.text}`}>
                                        {st.label}
                                      </span>
                                      <span>{row.progress?.accuracy}%</span>
                                      <span>· {row.progress ? formatDueLabel(row.progress.nextDueAt, row.status) : ''}</span>
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => startTopicQuiz(row.lessonId, row.topicId)}
                                    className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                                  >
                                    Practice
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </section>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Tab 3: Topic Strength (RevisionDonutChart + Progress Bars matching Revision Hub) */}
            {tab === 'STATS' && (
              <div className="space-y-4">
                {stats.attempted === 0 ? (
                  <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
                    <Layers size={28} className="mx-auto text-slate-400" />
                    <p className="mt-2 text-sm font-bold text-slate-900">Topic Strength abhi khali hai</p>
                    <p className="mt-1 text-xs text-slate-500">
                      Jab aap MCQ test submit karenge, tabhi topics Weak, Average, Strong ya Master me dikhenge.
                    </p>
                    <button
                      type="button"
                      onClick={() => setTab('SUBJECTS')}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white hover:bg-teal-700"
                    >
                      <span>Start from Subjects</span>
                      <ChevronRight size={14} />
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="rounded-2xl border border-slate-200 bg-white p-3">
                      <RevisionDonutChart
                        activeFilter={
                          statFilter === 'ALL'
                            ? null
                            : statFilter === 'MASTER'
                              ? 'EXCELLENT'
                              : statFilter
                        }
                        data={donutChartData}
                        onSegmentClick={(filterId) => {
                          const mapped: AttemptedStatus = filterId === 'EXCELLENT' ? 'MASTER' : filterId;
                          setStatFilter((prev) => (prev === mapped ? 'ALL' : mapped));
                        }}
                      />
                      <p className="mt-1 text-center text-[10px] font-semibold text-slate-500 tabular-nums">
                        Weak ≤{selfStudyConfig.thresholds.weakMax}% · Avg {selfStudyConfig.thresholds.weakMax + 1}–{selfStudyConfig.thresholds.strongMin - 1}% · Strong {selfStudyConfig.thresholds.strongMin}–{Math.max(selfStudyConfig.thresholds.strongMin, selfStudyConfig.thresholds.masteryMin - 1)}% · Master {selfStudyConfig.thresholds.masteryMin}%+ ({selfStudyConfig.masteryRequiredCount}×)
                      </p>
                    </div>

                    {statFilter !== 'ALL' && (
                      <div
                        className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 ${STATUS_STYLE[statFilter].bg} ${STATUS_STYLE[statFilter].border}`}
                      >
                        <span className={`text-xs font-extrabold ${STATUS_STYLE[statFilter].text}`}>
                          {STATUS_STYLE[statFilter].label} Topics — {filteredStatRows.length}
                        </span>
                        <button
                          type="button"
                          onClick={() => setStatFilter('ALL')}
                          className="text-xs font-bold text-slate-600 underline underline-offset-2"
                        >
                          Show All
                        </button>
                      </div>
                    )}

                    {filteredStatRows.length === 0 ? (
                      <p className="rounded-2xl border border-dashed border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
                        Is category me abhi koi attempted topic nahi hai.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {filteredStatRows.map((row) => {
                          const st = STATUS_STYLE[row.status];
                          const pct = Math.round(row.progress?.accuracy ?? 0);
                          const dueLabel = row.progress ? formatDueLabel(row.progress.nextDueAt, row.status) : '';
                          return (
                            <div
                              key={row.key}
                              className="rounded-2xl border border-slate-200 bg-white p-3.5"
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-extrabold uppercase text-slate-700">
                                      {row.subjectName.slice(0, 3)}
                                    </span>
                                    <span className={`rounded px-1.5 py-0.5 font-bold ${st.bg} ${st.text}`}>
                                      {st.label}
                                    </span>
                                    {row.status !== 'MASTER' && (row.progress?.masteryCount || 0) > 0 && (
                                      <span className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 font-bold text-blue-700 tabular-nums">
                                        Master {row.progress?.masteryCount}/{selfStudyConfig.masteryRequiredCount}
                                      </span>
                                    )}
                                    {dueLabel && (
                                      <span className="inline-flex items-center gap-0.5 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-semibold text-slate-600">
                                        <Clock size={9} />
                                        {dueLabel === 'Due now' ? 'Ready Now' : dueLabel}
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-1.5 text-xs font-bold text-slate-900">{row.topicTitle}</p>
                                  <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                                    {row.progress?.correct ?? 0}/{row.progress?.attempts ?? 0} Correct · {pct}% · Next:{' '}
                                    {row.progress?.nextDueAt
                                      ? new Date(row.progress.nextDueAt).toLocaleDateString()
                                      : 'N/A'}
                                  </p>
                                </div>
                                <div className="flex shrink-0 flex-col items-end gap-1.5">
                                  <span className={`text-sm font-extrabold tabular-nums ${st.text}`}>{pct}%</span>
                                  <button
                                    type="button"
                                    onClick={() => startTopicQuiz(row.lessonId, row.topicId)}
                                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-800 hover:bg-slate-100"
                                  >
                                    Practice
                                  </button>
                                </div>
                              </div>
                              <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className={`h-full rounded-full transition-all ${st.bar}`}
                                  style={{ width: `${Math.max(2, Math.min(100, pct))}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <A4DocumentPreviewModal
        isOpen={Boolean(resultPdfScope)}
        onClose={() => setResultPdfScope(null)}
        title={resultPdfScope === 'WRONG' ? 'Wrong Questions A4 Sheet' : 'Quiz Result A4 Sheet'}
        items={resultPdfItems}
        meta={resultPdfMeta}
        initialFontSizePx={9.0}
        initialDensity="compact"
        initialTwoColumn={false}
      />
    </div>
  );
};

export default SelfStudyScreen;
