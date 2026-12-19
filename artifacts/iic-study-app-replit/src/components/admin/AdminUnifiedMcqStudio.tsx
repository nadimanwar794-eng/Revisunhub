import React, { useState, useEffect, useCallback } from 'react';
import {
  ArrowLeft,
  Sparkles,
  BookOpen,
  Trophy,
  FileArchive,
  X,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Layers,
  ArrowRight,
  RefreshCw,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  ClassBankAuditPanel,
  type ClassAuditSummaryPayload,
} from './ClassBankAuditPanel';
import { AdminCompetitionAutoJsonGenerator } from './AdminCompetitionAutoJsonGenerator';
import {
  AdminQuestionBankZipImporter,
  type CustomQuestionBankBundleMeta,
} from './AdminQuestionBankZipImporter';
import type { SystemSettings, MCQItem } from '../../types';
import { hapticLight } from '../../utils/haptic';
import {
  isCompetitionNcertMixEnabled,
  setCompetitionNcertMixEnabled,
  getCompetitionHybridCounts,
  loadBankManifest,
  DEFAULT_BANK_UPDATED_EVENT,
} from '../../services/defaultQuestionBank';

interface Props {
  settings: SystemSettings;
  onBack: () => void;
  onOpenClassManager?: () => void;
  onOpenCompManager?: () => void;
  onSaveBundleMeta?: (bundle: CustomQuestionBankBundleMeta) => void;
  onClearBundles?: () => void;
  onSaveMcqBankBaseUrl?: (url: string) => void;
}

interface CompSubjectSummary {
  fileKey: string;
  subjectId: string;
  subjectNumber: number;
  subjectGroupHi: string;
  titleHi: string;
  titleEn: string;
  sectionId: string;
  totalChapters: number;
  totalMcqs: number;
  ready50Plus: number;
}

type StudioMode =
  | 'COMP_PLUS_CLASS'
  | 'CLASS_ALL'
  | 'CLASS_CBSE'
  | 'CLASS_BSEB'
  | 'COMPETITION'
  | 'ZIP_UPLOAD';

