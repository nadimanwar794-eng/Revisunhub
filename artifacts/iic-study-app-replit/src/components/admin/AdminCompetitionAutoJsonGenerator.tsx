import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Sparkles,
  Zap,
  CheckCircle2,
  AlertCircle,
  Play,
  Square,
  RefreshCw,
  Eye,
  Search,
  CheckSquare,
  Square as UncheckedIcon,
  Layers,
  Database,
  Filter,
  Copy,
  Check,
  MessageSquareCode,
  ChevronDown,
  ChevronUp,
  X,
} from 'lucide-react';
import {
  clearDefaultBankMemoryCache,
  DEFAULT_BANK_UPDATED_EVENT,
  loadCustomZipBank,
  type SubjectQuestionBankPayload,
} from '../../services/defaultQuestionBank';
import { hapticLight, hapticStrong } from '../../utils/haptic';
import type { MCQItem } from '../../types';

interface ChapterCatalogItem {
  lessonKey: string;
  chapterNum: number;
  title: string;
  count: number;
}

interface SubjectCatalogItem {
  fileKey: string;
  subjectId: string;
  subjectNumber: number;
  subjectGroupHi: string;
  titleHi: string;
  titleEn: string;
  sectionId: 'gk' | 'gs' | 'math' | 'reasoning';
  totalChapters: number;
  totalMcqs: number;
  ready50Plus: number;
  chapters: ChapterCatalogItem[];
}

interface CatalogResponse {
  ok: boolean;
  geminiConfigured: boolean;
  totals: {
    subjects: number;
    chapters: number;
    mcqs: number;
    ready50Plus: number;
  };
  subjects: SubjectCatalogItem[];
  error?: string;
}

interface LogEntry {
  key: string;
  chapterTitle: string;
  status: 'success' | 'error' | 'skipped';
  added: number;
  totalInChapter: number;
  message: string;
  typeBreakdown?: Record<string, number>;
  previewItems?: MCQItem[];
}

interface Props {
  onPreviewQuestions: (title: string, questions: MCQItem[]) => void;
  onAlert?: (text: string, type?: 'success' | 'error') => void;
  onCatalogReady?: (totals: CatalogResponse['totals']) => void;
}

const TARGET_OPTIONS = [50, 55, 75, 100, 150, 200];

const FORMAT_LABELS: Record<string, string> = {
  DIRECT_MCQ: 'Direct',
  MULTI_STATEMENT: 'Statement',
  ASSERTION_REASON: 'A & R',
  MATCH_COLUMN: 'Match',
  CHRONOLOGICAL: 'Chrono',
  DATA_SUFFICIENCY: 'Data Suff.',
  CASE_STUDY: 'Case Study',
  NEGATIVE_NOT: 'Not/Neg',
};

