import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronRight,
  Clock,
  FileText,
  Layers,
  Loader2,
  Play,
  RotateCw,
  XCircle,
} from 'lucide-react';
import {
  sanitizeSelfStudyHtml,
  type SelfStudyLesson,
  type SelfStudyMcq,
  type SelfStudyTopic,
} from '../utils/selfStudyParser';
import {
  formatDueLabel,
  getSelfStudyProgressMap,
  loadSelfStudyIndex,
  loadSelfStudyLesson,
  makeSelfStudyTopicKey,
  markSelfStudyNoteRead,
  recordSelfStudyTopicAttempt,
  type SelfStudyIndex,
  type SelfStudyLessonMeta,
  type SelfStudyTopicProgress,
  type SelfStudyTopicStatus,
} from '../utils/selfStudyStore';

interface SelfStudyScreenProps {
  userId?: string;
  isAdmin?: boolean;
  onBack: () => void;
}

type HubTab = 'TODAY' | 'SUBJECTS' | 'STATS';
type StatFilter = 'ALL' | SelfStudyTopicStatus;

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
  status: SelfStudyTopicStatus;
  isDue: boolean;
}

const STATUS_STYLE: Record<SelfStudyTopicStatus, { label: string; text: string; bg: string }> = {
  NEW: { label: 'New', text: 'text-slate-600', bg: 'bg-slate-100' },
  WEAK: { label: 'Weak', text: 'text-rose-700', bg: 'bg-rose-50' },
  AVERAGE: { label: 'Average', text: 'text-amber-700', bg: 'bg-amber-50' },
  STRONG: { label: 'Strong', text: 'text-emerald-700', bg: 'bg-emerald-50' },
};

