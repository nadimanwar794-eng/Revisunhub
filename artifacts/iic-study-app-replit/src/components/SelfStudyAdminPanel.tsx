import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Check,
  Copy,
  Download,
  FileJson,
  FileText,
  FolderPlus,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  exportSelfStudyLessonJson,
  formatSelfStudyExplanationHtml,
  formatSelfStudyQuestionHtml,
  parseSelfStudyInput,
  SELF_STUDY_SAMPLE_JSON,
  type ParsedSelfStudyResult,
  type SelfStudyLesson,
} from '../utils/selfStudyParser';
import { renderMathInText } from '../utils/mathUtils';
import {
  DEFAULT_SELF_STUDY_CONFIG,
  deleteSelfStudyLesson,
  loadSelfStudyIndex,
  loadSelfStudyLesson,
  normalizeSelfStudyConfig,
  saveSelfStudyIndex,
  saveSelfStudyLesson,
  type SelfStudyConfig,
  type SelfStudyIndex,
  type SelfStudyLessonMeta,
  type SelfStudySubject,
} from '../utils/selfStudyStore';

interface SelfStudyAdminPanelProps {
  onBack: () => void;
  onVisibilityChange?: (enabled: boolean) => void;
  initialEnabled?: boolean;
}

export const SelfStudyAdminPanel: React.FC<SelfStudyAdminPanelProps> = ({
  onBack,
  onVisibilityChange,
  initialEnabled,
}) => {
  const [index, setIndex] = useState<SelfStudyIndex>({
    enabled: Boolean(initialEnabled),
    subjects: [],
    lessons: [],
    config: DEFAULT_SELF_STUDY_CONFIG,
    updatedAt: '',
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingRules, setSavingRules] = useState(false);
  const [showRulesPanel, setShowRulesPanel] = useState(false);
  const [showParsedPreview, setShowParsedPreview] = useState(false);
  const [rulesDraft, setRulesDraft] = useState<SelfStudyConfig>(DEFAULT_SELF_STUDY_CONFIG);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Subject management
  const [newSubjectName, setNewSubjectName] = useState('');
  const [confirmDeleteSubjectId, setConfirmDeleteSubjectId] = useState<string | null>(null);

  // Lesson create/edit form
  const [editingLessonId, setEditingLessonId] = useState<string | null>(null);
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [lessonTitle, setLessonTitle] = useState('');
  const [rawContent, setRawContent] = useState('');
  const [inputMode, setInputMode] = useState<'RAW' | 'JSON'>('RAW');
  const [copiedTemplate, setCopiedTemplate] = useState(false);
  const [saveMode, setSaveMode] = useState<'REPLACE' | 'APPEND'>('REPLACE');
  const [filterSubjectId, setFilterSubjectId] = useState('ALL');
  const [confirmDeleteLessonId, setConfirmDeleteLessonId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const jsonFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    loadSelfStudyIndex()
      .then((loaded) => {
        if (!active) return;
        setIndex(loaded);
        setRulesDraft(normalizeSelfStudyConfig(loaded.config));
        if (loaded.subjects.length > 0) {
          setSelectedSubjectId((prev) => prev || loaded.subjects[0].id);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const parsed: ParsedSelfStudyResult = useMemo(
    () => parseSelfStudyInput(rawContent),
    [rawContent],
  );

  const filteredLessons = useMemo(() => {
    if (filterSubjectId === 'ALL') return index.lessons;
    return index.lessons.filter((l) => l.subjectId === filterSubjectId);
  }, [index.lessons, filterSubjectId]);

  const notify = (kind: 'ok' | 'err', text: string) => {
    setStatusMsg({ kind, text });
    window.setTimeout(() => {
      setStatusMsg((cur) => (cur?.text === text ? null : cur));
    }, 4500);
  };

  const handleTogglePublic = async () => {
    const nextEnabled = !index.enabled;
    const nextIndex: SelfStudyIndex = { ...index, enabled: nextEnabled };
    setIndex(nextIndex);
    const ok = await saveSelfStudyIndex(nextIndex);
    onVisibilityChange?.(nextEnabled);
    notify(
      ok ? 'ok' : 'err',
      nextEnabled
        ? 'Self Study ab sabhi students / friends ko dikhega (ON).'
        : 'Self Study ab sirf Admin ko dikhega (OFF).',
    );
  };

  const handleSaveRules = async () => {
    setSavingRules(true);
    try {
      const normalized = normalizeSelfStudyConfig(rulesDraft);
      setRulesDraft(normalized);
      const nextIndex: SelfStudyIndex = { ...index, config: normalized };
      setIndex(nextIndex);
      const ok = await saveSelfStudyIndex(nextIndex);
      notify(
        ok ? 'ok' : 'err',
        ok
          ? 'Self Study rules & repeat days save ho gaye.'
          : 'Local save hua; cloud sync pending.',
      );
    } finally {
      setSavingRules(false);
    }
  };

  const handleResetRules = () => {
    setRulesDraft(DEFAULT_SELF_STUDY_CONFIG);
  };

  const handleAddSubject = async () => {
    const name = newSubjectName.trim();
    if (!name) return;
    if (index.subjects.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
      notify('err', `"${name}" subject pehle se saved hai.`);
      return;
    }
    const newSub: SelfStudySubject = {
      id: `sub_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      createdAt: new Date().toISOString(),
    };
    const nextIndex: SelfStudyIndex = {
      ...index,
      subjects: [...index.subjects, newSub],
    };
    setIndex(nextIndex);
    setSelectedSubjectId(newSub.id);
    setNewSubjectName('');
    const ok = await saveSelfStudyIndex(nextIndex);
    notify(ok ? 'ok' : 'err', ok ? `Subject "${name}" save ho gaya.` : 'Local save hua, cloud sync pending.');
  };

  const handleDeleteSubject = async (subId: string) => {
    const hasLessons = index.lessons.some((l) => l.subjectId === subId);
    if (hasLessons) {
      notify('err', 'Is subject ke lessons pehle delete karein.');
      setConfirmDeleteSubjectId(null);
      return;
    }
    const nextSubjects = index.subjects.filter((s) => s.id !== subId);
    const nextIndex: SelfStudyIndex = { ...index, subjects: nextSubjects };
    setIndex(nextIndex);
    setConfirmDeleteSubjectId(null);
    if (selectedSubjectId === subId) {
      setSelectedSubjectId(nextSubjects[0]?.id || '');
    }
    await saveSelfStudyIndex(nextIndex);
    notify('ok', 'Subject hata diya gaya.');
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isJson = /\.json$/i.test(file.name) || file.type === 'application/json';
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setRawContent(content);
      if (isJson || content.trim().startsWith('{') || content.trim().startsWith('[')) {
        setInputMode('JSON');
      }
      if (!lessonTitle.trim()) {
        setLessonTitle(file.name.replace(/\.(json|txt|md)$/i, '').replace(/[_-]+/g, ' ').trim());
      }
      notify('ok', `File "${file.name}" load ho gayi — preview check karke Save karein.`);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleDownloadSampleJson = () => {
    const blob = new Blob([SELF_STUDY_SAMPLE_JSON], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'self_study_sample_8types.json';
    a.click();
    URL.revokeObjectURL(url);
    notify('ok', 'Sample JSON file download ho gayi.');
  };

  const handleCopyJsonTemplate = async () => {
    try {
      await navigator.clipboard.writeText(SELF_STUDY_SAMPLE_JSON);
      setCopiedTemplate(true);
      notify('ok', 'JSON template copy ho gaya — AI me paste karke MCQs banwa sakte hain.');
      window.setTimeout(() => setCopiedTemplate(false), 2200);
    } catch {
      setRawContent(SELF_STUDY_SAMPLE_JSON);
      setInputMode('JSON');
      notify('ok', 'Sample JSON niche box me load ho gaya hai.');
    }
  };

  const resetForm = () => {
    setEditingLessonId(null);
    setLessonTitle('');
    setRawContent('');
    setSaveMode('REPLACE');
  };

  const handleSaveLesson = async () => {
    const sub = index.subjects.find((s) => s.id === selectedSubjectId);
    if (!sub) {
      notify('err', 'Pehle upar Subject add karke select karein.');
      return;
    }
    const title = lessonTitle.trim();
    if (!title) {
      notify('err', 'Lesson Name likhein.');
      return;
    }
    if (parsed.topics.length === 0 || (parsed.totalMcqs === 0 && parsed.notesCount === 0)) {
      notify('err', 'Valid <TOPIC:...> MCQs ya JSON paste karein.');
      return;
    }

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      let finalTopics = parsed.topics;
      let createdAt = nowIso;
      const lessonId = editingLessonId || `les_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

      if (editingLessonId) {
        const existing = await loadSelfStudyLesson(editingLessonId);
        if (existing) {
          createdAt = existing.createdAt;
          if (saveMode === 'APPEND') {
            const byTitle = new Map(existing.topics.map((t) => [t.title.trim().toLowerCase(), { ...t, mcqs: [...t.mcqs] }]));
            for (const incoming of parsed.topics) {
              const k = incoming.title.trim().toLowerCase();
              const prev = byTitle.get(k);
              if (prev) {
                const seenQ = new Set(prev.mcqs.map((q) => q.question.trim().toLowerCase()));
                for (const q of incoming.mcqs) {
                  if (!seenQ.has(q.question.trim().toLowerCase())) {
                    prev.mcqs.push(q);
                    seenQ.add(q.question.trim().toLowerCase());
                  }
                }
                if (incoming.noteHtml) prev.noteHtml = incoming.noteHtml;
              } else {
                byTitle.set(k, incoming);
              }
            }
            finalTopics = Array.from(byTitle.values());
          }
        }
      }

      const lessonObj: SelfStudyLesson = {
        id: lessonId,
        subjectId: sub.id,
        subjectName: sub.name,
        title,
        topics: finalTopics,
        totalMcqs: finalTopics.reduce((s, t) => s + t.mcqs.length, 0),
        hasNotes: finalTopics.some((t) => Boolean(t.noteHtml)),
        createdAt,
        updatedAt: nowIso,
      };

      const { ok, nextIndex } = await saveSelfStudyLesson(index, lessonObj);
      setIndex(nextIndex);
      notify(
        ok ? 'ok' : 'err',
        ok
          ? `"${title}" save ho gaya (${lessonObj.topics.length} Topics · ${lessonObj.totalMcqs} MCQs).`
          : 'Local save hua; cloud sync me error aaya.',
      );
      resetForm();
    } finally {
      setSaving(false);
    }
  };

  const handleEditLesson = async (meta: SelfStudyLessonMeta) => {
    setEditingLessonId(meta.id);
    setSelectedSubjectId(meta.subjectId);
    setLessonTitle(meta.title);
    setSaveMode('APPEND');
    const existing = await loadSelfStudyLesson(meta.id);
    if (existing) {
      setRawContent('');
      notify(
        'ok',
        `Editing "${meta.title}" (${existing.totalMcqs} Qs). Naye topics/MCQs paste karke Append ya Replace karein.`,
      );
    }
  };

  const handleExportJson = async (meta: SelfStudyLessonMeta) => {
    const lesson = await loadSelfStudyLesson(meta.id);
    if (!lesson) {
      notify('err', 'Lesson load nahi ho saka.');
      return;
    }
    const json = exportSelfStudyLessonJson(lesson);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${meta.subjectName}_${meta.title}`.replace(/[^A-Za-z0-9\u0900-\u097F_-]+/g, '_') + '.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDeleteLesson = async (lessonId: string) => {
    const nextIndex = await deleteSelfStudyLesson(index, lessonId);
    setIndex(nextIndex);
    setConfirmDeleteLessonId(null);
    if (editingLessonId === lessonId) resetForm();
    notify('ok', 'Lesson delete ho gaya.');
  };

  if (loading) {
    return (
      <div className="flex min-h-[320px] items-center justify-center rounded-2xl border border-slate-200 bg-white p-8">
        <Loader2 className="animate-spin text-teal-600" size={26} />
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Header + ON/OFF Toggle */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
          >
            <ArrowLeft size={18} />
          </button>
          <div>
            <h2 className="text-lg font-extrabold tracking-tight text-slate-900">
              Self Study Manager
            </h2>
            <p className="text-xs text-slate-500">
              {index.subjects.length} Subjects · {index.lessons.length} Lessons ·{' '}
              {index.lessons.reduce((s, l) => s + l.totalMcqs, 0)} MCQs
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleTogglePublic}
          className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border px-4 py-2 text-xs font-bold transition ${
            index.enabled
              ? 'border-teal-700 bg-teal-600 text-white hover:bg-teal-700'
              : 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          <span>{index.enabled ? 'Public: ON (Sabke Liye)' : 'Public: OFF (Sirf Admin)'}</span>
        </button>
      </div>

      {statusMsg && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold ${
            statusMsg.kind === 'ok'
              ? 'border-teal-200 bg-teal-50 text-teal-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          {statusMsg.kind === 'ok' ? <Check size={15} /> : <AlertTriangle size={15} />}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* Revision Rules & Repeat Days (Revision Hub style) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <SlidersHorizontal size={16} className="text-teal-600" />
              <span>Revision Rules &amp; Repeat Days</span>
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
              Weak ≤{rulesDraft.thresholds.weakMax}% · Avg {rulesDraft.thresholds.weakMax + 1}–{rulesDraft.thresholds.strongMin - 1}% · Strong {rulesDraft.thresholds.strongMin}–{Math.max(rulesDraft.thresholds.strongMin, rulesDraft.thresholds.masteryMin - 1)}% · Master {rulesDraft.thresholds.masteryMin}%+ ({rulesDraft.masteryRequiredCount}×)
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowRulesPanel((v) => !v)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            {showRulesPanel ? 'Hide Settings' : 'Edit Rules & Days'}
          </button>
        </div>

        {showRulesPanel && (
          <div className="mt-4 space-y-4 border-t border-slate-100 pt-4">
            {/* Thresholds */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-600">
                  Weak % (max)
                </label>
                <input
                  type="number"
                  min={10}
                  max={80}
                  value={rulesDraft.thresholds.weakMax}
                  onChange={(e) =>
                    setRulesDraft((prev) => ({
                      ...prev,
                      thresholds: { ...prev.thresholds, weakMax: Number(e.target.value) },
                    }))
                  }
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-900 outline-none focus:border-teal-500 focus:bg-white"
                />
                <span className="mt-1 block text-[10px] font-medium text-rose-600 tabular-nums">
                  0–{rulesDraft.thresholds.weakMax}% Weak
                </span>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-600">
                  Strong % (min)
                </label>
                <input
                  type="number"
                  min={20}
                  max={95}
                  value={rulesDraft.thresholds.strongMin}
                  onChange={(e) =>
                    setRulesDraft((prev) => ({
                      ...prev,
                      thresholds: { ...prev.thresholds, strongMin: Number(e.target.value) },
                    }))
                  }
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-900 outline-none focus:border-teal-500 focus:bg-white"
                />
                <span className="mt-1 block text-[10px] font-medium text-amber-600 tabular-nums">
                  {rulesDraft.thresholds.weakMax + 1}–{rulesDraft.thresholds.strongMin - 1}% Average
                </span>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-600">
                  Master % (min)
                </label>
                <input
                  type="number"
                  min={50}
                  max={100}
                  value={rulesDraft.thresholds.masteryMin}
                  onChange={(e) =>
                    setRulesDraft((prev) => ({
                      ...prev,
                      thresholds: { ...prev.thresholds, masteryMin: Number(e.target.value) },
                    }))
                  }
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-900 outline-none focus:border-teal-500 focus:bg-white"
                />
                <span className="mt-1 block text-[10px] font-medium text-emerald-600 tabular-nums">
                  {rulesDraft.thresholds.strongMin}–{Math.max(rulesDraft.thresholds.strongMin, rulesDraft.thresholds.masteryMin - 1)}% Strong
                </span>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-600">
                  Master Count
                </label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={rulesDraft.masteryRequiredCount}
                  onChange={(e) =>
                    setRulesDraft((prev) => ({
                      ...prev,
                      masteryRequiredCount: Number(e.target.value),
                    }))
                  }
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-900 outline-none focus:border-teal-500 focus:bg-white"
                />
                <span className="mt-1 block text-[10px] font-medium text-blue-600 tabular-nums">
                  {rulesDraft.masteryRequiredCount} baar {rulesDraft.thresholds.masteryMin}%+ lane par
                </span>
              </div>
            </div>

            {/* Repeat Days Cards */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {([
                { key: 'weak', title: 'Weak Topic', box: 'border-rose-200 bg-rose-50', label: 'text-rose-700', noteLabel: 'Notes repeat (days)', mcqLabel: 'MCQ repeat (days)' },
                { key: 'average', title: 'Average Topic', box: 'border-amber-200 bg-amber-50', label: 'text-amber-700', noteLabel: 'Notes repeat (days)', mcqLabel: 'MCQ repeat (days)' },
                { key: 'strong', title: 'Strong Topic', box: 'border-emerald-200 bg-emerald-50', label: 'text-emerald-700', noteLabel: 'Notes repeat (days)', mcqLabel: 'MCQ repeat (days)' },
                { key: 'mastered', title: 'Master Topic', box: 'border-blue-200 bg-blue-50', label: 'text-blue-700', noteLabel: 'Notes repeat (days)', mcqLabel: 'MCQ repeat (days)' },
              ] as const).map((card) => (
                <div key={card.key} className={`rounded-xl border p-3 ${card.box}`}>
                  <p className={`mb-2 text-[10px] font-extrabold uppercase ${card.label}`}>
                    {card.title}
                  </p>
                  <label className="block text-[10px] font-semibold text-slate-600">
                    {card.noteLabel}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={rulesDraft.intervalsDays[card.key].noteDays}
                    onChange={(e) =>
                      setRulesDraft((prev) => ({
                        ...prev,
                        intervalsDays: {
                          ...prev.intervalsDays,
                          [card.key]: {
                            ...prev.intervalsDays[card.key],
                            noteDays: Number(e.target.value),
                          },
                        },
                      }))
                    }
                    className="mb-2 mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm font-semibold text-slate-900"
                  />
                  <label className="block text-[10px] font-semibold text-slate-600">
                    {card.mcqLabel}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={rulesDraft.intervalsDays[card.key].mcqDays}
                    onChange={(e) =>
                      setRulesDraft((prev) => ({
                        ...prev,
                        intervalsDays: {
                          ...prev.intervalsDays,
                          [card.key]: {
                            ...prev.intervalsDays[card.key],
                            mcqDays: Number(e.target.value),
                          },
                        },
                      }))
                    }
                    className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm font-semibold text-slate-900"
                  />
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleResetRules}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw size={13} />
                <span>Default (40/60/80/90×2)</span>
              </button>
              <button
                type="button"
                disabled={savingRules}
                onClick={handleSaveRules}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-60"
              >
                {savingRules ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                <span>{savingRules ? 'Saving...' : 'Save Rules'}</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Step 1: One-Time Subject Manager */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-2">
          <FolderPlus size={16} className="text-teal-600" />
          <h3 className="text-sm font-bold text-slate-900">1. Subjects (Ek Baar Add Karein)</h3>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Ek baar subject save ho jane ke baad MCQ dalte waqt bas dropdown se select karein.
        </p>

        <div className="mt-3 flex flex-wrap gap-2">
          <input
            type="text"
            value={newSubjectName}
            onChange={(e) => setNewSubjectName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddSubject();
              }
            }}
            placeholder="e.g. Chemistry, History, Polity, GK"
            className="min-w-[200px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-teal-500 focus:bg-white"
          />
          <button
            type="button"
            onClick={handleAddSubject}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Plus size={15} />
            <span>Add Subject</span>
          </button>
        </div>

        {index.subjects.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {index.subjects.map((sub) => {
              const count = index.lessons.filter((l) => l.subjectId === sub.id).length;
              const confirming = confirmDeleteSubjectId === sub.id;
              return (
                <div
                  key={sub.id}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                >
                  <span>{sub.name}</span>
                  <span className="text-[11px] font-medium text-slate-400 tabular-nums">({count})</span>
                  {confirming ? (
                    <button
                      type="button"
                      onClick={() => handleDeleteSubject(sub.id)}
                      className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white"
                    >
                      Confirm
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteSubjectId(sub.id)}
                      aria-label={`Delete ${sub.name}`}
                      className="text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Step 2: Lesson + Raw <TOPIC:...> / JSON Paste */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpen size={16} className="text-teal-600" />
            <h3 className="text-sm font-bold text-slate-900">
              {editingLessonId ? '2. Update Lesson' : '2. Add New Lesson'}
            </h3>
          </div>
          {editingLessonId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs font-semibold text-slate-500 hover:text-slate-900 underline"
            >
              Cancel Edit
            </button>
          )}
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Subject Select Karein</label>
            <select
              value={selectedSubjectId}
              onChange={(e) => setSelectedSubjectId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-teal-500 focus:bg-white"
            >
              {index.subjects.length === 0 ? (
                <option value="">Pehle Subject add karein</option>
              ) : (
                index.subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Lesson Name</label>
            <input
              type="text"
              value={lessonTitle}
              onChange={(e) => setLessonTitle(e.target.value)}
              placeholder="e.g. रासायनिक अभिक्रियाएँ एवं समीकरण"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-teal-500 focus:bg-white"
            />
          </div>
        </div>

        {editingLessonId && (
          <div className="mt-3 flex items-center gap-2 text-xs">
            <span className="font-semibold text-slate-600">Save mode:</span>
            <button
              type="button"
              onClick={() => setSaveMode('APPEND')}
              className={`rounded-lg border px-2.5 py-1 font-semibold ${
                saveMode === 'APPEND'
                  ? 'border-teal-600 bg-teal-50 text-teal-800'
                  : 'border-slate-200 bg-white text-slate-600'
              }`}
            >
              Append (Jodein)
            </button>
            <button
              type="button"
              onClick={() => setSaveMode('REPLACE')}
              className={`rounded-lg border px-2.5 py-1 font-semibold ${
                saveMode === 'REPLACE'
                  ? 'border-teal-600 bg-teal-50 text-teal-800'
                  : 'border-slate-200 bg-white text-slate-600'
              }`}
            >
              Replace (Poora Badlein)
            </button>
          </div>
        )}

        <div className="mt-3 space-y-2.5">
          {/* Input Mode Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5">
              <button
                type="button"
                onClick={() => setInputMode('RAW')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  inputMode === 'RAW'
                    ? 'bg-white text-teal-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText size={13} />
                <span>Raw Text</span>
              </button>
              <button
                type="button"
                onClick={() => setInputMode('JSON')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  inputMode === 'JSON'
                    ? 'bg-white text-teal-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileJson size={13} />
                <span>JSON File / Paste</span>
              </button>
            </div>

            {inputMode === 'RAW' ? (
              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.txt,.md"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Upload size={13} />
                  <span>Upload .txt / .json</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  ref={jsonFileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => jsonFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs font-bold text-teal-800 hover:bg-teal-100"
                >
                  <Upload size={13} />
                  <span>Upload .json File</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSampleJson}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download size={13} />
                  <span>Sample JSON</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyJsonTemplate}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {copiedTemplate ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                  <span>{copiedTemplate ? 'Copied!' : 'Copy Format'}</span>
                </button>
              </div>
            )}
          </div>

          {inputMode === 'JSON' && (
            <div className="rounded-xl border border-teal-100 bg-teal-50/60 px-3 py-2 text-[11px] leading-relaxed text-teal-900">
              <span className="font-bold">JSON Mode:</span> Seedha <code className="rounded bg-white px-1 py-0.5 font-mono text-[10px]">.json</code> file upload karein ya JSON paste karein. Supported keys:{' '}
              <code className="font-mono text-[10px]">topics[]</code>, <code className="font-mono text-[10px]">questions[]</code>, <code className="font-mono text-[10px]">passage</code>, <code className="font-mono text-[10px]">statements[]</code>, <code className="font-mono text-[10px]">matchColumns</code>, <code className="font-mono text-[10px]">options</code> (<code className="font-mono text-[10px]">[]</code> ya <code className="font-mono text-[10px]">{'{A,B,C,D}'}</code>), <code className="font-mono text-[10px]">correctAnswer</code>, <code className="font-mono text-[10px]">explanation</code>.
            </div>
          )}

          <textarea
            rows={inputMode === 'JSON' ? 9 : 7}
            value={rawContent}
            onChange={(e) => setRawContent(e.target.value)}
            placeholder={
              inputMode === 'JSON'
                ? `{\n  "topics": [\n    {\n      "title": "Topic Name",\n      "mcqs": [\n        {\n          "question": "प्रश्न...",\n          "options": ["विकल्प A", "विकल्प B", "विकल्प C", "विकल्प D"],\n          "correctAnswer": "B",\n          "explanation": "व्याख्या..."\n        }\n      ]\n    }\n  ]\n}`
                : `Q1. ... A) ... B) ... C) ... D) ... Answer: B Explanation: ...\n\nSupports: <TOPIC:...>, <PASSAGE>...</PASSAGE>, सूची-I | सूची-II, अभिकथन (A): / कारण (R):, कथन I/II, $math$ formulas & JSON`
            }
            className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-900 outline-none focus:border-teal-500 focus:bg-white"
          />
        </div>

        {/* Live Parse Preview */}
        {rawContent.trim() && (
          <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-900 tabular-nums">
                Detected ({parsed.format}): {parsed.topics.length} Topics · {parsed.totalMcqs} MCQs · {parsed.notesCount} Notes
              </span>
              <div className="flex items-center gap-2">
                {parsed.warnings.length > 0 && (
                  <span className="font-semibold text-amber-700">
                    {parsed.warnings.length} warning(s)
                  </span>
                )}
                {parsed.totalMcqs > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowParsedPreview((v) => !v)}
                    className="rounded-lg border border-teal-200 bg-white px-2 py-0.5 text-[11px] font-bold text-teal-700 hover:bg-teal-50"
                  >
                    {showParsedPreview ? 'Hide Preview' : 'Preview MCQs'}
                  </button>
                )}
              </div>
            </div>

            {parsed.topics.length > 0 && (
              <div className="mt-2 max-h-36 space-y-1 overflow-y-auto pr-1">
                {parsed.topics.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 text-xs border border-slate-200/80"
                  >
                    <span className="truncate font-medium text-slate-800">{t.title}</span>
                    <span className="shrink-0 text-[11px] text-slate-500 tabular-nums">
                      {t.mcqs.length} Qs{t.noteHtml ? ' · Note' : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {showParsedPreview && parsed.totalMcqs > 0 && (
              <div className="mt-3 max-h-80 space-y-2.5 overflow-y-auto border-t border-slate-200 pt-3 pr-1">
                {parsed.topics.flatMap((t) => t.mcqs).slice(0, 12).map((q, idx) => (
                  <div
                    key={`${q.id}_pv_${idx}`}
                    className="rounded-xl border border-slate-200 bg-white p-3 text-xs space-y-2"
                  >
                    <div className="flex items-start gap-1.5">
                      <span className="shrink-0 rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-extrabold text-teal-700">
                        Q{idx + 1}
                      </span>
                      <div
                        className="min-w-0 flex-1 font-bold text-slate-900"
                        dangerouslySetInnerHTML={{ __html: formatSelfStudyQuestionHtml(q.question) }}
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                      {q.options.map((opt, oi) => (
                        <div
                          key={oi}
                          className={`rounded-lg border px-2 py-1 text-[11px] ${
                            oi === q.correctAnswer
                              ? 'border-emerald-300 bg-emerald-50 font-semibold text-emerald-900'
                              : 'border-slate-200 bg-slate-50 text-slate-700'
                          }`}
                        >
                          <span className="font-bold">{String.fromCharCode(65 + oi)}) </span>
                          <span dangerouslySetInnerHTML={{ __html: renderMathInText(opt) }} />
                        </div>
                      ))}
                    </div>
                    {q.explanation && (
                      <div
                        className="border-t border-slate-100 pt-1.5 text-[11px] leading-relaxed text-slate-600 space-y-0.5"
                        dangerouslySetInnerHTML={{ __html: formatSelfStudyExplanationHtml(q.explanation) }}
                      />
                    )}
                  </div>
                ))}
              </div>
            )}

            {parsed.warnings.length > 0 && (
              <ul className="mt-2 space-y-0.5 text-[11px] text-amber-800">
                {parsed.warnings.slice(0, 4).map((w, i) => (
                  <li key={i}>• {w}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="mt-4 flex justify-end">
          <button
            type="button"
            disabled={saving || index.subjects.length === 0 || !lessonTitle.trim() || parsed.topics.length === 0}
            onClick={handleSaveLesson}
            className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
            <span>{saving ? 'Saving...' : editingLessonId ? 'Update Lesson' : 'Save Lesson'}</span>
          </button>
        </div>
      </section>

      {/* Step 3: Saved Lessons List */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <FileText size={16} className="text-teal-600" />
            <span>Saved Lessons ({filteredLessons.length})</span>
          </h3>
          {index.subjects.length > 0 && (
            <select
              value={filterSubjectId}
              onChange={(e) => setFilterSubjectId(e.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 outline-none"
            >
              <option value="ALL">All Subjects</option>
              {index.subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {filteredLessons.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-5 text-center text-xs text-slate-500">
            Abhi koi Self Study lesson save nahi hua hai. Upar Subject add karke apna pehla lesson paste karein.
          </p>
        ) : (
          <div className="mt-3 divide-y divide-slate-100">
            {filteredLessons.map((les) => (
              <div
                key={les.id}
                className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 truncate">{les.title}</p>
                  <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                    {les.subjectName} · {les.topicCount} Topics · {les.totalMcqs} MCQs
                    {les.hasNotes ? ' · Notes Included' : ''}
                  </p>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleEditLesson(les)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Pencil size={12} />
                    <span>Add / Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportJson(les)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Download size={12} />
                    <span>JSON</span>
                  </button>
                  {confirmDeleteLessonId === les.id ? (
                    <button
                      type="button"
                      onClick={() => handleDeleteLesson(les.id)}
                      className="rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-bold text-white"
                    >
                      Confirm Delete
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteLessonId(les.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

export default SelfStudyAdminPanel;