const normCompStem = (text: string): string =>
  String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const AdminCompetitionAutoJsonGenerator: React.FC<Props> = ({
  onPreviewQuestions,
  onAlert,
  onCatalogReady,
}) => {
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [selectedSubjectKey, setSelectedSubjectKey] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'UNDER_50' | 'EMPTY' | 'READY_50'>('UNDER_50');
  const [searchQuery, setSearchQuery] = useState('');
  const [targetCount, setTargetCount] = useState<number>(55);

  // Key format: `${fileKey}::${lessonKey}`
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());

  // Queue execution state
  const [isRunning, setIsRunning] = useState(false);
  const stopRequestedRef = useRef(false);
  const [progressState, setProgressState] = useState<{
    currentIdx: number;
    total: number;
    currentTitle: string;
  } | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [previewMap, setPreviewMap] = useState<Record<string, { title: string; questions: MCQItem[] }>>({});

  // No-API-Key Chat Prompt Builder state
  const [promptBatchSize, setPromptBatchSize] = useState<number>(2);
  const [promptBatchKeys, setPromptBatchKeys] = useState<string[]>([]);
  const [showPromptBuilder, setShowPromptBuilder] = useState(false);
  const [copiedBatchIds, setCopiedBatchIds] = useState<Set<number>>(new Set());
  const [justCopiedBatchId, setJustCopiedBatchId] = useState<number | null>(null);
  const [expandedPromptBatches, setExpandedPromptBatches] = useState<Set<number>>(new Set());
  const [loadingPromptStems, setLoadingPromptStems] = useState(false);
  const [promptExistingStems, setPromptExistingStems] = useState<Record<string, string[]>>({});
  const promptPanelRef = useRef<HTMLDivElement | null>(null);

  const fetchCatalog = async (silent = false) => {
    if (!silent) setLoadingCatalog(true);
    setCatalogError(null);
    try {
      const res = await fetch('/api/competition-bank/catalog');
      const data = (await res.json()) as CatalogResponse;
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'कैटलॉग लोड करने में समस्या आई');
      }
      setCatalog(data);
      if (data?.totals) onCatalogReady?.(data.totals);
    } catch (err: any) {
      setCatalogError(err?.message || 'सर्वर से डेटा लोड नहीं हो सका');
    } finally {
      setLoadingCatalog(false);
    }
  };

  useEffect(() => {
    fetchCatalog();
  }, []);

  const flattenedChapters = useMemo(() => {
    if (!catalog?.subjects) return [];
    const list: Array<
      ChapterCatalogItem & {
        compositeKey: string;
        fileKey: string;
        subjectTitleHi: string;
        subjectGroupHi: string;
      }
    > = [];

    for (const sub of catalog.subjects) {
      if (selectedSubjectKey !== 'ALL' && sub.fileKey !== selectedSubjectKey) continue;
      for (const ch of sub.chapters) {
        if (statusFilter === 'UNDER_50' && ch.count >= 50) continue;
        if (statusFilter === 'READY_50' && ch.count < 50) continue;
        if (statusFilter === 'EMPTY' && ch.count > 0) continue;

        if (searchQuery.trim()) {
          const needle = searchQuery.toLowerCase();
          const hit =
            ch.title.toLowerCase().includes(needle) ||
            ch.lessonKey.toLowerCase().includes(needle) ||
            sub.titleHi.toLowerCase().includes(needle);
          if (!hit) continue;
        }

        list.push({
          ...ch,
          compositeKey: `${sub.fileKey}::${ch.lessonKey}`,
          fileKey: sub.fileKey,
          subjectTitleHi: sub.titleHi,
          subjectGroupHi: sub.subjectGroupHi,
        });
      }
    }
    return list;
  }, [catalog, selectedSubjectKey, statusFilter, searchQuery]);

  const toggleSelectKey = (compositeKey: string) => {
    hapticLight();
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(compositeKey)) next.delete(compositeKey);
      else next.add(compositeKey);
      return next;
    });
  };

  const handleQuickSelectNext = (limit: number) => {
    hapticLight();
    const candidates = flattenedChapters.filter((ch) => ch.count < targetCount).slice(0, limit);
    setSelectedKeys(new Set(candidates.map((c) => c.compositeKey)));
    onAlert?.(`⚡ ${candidates.length} अध्याय (लक्ष्य < ${targetCount} MCQs) चयनित किए गए।`, 'success');
  };

  const handleClearSelection = () => {
    hapticLight();
    setSelectedKeys(new Set());
  };

  const copyTextSafely = async (text: string): Promise<boolean> => {
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fallback below for mobile Chrome / iframe restrictions
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '0';
      ta.style.left = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  };

  const handleOpenPromptBuilder = async () => {
    const keys = Array.from(selectedKeys);
    if (keys.length === 0) {
      onAlert?.('कृपया पहले कम से कम 1 अध्याय चुनें।', 'error');
      return;
    }
    hapticStrong();
    setLoadingPromptStems(true);

    try {
      const uniqueFileKeys = Array.from(
        new Set(keys.map((k) => k.split('::')[0]).filter(Boolean))
      );
      const builtInByFile: Record<string, SubjectQuestionBankPayload> = {};
      const [customZip] = await Promise.all([
        loadCustomZipBank().catch(() => null),
        Promise.all(
          uniqueFileKeys.map(async (fk) => {
            try {
              const res = await fetch(`/data/mcq-bank/${fk}.json?t=${Date.now()}`);
              if (!res.ok) return;
              const ct = (res.headers.get('content-type') || '').toLowerCase();
              if (ct.includes('text/html')) return;
              const payload = (await res.json()) as SubjectQuestionBankPayload;
              if (payload && payload.lessons) builtInByFile[fk] = payload;
            } catch {
              // ignore fetch failure
            }
          })
        ),
      ]);

      const stemUpdates: Record<string, string[]> = {};
      keys.forEach((compKey) => {
        const [fk, lk] = compKey.split('::');
        if (!fk || !lk) return;
        const seen = new Set<string>();
        const stems: string[] = [];
        const collectArr = (arr?: any[]) => {
          if (!Array.isArray(arr)) return;
          arr.forEach((t) => {
            const clean = String(t?.[1] || '').replace(/\s+/g, ' ').trim();
            const norm = normCompStem(clean);
            if (!norm || seen.has(norm)) return;
            seen.add(norm);
            stems.push(clean.length > 95 ? `${clean.slice(0, 95)}...` : clean);
          });
        };
        collectArr(customZip?.files?.[fk]?.lessons?.[lk]);
        collectArr(builtInByFile[fk]?.lessons?.[lk]);
        stemUpdates[compKey] = stems;
      });

      setPromptExistingStems((prev) => ({ ...prev, ...stemUpdates }));
    } finally {
      setLoadingPromptStems(false);
      setPromptBatchKeys(keys);
      setCopiedBatchIds(new Set());
      setJustCopiedBatchId(null);
      setShowPromptBuilder(true);
      setTimeout(() => {
        promptPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    }
  };

  const chatPromptBatches = useMemo(() => {
    if (!showPromptBuilder || promptBatchKeys.length === 0 || !catalog?.subjects) return [];

    const lookup = new Map<
      string,
      {
        fileKey: string;
        subjectId: string;
        sectionId: string;
        titleHi: string;
        titleEn: string;
        lessonKey: string;
        chapterTitle: string;
        currentCount: number;
      }
    >();

    for (const sub of catalog.subjects) {
      for (const ch of sub.chapters) {
        lookup.set(`${sub.fileKey}::${ch.lessonKey}`, {
          fileKey: sub.fileKey,
          subjectId: sub.subjectId,
          sectionId: sub.sectionId,
          titleHi: sub.titleHi,
          titleEn: sub.titleEn,
          lessonKey: ch.lessonKey,
          chapterTitle: ch.title,
          currentCount: ch.count,
        });
      }
    }

    const items = promptBatchKeys
      .map((k) => lookup.get(k))
      .filter((v): v is NonNullable<typeof v> => Boolean(v));

    if (items.length === 0) return [];

    const chunkSize = promptBatchSize <= 0 ? items.length : Math.max(1, promptBatchSize);
    const batches: Array<{
      batchNum: number;
      items: typeof items;
      totalNeeded: number;
      existingStemsCount: number;
      promptText: string;
    }> = [];

    for (let i = 0; i < items.length; i += chunkSize) {
      const slice = items.slice(i, i + chunkSize);
      const batchNum = Math.floor(i / chunkSize) + 1;

      const lines = slice.map((it, idx) => {
        const needed = Math.max(10, targetCount - it.currentCount);
        return `${idx + 1}. विषय: ${it.titleHi} (${it.titleEn}) | file: artifacts/iic-study-app-replit/public/data/mcq-bank/${it.fileKey}.json | lessonKey: ${it.lessonKey} | sectionId: ${it.sectionId} | अध्याय: "${it.chapterTitle}" | अभी: ${it.currentCount} Qs | लक्ष्य: ${targetCount} Qs (नए जोड़ें: +${needed})`;
      });

      const totalNeeded = slice.reduce(
        (acc, it) => acc + Math.max(10, targetCount - it.currentCount),
        0
      );

      let existingStemsCount = 0;
      const antiRepeatSections = slice.map((it) => {
        const compKey = `${it.fileKey}::${it.lessonKey}`;
        const stems = promptExistingStems[compKey] || [];
        existingStemsCount += stems.length;
        if (stems.length === 0) {
          return `[${it.chapterTitle} (${it.lessonKey})] -> अभी 0 प्रश्न मौजूद हैं (नया अध्याय)।`;
        }
        const limit = 50;
        const shown = stems.slice(0, limit).map((s) => `  • ${s}`);
        const extra =
          stems.length > limit
            ? [
                `  ... (+${stems.length - limit} अन्य प्रश्न पहले से मौजूद हैं — केवल नए तथ्यों/अवधारणाओं पर प्रश्न बनाएं)`,
              ]
            : [];
        return `[${it.chapterTitle} (${it.lessonKey})] (${stems.length} पहले से मौजूद):\n${[
          ...shown,
          ...extra,
        ].join('\n')}`;
      });

      const promptText = [
        `बिना API Key के सीधे नीचे दिए गए अध्यायों के लिए नॉन-रिपीट, सटीक, सिलेबस-आधारित 8-Format Hindi MCQs (देवनागरी में) तैयार करके सीधे JSON बैंक फाइलों और manifest.json में सेव कर दो:`,
        ``,
        ...lines,
        ``,
        `पहले से मौजूद प्रश्न — Anti-Repeat List (इन्हें या इनसे मिलते-जुलते सवाल बिल्कुल दोबारा न बनाएं):`,
        ...antiRepeatSections,
        ``,
        `नियम:`,
        `- ANTI-REPEAT नियम: ऊपर दी गई 'पहले से मौजूद प्रश्न' सूची के किसी भी सवाल को न दोहराएं और न ही शब्दों को बदलकर (paraphrase) बनाएं। हर नया MCQ बिल्कुल अलग तथ्य, अवधारणा या परीक्षा कोण पर होना चाहिए।`,
        `- सभी 8 फ़ॉर्मेट संतुलित रूप से शामिल करें: DIRECT_MCQ, MULTI_STATEMENT, ASSERTION_REASON, MATCH_COLUMN, CHRONOLOGICAL, DATA_SUFFICIENCY, CASE_STUDY, NEGATIVE_NOT।`,
        `- ट्यूपल फ़ॉर्मेट [id, question, options(4), correctAnswer(0-3), explanation, "8-Type AI", subjectTitleEn, cleanTopic, meta] का पालन करें और अंत में manifest.json अपडेट करें।`,
      ].join('\n');

      batches.push({ batchNum, items: slice, totalNeeded, existingStemsCount, promptText });
    }

    return batches;
  }, [showPromptBuilder, promptBatchKeys, catalog, promptBatchSize, targetCount, promptExistingStems]);

  const handleCopyBatchPrompt = async (batchNum: number, promptText: string) => {
    hapticLight();
    const ok = await copyTextSafely(promptText);
    if (ok) {
      setCopiedBatchIds((prev) => {
        const next = new Set(prev);
        next.add(batchNum);
        return next;
      });
      setJustCopiedBatchId(batchNum);
      setTimeout(() => {
        setJustCopiedBatchId((cur) => (cur === batchNum ? null : cur));
      }, 2500);
      onAlert?.(`📋 Batch ${batchNum} का Prompt कॉपी हो गया! अब AI Studio Chat में Paste & Send करें।`, 'success');
    } else {
      setExpandedPromptBatches((prev) => {
        const next = new Set(prev);
        next.add(batchNum);
        return next;
      });
      onAlert?.('ऑटो-कॉपी ब्लॉक है — नीचे खुले बॉक्स से Select All करके कॉपी करें।', 'error');
    }
  };

  const toggleExpandPrompt = (batchNum: number) => {
    setExpandedPromptBatches((prev) => {
      const next = new Set(prev);
      if (next.has(batchNum)) next.delete(batchNum);
      else next.add(batchNum);
      return next;
    });
  };

  const runBatchForKeys = async (keysToRun: string[]) => {
    if (keysToRun.length === 0) {
      onAlert?.('कृपया कम से कम 1 अध्याय चुनें।', 'error');
      return;
    }

    const chapterLookup = new Map<
      string,
      { fileKey: string; lessonKey: string; title: string }
    >();
    for (const sub of catalog?.subjects || []) {
      for (const ch of sub.chapters) {
        chapterLookup.set(`${sub.fileKey}::${ch.lessonKey}`, {
          fileKey: sub.fileKey,
          lessonKey: ch.lessonKey,
          title: `${sub.titleHi} — ${ch.title}`,
        });
      }
    }

    stopRequestedRef.current = false;
    setIsRunning(true);
    hapticStrong();

    let totalAddedSession = 0;

    for (let i = 0; i < keysToRun.length; i++) {
      if (stopRequestedRef.current) break;

      const compKey = keysToRun[i];
      const info = chapterLookup.get(compKey);
      if (!info) continue;

      setProgressState({
        currentIdx: i + 1,
        total: keysToRun.length,
        currentTitle: info.title,
      });

      try {
        const res = await fetch('/api/competition-bank/generate-chapter', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileKey: info.fileKey,
            lessonKey: info.lessonKey,
            targetCount,
          }),
        });
        const data = await res.json();

        if (!res.ok || !data?.ok) {
          setLogs((prev) => [
            {
              key: compKey,
              chapterTitle: info.title,
              status: 'error',
              added: 0,
              totalInChapter: 0,
              message: data?.error || 'जनरेशन विफल रहा',
            },
            ...prev,
          ]);
          if (data?.needsSecret) {
            onAlert?.(data.error, 'error');
            break;
          }
          continue;
        }

        const added = Number(data.added || 0);
        totalAddedSession += added;
        const newlyAddedItems: MCQItem[] = Array.isArray(data.newlyAddedItems)
          ? data.newlyAddedItems
          : [];

        if (newlyAddedItems.length > 0) {
          setPreviewMap((prev) => ({
            ...prev,
            [compKey]: {
              title: `${info.title} (नए ${newlyAddedItems.length} प्रश्न)`,
              questions: newlyAddedItems,
            },
          }));
        }

        setLogs((prev) => [
          {
            key: compKey,
            chapterTitle: info.title,
            status: added > 0 ? 'success' : 'skipped',
            added,
            totalInChapter: Number(data.totalInChapter || 0),
            message:
              added > 0
                ? `+${added} नए 8-Format MCQs जोड़े गए (कुल: ${data.totalInChapter})`
                : data.message || `पहले से ${data.totalInChapter} प्रश्न मौजूद हैं`,
            typeBreakdown: data.typeBreakdown,
            previewItems: newlyAddedItems,
          },
          ...prev,
        ]);

        // Refresh in-memory client bank cache immediately after each save
        clearDefaultBankMemoryCache();
        try {
          window.dispatchEvent(new CustomEvent(DEFAULT_BANK_UPDATED_EVENT));
        } catch {}

        await fetchCatalog(true);
      } catch (err: any) {
        setLogs((prev) => [
          {
            key: compKey,
            chapterTitle: info.title,
            status: 'error',
            added: 0,
            totalInChapter: 0,
            message: err?.message || 'नेटवर्क त्रुटि',
          },
          ...prev,
        ]);
      }
    }

    setIsRunning(false);
    setProgressState(null);
    onAlert?.(
      stopRequestedRef.current
        ? `⏹️ बैच रोका गया। अब तक ${totalAddedSession} नए प्रश्न सेव हो चुके हैं।`
        : `🎉 बैच पूर्ण! कुल ${totalAddedSession} नए नॉन-रिपीट 8-Format MCQs JSON बैंक में सेव हो गए!`,
      'success'
    );
  };

  const handleStopBatch = () => {
    stopRequestedRef.current = true;
    hapticLight();
  };

  const handlePreviewExistingChapter = async (
    fileKey: string,
    lessonKey: string,
    title: string
  ) => {
    const cachedPreview = previewMap[`${fileKey}::${lessonKey}`];
    if (cachedPreview && cachedPreview.questions.length > 0) {
      onPreviewQuestions(cachedPreview.title, cachedPreview.questions);
      return;
    }

    try {
      const res = await fetch(`/data/mcq-bank/${fileKey}.json?t=${Date.now()}`);
      if (!res.ok) throw new Error('JSON लोड नहीं हो सका');
      const payload = await res.json();
      const tuples = payload?.lessons?.[lessonKey] || [];
      const items: MCQItem[] = tuples.map((t: any, idx: number) => ({
        id: String(t[0] || `${lessonKey}_${idx}`),
        question: String(t[1] || ''),
        options: Array.isArray(t[2]) ? t[2] : [],
        correctAnswer: typeof t[3] === 'number' ? t[3] : 0,
        explanation: String(t[4] || ''),
        topic: String(t[7] || t[6] || ''),
        ...(t[8] && typeof t[8] === 'object' ? t[8] : {}),
      }));
      onPreviewQuestions(`${title} (${items.length} MCQs)`, items);
    } catch (err: any) {
      onAlert?.(err?.message || 'प्रीव्यू लोड करने में त्रुटि', 'error');
    }
  };

  return (
    <div className="space-y-4">
      {/* ── STATUS & OVERVIEW HEADER ── */}
      <div className="p-4 sm:p-5 rounded-3xl bg-slate-900 border border-indigo-500/30 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-500/20 text-amber-300 border border-amber-500/30">
                🤖 Server-Side 8-Format AI Generator
              </span>
              {catalog && (
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                    catalog.geminiConfigured
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                      : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                  }`}
                >
                  {catalog.geminiConfigured
                    ? '🟢 Google AI Studio Secret Connected'
                    : '🟡 GEMINI_API_KEY Settings > Secrets में जोड़ें'}
                </span>
              )}
            </div>
            <h2 className="text-lg font-black text-white mt-1.5 flex items-center gap-2">
              <Sparkles size={18} className="text-amber-400" />
              <span>AI 8-Format JSON Bank Builder (13 विषय · 328 अध्याय)</span>
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed mt-0.5">
              1 क्लिक में 10–20 अध्याय चुनकर प्रति अध्याय 50–200 सिलेबस-आधारित, नॉन-रिपीट सवाल सभी 8 परीक्षा फ़ॉर्मेट में सीधे JSON बैंक व manifest में सेव करें।
            </p>
          </div>

          <button
            type="button"
            onClick={() => fetchCatalog()}
            disabled={loadingCatalog || isRunning}
            className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold border border-slate-700 flex items-center gap-1.5 self-start cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={13} className={loadingCatalog ? 'animate-spin' : ''} />
            <span>रिफ्रेश करें</span>
          </button>
        </div>

        {/* Metrics Strip */}
        {catalog && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-2xl bg-slate-950/80 border border-slate-800">
              <div className="text-[11px] text-slate-400 font-bold">कुल JSON विषय बैंक</div>
              <div className="text-xl font-black text-white mt-0.5">{catalog.totals.subjects}</div>
            </div>
            <div className="p-3 rounded-2xl bg-slate-950/80 border border-slate-800">
              <div className="text-[11px] text-slate-400 font-bold">कुल अध्याय (Lessons)</div>
              <div className="text-xl font-black text-indigo-300 mt-0.5">{catalog.totals.chapters}</div>
            </div>
            <div className="p-3 rounded-2xl bg-slate-950/80 border border-slate-800">
              <div className="text-[11px] text-slate-400 font-bold">कुल उपलब्ध MCQs</div>
              <div className="text-xl font-black text-emerald-300 mt-0.5">
                {catalog.totals.mcqs.toLocaleString('en-IN')}
              </div>
            </div>
            <div className="p-3 rounded-2xl bg-slate-950/80 border border-slate-800">
              <div className="text-[11px] text-slate-400 font-bold">50+ MCQs पूर्ण अध्याय</div>
              <div className="text-xl font-black text-amber-300 mt-0.5">
                {catalog.totals.ready50Plus} / {catalog.totals.chapters}
              </div>
            </div>
          </div>
        )}

        {catalogError && (
          <div className="p-3 rounded-2xl bg-rose-950/60 border border-rose-500/40 text-rose-200 text-xs flex items-center gap-2">
            <AlertCircle size={15} className="shrink-0 text-rose-400" />
            <span>{catalogError}</span>
          </div>
        )}
      </div>

      {/* ── CONTROLS & QUICK BATCH SELECTOR ── */}
      <div className="p-4 rounded-3xl bg-slate-900 border border-slate-800 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Subject Filter */}
          <div>
            <label className="block text-[11px] font-bold text-slate-400 mb-1">
              विषय फ़िल्टर (15 JSON बैंक)
            </label>
            <select
              value={selectedSubjectKey}
              onChange={(e) => setSelectedSubjectKey(e.target.value)}
              disabled={isRunning}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-bold focus:outline-none focus:border-indigo-500"
            >
              <option value="ALL">🌐 सभी विषय ({catalog?.totals.chapters || 328} अध्याय)</option>
              {(catalog?.subjects || []).map((sub) => (
                <option key={sub.fileKey} value={sub.fileKey}>
                  {sub.titleHi} ({sub.ready50Plus}/{sub.totalChapters} पूर्ण · {sub.totalMcqs}Q)
                </option>
              ))}
            </select>
          </div>

          {/* Count Status Filter */}
          <div>
            <label className="block text-[11px] font-bold text-slate-400 mb-1">
              अध्याय स्थिति (Status)
            </label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              disabled={isRunning}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-bold focus:outline-none focus:border-indigo-500"
            >
              <option value="UNDER_50">⚠️ 50 से कम MCQs वाले अध्याय</option>
              <option value="EMPTY">⭕ 0 प्रश्न (खाली अध्याय)</option>
              <option value="READY_50">✅ 50+ प्रश्न पूर्ण अध्याय</option>
              <option value="ALL">📚 सभी अध्याय दिखाएं</option>
            </select>
          </div>

          {/* Target Count */}
          <div>
            <label className="block text-[11px] font-bold text-slate-400 mb-1">
              प्रति अध्याय लक्ष्य (Target MCQs: 50–200)
            </label>
            <select
              value={targetCount}
              onChange={(e) => setTargetCount(Number(e.target.value))}
              disabled={isRunning}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-amber-300 font-black focus:outline-none focus:border-amber-500"
            >
              {TARGET_OPTIONS.map((num) => (
                <option key={num} value={num}>
                  🎯 कम से कम {num} MCQs प्रति अध्याय
                </option>
              ))}
            </select>
          </div>

          {/* Search */}
          <div>
            <label className="block text-[11px] font-bold text-slate-400 mb-1">
              अध्याय खोजें
            </label>
            <div className="relative">
              <Search size={13} className="absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="सिन्धु, मौर्य, अनुच्छेद..."
                className="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>
        </div>

        {/* Batch Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleQuickSelectNext(10)}
              disabled={isRunning || flattenedChapters.length === 0}
              className="px-3 py-2 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Zap size={13} className="text-amber-300" />
              <span>⚡ अगले 10 कम अध्याय चुनें</span>
            </button>

            <button
              type="button"
              onClick={() => handleQuickSelectNext(20)}
              disabled={isRunning || flattenedChapters.length === 0}
              className="px-3 py-2 rounded-xl bg-purple-600/20 hover:bg-purple-600/30 text-purple-300 border border-purple-500/30 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Layers size={13} className="text-purple-300" />
              <span>🔥 अगले 20 कम अध्याय चुनें</span>
            </button>

            {selectedKeys.size > 0 && (
              <button
                type="button"
                onClick={handleClearSelection}
                disabled={isRunning}
                className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer disabled:opacity-40"
              >
                चयन साफ़ करें ({selectedKeys.size})
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleOpenPromptBuilder()}
              disabled={selectedKeys.size === 0 || isRunning || loadingPromptStems}
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 text-xs font-black flex items-center gap-1.5 shadow-lg cursor-pointer disabled:opacity-40"
            >
              <MessageSquareCode size={14} />
              <span>
                {loadingPromptStems
                  ? '⏳ Anti-Repeat सूची लोड हो रही...'
                  : `📋 Chat Prompt बनाएं (${selectedKeys.size}) · Bina API Key`}
              </span>
            </button>

            {isRunning ? (
              <button
                type="button"
                onClick={handleStopBatch}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black flex items-center gap-1.5 shadow-lg cursor-pointer"
              >
                <Square size={13} className="fill-current" />
                <span>⏹️ रोकें</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => runBatchForKeys(Array.from(selectedKeys))}
                disabled={selectedKeys.size === 0}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-black flex items-center gap-1.5 shadow-lg cursor-pointer disabled:opacity-40"
              >
                <Play size={13} className="fill-current" />
                <span>
                  🚀 API से बनाएं ({selectedKeys.size} · लक्ष्य {targetCount})
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Active Progress Bar */}
        {progressState && (
          <div className="p-3 rounded-2xl bg-indigo-950/50 border border-indigo-500/40 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-indigo-200">
              <span className="truncate pr-2">
                ⏳ बन रहा है ({progressState.currentIdx}/{progressState.total}): {progressState.currentTitle}
              </span>
              <span className="shrink-0">
                {Math.round((progressState.currentIdx / progressState.total) * 100)}%
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-900 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-indigo-500 via-purple-500 to-emerald-400 transition-all duration-300"
                style={{
                  width: `${Math.round((progressState.currentIdx / progressState.total) * 100)}%`,
                }}
              />
            </div>
          </div>
        )}
      </div>

      {/* ── NO-API-KEY CHAT PROMPT BUILDER PANEL ── */}
      {showPromptBuilder && chatPromptBatches.length > 0 && (
        <div
          ref={promptPanelRef}
          className="p-4 rounded-3xl bg-slate-900 border border-amber-500/40 shadow-xl space-y-3"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-800">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  ✅ 0 API Key Needed
                </span>
                <span className="text-[11px] font-bold text-emerald-300">
                  {copiedBatchIds.size}/{chatPromptBatches.length} बैच कॉपी किए गए
                </span>
              </div>
              <h3 className="text-sm font-black text-white mt-1 flex items-center gap-1.5">
                <MessageSquareCode size={15} className="text-amber-400" />
                <span>AI Studio Chat Prompt Generator ({promptBatchKeys.length} अध्याय)</span>
              </h3>
              <p className="text-[11px] text-slate-300 mt-0.5">
                नीचे से एक-एक बैच का Prompt कॉपी करें और AI Studio Chat में Paste करके Send कर दें — बिना किसी API Key के MCQs सीधे JSON में सेव हो जाएंगे।
              </p>
            </div>

            <div className="flex items-center gap-2 self-start sm:self-center">
              <select
                value={promptBatchSize}
                onChange={(e) => setPromptBatchSize(Number(e.target.value))}
                className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-[11px] text-amber-300 font-bold focus:outline-none"
                title="एक Prompt में कितने अध्याय रखें"
              >
                <option value={1}>1 अध्याय / Prompt</option>
                <option value={2}>2 अध्याय / Prompt (Best)</option>
                <option value={3}>3 अध्याय / Prompt</option>
                <option value={0}>सभी एक साथ ({promptBatchKeys.length})</option>
              </select>

              <button
                type="button"
                onClick={() => setShowPromptBuilder(false)}
                className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer"
                title="बंद करें"
              >
                <X size={14} />
              </button>
            </div>
          </div>

          <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
            {chatPromptBatches.map((batch) => {
              const isCopiedBefore = copiedBatchIds.has(batch.batchNum);
              const isJustCopied = justCopiedBatchId === batch.batchNum;
              const isExpanded = expandedPromptBatches.has(batch.batchNum);

              return (
                <div
                  key={batch.batchNum}
                  className={`p-3 rounded-2xl border space-y-2 transition ${
                    isCopiedBefore
                      ? 'bg-emerald-950/25 border-emerald-500/40'
                      : 'bg-slate-950/80 border-slate-800'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-black">
                          Batch #{batch.batchNum}
                        </span>
                        <span className="text-[11px] font-bold text-slate-300">
                          {batch.items.length} अध्याय · ~{batch.totalNeeded} नए MCQs
                        </span>
                        {batch.existingStemsCount > 0 && (
                          <span className="px-2 py-0.5 rounded-lg bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 text-[10px] font-bold">
                            🛡️ {batch.existingStemsCount} Anti-Repeat Qs
                          </span>
                        )}
                        {isCopiedBefore && (
                          <span className="text-[10px] font-black text-emerald-400">
                            ✓ Copied
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1 space-y-0.5">
                        {batch.items.map((it) => (
                          <div key={`${it.fileKey}_${it.lessonKey}`} className="truncate">
                            • {it.titleHi} — <span className="text-slate-200 font-semibold">{it.chapterTitle}</span>{' '}
                            <span className="font-mono text-[10px] text-indigo-300">({it.lessonKey}: {it.currentCount}→{targetCount})</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleExpandPrompt(batch.batchNum)}
                        className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold border border-slate-700 flex items-center gap-1 cursor-pointer"
                      >
                        {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        <span>देखें</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCopyBatchPrompt(batch.batchNum, batch.promptText)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer shadow transition ${
                          isJustCopied
                            ? 'bg-emerald-500 text-slate-950'
                            : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                        }`}
                      >
                        {isJustCopied ? <Check size={13} /> : <Copy size={13} />}
                        <span>{isJustCopied ? 'कॉपी हो गया!' : 'Prompt Copy करें'}</span>
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <textarea
                      readOnly
                      value={batch.promptText}
                      onFocus={(e) => e.currentTarget.select()}
                      rows={6}
                      className="w-full p-2.5 rounded-xl bg-slate-900 border border-slate-700 text-[11px] text-slate-200 font-mono leading-relaxed focus:outline-none focus:border-amber-500"
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── CHAPTER LIST ── */}
      <div className="p-4 rounded-3xl bg-slate-900 border border-slate-800 space-y-2">
        <div className="flex items-center justify-between pb-2 border-b border-slate-800">
          <div className="text-xs font-black text-white flex items-center gap-2">
            <Database size={14} className="text-indigo-400" />
            <span>दिखाए जा रहे अध्याय ({flattenedChapters.length})</span>
          </div>
          <div className="text-[11px] text-slate-400">
            8 फ़ॉर्मेट: Direct · Statement · A&R · Match · Chrono · Data Suff. · Case · Not
          </div>
        </div>

        {loadingCatalog && !catalog ? (
          <div className="p-8 text-center text-xs text-slate-400">
            अध्याय कैटलॉग लोड हो रहा है...
          </div>
        ) : flattenedChapters.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            इस फ़िल्टर में कोई अध्याय नहीं मिला। ऊपर से फ़िल्टर बदलकर देखें।
          </div>
        ) : (
          <div className="max-h-[420px] overflow-y-auto space-y-1.5 pr-1">
            {flattenedChapters.map((ch) => {
              const checked = selectedKeys.has(ch.compositeKey);
              const badgeClass =
                ch.count >= 50
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                  : ch.count >= 20
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                  : 'bg-rose-500/20 text-rose-300 border-rose-500/30';

              return (
                <div
                  key={ch.compositeKey}
                  className={`p-2.5 rounded-2xl border flex items-center justify-between gap-2 transition ${
                    checked
                      ? 'bg-indigo-950/40 border-indigo-500/50'
                      : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleSelectKey(ch.compositeKey)}
                    disabled={isRunning}
                    className="flex items-center gap-2.5 text-left flex-1 min-w-0 cursor-pointer"
                  >
                    {checked ? (
                      <CheckSquare size={16} className="text-indigo-400 shrink-0" />
                    ) : (
                      <UncheckedIcon size={16} className="text-slate-500 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-white truncate">{ch.title}</div>
                      <div className="text-[10px] text-slate-400 truncate">
                        {ch.subjectTitleHi} · <span className="font-mono">{ch.lessonKey}</span>
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className={`px-2 py-0.5 rounded-lg text-[10px] font-black border ${badgeClass}`}>
                      {ch.count} Qs
                    </span>

                    {ch.count > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          handlePreviewExistingChapter(
                            ch.fileKey,
                            ch.lessonKey,
                            `${ch.subjectTitleHi} — ${ch.title}`
                          )
                        }
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer"
                        title="अध्याय के प्रश्न देखें"
                      >
                        <Eye size={13} />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => runBatchForKeys([ch.compositeKey])}
                      disabled={isRunning}
                      className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-black cursor-pointer disabled:opacity-40"
                    >
                      {ch.count >= targetCount ? 'पूर्ण' : `+${targetCount - ch.count} AI`}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── LIVE LOGS ── */}
      {logs.length > 0 && (
        <div className="p-4 rounded-3xl bg-slate-900 border border-slate-800 space-y-2">
          <h3 className="text-xs font-black text-white flex items-center gap-2">
            <Filter size={13} className="text-emerald-400" />
            <span>जनरेशन लॉग ({logs.length})</span>
          </h3>
          <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
            {logs.map((log, i) => (
              <div
                key={`${log.key}_${i}`}
                className={`p-3 rounded-2xl border text-xs space-y-1.5 ${
                  log.status === 'error'
                    ? 'bg-rose-950/40 border-rose-500/40 text-rose-200'
                    : 'bg-emerald-950/30 border-emerald-500/30 text-emerald-100'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-bold truncate">
                    {log.status === 'error' ? (
                      <AlertCircle size={13} className="text-rose-400 shrink-0" />
                    ) : (
                      <CheckCircle2 size={13} className="text-emerald-400 shrink-0" />
                    )}
                    <span className="truncate">{log.chapterTitle}</span>
                  </div>
                  {log.previewItems && log.previewItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        onPreviewQuestions(
                          `${log.chapterTitle} (नए ${log.previewItems!.length} MCQs)`,
                          log.previewItems!
                        )
                      }
                      className="px-2 py-0.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-indigo-300 text-[10px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <Eye size={11} />
                      <span>प्रीव्यू</span>
                    </button>
                  )}
                </div>
                <div className="text-[11px] opacity-90">{log.message}</div>
                {log.typeBreakdown && Object.keys(log.typeBreakdown).length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {Object.entries(log.typeBreakdown).map(([t, cnt]) => (
                      <span
                        key={t}
                        className="px-1.5 py-0.5 rounded bg-slate-900/80 border border-slate-700 text-[10px] text-slate-300"
                      >
                        {FORMAT_LABELS[t] || t}: {cnt}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