export const SelfStudyScreen: React.FC<SelfStudyScreenProps> = ({
  userId,
  isAdmin = false,
  onBack,
}) => {
  const [index, setIndex] = useState<SelfStudyIndex | null>(null);
  const [progressMap, setProgressMap] = useState<Record<string, SelfStudyTopicProgress>>(() =>
    getSelfStudyProgressMap(userId),
  );
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<HubTab>('TODAY');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('ALL');
  const [statFilter, setStatFilter] = useState<StatFilter>('ALL');

  // Active reader / quiz states
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [activeNote, setActiveNote] = useState<{
    lesson: SelfStudyLesson;
    topic: SelfStudyTopic;
  } | null>(null);
  const [activeQuiz, setActiveQuiz] = useState<{
    lesson: SelfStudyLesson;
    topic: SelfStudyTopic;
    questions: SelfStudyMcq[];
  } | null>(null);
  const [qIndex, setQIndex] = useState(0);
  const [selectedOpt, setSelectedOpt] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [score, setScore] = useState(0);
  const [wrongIds, setWrongIds] = useState<string[]>([]);
  const [quizResult, setQuizResult] = useState<{
    correct: number;
    total: number;
    updated: SelfStudyTopicProgress;
    wrongQuestions: SelfStudyMcq[];
  } | null>(null);

  useEffect(() => {
    let active = true;
    loadSelfStudyIndex()
      .then((idx) => {
        if (!active) return;
        setIndex(idx);
        setProgressMap(getSelfStudyProgressMap(userId));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId]);

  const allTopicRows = useMemo<TopicRowItem[]>(() => {
    if (!index) return [];
    const now = Date.now();
    const rows: TopicRowItem[] = [];
    for (const les of index.lessons) {
      for (const ts of les.topicsSummary || []) {
        const key = makeSelfStudyTopicKey(les.id, ts.id);
        const progress = progressMap[key];
        const status: SelfStudyTopicStatus = progress?.status || 'NEW';
        const isDue = !progress || progress.nextDueAt <= now || status === 'WEAK';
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
          progress,
          status,
          isDue,
        });
      }
    }
    return rows;
  }, [index, progressMap]);

  const stats = useMemo(() => {
    let weak = 0;
    let avg = 0;
    let strong = 0;
    let due = 0;
    for (const r of allTopicRows) {
      if (r.status === 'WEAK') weak++;
      else if (r.status === 'AVERAGE') avg++;
      else if (r.status === 'STRONG') strong++;
      if (r.isDue) due++;
    }
    return { weak, avg, strong, due, total: allTopicRows.length };
  }, [allTopicRows]);

  const dueQueue = useMemo(() => {
    const priority = (r: TopicRowItem) => {
      if (r.status === 'WEAK') return 0;
      if (r.status === 'AVERAGE' && r.isDue) return 1;
      if (r.status === 'NEW') return 2;
      if (r.isDue) return 3;
      return 4;
    };
    return [...allTopicRows]
      .sort((a, b) => priority(a) - priority(b) || (a.progress?.accuracy ?? 50) - (b.progress?.accuracy ?? 50))
      .filter((r) => r.isDue || r.status === 'NEW')
      .slice(0, 20);
  }, [allTopicRows]);

  const filteredStatRows = useMemo(() => {
    if (statFilter === 'ALL') return allTopicRows;
    return allTopicRows.filter((r) => r.status === statFilter);
  }, [allTopicRows, statFilter]);

  const filteredLessons = useMemo<SelfStudyLessonMeta[]>(() => {
    if (!index) return [];
    if (selectedSubjectId === 'ALL') return index.lessons;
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
      if (questions.length === 0) return;
      setActiveNote(null);
      setQuizResult(null);
      setQIndex(0);
      setSelectedOpt(null);
      setSubmitted(false);
      setScore(0);
      setWrongIds([]);
      setActiveQuiz({ lesson, topic, questions });
    } finally {
      setBusyKey(null);
    }
  };

  const handleMarkNoteReadAndStart = () => {
    if (!activeNote) return;
    markSelfStudyNoteRead(userId, {
      lessonId: activeNote.lesson.id,
      lessonTitle: activeNote.lesson.title,
      subjectId: activeNote.lesson.subjectId,
      subjectName: activeNote.lesson.subjectName,
      topicId: activeNote.topic.id,
      topicTitle: activeNote.topic.title,
    });
    setProgressMap(getSelfStudyProgressMap(userId));
    if (activeNote.topic.mcqs.length > 0) {
      startTopicQuiz(activeNote.lesson.id, activeNote.topic.id);
    } else {
      setActiveNote(null);
    }
  };

  const handleSubmitAnswer = () => {
    if (!activeQuiz || selectedOpt === null || submitted) return;
    const q = activeQuiz.questions[qIndex];
    setSubmitted(true);
    if (selectedOpt === q.correctAnswer) {
      setScore((s) => s + 1);
    } else {
      setWrongIds((prev) => [...prev, q.id]);
    }
  };

  const handleNextQuestion = () => {
    if (!activeQuiz) return;
    if (qIndex < activeQuiz.questions.length - 1) {
      setQIndex((i) => i + 1);
      setSelectedOpt(null);
      setSubmitted(false);
      return;
    }

    const total = activeQuiz.questions.length;
    const updated = recordSelfStudyTopicAttempt(userId, {
      lessonId: activeQuiz.lesson.id,
      lessonTitle: activeQuiz.lesson.title,
      subjectId: activeQuiz.lesson.subjectId,
      subjectName: activeQuiz.lesson.subjectName,
      topicId: activeQuiz.topic.id,
      topicTitle: activeQuiz.topic.title,
      hasNote: Boolean(activeQuiz.topic.noteHtml),
      sessionCorrect: score,
      sessionTotal: total,
      wrongMcqIds: wrongIds,
    });
    setProgressMap(getSelfStudyProgressMap(userId));
    setQuizResult({
      correct: score,
      total,
      updated,
      wrongQuestions: activeQuiz.questions.filter((q) => wrongIds.includes(q.id)),
    });
  };

  // ── Full-screen Note Reader Overlay ────────────────────────────────────────
  if (activeNote) {
    const safeHtml = sanitizeSelfStudyHtml(activeNote.topic.noteHtml || '');
    return (
      <div className="fixed inset-0 z-[120] flex flex-col bg-slate-50 text-slate-900">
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
            dangerouslySetInnerHTML={{ __html: safeHtml }}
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
                {activeNote.topic.mcqs.length > 0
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
    const q = activeQuiz.questions[qIndex];
    return (
      <div className="fixed inset-0 z-[120] flex flex-col bg-slate-50 text-slate-900">
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setActiveQuiz(null);
                setQuizResult(null);
              }}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            >
              <ArrowLeft size={18} />
            </button>
            <div className="min-w-0">
              <p className="truncate text-[11px] font-semibold text-teal-700">
                {activeQuiz.lesson.subjectName} · {activeQuiz.topic.title}
              </p>
              <p className="text-xs font-semibold text-slate-500 tabular-nums">
                {quizResult
                  ? 'Result Summary'
                  : `Q ${qIndex + 1} / ${activeQuiz.questions.length} · Score ${score}`}
              </p>
            </div>
          </div>
          {!quizResult && activeQuiz.topic.noteHtml && (
            <button
              type="button"
              onClick={() => {
                const { lesson, topic } = activeQuiz;
                setActiveQuiz(null);
                setActiveNote({ lesson, topic });
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <FileText size={13} />
              <span>Note</span>
            </button>
          )}
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-5">
          {quizResult ? (
            <div className="mx-auto max-w-xl space-y-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
                <p
                  className={`inline-block rounded-lg px-2.5 py-1 text-xs font-bold ${STATUS_STYLE[quizResult.updated.status].bg} ${STATUS_STYLE[quizResult.updated.status].text}`}
                >
                  {STATUS_STYLE[quizResult.updated.status].label} Topic
                </p>
                <h2 className="mt-3 text-3xl font-extrabold text-slate-950 tabular-nums">
                  {quizResult.correct} / {quizResult.total}
                </h2>
                <p className="mt-1 text-sm font-medium text-slate-600 tabular-nums">
                  Accuracy: {quizResult.updated.accuracy}% · Next Revision:{' '}
                  <span className="font-semibold text-teal-700">
                    {formatDueLabel(quizResult.updated.nextDueAt, quizResult.updated.status)}
                    {quizResult.updated.nextAction === 'NOTE' ? ' (Note + MCQ)' : ' (MCQ)'}
                  </span>
                </p>

                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {activeQuiz.topic.noteHtml && (
                    <button
                      type="button"
                      onClick={() => {
                        const { lesson, topic } = activeQuiz;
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
                  {quizResult.wrongQuestions.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        startTopicQuiz(
                          activeQuiz.lesson.id,
                          activeQuiz.topic.id,
                          quizResult.wrongQuestions.map((wq) => wq.id),
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-teal-700"
                    >
                      <RotateCw size={14} />
                      <span>Retry Wrong ({quizResult.wrongQuestions.length})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveQuiz(null);
                      setQuizResult(null);
                    }}
                    className="rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
                  >
                    Done
                  </button>
                </div>
              </div>

              {quizResult.wrongQuestions.length > 0 && (
                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  <h3 className="text-sm font-bold text-slate-900">
                    Wrong Questions Review ({quizResult.wrongQuestions.length})
                  </h3>
                  <div className="mt-3 space-y-3">
                    {quizResult.wrongQuestions.map((wq) => (
                      <div key={wq.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <p className="text-xs font-bold text-slate-900">{wq.question}</p>
                        <p className="mt-1.5 text-xs font-semibold text-emerald-700">
                          Correct: {String.fromCharCode(65 + wq.correctAnswer)}) {wq.options[wq.correctAnswer]}
                        </p>
                        {wq.explanation && (
                          <p className="mt-1 text-xs leading-relaxed text-slate-600">
                            {wq.explanation}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-5">
              <div className="mb-4 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full bg-teal-600 transition-all"
                  style={{ width: `${((qIndex + 1) / activeQuiz.questions.length) * 100}%` }}
                />
              </div>

              <h2 className="text-base font-bold leading-relaxed text-slate-950">{q.question}</h2>

              <div className="mt-4 space-y-2.5">
                {q.options.map((opt, idx) => {
                  const isSel = selectedOpt === idx;
                  const isRight = idx === q.correctAnswer;
                  let cls = 'border-slate-200 bg-white text-slate-800 hover:border-slate-300';
                  if (!submitted && isSel) cls = 'border-teal-600 bg-teal-50 text-teal-950 font-semibold';
                  else if (submitted && isRight) cls = 'border-emerald-500 bg-emerald-50 text-emerald-950 font-semibold';
                  else if (submitted && isSel && !isRight) cls = 'border-rose-400 bg-rose-50 text-rose-900 font-semibold';

                  return (
                    <button
                      key={`${q.id}_${idx}`}
                      type="button"
                      disabled={submitted}
                      onClick={() => setSelectedOpt(idx)}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-3 text-left text-sm transition ${cls}`}
                    >
                      <span className="flex items-start gap-2.5">
                        <span className="font-bold text-slate-500">{String.fromCharCode(65 + idx)}.</span>
                        <span>{opt}</span>
                      </span>
                      {submitted && isRight && <Check size={16} className="shrink-0 text-emerald-600" />}
                      {submitted && isSel && !isRight && <XCircle size={16} className="shrink-0 text-rose-500" />}
                    </button>
                  );
                })}
              </div>

              {submitted && q.explanation && (
                <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700">
                  <span className="font-bold text-slate-900">व्याख्या: </span>
                  {q.explanation}
                </div>
              )}

              <div className="mt-5">
                {!submitted ? (
                  <button
                    type="button"
                    disabled={selectedOpt === null}
                    onClick={handleSubmitAnswer}
                    className="w-full rounded-xl bg-teal-600 py-3 text-sm font-bold text-white transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                  >
                    Submit Answer
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleNextQuestion}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 py-3 text-sm font-bold text-white transition hover:bg-slate-800"
                  >
                    <span>
                      {qIndex < activeQuiz.questions.length - 1 ? 'Next Question' : 'Finish & Save Progress'}
                    </span>
                    <ChevronRight size={16} />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[110] flex flex-col bg-slate-50 text-slate-900">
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
                : 'Weak · Average · Strong & Smart Revision'}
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
          <div className="mx-auto max-w-3xl space-y-4 pb-10">
            {/* Compact Summary Metrics (tabular-nums) */}
            <div className="grid grid-cols-4 gap-2">
              {[
                { label: 'Due Today', value: stats.due, color: 'text-teal-700' },
                { label: 'Weak', value: stats.weak, color: 'text-rose-700' },
                { label: 'Average', value: stats.avg, color: 'text-amber-700' },
                { label: 'Strong', value: stats.strong, color: 'text-emerald-700' },
              ].map((m) => (
                <div key={m.label} className="rounded-xl border border-slate-200 bg-white p-3 text-center">
                  <p className={`text-xl font-extrabold tabular-nums ${m.color}`}>{m.value}</p>
                  <p className="mt-0.5 text-[11px] font-medium text-slate-500">{m.label}</p>
                </div>
              ))}
            </div>

            {/* Segmented Tab Bar */}
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-200/70 p-1">
              {([
                { id: 'TODAY', label: 'Today' },
                { id: 'SUBJECTS', label: 'Subjects' },
                { id: 'STATS', label: 'Weak / Stats' },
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
            {index.lessons.length === 0 && (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center">
                <Layers size={26} className="mx-auto text-slate-400" />
                <p className="mt-2 text-sm font-bold text-slate-800">Abhi koi lesson add nahi hai</p>
                <p className="mt-1 text-xs text-slate-500">
                  Admin Panel → Self Study me Subject banakar MCQs paste karein.
                </p>
              </div>
            )}

            {/* Tab 1: Today's Revision Queue */}
            {tab === 'TODAY' && index.lessons.length > 0 && (
              <div className="space-y-2.5">
                {dueQueue.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
                    <Check size={28} className="mx-auto text-emerald-600" />
                    <p className="mt-2 text-sm font-bold text-slate-900">Aaj ka sara revision complete!</p>
                    <p className="mt-1 text-xs text-slate-500">Subjects tab me jaakar koi bhi topic practice karein.</p>
                  </div>
                ) : (
                  dueQueue.map((row) => {
                    const st = STATUS_STYLE[row.status];
                    const nextAction = row.progress?.nextAction || (row.hasNote && row.status === 'WEAK' ? 'NOTE' : 'MCQ');
                    return (
                      <div
                        key={row.key}
                        className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <span className={`rounded px-1.5 py-0.5 font-bold ${st.bg} ${st.text}`}>
                              {st.label}
                            </span>
                            <span className="font-medium text-slate-500">
                              {row.subjectName} · {row.lessonTitle}
                            </span>
                          </div>
                          <h3 className="mt-1 text-sm font-bold text-slate-900">{row.topicTitle}</h3>
                          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                            {row.mcqCount} MCQs
                            {row.progress ? ` · ${row.progress.accuracy}% accuracy · ` : ' · '}
                            {row.progress ? formatDueLabel(row.progress.nextDueAt, row.status) : 'Start now'}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          {row.hasNote && (
                            <button
                              type="button"
                              disabled={busyKey === `${row.lessonId}::${row.topicId}::note`}
                              onClick={() => openTopicNote(row.lessonId, row.topicId)}
                              className={`inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                                nextAction === 'NOTE'
                                  ? 'border-teal-600 bg-teal-50 text-teal-800'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <FileText size={13} />
                              <span>Note</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyKey === `${row.lessonId}::${row.topicId}::mcq` || row.mcqCount === 0}
                            onClick={() => startTopicQuiz(row.lessonId, row.topicId)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-teal-700 disabled:bg-slate-300"
                          >
                            {busyKey === `${row.lessonId}::${row.topicId}::mcq` ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              <Play size={13} />
                            )}
                            <span>Practice</span>
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* Tab 2: Browse Subjects -> Lessons -> Topics */}
            {tab === 'SUBJECTS' && index.lessons.length > 0 && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedSubjectId('ALL')}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                      selectedSubjectId === 'ALL'
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    All ({index.lessons.length})
                  </button>
                  {index.subjects.map((sub) => {
                    const cnt = index.lessons.filter((l) => l.subjectId === sub.id).length;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => setSelectedSubjectId(sub.id)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                          selectedSubjectId === sub.id
                            ? 'border-teal-600 bg-teal-600 text-white'
                            : 'border-slate-200 bg-white text-slate-700'
                        }`}
                      >
                        {sub.name} ({cnt})
                      </button>
                    );
                  })}
                </div>

                {filteredLessons.map((les) => (
                  <div key={les.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                    <div className="border-b border-slate-100 bg-slate-50 px-4 py-3">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-teal-700">
                        {les.subjectName}
                      </p>
                      <h3 className="text-sm font-bold text-slate-900">{les.title}</h3>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {les.topicCount} Topics · {les.totalMcqs} MCQs
                      </p>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {(les.topicsSummary || []).map((ts) => {
                        const p = progressMap[makeSelfStudyTopicKey(les.id, ts.id)];
                        const st = STATUS_STYLE[p?.status || 'NEW'];
                        return (
                          <div
                            key={ts.id}
                            className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-900">{ts.title}</p>
                              <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 tabular-nums">
                                <span className={`rounded px-1.5 py-0.5 font-bold ${st.bg} ${st.text}`}>
                                  {st.label}
                                </span>
                                <span>{ts.mcqCount} MCQs</span>
                                {p && <span>· {p.accuracy}%</span>}
                                {p && <span>· {formatDueLabel(p.nextDueAt, p.status)}</span>}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {ts.hasNote && (
                                <button
                                  type="button"
                                  onClick={() => openTopicNote(les.id, ts.id)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  <FileText size={12} />
                                  <span>Note</span>
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={ts.mcqCount === 0}
                                onClick={() => startTopicQuiz(les.id, ts.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-700 disabled:bg-slate-300"
                              >
                                <Play size={12} />
                                <span>MCQ</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Tab 3: Weak / Average / Strong Stats */}
            {tab === 'STATS' && index.lessons.length > 0 && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  {(['ALL', 'WEAK', 'AVERAGE', 'STRONG', 'NEW'] as StatFilter[]).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setStatFilter(f)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                        statFilter === f
                          ? 'border-teal-600 bg-teal-600 text-white'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      {f === 'ALL' ? 'All' : STATUS_STYLE[f].label}
                    </button>
                  ))}
                </div>

                {filteredStatRows.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
                    Is category me abhi koi topic nahi hai.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                    {filteredStatRows.map((row) => {
                      const st = STATUS_STYLE[row.status];
                      return (
                        <div key={row.key} className="flex items-center justify-between gap-3 p-3.5">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-slate-900">{row.topicTitle}</p>
                            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 tabular-nums">
                              <span className={`rounded px-1.5 py-0.5 font-bold ${st.bg} ${st.text}`}>
                                {st.label}
                              </span>
                              <span>{row.subjectName}</span>
                              <span>·</span>
                              <span>
                                {row.progress ? `${row.progress.accuracy}% (${row.progress.correct}/${row.progress.attempts})` : 'Not tried'}
                              </span>
                              <span className="inline-flex items-center gap-0.5 text-teal-700">
                                <Clock size={10} />
                                {row.progress ? formatDueLabel(row.progress.nextDueAt, row.status) : 'Now'}
                              </span>
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => startTopicQuiz(row.lessonId, row.topicId)}
                            className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                          >
                            Practice
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default SelfStudyScreen;
