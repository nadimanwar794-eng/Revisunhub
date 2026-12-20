// @ts-nocheck
import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Trophy,
  Lock,
  Unlock,
  Clock,
  CheckCircle2,
  AlertCircle,
  Play,
  Sparkles,
  ChevronRight,
  ShieldCheck,
  Star,
  FileText,
  X,
  Zap,
  ArrowRight,
  RotateCcw,
  BookOpen,
  Share2,
  Check
} from 'lucide-react';
import {
  PracticeSetMeta,
  PRACTICE_SETS_CONFIG,
  buildPracticeSetQuestions,
} from '../utils/competitionPracticeSets';
import { buildClassAutoPracticeSets } from '../utils/classAutoPracticeSets';
import { subscribeMcqLessons } from '../firebase';
import { isSubscriptionFromCoins } from '../utils/subscriptionUtils';
import { CompetitionPracticeSetModal } from './CompetitionPracticeSetModal';
import { SetLeaderboardModal } from './SetLeaderboardModal';
import { hapticLight, hapticStrong } from '../utils/haptic';

interface Props {
  user: any;
  settings: any;
  compMcqPracticeLessons?: any[];
  isDarkMode?: boolean;
  onOpenStore?: () => void;
  onClose?: () => void;
}

export const CompetitionPracticeSetLauncher: React.FC<Props> = ({
  user,
  settings,
  compMcqPracticeLessons = [],
  isDarkMode = false,
  onOpenStore,
  onClose
}) => {
  const [selectedSet, setSelectedSet] = useState<PracticeSetMeta | null>(null);
  const [drawerSet, setDrawerSet] = useState<PracticeSetMeta | null>(null);
  const [activeLeaderboardSet, setActiveLeaderboardSet] = useState<PracticeSetMeta | null>(null);
  const [showVipLockAlert, setShowVipLockAlert] = useState<{
    open: boolean;
    title: string;
    isFromCoins?: boolean;
    hasNoSub?: boolean;
  } | null>(null);
  const [allLessons, setAllLessons] = useState<any[]>([]);

  // Weekly countdown info for banner
  const weekCountdown = useMemo(() => {
    const now = new Date();
    const day = now.getDay();
    const daysUntilSunday = (7 - day) % 7;
    const nextSunday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysUntilSunday, 23, 59, 59);
    const diffMs = Math.max(0, nextSunday.getTime() - now.getTime());
    const hours = Math.floor(diffMs / (1000 * 60 * 60));
    const mins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
    return `${hours}h ${mins}m`;
  }, []);

  // ─────────────────────────────────────────────────────────────────────────────
  // SUBSCRIPTION & LOCKING RULES
  // 1. Both Basic & Ultra sets are premium (require subscription).
  // 2. Basic subscription unlocks BOTH Bihar Police (Basic) & BSSC (Ultra) sets!
  // 3. Subscriptions acquired with credits/coins do NOT unlock ("credit se liya hua subscription pe na milega").
  // 4. Sets 1 & 2 of Bihar Police AND Sets 1 & 2 of BSSC are completely FREE!
  // ─────────────────────────────────────────────────────────────────────────────
  const isAdmin = user?.role === 'ADMIN' || user?.role === 'SUB_ADMIN';
  const isFromCoins = isSubscriptionFromCoins(user);
  
  // Real active subscription (excluding coin/credit purchases)
  const isSubscribedPaid = !isFromCoins && (
    Boolean(user?.isPremium) ||
    Boolean(user?.subscriptionLevel) ||
    Boolean(user?.subscriptionEndDate && new Date(user.subscriptionEndDate).getTime() > Date.now())
  );
  
  const hasAccessToPremiumSets = isAdmin || isSubscribedPaid;

  // Real-time lessons listener to automatically form Class 10 & 12 subject sets
  useEffect(() => {
    const unsub = subscribeMcqLessons(lessons => {
      setAllLessons(lessons || []);
    });
    return unsub;
  }, []);

  // Auto-generated Class 10 Subject Sets
  const class10Sets = useMemo(() => {
    return buildClassAutoPracticeSets('10', allLessons, settings);
  }, [allLessons, settings]);

  // Auto-generated Class 12 Subject Sets
  const class12Sets = useMemo(() => {
    return buildClassAutoPracticeSets('12', allLessons, settings);
  }, [allLessons, settings]);

  // Convert custom practice sets configured by Admin
  const customSetsAsMeta: (PracticeSetMeta & { customQuestions?: any[]; isCustom?: boolean; isSubjectSet?: boolean })[] = (settings?.customPracticeSets || []).map((cs: any, idx: number) => {
    const qs: any[] = Array.isArray(cs.questions) ? cs.questions : [];
    const total = qs.length || (cs.type === 'ULTRA' ? 150 : 100);
    const secCounts: Record<'gk' | 'gs' | 'math' | 'reasoning', number> = { gk: 0, gs: 0, math: 0, reasoning: 0 };
    qs.forEach((q: any) => {
      const s = q?.sectionId;
      if (s === 'gs' || s === 'math' || s === 'reasoning') secCounts[s]++;
      else secCounts.gk++;
    });
    const dynamicSections = qs.length > 0
      ? ([
          { id: 'gk', name: 'General Knowledge', hindiName: 'सामान्य ज्ञान (GK)', icon: '📖', targetCount: secCounts.gk },
          { id: 'gs', name: 'General Science', hindiName: 'सामान्य विज्ञान (GS)', icon: '🔬', targetCount: secCounts.gs },
          { id: 'math', name: 'Mathematics', hindiName: 'गणित (Math)', icon: '🔢', targetCount: secCounts.math },
          { id: 'reasoning', name: 'Mental Ability', hindiName: 'तर्कशक्ति (Reasoning)', icon: '🧩', targetCount: secCounts.reasoning },
        ] as const).filter(s => s.targetCount > 0)
      : [
          { id: 'gk' as const, name: 'General Knowledge', hindiName: 'सामान्य ज्ञान (GK)', icon: '📖', targetCount: Math.round(total * 0.5) },
          { id: 'gs' as const, name: 'General Science', hindiName: 'सामान्य विज्ञान (GS)', icon: '🔬', targetCount: Math.round(total * 0.3) },
          { id: 'math' as const, name: 'Mathematics', hindiName: 'गणित (Math)', icon: '🔢', targetCount: Math.round(total * 0.2) }
        ];

    return {
      id: cs.id,
      setNumber: 100 + idx,
      type: (cs.type === 'ULTRA' ? 'ULTRA' : 'BASIC') as any,
      title: cs.title,
      subtitle: cs.subtitle || `${qs.length || 0} प्रश्न · ${cs.durationMinutes || (cs.type === 'ULTRA' ? 120 : 60)} मिनट`,
      description: cs.description || `${cs.targetExam || 'प्रतियोगिता परीक्षा'} स्पेशल अभ्यास सेट।`,
      targetExam: cs.targetExam || (cs.type === 'ULTRA' ? 'BSSC Inter Level / SSC' : 'Bihar Police Constable'),
      durationMinutes: cs.durationMinutes || (cs.type === 'ULTRA' ? 120 : 60),
      totalQuestions: total,
      negativeMarking: cs.negativeMarking ?? (cs.type === 'ULTRA'),
      marksPerQuestion: cs.marksPerQuestion || 1,
      negativePenalty: cs.negativePenalty ?? (cs.type === 'ULTRA' ? 0.25 : 0),
      sections: dynamicSections,
      customQuestions: cs.questions,
      isCustom: true
    };
  });

  // Convert subject-wise question pools into practice sets for subject-level training
  const subjectSetsAsMeta: (PracticeSetMeta & { customQuestions?: any[]; isCustom?: boolean; isSubjectSet?: boolean })[] = (settings?.subjectMcqPools || []).map((pool: any, idx: number) => {
    const subj = String(pool.subject || '').toUpperCase();
    const mappedSectionId: 'gk' | 'gs' | 'math' | 'reasoning' =
      subj === 'MATH' || subj === 'MATHEMATICS'
        ? 'math'
        : subj === 'SCIENCE' || subj === 'GS' || subj === 'PHYSICS' || subj === 'CHEMISTRY' || subj === 'BIOLOGY'
        ? 'gs'
        : subj === 'REASONING'
        ? 'reasoning'
        : 'gk';

    return {
      id: pool.id,
      setNumber: 200 + idx,
      type: 'BASIC' as any,
      title: pool.setName,
      subtitle: `${pool.questions?.length || 0} प्रश्न · 15 मिनट · ${pool.subjectLabel || pool.subject}`,
      description: `${pool.targetExam || 'प्रतियोगिता परीक्षा'} — ${pool.subjectLabel || pool.subject} स्पेशल विषय टेस्ट।`,
      targetExam: pool.targetExam || 'General',
      durationMinutes: Math.max(10, Math.round((pool.questions?.length || 10) * 1.2)),
      totalQuestions: pool.questions?.length || 10,
      negativeMarking: false,
      marksPerQuestion: 1,
      negativePenalty: 0,
      sections: [
        { id: mappedSectionId, name: pool.subjectLabel || 'Subject Practice', hindiName: pool.subjectLabel || 'विषय टेस्ट', icon: '📚', targetCount: pool.questions?.length || 10 }
      ],
      customQuestions: pool.questions,
      isCustom: true,
      isSubjectSet: true
    };
  });

  // Combine all available sets
  const allAvailableSets = useMemo(() => [
    ...PRACTICE_SETS_CONFIG,
    ...customSetsAsMeta,
    ...subjectSetsAsMeta,
    ...class10Sets,
    ...class12Sets
  ], [customSetsAsMeta, subjectSetsAsMeta, class10Sets, class12Sets]);

  // Check if a specific set is free for all users:
  // - Bihar Police (Basic) Set 1 & Set 2 are FREE!
  // - BSSC (Ultra) Set 1 & Set 2 are FREE!
  // - Class 10 & 12 Board sets are FREE!
  const isSetFree = (meta?: PracticeSetMeta | null) => {
    if (!meta) return true;
    if ((meta as any).isClassSet) return true;
    if ((meta as any).isSubjectSet) return true;

    // Bihar Police: Set 1 & Set 2 free
    if (meta.type === 'BASIC' && (meta.setNumber === 1 || meta.setNumber === 2)) {
      return true;
    }

    // BSSC / SSC: Set 1 & Set 2 free
    if (meta.type === 'ULTRA' && (meta.setNumber === 1 || meta.setNumber === 2)) {
      return true;
    }

    return false;
  };

  // Check if a set is locked for the current student
  const checkSetLocked = (meta?: PracticeSetMeta | null): boolean => {
    if (!meta) return false;
    if (isAdmin) return false;
    if (isSetFree(meta)) return false;

    // Set 3+ requires subscription. Basic subscription unlocks both Basic & Ultra sets.
    // Credit-acquired subscriptions do NOT unlock.
    return !hasAccessToPremiumSets;
  };

  const handleStartSet = (meta: PracticeSetMeta) => {
    hapticLight();

    if (checkSetLocked(meta)) {
      hapticStrong();
      setShowVipLockAlert({
        open: true,
        title: meta.title,
        isFromCoins: isFromCoins,
        hasNoSub: !user?.isPremium
      });
      return;
    }

    // Unlocked -> Launch Modal
    setSelectedSet(meta);
    setDrawerSet(null);
  };

  const handleOpenDrawer = (meta: PracticeSetMeta) => {
    hapticLight();
    setDrawerSet(meta);
  };

  return (
    <div className="space-y-3 max-w-5xl w-full mx-auto pb-6">
      {/* Compact Header Strip */}
      <div
        className={`rounded-xl border px-3.5 py-2.5 flex flex-col gap-1 ${
          isDarkMode
            ? 'bg-slate-900 border-slate-800 text-white'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-sm font-bold tracking-tight truncate">
            प्रैक्टिस सेट्स व साप्ताहिक रैंक
          </h1>
          <span
            className={`inline-flex items-center gap-1 text-[11px] font-semibold tabular-nums shrink-0 ${
              isDarkMode ? 'text-slate-300' : 'text-slate-600'
            }`}
          >
            <Clock size={12} className="text-teal-600 dark:text-teal-400" />
            <span>रीसेट {weekCountdown}</span>
          </span>
        </div>
        <p className={`text-[11px] leading-snug ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
          बिहार पुलिस (100 Qs) व BSSC (150 Qs) के सेट 1 व 2 मुफ़्त · बेसिक प्लान में सभी सेट्स अनलॉक
        </p>
      </div>

      {/* Sets Grid — Compact Solid High-Contrast Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {allAvailableSets.map(meta => {
          const isBasic = meta.type === 'BASIC';
          const isClassSet = Boolean((meta as any).isClassSet);
          const isSubject = Boolean((meta as any).isSubjectSet);
          const isFree = isSetFree(meta);
          const isLocked = checkSetLocked(meta);

          const categoryLabel = isClassSet
            ? `कक्षा ${(meta as any).classLevel} ऑटो-सेट`
            : isSubject
            ? 'विषय-वार टेस्ट'
            : isBasic
            ? 'बिहार पुलिस · 100 Qs'
            : 'BSSC / SSC · 150 Qs';

          return (
            <div
              key={meta.id}
              onClick={() => handleOpenDrawer(meta)}
              className={`p-3 rounded-xl border transition-colors text-left cursor-pointer ${
                isDarkMode
                  ? 'bg-slate-900 border-slate-800 hover:border-slate-700'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              {/* Top Meta Line (Zero-pill) */}
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className={`font-semibold truncate ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  {categoryLabel}
                </span>

                {isFree ? (
                  <span className="inline-flex items-center gap-1 font-bold text-teal-700 dark:text-teal-400 shrink-0">
                    <Unlock size={11} />
                    <span>मुफ़्त</span>
                  </span>
                ) : isLocked ? (
                  <span className="inline-flex items-center gap-1 font-bold text-amber-700 dark:text-amber-400 shrink-0">
                    <Lock size={11} />
                    <span>VIP</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 font-bold text-teal-700 dark:text-teal-400 shrink-0">
                    <Unlock size={11} />
                    <span>अनलॉक्ड</span>
                  </span>
                )}
              </div>

              {/* Title */}
              <h3
                className={`text-sm font-bold mt-1 leading-snug line-clamp-1 ${
                  isDarkMode ? 'text-white' : 'text-slate-900'
                }`}
              >
                {meta.title}
              </h3>

              {/* Compact Specs Line (Zero-pill, tabular numerals) */}
              <div
                className={`flex items-center flex-wrap gap-x-2 gap-y-0.5 mt-1.5 text-[11px] font-medium tabular-nums ${
                  isDarkMode ? 'text-slate-300' : 'text-slate-600'
                }`}
              >
                <span className="inline-flex items-center gap-1">
                  <Clock size={11} className={isDarkMode ? 'text-slate-400' : 'text-slate-500'} />
                  <span>{meta.durationMinutes} Min</span>
                </span>
                <span aria-hidden="true" className={isDarkMode ? 'text-slate-700' : 'text-slate-300'}>·</span>
                <span>{meta.totalQuestions} प्रश्न</span>
                <span aria-hidden="true" className={isDarkMode ? 'text-slate-700' : 'text-slate-300'}>·</span>
                <span className={meta.negativeMarking ? 'text-rose-600 dark:text-rose-400 font-semibold' : 'text-teal-700 dark:text-teal-400 font-semibold'}>
                  {meta.negativeMarking ? '-0.25 Neg' : 'No Negative'}
                </span>
              </div>

              {/* Subject Split — Quiet Unboxed Text */}
              {meta.sections.length > 0 && (
                <div className={`text-[11px] mt-1 tabular-nums truncate ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  {meta.sections
                    .map(s => `${s.hindiName.split(' ')[0]} ${s.targetCount}Q`)
                    .join(' · ')}
                </div>
              )}

              {/* Compact Action Row */}
              <div
                className={`mt-2.5 pt-2.5 border-t flex items-center gap-2 ${
                  isDarkMode ? 'border-slate-800' : 'border-slate-100'
                }`}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    hapticLight();
                    setActiveLeaderboardSet(meta);
                  }}
                  className={`h-9 px-3 rounded-lg border text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors active:scale-95 cursor-pointer shrink-0 ${
                    isDarkMode
                      ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Trophy size={13} className="text-amber-600 dark:text-amber-400" />
                  <span>रैंक</span>
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleOpenDrawer(meta);
                  }}
                  className={`flex-1 h-9 px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors active:scale-95 cursor-pointer ${
                    isLocked
                      ? isDarkMode
                        ? 'bg-amber-500/15 border border-amber-500/40 text-amber-300 hover:bg-amber-500/25'
                        : 'bg-amber-50 border border-amber-300 text-amber-800 hover:bg-amber-100'
                      : 'bg-teal-600 hover:bg-teal-700 text-white'
                  }`}
                >
                  {isLocked ? (
                    <>
                      <Lock size={13} />
                      <span>अनलॉक VIP</span>
                    </>
                  ) : (
                    <>
                      <Play size={12} className="fill-current" />
                      <span>{isFree ? 'मुफ़्त टेस्ट शुरू करें' : 'टेस्ट शुरू करें'}</span>
                      <ChevronRight size={14} />
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* ── TEST LAUNCH DRAWER (BOTTOM SHEET) ── */}
      {drawerSet && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150"
          style={{ zIndex: 9999999 }}
          onClick={() => setDrawerSet(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-lg rounded-t-2xl sm:rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[90vh] sm:max-h-[86vh] animate-in slide-in-from-bottom-6 duration-200 ${
              isDarkMode
                ? 'bg-slate-900 border-slate-800 text-white'
                : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            {/* Mobile drag handle */}
            <div className="w-full flex justify-center pt-2.5 pb-0.5 sm:hidden shrink-0">
              <div className={`w-10 h-1 rounded-full ${isDarkMode ? 'bg-slate-700' : 'bg-slate-300'}`} />
            </div>

            {/* Drawer Header */}
            <div
              className={`px-4 py-3 border-b flex items-start justify-between gap-3 shrink-0 ${
                isDarkMode ? 'border-slate-800' : 'border-slate-100'
              }`}
            >
              <div className="space-y-0.5 min-w-0">
                <div className={`text-[11px] font-semibold flex items-center gap-1.5 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  <span className={isSetFree(drawerSet) ? 'text-teal-700 dark:text-teal-400 font-bold' : 'text-amber-700 dark:text-amber-400 font-bold'}>
                    {isSetFree(drawerSet)
                      ? 'मुफ़्त सेट'
                      : drawerSet.type === 'ULTRA'
                      ? 'Ultra Set'
                      : 'Basic Set'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{drawerSet.targetExam}</span>
                </div>
                <h3 className="text-base font-bold leading-snug">
                  {drawerSet.title}
                </h3>
              </div>

              <button
                type="button"
                onClick={() => setDrawerSet(null)}
                className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                  isDarkMode
                    ? 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                }`}
                title="बंद करें"
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="p-4 overflow-y-auto space-y-3.5 no-scrollbar flex-1 pb-6">
              {/* Compact Specs Grid */}
              <div className="grid grid-cols-4 gap-2 text-center">
                {[
                  { label: 'समय', value: `${drawerSet.durationMinutes}m` },
                  { label: 'प्रश्न', value: `${drawerSet.totalQuestions}` },
                  {
                    label: 'नेगेटिव',
                    value: drawerSet.negativeMarking ? '-0.25' : '0',
                    cls: drawerSet.negativeMarking ? 'text-rose-600 dark:text-rose-400' : 'text-teal-700 dark:text-teal-400',
                  },
                  { label: 'रैंक', value: 'Live', cls: 'text-amber-700 dark:text-amber-400' },
                ].map(item => (
                  <div
                    key={item.label}
                    className={`py-2 px-1.5 rounded-xl border ${
                      isDarkMode ? 'bg-slate-800/70 border-slate-700' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className={`text-[10px] font-semibold ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                      {item.label}
                    </div>
                    <div className={`text-sm font-bold tabular-nums mt-0.5 ${item.cls || ''}`}>
                      {item.value}
                    </div>
                  </div>
                ))}
              </div>

              {drawerSet.description && (
                <p className={`text-xs leading-relaxed ${isDarkMode ? 'text-slate-300' : 'text-slate-600'}`}>
                  {drawerSet.description}
                </p>
              )}

              {/* Section Breakdown */}
              <div
                className={`p-3 rounded-xl border space-y-2.5 ${
                  isDarkMode ? 'bg-slate-800/50 border-slate-800' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between text-xs font-bold">
                  <span>विषयवार प्रश्न विभाजन</span>
                  <span className={`tabular-nums font-semibold ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                    कुल {drawerSet.totalQuestions} Qs
                  </span>
                </div>

                <div className={`h-1.5 w-full rounded-full overflow-hidden flex ${isDarkMode ? 'bg-slate-700' : 'bg-slate-200'}`}>
                  {drawerSet.sections.map((sec, idx) => {
                    const pct = Math.round((sec.targetCount / drawerSet.totalQuestions) * 100);
                    const colors = ['bg-teal-600', 'bg-emerald-500', 'bg-amber-500', 'bg-slate-500'];
                    return (
                      <div
                        key={sec.id}
                        style={{ width: `${pct}%` }}
                        className={`${colors[idx % colors.length]}`}
                        title={`${sec.name}: ${sec.targetCount} (${pct}%)`}
                      />
                    );
                  })}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {drawerSet.sections.map(sec => (
                    <div
                      key={sec.id}
                      className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs ${
                        isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                      }`}
                    >
                      <span className="font-medium truncate">{sec.hindiName}</span>
                      <span className="font-bold text-teal-700 dark:text-teal-400 tabular-nums ml-2 shrink-0">
                        {sec.targetCount}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Guidelines */}
              <div className={`space-y-1.5 text-[11px] leading-relaxed ${isDarkMode ? 'text-slate-300' : 'text-slate-600'}`}>
                <h4 className={`text-xs font-bold flex items-center gap-1.5 ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                  <ShieldCheck size={13} className="text-teal-600 dark:text-teal-400" />
                  <span>परीक्षा निर्देश</span>
                </h4>
                <p>· टेस्ट शुरू करते ही टाइमर चलेगा; समय समाप्त होने पर स्वतः सबमिट होगा।</p>
                <p>· सभी विद्यार्थियों के लिए समान प्रश्न पत्र रहेगा ताकि रैंकिंग निष्पक्ष रहे।</p>
                <p>· सबमिट के बाद रैंक, मार्क्स व पूरी व्याख्या तुरंत उपलब्ध होगी।</p>
              </div>
            </div>

            {/* Sticky Bottom Actions */}
            <div
              className={`px-4 py-3 pb-14 sm:pb-3 border-t flex items-center gap-2 shrink-0 ${
                isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  hapticLight();
                  setActiveLeaderboardSet(drawerSet);
                }}
                className={`h-10 px-3.5 rounded-lg border text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors active:scale-95 cursor-pointer shrink-0 ${
                  isDarkMode
                    ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Trophy size={13} className="text-amber-600 dark:text-amber-400" />
                <span>रैंक</span>
              </button>

              <button
                type="button"
                onClick={() => handleStartSet(drawerSet)}
                className={`flex-1 h-10 px-4 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors active:scale-95 cursor-pointer ${
                  checkSetLocked(drawerSet)
                    ? 'bg-amber-600 hover:bg-amber-700 text-white'
                    : 'bg-teal-600 hover:bg-teal-700 text-white'
                }`}
              >
                {checkSetLocked(drawerSet) ? (
                  <>
                    <Lock size={14} />
                    <span>अनलॉक के लिए सब्सक्रिप्शन लें</span>
                  </>
                ) : (
                  <>
                    <Play size={14} className="fill-current" />
                    <span>{isSetFree(drawerSet) ? 'मुफ़्त टेस्ट शुरू करें' : 'टेस्ट शुरू करें'}</span>
                    <ArrowRight size={14} />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── VIP LOCK PROMPT MODAL ── */}
      {showVipLockAlert?.open && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150"
          style={{ zIndex: 9999999 }}
        >
          <div
            className={`w-full max-w-sm rounded-2xl border p-4 sm:p-5 shadow-2xl text-center space-y-3.5 animate-in zoom-in-95 duration-150 ${
              isDarkMode
                ? 'bg-slate-900 border-slate-800 text-white'
                : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-400 flex items-center justify-center mx-auto">
              <Lock size={20} />
            </div>

            <div className="space-y-1">
              <div className="text-[11px] font-bold text-amber-700 dark:text-amber-400">
                प्रीमियम प्रैक्टिस सेट
              </div>
              <h3 className="text-base font-bold">
                {showVipLockAlert.title}
              </h3>
              <p className={`text-xs leading-relaxed ${isDarkMode ? 'text-slate-300' : 'text-slate-600'}`}>
                {showVipLockAlert.isFromCoins ? (
                  <>
                    आपने <strong>क्रेडिट्स (Coins)</strong> से सब्सक्रिप्शन लिया है। प्रैक्टिस सेट्स केवल <strong>डायरेक्ट मुख्य सब्सक्रिप्शन</strong> पर उपलब्ध हैं।
                  </>
                ) : (
                  <>
                    बिहार पुलिस व BSSC के सेट 1 व 2 मुफ़्त हैं। सेट 3 और आगे के सभी सेट्स के लिए सब्सक्रिप्शन आवश्यक है।
                  </>
                )}
              </p>
            </div>

            <div
              className={`p-3 rounded-xl border text-left text-[11px] space-y-1.5 ${
                isDarkMode
                  ? 'bg-slate-800/70 border-slate-700 text-slate-300'
                  : 'bg-slate-50 border-slate-200 text-slate-600'
              }`}
            >
              <div className={`text-xs font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                सब्सक्रिप्शन में शामिल:
              </div>
              <div className="flex items-center gap-1.5">
                <Check size={12} className="text-teal-600 shrink-0" />
                <span>बिहार पुलिस + BSSC अल्ट्रा सेट्स दोनों शामिल</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Check size={12} className="text-teal-600 shrink-0" />
                <span>60 व 120 मिनट का टाइमर व निगेटिव मार्किंग</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Check size={12} className="text-teal-600 shrink-0" />
                <span>साप्ताहिक रैंक एवं पूरी व्याख्या</span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowVipLockAlert(null)}
                className={`flex-1 h-9 rounded-lg text-xs font-bold border cursor-pointer ${
                  isDarkMode
                    ? 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
                    : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                }`}
              >
                बंद करें
              </button>
              {onOpenStore && (
                <button
                  type="button"
                  onClick={() => {
                    setShowVipLockAlert(null);
                    onOpenStore();
                  }}
                  className="flex-1 h-9 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold active:scale-95 transition-colors cursor-pointer"
                >
                  अपग्रेड करें
                </button>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── TEST MODAL LAUNCHER ── */}
      {selectedSet && (
        <CompetitionPracticeSetModal
          meta={selectedSet}
          user={user}
          questions={
            (selectedSet as any).customQuestions?.length > 0
              ? (selectedSet as any).customQuestions.map((q: any, i: number) => ({
                  ...q,
                  sectionId: q.sectionId || selectedSet.sections?.[0]?.id || 'gk',
                  setQuestionNumber: i + 1
                }))
              : buildPracticeSetQuestions(selectedSet, {
                  lucentNotes: settings?.lucentNotes || [],
                  competitionMcqs: settings?.competitionMcqs || [],
                  subjectMcqPools: settings?.subjectMcqPools || [],
                  mcqLessons: compMcqPracticeLessons,
                  customMcqs: user?.customMcqs || []
                })
          }
          onClose={() => setSelectedSet(null)}
          onSaveResult={(res) => {
            // Callback for result handling
          }}
        />
      )}

      {/* ── SET LEADERBOARD MODAL ── */}
      {activeLeaderboardSet && (
        <SetLeaderboardModal
          setId={activeLeaderboardSet.id}
          setTitle={activeLeaderboardSet.title}
          targetExam={activeLeaderboardSet.targetExam}
          maxMarks={activeLeaderboardSet.totalQuestions * (activeLeaderboardSet.marksPerQuestion || 1)}
          user={user}
          isOpen={Boolean(activeLeaderboardSet)}
          onClose={() => setActiveLeaderboardSet(null)}
        />
      )}
    </div>
  );
};