export const AdminUnifiedMcqStudio: React.FC<Props> = ({
  settings,
  onBack,
  onOpenClassManager,
  onOpenCompManager,
  onSaveBundleMeta,
  onClearBundles,
  onSaveMcqBankBaseUrl,
}) => {
  const [mode, setMode] = useState<StudioMode>('COMP_PLUS_CLASS');
  const [classSummary, setClassSummary] = useState<ClassAuditSummaryPayload | null>(null);
  const [compTotals, setCompTotals] = useState<{
    subjects: number;
    chapters: number;
    mcqs: number;
    ready50Plus: number;
  } | null>(null);
  const [compSubjects, setCompSubjects] = useState<CompSubjectSummary[]>([]);
  const [compLoading, setCompLoading] = useState(false);
  const [showAllCompSubjects, setShowAllCompSubjects] = useState(true);
  const [smartMixEnabled, setSmartMixEnabled] = useState<boolean>(() => isCompetitionNcertMixEnabled());
  const [hybridCounts, setHybridCounts] = useState(() => getCompetitionHybridCounts(settings));

  useEffect(() => {
    const refreshHybrid = () => {
      setSmartMixEnabled(isCompetitionNcertMixEnabled());
      setHybridCounts(getCompetitionHybridCounts(settings));
    };
    loadBankManifest().then(refreshHybrid).catch(() => {});
    window.addEventListener(DEFAULT_BANK_UPDATED_EVENT, refreshHybrid);
    return () => window.removeEventListener(DEFAULT_BANK_UPDATED_EVENT, refreshHybrid);
  }, [settings]);

  const [alertBox, setAlertBox] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [previewModalData, setPreviewModalData] = useState<{
    title: string;
    questions: MCQItem[];
  } | null>(null);

  // Load competition catalog totals + per-subject list upfront so unified view shows everything immediately
  const loadCompCatalog = useCallback(async () => {
    setCompLoading(true);
    try {
      const r = await fetch('/api/competition-bank/catalog');
      const d = r.ok ? await r.json() : null;
      if (d?.ok && d?.totals) {
        setCompTotals(d.totals);
        if (Array.isArray(d.subjects)) {
          setCompSubjects(d.subjects);
        }
      }
    } catch {
      // ignore transient network errors
    } finally {
      setCompLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCompCatalog();
  }, [loadCompCatalog]);

  const showAlert = (text: string, type: 'success' | 'error' = 'success') => {
    setAlertBox({ text, type });
    setTimeout(() => {
      setAlertBox((cur) => (cur?.text === text ? null : cur));
    }, 4500);
  };

  const isClassMode = mode === 'CLASS_ALL' || mode === 'CLASS_CBSE' || mode === 'CLASS_BSEB';
  const forcedBoard: 'ALL' | 'CBSE' | 'BSEB' =
    mode === 'CLASS_CBSE' ? 'CBSE' : mode === 'CLASS_BSEB' ? 'BSEB' : 'ALL';

  const switchMode = (next: StudioMode) => {
    hapticLight();
    setMode(next);
  };

  // Safe combined calculations (avoid double-counting combinedTotal which already includes Built-in + ZIP)
  const cbseTotal = classSummary?.cbseTotalMcqs ?? 0;
  const bsebTotal = classSummary?.bsebTotalMcqs ?? 0;
  const classOnlyTotal = cbseTotal + bsebTotal;
  const compOnlyTotal = compTotals?.mcqs ?? 0;
  const unifiedMappedTotal = compOnlyTotal + classOnlyTotal;
  const fullDeduplicatedTotal = classSummary?.combinedTotal ?? 0;
  const extraOtherZipCount =
    classSummary && compTotals ? Math.max(0, fullDeduplicatedTotal - unifiedMappedTotal) : 0;
  const c68Ready = classSummary
    ? Math.max(0, classSummary.c68TotalChapters - classSummary.c68Under50)
    : 0;
  const c912Ready = classSummary
    ? Math.max(0, classSummary.c912TotalChapters - classSummary.c912Under80)
    : 0;

  return (
    <div className="bg-white p-4 sm:p-6 rounded-3xl shadow-sm border border-slate-200 animate-in slide-in-from-right space-y-4">
      {/* ── TOP HEADER ── */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="bg-slate-100 p-2 rounded-full hover:bg-slate-200 text-slate-700 shrink-0 cursor-pointer"
            title="Admin Dashboard par wapas jayein"
          >
            <ArrowLeft size={20} />
          </button>
          <div className="min-w-0">
            <h3 className="text-lg sm:text-xl font-black text-slate-900 flex items-center gap-2 flex-wrap">
              <Sparkles size={19} className="text-amber-500 shrink-0" />
              <span>MCQ Bank & Prompt Studio (All-in-One)</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Competition (19 subjects) + Class 6–12 (CBSE & BSEB) — sabhi MCQs ka Grand Total ek jagah dekhein aur Anti-Repeat Chat Prompts banayein
            </p>
          </div>
        </div>

        {(onOpenClassManager || onOpenCompManager) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {onOpenClassManager && (
              <button
                type="button"
                onClick={onOpenClassManager}
                className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <ExternalLink size={12} />
                <span>Manual Class Editor</span>
              </button>
            )}
            {onOpenCompManager && (
              <button
                type="button"
                onClick={onOpenCompManager}
                className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <ExternalLink size={12} />
                <span>Manual Comp Editor</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* ── LIVE OVERVIEW CARDS (CBSE + BSEB + COMPETITION + TOTAL) ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <button
          type="button"
          onClick={() => switchMode('CLASS_CBSE')}
          className={`p-3 rounded-2xl border text-left transition cursor-pointer ${
            mode === 'CLASS_CBSE'
              ? 'bg-blue-50 border-blue-400 shadow-sm'
              : 'bg-slate-50 border-slate-200 hover:border-blue-300'
          }`}
        >
          <div className="text-[10px] font-black uppercase text-blue-700">
            📘 Class 6–12 · CBSE
          </div>
          <div className="text-xl font-black text-slate-900 mt-0.5">
            {classSummary ? classSummary.cbseTotalMcqs.toLocaleString() : '...'}
            <span className="text-xs font-bold text-slate-500 ml-1">MCQs</span>
          </div>
          <div className="text-[10px] font-semibold text-slate-500 mt-0.5">
            Built-in + ZIP Combined
          </div>
        </button>

        <button
          type="button"
          onClick={() => switchMode('CLASS_BSEB')}
          className={`p-3 rounded-2xl border text-left transition cursor-pointer ${
            mode === 'CLASS_BSEB'
              ? 'bg-orange-50 border-orange-400 shadow-sm'
              : 'bg-slate-50 border-slate-200 hover:border-orange-300'
          }`}
        >
          <div className="text-[10px] font-black uppercase text-orange-700">
            📙 Class 6–12 · BSEB
          </div>
          <div className="text-xl font-black text-slate-900 mt-0.5">
            {classSummary ? classSummary.bsebTotalMcqs.toLocaleString() : '...'}
            <span className="text-xs font-bold text-slate-500 ml-1">MCQs</span>
          </div>
          <div className="text-[10px] font-semibold text-slate-500 mt-0.5">
            Built-in + ZIP Combined
          </div>
        </button>

        <button
          type="button"
          onClick={() => switchMode('COMPETITION')}
          className={`p-3 rounded-2xl border text-left transition cursor-pointer ${
            mode === 'COMPETITION'
              ? 'bg-amber-50 border-amber-400 shadow-sm'
              : 'bg-slate-50 border-slate-200 hover:border-amber-300'
          }`}
        >
          <div className="text-[10px] font-black uppercase text-amber-800">
            🏆 Competition ({compTotals ? `${compTotals.subjects} sub` : 'All'})
          </div>
          <div className="text-xl font-black text-slate-900 mt-0.5">
            {compTotals ? compTotals.mcqs.toLocaleString() : '...'}
            <span className="text-xs font-bold text-slate-500 ml-1">MCQs</span>
          </div>
          <div className="text-[10px] font-semibold text-slate-500 mt-0.5">
            {compTotals
              ? `${compTotals.ready50Plus}/${compTotals.chapters} ch (50+ Qs)`
              : 'SSC · UPSC · Railway'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => switchMode('COMP_PLUS_CLASS')}
          className={`p-3 rounded-2xl border text-left transition cursor-pointer ${
            mode === 'COMP_PLUS_CLASS'
              ? 'bg-emerald-50 border-emerald-500 shadow-sm'
              : 'bg-slate-50 border-slate-200 hover:border-emerald-300'
          }`}
        >
          <div className="text-[10px] font-black uppercase text-emerald-700">
            📦 Grand Total (All+ZIP)
          </div>
          <div className="text-xl font-black text-slate-900 mt-0.5">
            {classSummary ? classSummary.combinedTotal.toLocaleString() : '...'}
            <span className="text-xs font-bold text-slate-500 ml-1">MCQs</span>
          </div>
          <div className="text-[10px] font-semibold text-emerald-700 mt-0.5">
            {classSummary
              ? `ZIP: +${classSummary.zipTotal.toLocaleString()} added`
              : 'Comp + 6–12 Summary'}
          </div>
        </button>
      </div>

      {/* ── MODE SWITCHER BAR ── */}
      <div className="flex flex-wrap gap-2 p-1.5 rounded-2xl bg-slate-100 border border-slate-200">
        <button
          type="button"
          onClick={() => switchMode('COMP_PLUS_CLASS')}
          className={`px-3 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 transition cursor-pointer ${
            mode === 'COMP_PLUS_CLASS'
              ? 'bg-slate-900 text-white shadow-sm'
              : 'bg-white text-slate-900 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Layers size={14} className={mode === 'COMP_PLUS_CLASS' ? 'text-amber-400' : 'text-indigo-600'} />
          <span>🏆 + 📚 Competition + Class 6–12 (Total)</span>
        </button>

        <button
          type="button"
          onClick={() => switchMode('CLASS_ALL')}
          className={`px-3 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 transition cursor-pointer ${
            mode === 'CLASS_ALL'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <BookOpen size={14} />
          <span>Class 6–12 (CBSE + BSEB)</span>
        </button>

        <button
          type="button"
          onClick={() => switchMode('CLASS_CBSE')}
          className={`px-3 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 transition cursor-pointer ${
            mode === 'CLASS_CBSE'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <span>📘 CBSE (6–12)</span>
        </button>

        <button
          type="button"
          onClick={() => switchMode('CLASS_BSEB')}
          className={`px-3 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 transition cursor-pointer ${
            mode === 'CLASS_BSEB'
              ? 'bg-orange-600 text-white shadow-sm'
              : 'bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <span>📙 BSEB (6–12)</span>
        </button>

        <button
          type="button"
          onClick={() => switchMode('COMPETITION')}
          className={`px-3 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 transition cursor-pointer ${
            mode === 'COMPETITION'
              ? 'bg-amber-500 text-slate-950 shadow-sm'
              : 'bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Trophy size={14} />
          <span>Competition (GK · GS · Math · Reasoning)</span>
        </button>

        <button
          type="button"
          onClick={() => switchMode('ZIP_UPLOAD')}
          className={`px-3 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 transition cursor-pointer ${
            mode === 'ZIP_UPLOAD'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <FileArchive size={14} />
          <span>Bulk ZIP / JSON Upload</span>
        </button>
      </div>

      {/* Inline Alert Banner */}
      {alertBox && (
        <div
          className={`p-3 rounded-2xl border text-xs font-bold flex items-center justify-between gap-2 ${
            alertBox.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {alertBox.type === 'error' ? <AlertCircle size={15} /> : <CheckCircle2 size={15} />}
            <span>{alertBox.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setAlertBox(null)}
            className="p-1 rounded-lg hover:bg-black/5 cursor-pointer"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* ── SECTION 0: UNIFIED COMPETITION + CLASS 6-12 GRAND TOTAL VIEW ── */}
      {mode === 'COMP_PLUS_CLASS' && (
        <div className="space-y-4">
          {/* Grand Total Hero Banner */}
          <div className="rounded-3xl bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white p-4 sm:p-5 border border-slate-800 shadow-sm space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-amber-300">
                  <Trophy size={12} />
                  <span>Competition Prep Pool (Competition + Class 6–12)</span>
                </div>
                <div className="text-3xl sm:text-4xl font-black tracking-tight mt-1">
                  {classSummary && compTotals
                    ? unifiedMappedTotal.toLocaleString()
                    : '...'}
                  <span className="text-sm sm:text-base font-bold text-slate-300 ml-2">
                    MCQs
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 mt-1">
                  Competition ({compTotals ? compTotals.subjects : 19} subjects) + Class 6–12 (CBSE + BSEB, Built-in & ZIP) — sab ek jagah joda hua
                </p>
              </div>

              <button
                type="button"
                onClick={loadCompCatalog}
                disabled={compLoading}
                className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw size={12} className={compLoading ? 'animate-spin' : ''} />
                <span>Refresh</span>
              </button>
            </div>

            {/* Breakdown chips */}
            <div className="flex flex-wrap gap-2 text-[11px] font-bold">
              <span className="px-2.5 py-1 rounded-xl bg-amber-500/20 border border-amber-400/30 text-amber-200">
                🏆 Comp: {compTotals ? compOnlyTotal.toLocaleString() : '...'}
              </span>
              <span className="px-2.5 py-1 rounded-xl bg-blue-500/20 border border-blue-400/30 text-blue-200">
                📘 CBSE 6–12: {classSummary ? cbseTotal.toLocaleString() : '...'}
              </span>
              <span className="px-2.5 py-1 rounded-xl bg-orange-500/20 border border-orange-400/30 text-orange-200">
                📙 BSEB 6–12: {classSummary ? bsebTotal.toLocaleString() : '...'}
              </span>
              {classSummary && (
                <span className="px-2.5 py-1 rounded-xl bg-emerald-500/20 border border-emerald-400/30 text-emerald-200">
                  📦 ZIP Add-on: +{classSummary.zipTotal.toLocaleString()}
                </span>
              )}
            </div>

            {/* Deduplicated full bank bar */}
            <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <span className="font-bold text-slate-300">
                  Full Deduplicated Bank (Built-in + ZIP):
                </span>{' '}
                <span className="font-black text-emerald-300">
                  {classSummary ? fullDeduplicatedTotal.toLocaleString() : '...'} MCQs
                </span>
              </div>
              {classSummary && (
                <div className="text-[11px] text-slate-400">
                  Built-in: {classSummary.builtInTotal.toLocaleString()}
                  {extraOtherZipCount > 0
                    ? ` · Extra/Other ZIP lessons: +${extraOtherZipCount.toLocaleString()}`
                    : ' · 0 double-counting'}
                </div>
              )}
            </div>
          </div>

          {/* Competition Smart Hybrid Mix Control Card (70% Core + 30% NCERT/BSEB 6–12 GS/GK) */}
          <div
            className={`rounded-2xl border p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 ${
              smartMixEnabled
                ? 'bg-indigo-50 border-indigo-200'
                : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs sm:text-sm font-black text-slate-900">
                  🎯 Competition Smart Mix (Hindi: 70% Core + 30% BSEB 6–12 GS/GK)
                </span>
                <span
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-black ${
                    smartMixEnabled
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {smartMixEnabled ? 'ACTIVE' : 'OFF (Core Only)'}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                {hybridCounts.hybridTotal > 0 ? (
                  <>
                    Competition Hindi Pool:{' '}
                    <strong className="text-indigo-900">
                      {smartMixEnabled
                        ? hybridCounts.hybridTotal.toLocaleString()
                        : hybridCounts.coreMcqs.toLocaleString()}{' '}
                      MCQs
                    </strong>{' '}
                    ({hybridCounts.coreMcqs.toLocaleString()} Core Hindi +{' '}
                    {hybridCounts.matchingClass612Mcqs.toLocaleString()} BSEB 6–12 Hindi GS/GK — History, Geo, Polity, Eco, Phy, Chem, Bio, Computer). CBSE English questions isme mix nahi hote.
                  </>
                ) : (
                  'Sirf Hindi medium: BSEB Class 6–12 ke matching GS/GK MCQs ko Competition quiz me 70/30 ratio me mix karta hai (CBSE English mix nahi hota).'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                hapticLight();
                const next = !smartMixEnabled;
                setCompetitionNcertMixEnabled(next);
                setSmartMixEnabled(next);
                setHybridCounts(getCompetitionHybridCounts(settings));
                showAlert(
                  next
                    ? 'Competition Smart Mix ON — ab Competition me 70% Core Hindi + 30% BSEB Class 6–12 Hindi GS/GK aayenge.'
                    : 'Competition Smart Mix OFF — ab sirf Core Competition Hindi MCQs aayenge.'
                );
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer shrink-0 ${
                smartMixEnabled
                  ? 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm'
                  : 'bg-slate-800 hover:bg-slate-900 text-white'
              }`}
            >
              {smartMixEnabled ? 'Mix ON (Switch OFF)' : 'Turn Mix ON'}
            </button>
          </div>

          {/* 1-Tap Quick Jump Buttons */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => switchMode('COMPETITION')}
              className="p-3 rounded-2xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-left transition cursor-pointer flex items-center justify-between gap-2"
            >
              <div>
                <div className="text-xs font-black text-amber-900">🏆 Comp Prompts</div>
                <div className="text-[10px] font-semibold text-amber-700 mt-0.5">
                  {compTotals ? `${compTotals.subjects} subjects` : 'Open builder'}
                </div>
              </div>
              <ArrowRight size={14} className="text-amber-700 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => switchMode('CLASS_CBSE')}
              className="p-3 rounded-2xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-left transition cursor-pointer flex items-center justify-between gap-2"
            >
              <div>
                <div className="text-xs font-black text-blue-900">📘 CBSE Prompts</div>
                <div className="text-[10px] font-semibold text-blue-700 mt-0.5">
                  Class 6–12
                </div>
              </div>
              <ArrowRight size={14} className="text-blue-700 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => switchMode('CLASS_BSEB')}
              className="p-3 rounded-2xl border border-orange-200 bg-orange-50 hover:bg-orange-100 text-left transition cursor-pointer flex items-center justify-between gap-2"
            >
              <div>
                <div className="text-xs font-black text-orange-900">📙 BSEB Prompts</div>
                <div className="text-[10px] font-semibold text-orange-700 mt-0.5">
                  Class 6–12
                </div>
              </div>
              <ArrowRight size={14} className="text-orange-700 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => switchMode('ZIP_UPLOAD')}
              className="p-3 rounded-2xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-left transition cursor-pointer flex items-center justify-between gap-2"
            >
              <div>
                <div className="text-xs font-black text-emerald-900">📦 ZIP Upload</div>
                <div className="text-[10px] font-semibold text-emerald-700 mt-0.5">
                  Bulk JSON / ZIP
                </div>
              </div>
              <ArrowRight size={14} className="text-emerald-700 shrink-0" />
            </button>
          </div>

          {/* Unified Summary Table (Ek Jagah) */}
          <div className="rounded-2xl border border-slate-200 overflow-hidden bg-white">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-black text-slate-900">
                  Combined MCQ Summary (Ek Jagah)
                </h4>
                <p className="text-[11px] text-slate-500">
                  Competition ke liye Core Bank aur Class 6–12 NCERT/BSEB dono ka total
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/70 border-b border-slate-200 text-[10px] uppercase text-slate-500 font-black">
                    <th className="py-2.5 px-3">Source / Category</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Coverage / Ready</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Total MCQs</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Open</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-semibold text-slate-700">
                  <tr className="hover:bg-amber-50/40">
                    <td className="py-2.5 px-3 font-bold text-slate-900">
                      🏆 Competition Core (GK · GS · Math · Reasoning)
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                      {compTotals
                        ? `${compTotals.subjects} sub · ${compTotals.ready50Plus}/${compTotals.chapters} ch (50+)`
                        : 'Loading...'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-black text-amber-800 whitespace-nowrap">
                      {compTotals ? compOnlyTotal.toLocaleString() : '...'}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => switchMode('COMPETITION')}
                        className="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 text-[11px] font-bold cursor-pointer"
                      >
                        Prompts
                      </button>
                    </td>
                  </tr>

                  <tr className="hover:bg-blue-50/40">
                    <td className="py-2.5 px-3 font-bold text-slate-900">
                      📘 Class 6–12 · CBSE (Built-in + ZIP)
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                      6–8 (Min 50) · 9–12 (Min 80)
                    </td>
                    <td className="py-2.5 px-3 text-right font-black text-blue-700 whitespace-nowrap">
                      {classSummary ? cbseTotal.toLocaleString() : '...'}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => switchMode('CLASS_CBSE')}
                        className="px-2.5 py-1 rounded-lg bg-blue-100 hover:bg-blue-200 text-blue-900 text-[11px] font-bold cursor-pointer"
                      >
                        Prompts
                      </button>
                    </td>
                  </tr>

                  <tr className="hover:bg-orange-50/40">
                    <td className="py-2.5 px-3 font-bold text-slate-900">
                      📙 Class 6–12 · BSEB (Built-in + ZIP)
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                      6–8 (Min 50) · 9–12 (Min 80)
                    </td>
                    <td className="py-2.5 px-3 text-right font-black text-orange-700 whitespace-nowrap">
                      {classSummary ? bsebTotal.toLocaleString() : '...'}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => switchMode('CLASS_BSEB')}
                        className="px-2.5 py-1 rounded-lg bg-orange-100 hover:bg-orange-200 text-orange-900 text-[11px] font-bold cursor-pointer"
                      >
                        Prompts
                      </button>
                    </td>
                  </tr>

                  <tr className="bg-indigo-50/70 font-black text-slate-900">
                    <td className="py-3 px-3">
                      ✅ Competition + Class 6–12 Subtotal
                    </td>
                    <td className="py-3 px-3 text-[11px] font-bold text-indigo-700 whitespace-nowrap">
                      Combined Prep Pool
                    </td>
                    <td className="py-3 px-3 text-right text-sm text-indigo-900 whitespace-nowrap">
                      {classSummary && compTotals ? unifiedMappedTotal.toLocaleString() : '...'}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => switchMode('CLASS_ALL')}
                        className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer"
                      >
                        All 6–12
                      </button>
                    </td>
                  </tr>

                  {extraOtherZipCount > 0 && (
                    <tr className="bg-slate-50/60">
                      <td className="py-2.5 px-3 text-slate-700">
                        📦 Extra / Unmapped ZIP Lessons (Non-syllabus keys)
                      </td>
                      <td className="py-2.5 px-3 text-[11px] text-slate-500 whitespace-nowrap">
                        Included in full bank
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-slate-700 whitespace-nowrap">
                        +{extraOtherZipCount.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => switchMode('ZIP_UPLOAD')}
                          className="px-2.5 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 text-[11px] font-bold cursor-pointer"
                        >
                          ZIP
                        </button>
                      </td>
                    </tr>
                  )}

                  <tr className="bg-emerald-50 font-black text-emerald-950 border-t-2 border-emerald-200">
                    <td className="py-3 px-3">
                      🌟 GRAND TOTAL (All Sources Deduplicated)
                    </td>
                    <td className="py-3 px-3 text-[11px] font-bold text-emerald-700 whitespace-nowrap">
                      {classSummary
                        ? `Built-in ${classSummary.builtInTotal.toLocaleString()} + ZIP ${classSummary.zipTotal.toLocaleString()}`
                        : '...'}
                    </td>
                    <td className="py-3 px-3 text-right text-sm text-emerald-900 whitespace-nowrap">
                      {classSummary ? fullDeduplicatedTotal.toLocaleString() : '...'}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <span className="text-[10px] font-black text-emerald-700 uppercase">
                        No Double Count
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Class 6–12 Readiness Snapshot for Competition */}
          {classSummary && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-black text-slate-800">
                    Class 6–8 Readiness (Target: 50+ Qs / ch)
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {c68Ready}/{classSummary.c68TotalChapters} chapters ready ·{' '}
                    <span className="text-rose-600 font-bold">
                      {classSummary.c68Under50} baaki (&lt;50)
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => switchMode('CLASS_ALL')}
                  className="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-bold text-slate-700 shrink-0 cursor-pointer"
                >
                  Audit
                </button>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-black text-slate-800">
                    Class 9–12 Readiness (Target: 80+ Qs / ch)
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {c912Ready}/{classSummary.c912TotalChapters} chapters ready ·{' '}
                    <span className="text-rose-600 font-bold">
                      {classSummary.c912Under80} baaki (&lt;80)
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => switchMode('CLASS_ALL')}
                  className="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-bold text-slate-700 shrink-0 cursor-pointer"
                >
                  Audit
                </button>
              </div>
            </div>
          )}

          {/* All 19 Competition Subjects Compact Breakdown */}
          <div className="rounded-2xl border border-slate-200 overflow-hidden bg-white">
            <button
              type="button"
              onClick={() => setShowAllCompSubjects((prev) => !prev)}
              className="w-full px-4 py-3 bg-amber-50/70 hover:bg-amber-50 border-b border-amber-200/70 flex items-center justify-between gap-2 text-left cursor-pointer"
            >
              <div>
                <h4 className="text-sm font-black text-slate-900">
                  🏆 Competition Subjects Breakdown ({compTotals ? compTotals.subjects : 19} Subjects)
                </h4>
                <p className="text-[11px] text-slate-600">
                  {compTotals
                    ? `Total ${compTotals.mcqs.toLocaleString()} MCQs · ${compTotals.ready50Plus}/${compTotals.chapters} chapters (50+ Qs)`
                    : 'Sabhi competition JSON files load ho rahi hain...'}
                </p>
              </div>
              <span className="p-1.5 rounded-xl bg-white border border-amber-200 text-amber-800 shrink-0">
                {showAllCompSubjects ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </span>
            </button>

            {showAllCompSubjects && (
              <div className="overflow-x-auto max-h-96 overflow-y-auto">
                {compSubjects.length === 0 ? (
                  <div className="p-4 text-xs text-slate-500 text-center">
                    {compLoading ? 'Competition subjects load ho rahe hain...' : 'Koi subject data nahi mila.'}
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500 font-black">
                      <tr>
                        <th className="py-2 px-3">Subject</th>
                        <th className="py-2 px-3 text-center whitespace-nowrap">50+ / Ch</th>
                        <th className="py-2 px-3 text-right whitespace-nowrap">MCQs</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {[...compSubjects]
                        .sort((a, b) => b.totalMcqs - a.totalMcqs)
                        .map((sub) => (
                          <tr key={sub.fileKey} className="hover:bg-slate-50">
                            <td className="py-2 px-3">
                              <div className="font-bold text-slate-900 leading-snug">
                                {sub.titleHi}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {sub.titleEn} · {sub.subjectGroupHi}
                              </div>
                            </td>
                            <td className="py-2 px-3 text-center font-bold whitespace-nowrap">
                              <span
                                className={`px-2 py-0.5 rounded-lg text-[10px] ${
                                  sub.ready50Plus > 0
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {sub.ready50Plus}/{sub.totalChapters}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-right font-black text-slate-900 whitespace-nowrap">
                              {sub.totalMcqs.toLocaleString()}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── SECTION 1: CLASS 6-12 (CBSE / BSEB) AUDIT & ANTI-REPEAT PROMPT BUILDER ── */}
      <div className={isClassMode ? 'block' : 'hidden'}>
        <ClassBankAuditPanel
          settings={settings}
          defaultOpen
          autoScan
          forcedBoard={forcedBoard}
          onAuditReady={(summary) => setClassSummary(summary)}
        />
      </div>

      {/* ── SECTION 2: COMPETITION EXAM PROMPT BUILDER & GENERATOR ── */}
      {mode === 'COMPETITION' && (
        <div className="rounded-3xl bg-slate-950 p-3 sm:p-4 border border-slate-800">
          <AdminCompetitionAutoJsonGenerator
            onPreviewQuestions={(title, questions) => setPreviewModalData({ title, questions })}
            onAlert={(text, type = 'success') => showAlert(text, type)}
            onCatalogReady={(totals) => {
              setCompTotals(totals);
              loadCompCatalog();
            }}
          />
        </div>
      )}

      {/* ── SECTION 3: BULK ZIP / JSON UPLOAD ── */}
      {mode === 'ZIP_UPLOAD' && (
        <AdminQuestionBankZipImporter
          settings={settings}
          onBundleUploaded={onSaveBundleMeta}
          onClearBundles={onClearBundles}
          onSaveMcqBankBaseUrl={onSaveMcqBankBaseUrl}
        />
      )}

      {/* ── QUESTION PREVIEW MODAL (FOR COMPETITION CHAPTERS) ── */}
      {previewModalData && (
        <div className="fixed inset-0 z-[1000005] flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs">
          <div className="w-full max-w-2xl max-h-[85vh] rounded-3xl bg-slate-900 border border-slate-700 p-5 shadow-2xl flex flex-col space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-black text-white">
                  {previewModalData.title}
                </h3>
                <p className="text-xs text-slate-400">
                  कुल {previewModalData.questions.length} प्रश्न उपलब्ध
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewModalData(null)}
                className="p-1.5 rounded-xl bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 pr-1">
              {previewModalData.questions.map((q, idx) => {
                const optLabels = ['A', 'B', 'C', 'D'];
                return (
                  <div key={idx} className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="px-2 py-0.5 rounded text-[10px] font-black bg-indigo-500/20 text-indigo-300">
                        Q{idx + 1}
                      </span>
                      {q.topic && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-800 text-slate-300">
                          {q.topic}
                        </span>
                      )}
                    </div>
                    <p className="text-xs sm:text-sm font-bold text-white whitespace-pre-wrap leading-relaxed">
                      {q.question}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {(q.options || []).map((opt, oi) => (
                        <div
                          key={oi}
                          className={`px-2.5 py-1.5 rounded-xl text-xs border ${
                            oi === q.correctAnswer
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 font-bold'
                              : 'bg-slate-900 border-slate-800 text-slate-300'
                          }`}
                        >
                          {optLabels[oi] || oi + 1}. {opt}
                        </div>
                      ))}
                    </div>
                    {q.explanation && (
                      <p className="text-[11px] text-slate-400 pt-1 border-t border-slate-800/80">
                        💡 {q.explanation}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
