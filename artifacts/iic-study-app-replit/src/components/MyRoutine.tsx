// @ts-nocheck
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  CalendarCheck, ChevronLeft, BookOpen, Atom, Globe, Trophy,
  Zap, Target, TrendingUp,
  FlaskConical, Landmark, BarChart3, Plus, Minus,
  Check, ChevronDown, ChevronUp, Sparkles, RefreshCw,
  ListChecks, LayoutGrid, HelpCircle, X, CheckCircle2, XCircle,
  Lock, Trash2, Settings, Search, Layers, ListFilter,
} from 'lucide-react';
import {
  loadRoutineData, saveRoutineData, checkAndResetDaily,
  getSkipCost,
  LESSON_COMPLETE_REWARD, SKIP_LESSON_COST_PER_LESSON,
  getUserSubTier, ensureTodayClaimEntry,
  getDailyClaimAmount,
  getBaseSlotCount, getTierSlotCost, getActualMaxSlots,
  ROUTINE_FREE_BASE_SLOTS, unlockRevisionLesson,
  TIER_SLOT_DIAMOND_COST,
  type RoutineData, type RoutineSubjectConfig, type UserSubTier, type RoutineSlot,
  type RoutineCategory, type RoutineCategorySubject,
  isMultiPageRoutineNote, sanitizeRoutineCategories, isRoutineSubjectNameExcluded,
  isAcademicSchoolNote, ACADEMIC_SUBJECT_NAMES,
} from '../utils/routineStorage';
import { recordSubjectCompletedForBreak } from '../utils/focusGuardianEngine';
import { applyDeduction, getTotalCredits } from '../utils/creditSystem';
import { CreditConfirmationModal } from './CreditConfirmationModal';
import { saveUserToLive } from '../firebase';
import { getLevelInfo } from '../utils/levelSystem';
import { scheduleRoutineSync, syncRoutineNow } from '../utils/routineFirebaseSync';
import {
  isRoutineMcqDone, getAutoTrackSnapshot, getRoutineMcqScore,
  getStarRating, getMistakeCount, getMaskCount, getLessonTotalTime,
  isLessonAutoComplete, isLessonRewarded, markLessonRewarded,
  isRoutinePageMcqDone, getRoutinePageMcqScore, countPageMcqDone,
  getPageMcqPercent, getPageMcqBestPercent,
  getLessonPageAvgPercent, getLessonBestPageAvgPercent,
  getPageTime,
  isMathLessonManualDone, setMathLessonManualDone, isMathKey,
} from '../utils/routineAutoTrack';
import { scheduleRoutineLessonForRevision } from '../utils/revisionTrackerV2';
import { RoutineRevisionBadge } from './RoutineRevisionBadge';
import { tryEarnScore, getActiveBoost } from '../utils/scoreSystem';
import { DailyEventPage, getRevisionSubjectTheme } from './DailyEventPage';
import { useAppTheme } from '../utils/themeContext';
import { pedroSpeak, stopPedroVoice } from '../utils/pedroVoiceManager';
import { getRoutineSpeechSummary } from './PedroAssistant';
import { notifyStudyProgressMilestone } from './NotificationManager';
import { SevenDayRoutineModal } from './SevenDayRoutineModal';
import { SmartRoutineWizard } from './SmartRoutineWizard';
import { getSlotUnlockStatus } from '../utils/routineStorage';
import { CLASS_10_FAKE_LESSONS } from '../constants/class10SeedLessons';
import { resolveTelegramUrl } from '../services/telegramStorageService';

const TASK_COMPLETE_PTS = 50; // (25 pts Notes + 25 pts MCQ per lesson)



// ── Types ────────────────────────────────────────────────────────────────────
interface LucentEntry {
  id: string;
  subject: string;
  lessonTitle: string;
  bookName?: string;
  classLevel?: string;
  pages?: any[];
}

type SubjectCategory = 'SCIENCE' | 'SOCIAL_SCIENCE' | 'OTHER';

const SCIENCE_SUBJECTS = new Set(['physics', 'chemistry', 'biology', 'science', 'botany', 'zoology', 'math', 'maths', 'mathematics']);
const SOCIAL_SUBJECTS  = new Set(['history', 'polity', 'economics', 'geography', 'civics', 'sociology', 'political_science', 'political science']);

function getCategory(subjectId: string): SubjectCategory {
  const id = subjectId.toLowerCase().replace(/\s+/g, '_');
  if (SCIENCE_SUBJECTS.has(id)) return 'SCIENCE';
  if (SOCIAL_SUBJECTS.has(id))  return 'SOCIAL_SCIENCE';
  return 'OTHER';
}

function getToday() { return new Date().toISOString().split('T')[0]; }

function buildSubjectGroups(notes: LucentEntry[]): Record<string, LucentEntry[]> {
  const groups: Record<string, LucentEntry[]> = {};
  (notes || []).forEach(e => {
    if (!isMultiPageRoutineNote(e)) return;
    const sid = (e.subject || 'other').toLowerCase().trim();
    if (isRoutineSubjectNameExcluded(sid)) return;
    if (!groups[sid]) groups[sid] = [];
    groups[sid].push(e);
  });
  return groups;
}

function buildSubjectConfigs(notes: LucentEntry[], existing: RoutineSubjectConfig[]): RoutineSubjectConfig[] {
  const groups = buildSubjectGroups(notes);
  return Object.entries(groups).map(([sid, lessons]) => {
    const prev = existing.find(e => e.id === sid);
    return {
      id: sid,
      name: capitalise(sid.replace(/_/g, ' ')),
      category: getCategory(sid),
      routineApplied: prev?.routineApplied ?? true,
      startLessonIndex: prev?.startLessonIndex ?? 0,
      totalLessons: lessons.length,
      currentLessonIndex: prev?.currentLessonIndex ?? 0,
    };
  });
}

function capitalise(s: string) { return s.replace(/\b\w/g, c => c.toUpperCase()); }

// ── Subject icon & color map ──────────────────────────────────────────────────
const SUBJECT_META: Record<string, { icon: React.ReactNode; color: string; bg: string; border: string }> = {
  physics:           { icon: <Atom size={18} />,        color: 'text-blue-600',    bg: 'bg-blue-50',    border: 'border-blue-200' },
  chemistry:         { icon: <FlaskConical size={18} />, color: 'text-green-600',   bg: 'bg-green-50',   border: 'border-green-200' },
  biology:           { icon: <Sparkles size={18} />,     color: 'text-emerald-600', bg: 'bg-emerald-50', border: 'border-emerald-200' },
  science:           { icon: <Atom size={18} />,         color: 'text-cyan-600',    bg: 'bg-cyan-50',    border: 'border-cyan-200' },
  history:           { icon: <Landmark size={18} />,     color: 'text-amber-600',   bg: 'bg-amber-50',   border: 'border-amber-200' },
  polity:            { icon: <Globe size={18} />,        color: 'text-indigo-600',  bg: 'bg-indigo-50',  border: 'border-indigo-200' },
  'political science':{ icon: <Globe size={18} />,       color: 'text-indigo-600',  bg: 'bg-indigo-50',  border: 'border-indigo-200' },
  economics:         { icon: <TrendingUp size={18} />,   color: 'text-orange-600',  bg: 'bg-orange-50',  border: 'border-orange-200' },
  geography:         { icon: <BarChart3 size={18} />,    color: 'text-teal-600',    bg: 'bg-teal-50',    border: 'border-teal-200' },
  math:              { icon: <Zap size={18} />,          color: 'text-purple-600',  bg: 'bg-purple-50',  border: 'border-purple-200' },
  maths:             { icon: <Zap size={18} />,          color: 'text-purple-600',  bg: 'bg-purple-50',  border: 'border-purple-200' },
  mathematics:       { icon: <Zap size={18} />,          color: 'text-purple-600',  bg: 'bg-purple-50',  border: 'border-purple-200' },
};
const DEFAULT_META = { icon: <BookOpen size={18} />, color: 'text-slate-600', bg: 'bg-slate-50', border: 'border-slate-200' };

// ── Toggle track color map (explicit hex — avoids Tailwind JIT purge of dynamic class names) ─
const SUBJECT_TOGGLE_COLOR: Record<string, string> = {
  'text-blue-600':    '#3b82f6',
  'text-green-600':   '#22c55e',
  'text-emerald-600': '#10b981',
  'text-cyan-600':    '#06b6d4',
  'text-amber-600':   '#f59e0b',
  'text-indigo-600':  '#6366f1',
  'text-orange-600':  '#f97316',
  'text-teal-600':    '#14b8a6',
  'text-purple-600':  '#a855f7',
  'text-slate-600':   '#64748b',
};

const CAT_LABEL: Record<SubjectCategory, string> = {
  SCIENCE:       '🔬 Science',
  SOCIAL_SCIENCE:'🌏 Social Science',
  OTHER:         '📚 Other',
};

// ── Slot emoji map ────────────────────────────────────────────────────────────
const SLOT_EMOJI: Record<string, string> = {
  physics: '⚛️', chemistry: '⚗️', biology: '🌿', science: '🔬',
  history: '🏛️', polity: '⚖️', 'political science': '⚖️',
  economics: '📈', geography: '🗺️', math: '📐', maths: '📐', mathematics: '📐',
  hindi: '📖', english: '📝', sanskrit: '🕉️', computer: '💻',
  gk: '🌐', environment: '🌱', art: '🎨',
};
function getSlotEmoji(subjectId: string): string {
  return SLOT_EMOJI[subjectId.toLowerCase()] || '📚';
}

// ── Filter notes for a routine slot ──────────────────────────────────────────
function getNotesForSlot(slot: RoutineSlot, allNotes: LucentEntry[]): LucentEntry[] {
  return allNotes.filter(n => {
    if (!isMultiPageRoutineNote(n)) return false;
    const nb = (n as any).bookName?.trim() || '';
    const nc = (n as any).classLevel || '';
    const ns = (n.subject || 'other').toLowerCase().trim();
    if (slot.bookName && nb !== slot.bookName) return false;
    if (slot.classLevel && nc !== slot.classLevel) return false;
    return ns === slot.subjectId;
  });
}

// ── Filter notes for a category subject ──────────────────────────────────────
function getNotesForSubject(sub: RoutineCategorySubject, allNotes: LucentEntry[]): LucentEntry[] {
  return allNotes.filter(n => {
    if (!isMultiPageRoutineNote(n)) return false;
    const nb = (n as any).bookName?.trim() || '';
    const nc = (n as any).classLevel || '';
    const ns = (n.subject || 'other').toLowerCase().trim();
    if (sub.bookName && nb !== sub.bookName) return false;
    if (sub.classLevel && nc !== sub.classLevel) return false;
    if (sub.board && sub.board !== 'ALL_BOARDS') {
      const noteBoard = (n as any).board;
      if (noteBoard && noteBoard !== sub.board && noteBoard !== 'ALL_BOARDS') return false;
    }
    return ns === sub.subjectId;
  });
}

// ── Page status box ───────────────────────────────────────────────────────────
function PageDot({ state, num }: { state: 'done' | 'read' | 'none'; num: number }) {
  return (
    <div className={`w-8 h-8 rounded-lg flex items-center justify-center text-[10px] font-black border transition-all ${
      state === 'done' ? 'bg-emerald-500 border-emerald-600 text-white shadow-sm' :
      state === 'read' ? 'bg-orange-400 border-orange-500 text-white shadow-sm' :
      'bg-slate-100 border-slate-200 text-slate-400'
    }`}>
      {state === 'done' ? <Check size={12} /> : num}
    </div>
  );
}

// ── Today task card ───────────────────────────────────────────────────────────
function StarBadge({ lessonId }: { lessonId: string }) {
  const stars = getStarRating(lessonId);
  if (!stars) return null;
  const color = stars >= 4 ? 'text-amber-500' : stars >= 3 ? 'text-blue-500' : 'text-slate-400';
  return (
    <span className={`text-[10px] font-black ${color}`}>
      {'★'.repeat(stars)}{'☆'.repeat(5 - stars)}
    </span>
  );
}

function formatTime(secs: number): string {
  if (secs < 60) return `${secs}s`;
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

const TASK_PTS_CLAIMED_PREFIX = 'iic_task_pts_claimed_';
const isTaskPtsClaimed = (lessonId: string) => {
  try { return !!localStorage.getItem(`${TASK_PTS_CLAIMED_PREFIX}${lessonId}`); } catch { return false; }
};
const markTaskPtsClaimed = (lessonId: string) => {
  try { localStorage.setItem(`${TASK_PTS_CLAIMED_PREFIX}${lessonId}`, '1'); } catch {}
};

function TaskLessonCard({
  label, subjectName, lessonTitle, lessonId, totalPages, meta, mcqHistory, onLessonComplete, onClaimPts, onGoToRevision,
}: {
  label: string; subjectName: string; lessonTitle: string; lessonId: string;
  totalPages: number; meta: typeof DEFAULT_META; mcqHistory: any[];
  onLessonComplete?: (lessonId: string) => void;
  onClaimPts?: (lessonId: string) => void;
  onGoToRevision?: (lessonId: string, lessonTitle?: string) => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const [ptsClaimed, setPtsClaimed] = useState(() => isTaskPtsClaimed(lessonId));
  const [claimAnim, setClaimAnim] = useState(false);
  const mcqDone = isRoutineMcqDone(lessonId);
  const snapshot = getAutoTrackSnapshot();
  const pageStates = Array.from({ length: totalPages }, (_, i) => {
    const read    = !!snapshot.pageReads[`${lessonId}__${i}`];
    const pageMcq = !!snapshot.pageMcqDone?.[`${lessonId}__${i}`];
    // Green = read + page MCQ done; orange = read only; gray = unread
    return (read && pageMcq) ? 'done' : read ? 'read' : 'none';
  });
  const readCount  = pageStates.filter(s => s !== 'none').length;
  const doneCount  = pageStates.filter(s => s === 'done').length;

  // Math rule: Math auto-track nahi hoga, manually done mark karna padega
  const isMath = isMathKey(lessonId) || isMathKey(subjectName) || isMathKey(label);
  const [isMathDone, setIsMathDone] = useState(() => isMathLessonManualDone(lessonId));

  useEffect(() => {
    if (isMath) {
      setIsMathDone(isMathLessonManualDone(lessonId));
    }
  }, [isMath, lessonId]);

  const allDone = isMath ? isMathDone : (doneCount === totalPages && totalPages > 0);
  // Per-page MCQ badge counts
  const pagesWithMcqIdx = Array.from({ length: totalPages }, (_, i) => i); // all pages (no server info here)
  const pageMcqDoneCount = pagesWithMcqIdx.filter(i => !!snapshot.pageMcqDone?.[`${lessonId}__${i}`]).length;
  const pct        = isMath ? (isMathDone ? 100 : 0) : (totalPages > 0 ? Math.round((readCount / totalPages) * 100) : 0);

  // Fire lesson complete callback once when all pages become green
  const onLessonCompleteRef = useRef(onLessonComplete);
  onLessonCompleteRef.current = onLessonComplete;
  useEffect(() => {
    if (allDone && onLessonCompleteRef.current && !isLessonRewarded(lessonId)) {
      onLessonCompleteRef.current(lessonId);
    }
  // lessonId is stable for a given card; allDone is the reactive trigger
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allDone, lessonId]);

  return (
    <div className={`rounded-2xl border-2 overflow-hidden transition-all ${allDone ? 'border-emerald-300 bg-emerald-50' : `${meta.border} bg-white`}`}>
      <div className="flex items-center gap-3 p-3.5 cursor-pointer active:bg-slate-50" onClick={() => setExpanded(e => !e)}>
        <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${allDone ? 'bg-emerald-100 text-emerald-600' : `${meta.bg} ${meta.color}`}`}>
          {meta.icon}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 mb-0.5">
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{label}</p>
            {allDone && <span className="text-[9px] font-black text-emerald-600 bg-emerald-100 px-1.5 py-0.5 rounded-full">✓ DONE</span>}
            {isMath && <span className="text-[9px] font-black text-blue-600 bg-blue-100 px-1.5 py-0.5 rounded-full">📐 MANUAL</span>}
          </div>
          <p className={`font-black text-sm leading-tight truncate ${allDone ? 'text-emerald-700' : 'text-slate-800'}`}>{subjectName}</p>
          <p className="text-xs text-slate-500 font-medium truncate">{lessonTitle}</p>
          {/* Mini progress bar */}
          <div className="flex items-center gap-2 mt-1.5">
            {isMath ? (
              <span className="text-[10px] font-bold text-blue-600">Manual Done Check Required</span>
            ) : totalPages > 0 ? (
                <>
                    <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div className={`h-full rounded-full transition-all ${allDone ? 'bg-emerald-500' : 'bg-blue-500'}`} style={{ width: `${pct}%` }} />
                    </div>
                    <span className="text-[10px] font-bold text-slate-400 shrink-0">{readCount}/{totalPages}p</span>
                </>
            ) : (
                <span className="text-[10px] font-bold text-slate-400 shrink-0">0 pages</span>
            )}
          </div>
        </div>
        <div className="flex flex-col items-end gap-1 shrink-0">
          {isMath ? (
            <button
              onClick={(e) => {
                e.stopPropagation();
                const nextState = !isMathDone;
                setMathLessonManualDone(lessonId, nextState);
                setIsMathDone(nextState);
                if (nextState && onLessonCompleteRef.current && !isLessonRewarded(lessonId)) {
                  onLessonCompleteRef.current(lessonId);
                }
              }}
              className={`text-[10px] font-black px-2.5 py-1 rounded-full border transition-all ${
                isMathDone ? 'bg-emerald-500 text-white border-emerald-600 shadow-xs' : 'bg-white text-blue-600 border-blue-300 hover:bg-blue-50'
              }`}
            >
              {isMathDone ? '✅ Done' : 'Mark Done'}
            </button>
          ) : (
            <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${pageMcqDoneCount > 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
              {pageMcqDoneCount > 0 ? `✅ ${pageMcqDoneCount}/${totalPages} MCQ` : '⏳ MCQ'}
            </span>
          )}
          {expanded ? <ChevronUp size={13} className="text-slate-300" /> : <ChevronDown size={13} className="text-slate-300" />}
        </div>
      </div>

      {expanded && (
        <div className="px-3.5 pb-3.5 border-t border-slate-100">
          <div className="flex flex-wrap gap-1.5 pt-3 mb-3">
            {pageStates.map((s, i) => <PageDot key={i} state={s} num={i + 1} />)}
          </div>
          {/* Legend */}
          <div className="flex items-center gap-3 mb-2.5">
            <span className="flex items-center gap-1 text-[9px] text-slate-400"><span className="w-3 h-3 rounded bg-emerald-500 inline-block" />Read+MCQ</span>
            <span className="flex items-center gap-1 text-[9px] text-slate-400"><span className="w-3 h-3 rounded bg-orange-400 inline-block" />Sirf padha</span>
            <span className="flex items-center gap-1 text-[9px] text-slate-400"><span className="w-3 h-3 rounded bg-slate-200 inline-block" />Nahi padha</span>
          </div>
          {/* Stats row: score, stars, time, mistakes */}
          <div className="flex gap-2 mb-2.5">
            {(() => { const s = getRoutineMcqScore(lessonId); return s ? (
              <div className="flex-1 bg-white rounded-xl border border-slate-100 p-2 text-center">
                <p className="text-[8px] text-slate-400">🎯 Score</p>
                <p className="text-xs font-black text-blue-600">{s.correct}/{s.total}</p>
                <StarBadge lessonId={lessonId} />
              </div>
            ) : null; })()}
            {(() => { const t = getLessonTotalTime(lessonId, totalPages); return t > 0 ? (
              <div className="flex-1 bg-white rounded-xl border border-slate-100 p-2 text-center">
                <p className="text-[8px] text-slate-400">⏱ Time</p>
                <p className="text-xs font-black text-indigo-600">{formatTime(t)}</p>
              </div>
            ) : null; })()}
            {(() => { const m = getMistakeCount(lessonId); return m > 0 ? (
              <div className="flex-1 bg-white rounded-xl border border-slate-100 p-2 text-center">
                <p className="text-[8px] text-slate-400">❌ Galat</p>
                <p className="text-xs font-black text-red-500">{m}</p>
              </div>
            ) : null; })()}
          </div>
          {/* Progress hint */}
          {isMath ? (
            <div className="rounded-xl p-3 text-xs bg-blue-50 border border-blue-200 flex items-center justify-between">
              <div>
                <p className="font-black text-blue-900">📐 Math Manual Tracker</p>
                <p className="text-[10px] text-blue-600 mt-0.5">Math auto-track nahi hota. Routine me done hone par Mark Done karein.</p>
              </div>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  const nextState = !isMathDone;
                  setMathLessonManualDone(lessonId, nextState);
                  setIsMathDone(nextState);
                  if (nextState && onLessonCompleteRef.current && !isLessonRewarded(lessonId)) {
                    onLessonCompleteRef.current(lessonId);
                  }
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                  isMathDone ? 'bg-emerald-600 text-white shadow-sm' : 'bg-white border border-blue-300 text-blue-700 hover:bg-blue-100'
                }`}
              >
                {isMathDone ? '✅ Completed' : 'Mark Done'}
              </button>
            </div>
          ) : allDone ? (
            <div className="rounded-xl p-3 text-xs bg-emerald-100 text-emerald-700">
              <p className="font-black">✅ Lesson complete! Daily Event Page mein pts claim karo</p>
            </div>
          ) : (
            <div className="rounded-xl p-3 text-xs font-medium bg-slate-50 text-slate-500">
              {pageMcqDoneCount === 0
                ? <p>🧠 Pages par MCQ karo → page complete hoga (read + MCQ)</p>
                : <p>📖 {totalPages - doneCount} aur pages padho + MCQ karo → auto-track hoga</p>
              }
            </div>
          )}

          {/* Revision Hub button — locked until today's lesson is complete (Excluded for Math) */}
          {!isMath && (
            isLessonRewarded(lessonId) ? (
              <RoutineRevisionBadge
                lessonId={lessonId}
                lessonTitle={lessonTitle}
                onGoToRevision={onGoToRevision}
              />
            ) : (
              <div className="mt-3 rounded-xl bg-slate-100 border border-slate-200 p-3 flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-slate-200 flex items-center justify-center shrink-0">
                  <Lock size={15} className="text-slate-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[11px] font-black text-slate-500">🔒 Revision Hub</p>
                  <p className="text-[10px] text-slate-400 mt-0.5 truncate">
                    Aaj ka lesson complete karo → <span className="font-bold">"{lessonTitle}"</span> unlock hoga
                  </p>
                </div>
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}




// ── Lesson row for Subjects tab ───────────────────────────────────────────────
function LessonDetailRow({ lesson, idx, isCurrent, mcqHistory }: {
  lesson: LucentEntry; idx: number; isCurrent: boolean; mcqHistory: any[];
}) {
  const [open, setOpen] = useState(isCurrent);
  const snapshot    = getAutoTrackSnapshot();
  const totalPages  = lesson.pages?.length || 0;
  const mcqDone     = isRoutineMcqDone(lesson.id);
  const routineScore = getRoutineMcqScore(lesson.id);

  const pageStates: Array<'done' | 'read' | 'none'> = Array.from({ length: totalPages }, (_, i) => {
    const read    = !!snapshot.pageReads[`${lesson.id}__${i}`];
    const pageMcq = !!snapshot.pageMcqDone?.[`${lesson.id}__${i}`];
    return (read && pageMcq) ? 'done' : read ? 'read' : 'none';
  });
  const readCount     = pageStates.filter(s => s !== 'none').length;
  const doneCount     = pageStates.filter(s => s === 'done').length;
  const complete      = doneCount === totalPages && totalPages > 0;
  const mcqPagesDone  = Array.from({ length: totalPages }, (_, i) => !!snapshot.pageMcqDone?.[`${lesson.id}__${i}`]).filter(Boolean).length;

  return (
    <div className={`rounded-xl border overflow-hidden ${
      isCurrent ? 'border-blue-300 bg-blue-50' : complete ? 'border-emerald-200 bg-emerald-50' : 'border-slate-100 bg-white'
    }`}>
      <div className="flex items-center gap-2 px-3 py-2.5 cursor-pointer active:bg-slate-50" onClick={() => setOpen(o => !o)}>
        {/* Index / checkmark */}
        <div className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-[10px] font-black border ${
          complete ? 'bg-emerald-500 border-emerald-600 text-white' :
          isCurrent ? 'bg-blue-500 border-blue-600 text-white' :
          'bg-slate-100 border-slate-200 text-slate-500'
        }`}>
          {complete ? <Check size={11} /> : idx + 1}
        </div>
        <p className={`flex-1 text-xs font-bold truncate ${isCurrent ? 'text-blue-700' : complete ? 'text-emerald-700' : 'text-slate-700'}`}>
          {lesson.lessonTitle || `Lesson ${idx + 1}`}
        </p>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[9px] text-slate-400 font-medium">{totalPages}p</span>
          {isCurrent && <span className="text-[9px] font-black text-blue-600 bg-blue-100 px-1.5 py-0.5 rounded-full">Today</span>}
          {mcqPagesDone > 0 && !isCurrent && <span className="text-[9px] text-emerald-600">✅{mcqPagesDone}</span>}
          {open ? <ChevronUp size={11} className="text-slate-300" /> : <ChevronDown size={11} className="text-slate-300" />}
        </div>
      </div>

      {open && (
        <div className="px-3 pb-3 border-t border-slate-100 pt-2.5 space-y-2">
          {totalPages > 0 ? (
            <>
              <div className="flex flex-wrap gap-1.5">
                {pageStates.map((s, pi) => <PageDot key={pi} state={s} num={pi + 1} />)}
              </div>
              <div className="flex items-center gap-3 mb-1">
                <span className="flex items-center gap-1 text-[9px] text-slate-400"><span className="w-2.5 h-2.5 rounded bg-emerald-500 inline-block" />Read+MCQ</span>
                <span className="flex items-center gap-1 text-[9px] text-slate-400"><span className="w-2.5 h-2.5 rounded bg-orange-400 inline-block" />Sirf padha</span>
                <span className="flex items-center gap-1 text-[9px] text-slate-400"><span className="w-2.5 h-2.5 rounded bg-slate-200 inline-block" />Nahi padha</span>
              </div>
            </>
          ) : (
            <p className="text-[10px] text-slate-400">No pages data</p>
          )}
          <div className="bg-white rounded-xl border border-slate-100 px-3 py-2 flex gap-4">
            <div className="flex-1">
              <p className="text-[9px] text-slate-400 font-medium">📖 Pages</p>
              <p className={`text-xs font-black ${readCount === totalPages && totalPages > 0 ? 'text-emerald-600' : 'text-slate-700'}`}>{readCount}/{totalPages}</p>
            </div>
            <div className="flex-1">
              <p className="text-[9px] text-slate-400 font-medium">🧠 MCQ Pages</p>
              <p className={`text-xs font-black ${mcqPagesDone > 0 ? 'text-emerald-600' : 'text-amber-600'}`}>{mcqPagesDone}/{totalPages}</p>
            </div>
            {routineScore && (
              <div className="flex-1">
                <p className="text-[9px] text-slate-400 font-medium">🎯 Score</p>
                <p className="text-xs font-black text-blue-600">{routineScore.correct}/{routineScore.total}</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}


// ── Category Subject Card (Subjects tab) ──────────────────────────────────────
function CatSubjectCard({
  catId, sub, lessons, mcqHistory, coins, onChangeStart, onCoinFlash, onOpenLesson,
}: {
  catId: string; sub: RoutineCategorySubject; lessons: LucentEntry[]; mcqHistory: any[];
  coins: number; onChangeStart: (catId: string, subjectId: string, idx: number) => void;
  onCoinFlash: (msg: string) => void;
  onOpenLesson?: (id: string) => void;
}) {
  const theme = useAppTheme();
  const [targetStart, setTargetStart] = useState(sub.currentLessonIndex);

  // Sync if external updates happen
  useEffect(() => { setTargetStart(sub.currentLessonIndex); }, [sub.currentLessonIndex]);

  const meta = SUBJECT_META[sub.subjectId] || DEFAULT_META;
  const subTheme = getRevisionSubjectTheme(sub.displayName || sub.subjectId, sub.subjectId);
  const skipCost = getSkipCost(sub.currentLessonIndex, targetStart);

  return (
    <div
      className="rounded-2xl border overflow-hidden transition-all shadow-xs"
      style={{
        background: subTheme.cardBg,
        borderColor: subTheme.borderColor,
      }}
    >
      {/* Header: subject name */}
      <div
        className="flex items-center gap-3 px-4 py-3"
        style={{
          background: 'rgba(255, 255, 255, 0.45)',
          borderBottom: `1px solid ${subTheme.borderColor}40`,
        }}
      >
        <div
          className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 shadow-2xs text-lg"
          style={{
            background: subTheme.iconBg,
            border: `1px solid ${subTheme.iconBorder}`,
          }}
        >
          {sub.emoji || meta.icon}
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-black text-sm truncate" style={{ color: subTheme.titleColor }}>
            {sub.displayName || capitalise(sub.subjectId)}
          </p>
          <p className="text-[10px] font-semibold truncate" style={{ color: subTheme.metaColor }}>
            {sub.bookName || (`Class ${sub.classLevel}`)}
          </p>
        </div>
      </div>

      {/* Lesson navigator */}
      <div className="px-4 pb-3.5 pt-3">
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              const next = Math.max(0, targetStart - 1);
              setTargetStart(next);
            }}
            className="w-9 h-9 rounded-xl border flex items-center justify-center active:scale-95 transition shrink-0 shadow-2xs"
            style={{
              background: '#ffffff',
              borderColor: subTheme.borderColor,
              color: subTheme.titleColor,
            }}
          >
            <Minus size={14} />
          </button>

          <div
            className="flex-1 text-center rounded-xl border py-1.5 px-2 relative group transition shadow-2xs"
            style={{
              background: 'rgba(255, 255, 255, 0.85)',
              borderColor: subTheme.borderColor,
            }}
          >
            <select
              value={targetStart}
              onChange={(e) => setTargetStart(Number(e.target.value))}
              className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
              title="Click to jump to any lesson"
            >
              {lessons.map((l, idx) => (
                <option key={l.id || idx} value={idx}>
                  L{idx + 1}: {l.lessonTitle || `Lesson ${idx + 1}`} ({l.pages?.length || 0} pgs)
                </option>
              ))}
            </select>
            <p className="text-[10px] font-black uppercase tracking-wider leading-none mb-0.5 flex items-center justify-center gap-1" style={{ color: subTheme.metaColor }}>
              <span>Lesson {targetStart + 1} of {lessons.length}</span>
              <span className="text-[8px] font-bold">▾</span>
            </p>
            <p className="text-[12px] font-black leading-tight truncate" style={{ color: subTheme.titleColor }}>
              {lessons[targetStart]?.lessonTitle || `Lesson ${targetStart + 1}`}
            </p>
            {skipCost > 0 && <p className="text-[9px] text-amber-600 font-black mt-0.5">−{skipCost}🪙</p>}
            {skipCost === 0 && targetStart !== sub.currentLessonIndex && <p className="text-[9px] text-emerald-600 font-black mt-0.5">Free!</p>}
          </div>

          <button
            onClick={() => {
              const next = Math.min(lessons.length - 1, targetStart + 1);
              setTargetStart(next);
            }}
            className="w-9 h-9 rounded-xl border flex items-center justify-center active:scale-95 transition shrink-0 shadow-2xs"
            style={{
              background: '#ffffff',
              borderColor: subTheme.borderColor,
              color: subTheme.titleColor,
            }}
          >
            <Plus size={14} />
          </button>
        </div>

        {targetStart !== sub.currentLessonIndex && (
          <button
            onClick={() => {
              if (skipCost > coins) { onCoinFlash(`Coins kam hain! Chahiye: ${skipCost}🪙`); return; }
              onChangeStart(catId, sub.subjectId, targetStart);
              onCoinFlash(skipCost > 0 ? `Start changed! −${skipCost}🪙` : 'Start point changed! Free 🎉');
            }}
            className="mt-2.5 w-full py-2 rounded-xl text-white text-xs font-black active:scale-95 transition shadow-xs hover:opacity-95"
            style={{ background: subTheme.mcqBtnGrad }}
          >
            {skipCost > 0 ? `✓ Apply (−${skipCost}🪙 deduct hoga)` : '✓ Apply (Free)'}
          </button>
        )}
      </div>
    </div>
  );
}

// ── Subject Card (Subjects tab) — simplified ──────────────────────────────────
function SubjectCard({
  sub, lessons, mcqHistory, coins, onToggleApply, onChangeStart, onCoinFlash, onOpenLesson,
}: {
  sub: RoutineSubjectConfig; lessons: LucentEntry[]; mcqHistory: any[];
  coins: number; onToggleApply: () => void; onChangeStart: (idx: number) => void;
  onCoinFlash: (msg: string) => void;
  onOpenLesson?: (id: string) => void;
}) {
  const theme = useAppTheme();
  const [targetStart, setTargetStart] = useState(sub.startLessonIndex);
  const meta     = SUBJECT_META[sub.id] || DEFAULT_META;
  const subTheme = getRevisionSubjectTheme(sub.name, sub.id);
  const skipCost = getSkipCost(sub.startLessonIndex, targetStart);

  const handleToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    const turningOn = !sub.routineApplied;
    onToggleApply();
    const potential = lessons.length * LESSON_COMPLETE_REWARD;
    onCoinFlash(turningOn
      ? `${sub.name} ON ✅ — ${lessons.length} lessons · ${potential}🪙 potential`
      : `${sub.name} OFF — Routine disabled`
    );
  };

  return (
    <div
      className="rounded-2xl border overflow-hidden transition-all shadow-xs"
      style={{
        background: subTheme.cardBg,
        borderColor: sub.routineApplied ? subTheme.borderColor : '#e2e8f0',
      }}
    >
      {/* Header: subject name + toggle */}
      <div
        className="flex items-center gap-3 px-4 py-3"
        style={{
          background: sub.routineApplied ? 'rgba(255, 255, 255, 0.5)' : undefined,
          borderBottom: `1px solid ${subTheme.borderColor}40`,
        }}
      >
        <div
          className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 shadow-2xs text-lg"
          style={{
            background: sub.routineApplied ? subTheme.iconBg : '#f1f5f9',
            border: sub.routineApplied ? `1px solid ${subTheme.iconBorder}` : '1px solid #e2e8f0',
            color: sub.routineApplied ? subTheme.titleColor : '#94a3b8'
          }}
        >
          {meta.icon}
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-black text-sm truncate" style={{ color: subTheme.titleColor }}>{sub.name}</p>
          <p className="text-[10px] font-semibold" style={{ color: subTheme.metaColor }}>{CAT_LABEL[sub.category]}</p>
        </div>
        <button
          onClick={handleToggle}
          className="relative rounded-full transition-all duration-300 shrink-0"
          style={{
            minWidth: 44, width: 44, height: 24,
            backgroundColor: sub.routineApplied
              ? undefined
              : '#94a3b8',
            background: sub.routineApplied ? subTheme.mcqBtnGrad : undefined
          }}
        >
          <span
            className="absolute top-0.5 bg-white rounded-full shadow-md transition-all duration-300"
            style={{ width: 19, height: 19, left: sub.routineApplied ? 23 : 2 }}
          />
        </button>
      </div>

      {/* Lesson navigator */}
      <div className="px-4 pb-3.5 pt-3">
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              const next = Math.max(0, targetStart - 1);
              setTargetStart(next);
            }}
            className="w-9 h-9 rounded-xl border flex items-center justify-center active:scale-95 transition shrink-0 shadow-2xs"
            style={{
              background: '#ffffff',
              borderColor: subTheme.borderColor,
              color: subTheme.titleColor,
            }}
          >
            <Minus size={14} />
          </button>

          <div
            className="flex-1 text-center rounded-xl border py-1.5 px-2 relative group transition shadow-2xs"
            style={{
              background: 'rgba(255, 255, 255, 0.85)',
              borderColor: subTheme.borderColor,
            }}
          >
            <select
              value={targetStart}
              onChange={(e) => setTargetStart(Number(e.target.value))}
              className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
              title="Click to jump to any lesson"
            >
              {lessons.map((l, idx) => (
                <option key={l.id || idx} value={idx}>
                  L{idx + 1}: {l.lessonTitle || `Lesson ${idx + 1}`} ({l.pages?.length || 0} pgs)
                </option>
              ))}
            </select>
            <p className="text-[10px] font-black uppercase tracking-wider leading-none mb-0.5 flex items-center justify-center gap-1" style={{ color: subTheme.metaColor }}>
              <span>Lesson {targetStart + 1} of {lessons.length}</span>
              <span className="text-[8px] font-bold">▾</span>
            </p>
            <p className="text-[12px] font-black leading-tight truncate" style={{ color: subTheme.titleColor }}>
              {lessons[targetStart]?.lessonTitle || `Lesson ${targetStart + 1}`}
            </p>
            {skipCost > 0 && <p className="text-[9px] text-amber-600 font-black mt-0.5">−{skipCost}🪙</p>}
            {skipCost === 0 && targetStart !== sub.startLessonIndex && <p className="text-[9px] text-emerald-600 font-black mt-0.5">Free!</p>}
          </div>

          <button
            onClick={() => {
              const next = Math.min(lessons.length - 1, targetStart + 1);
              setTargetStart(next);
            }}
            className="w-9 h-9 rounded-xl border flex items-center justify-center active:scale-95 transition shrink-0 shadow-2xs"
            style={{
              background: '#ffffff',
              borderColor: subTheme.borderColor,
              color: subTheme.titleColor,
            }}
          >
            <Plus size={14} />
          </button>
        </div>

        {targetStart !== sub.startLessonIndex && (
          <button
            onClick={() => {
              if (skipCost > coins) { onCoinFlash(`Coins kam hain! Chahiye: ${skipCost}🪙`); return; }
              onChangeStart(targetStart);
              onCoinFlash(skipCost > 0 ? `Start changed! −${skipCost}🪙` : 'Start point changed! Free 🎉');
            }}
            className="mt-2.5 w-full py-2 rounded-xl text-white text-xs font-black active:scale-95 transition shadow-xs hover:opacity-95"
            style={{ background: subTheme.mcqBtnGrad }}
          >
            {skipCost > 0 ? `✓ Apply (−${skipCost}🪙 deduct hoga)` : '✓ Apply (Free)'}
          </button>
        )}
      </div>
    </div>
  );
}

// ── Full Tracking view: book → subject → lesson → pages ──────────────────────
function TrackingView({ subjectGroups, subjects, mcqHistory, onOpenLesson }: {
  subjectGroups: Record<string, LucentEntry[]>;
  subjects: RoutineSubjectConfig[];
  mcqHistory: any[];
  onOpenLesson?: (id: string) => void;
}) {
  const theme = useAppTheme();
  const [expandedSubs, setExpandedSubs] = useState<Record<string, boolean>>({});
  const [expandedLessons, setExpandedLessons] = useState<Record<string, boolean>>({});
  const [trackingSearch, setTrackingSearch] = useState('');
  const [selectedSubFilter, setSelectedSubFilter] = useState<string>('ALL');
  const [subjectBatch, setSubjectBatch] = useState<Record<string, number>>({});
  const [showAllLessons, setShowAllLessons] = useState<Record<string, boolean>>({});
  const snapshot = getAutoTrackSnapshot();

  const BATCH_SIZE = 15;

  // Sort subjects: SCIENCE first, then SOCIAL_SCIENCE, then OTHER
  const sortedSubs = [...subjects].sort((a, b) => {
    const order = { SCIENCE: 0, SOCIAL_SCIENCE: 1, OTHER: 2 };
    return (order[a.category] ?? 3) - (order[b.category] ?? 3);
  });

  // Overall totals
  const allLessons = Object.values(subjectGroups).flat();
  const totalPages = allLessons.reduce((s, l) => s + (l.pages?.length || 0), 0);
  const totalRead  = allLessons.reduce((s, l) => {
    const tp = l.pages?.length || 0;
    return s + Array.from({ length: tp }, (_, i) => snapshot.pageReads[`${l.id}__${i}`] ? 1 : 0).reduce((a, b) => a + b, 0);
  }, 0);
  // Count pages with MCQ done (per-page tracking, not per-lesson)
  const totalMcqDone = allLessons.reduce((s, l) => {
    const tp = l.pages?.length || 0;
    return s + Array.from({ length: tp }, (_, i) => !!snapshot.pageMcqDone?.[`${l.id}__${i}`] ? 1 : 0).reduce((a, b) => a + b, 0);
  }, 0);
  const readPct = totalPages > 0 ? Math.round((totalRead / totalPages) * 100) : 0;
  const mcqPct = totalPages > 0 ? Math.round((totalMcqDone / totalPages) * 100) : 0;
  const syllabusMasteryPct = totalPages > 0 ? Math.round((readPct + mcqPct) / 2) : 0;

  // Filter subjects by selectedSubFilter
  const displaySubs = sortedSubs.filter(sub => {
    if (selectedSubFilter !== 'ALL' && sub.id !== selectedSubFilter) return false;
    const lessons = subjectGroups[sub.id] || [];
    if (lessons.length === 0) return false;
    if (trackingSearch) {
      const q = trackingSearch.toLowerCase();
      const subNameMatch = sub.name.toLowerCase().includes(q);
      const anyLessonMatch = lessons.some(l => 
        (l.lessonTitle || '').toLowerCase().includes(q) ||
        (l.pages || []).some(p => (p.topic || '').toLowerCase().includes(q))
      );
      return subNameMatch || anyLessonMatch;
    }
    return true;
  });

  return (
    <div className="space-y-4">
      {/* Overall stats card */}
      <div
        className="rounded-2xl p-4 text-white shadow-lg transition-all"
        style={{ background: theme.topBarGrad || theme.btnGrad || `linear-gradient(135deg, ${theme.primary}, ${theme.mid || theme.primary})` }}
      >
        <div className="flex items-center justify-between mb-2">
          <p className="text-[10px] font-black uppercase tracking-widest text-white/90">📖 My Syllabus Mastery (3-Tier)</p>
          <span className="text-xs font-black bg-white/20 px-2 py-0.5 rounded-full">{syllabusMasteryPct}% Mastered</span>
        </div>
        <div className="grid grid-cols-4 gap-2 mb-3">
          {[
            { label: 'Subjects', value: subjects.length },
            { label: 'Lessons', value: allLessons.length },
            { label: 'Pages Read', value: totalRead },
            { label: 'MCQ Done', value: totalMcqDone },
          ].map(s => (
            <div key={s.label} className="bg-white/15 backdrop-blur-xs rounded-xl p-2 text-center border border-white/10">
              <p className="text-base font-black">{s.value}</p>
              <p className="text-[8px] opacity-80 font-medium">{s.label}</p>
            </div>
          ))}
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <div className="flex-1 h-2.5 bg-black/20 rounded-full overflow-hidden">
              <div className="h-full bg-gradient-to-r from-amber-300 via-emerald-300 to-teal-200 rounded-full transition-all" style={{ width: `${syllabusMasteryPct}%` }} />
            </div>
            <span className="text-xs font-black">{syllabusMasteryPct}%</span>
          </div>
          <div className="flex items-center justify-between text-[10px] text-white/90 font-semibold px-0.5">
            <span>📖 Reading: {readPct}% ({totalRead}/{totalPages} pgs)</span>
            <span>🧠 MCQ: {mcqPct}% ({totalMcqDone}/{totalPages} pgs)</span>
          </div>
        </div>
      </div>

      {/* 3-Tier Search and Subject Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-2.5 shadow-sm space-y-2">
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={trackingSearch}
            onChange={(e) => setTrackingSearch(e.target.value)}
            placeholder="Search in 200+ lessons & topics..."
            className="w-full pl-8 pr-7 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-400"
          />
          {trackingSearch && (
            <button
              onClick={() => setTrackingSearch('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <X size={12} />
            </button>
          )}
        </div>

        {/* Subject Filter Carousel */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar pt-1 border-t border-slate-100">
          <button
            onClick={() => setSelectedSubFilter('ALL')}
            className={`px-2.5 py-1 rounded-lg text-[10px] font-black whitespace-nowrap transition-all shrink-0 ${selectedSubFilter === 'ALL' ? 'text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
            style={selectedSubFilter === 'ALL' ? { background: theme.btnGrad || theme.primary } : {}}
          >
            🌟 Sabhi ({allLessons.length} Lessons)
          </button>
          {sortedSubs.map(sub => {
            const lCount = (subjectGroups[sub.id] || []).length;
            if (lCount === 0) return null;
            const meta = SUBJECT_META[sub.id] || DEFAULT_META;
            const subTheme = getRevisionSubjectTheme(sub.name, sub.id);
            const isSelected = selectedSubFilter === sub.id;
            return (
              <button
                key={sub.id}
                onClick={() => setSelectedSubFilter(sub.id)}
                className="px-2.5 py-1 rounded-lg text-[10px] font-black whitespace-nowrap transition-all shrink-0 flex items-center gap-1 shadow-2xs"
                style={isSelected ? {
                  background: subTheme.mcqBtnGrad,
                  color: '#ffffff',
                } : {
                  background: subTheme.cardBg,
                  color: subTheme.titleColor,
                  border: `1px solid ${subTheme.borderColor}`,
                }}
              >
                <span>{meta.icon}</span>
                <span>{sub.name}</span>
                <span className="opacity-80 font-bold">({lCount})</span>
              </button>
            );
          })}
        </div>
      </div>

      {displaySubs.length === 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center">
          <p className="text-xs font-bold text-slate-500 mb-1">Koi subject ya lesson nahi mila</p>
          <button
            onClick={() => { setTrackingSearch(''); setSelectedSubFilter('ALL'); }}
            className="text-[11px] text-indigo-600 font-black hover:underline"
          >
            Filter clear karein
          </button>
        </div>
      )}

      {/* Per-subject breakdown */}
      {displaySubs.map(sub => {
        let lessons = subjectGroups[sub.id] || [];
        if (lessons.length === 0) return null;
        const meta = SUBJECT_META[sub.id] || DEFAULT_META;

        // Apply search filter to lessons
        if (trackingSearch) {
          const q = trackingSearch.toLowerCase();
          lessons = lessons.filter(l => 
            (l.lessonTitle || '').toLowerCase().includes(q) ||
            (l.pages || []).some(p => (p.topic || '').toLowerCase().includes(q))
          );
        }

        // Subject-level stats (calculated from all lessons in subject)
        const allSubLessons = subjectGroups[sub.id] || [];
        const subTotalPages = allSubLessons.reduce((s, l) => s + (l.pages?.length || 0), 0);
        const subReadPages  = allSubLessons.reduce((s, l) => {
          const tp = l.pages?.length || 0;
          return s + Array.from({ length: tp }, (_, i) => snapshot.pageReads[`${l.id}__${i}`] ? 1 : 0).reduce((a, b) => a + b, 0);
        }, 0);
        const subMcqDone    = allSubLessons.reduce((s, l) => {
          const tp = l.pages?.length || 0;
          return s + Array.from({ length: tp }, (_, i) => !!snapshot.pageMcqDone?.[`${l.id}__${i}`] ? 1 : 0).reduce((a, b) => a + b, 0);
        }, 0);
        const subCompletedLessons = allSubLessons.filter(l => {
          const tp = l.pages?.length || 0;
          if (tp === 0) return false;
          return Array.from({ length: tp }, (_, i) => {
            const read = !!snapshot.pageReads[`${l.id}__${i}`];
            const pageMcq = !!snapshot.pageMcqDone?.[`${l.id}__${i}`];
            return read && pageMcq;
          }).every(Boolean);
        }).length;
        const subPct = subTotalPages > 0 ? Math.round((subReadPages / subTotalPages) * 100) : 0;
        const isExpanded = expandedSubs[sub.id] ?? (selectedSubFilter === sub.id || !!trackingSearch);

        // Pagination / batching for large number of lessons (e.g. 50-200)
        const isShowAll = !!showAllLessons[sub.id];
        const currentBatch = subjectBatch[sub.id] || 0;
        const totalBatches = Math.ceil(lessons.length / BATCH_SIZE);
        const visibleLessons = isShowAll ? lessons : lessons.slice(currentBatch * BATCH_SIZE, (currentBatch + 1) * BATCH_SIZE);

        const subTheme = getRevisionSubjectTheme(sub.name, sub.id);

        return (
          <div
            key={sub.id}
            className="rounded-2xl border overflow-hidden transition-all shadow-xs"
            style={{
              background: subTheme.cardBg,
              borderColor: sub.routineApplied ? subTheme.borderColor : '#e2e8f0',
            }}
          >
            {/* Subject header */}
            <div
              className="flex items-center gap-3 p-3.5 cursor-pointer active:opacity-90 transition-opacity"
              style={{
                background: 'rgba(255, 255, 255, 0.45)',
              }}
              onClick={() => setExpandedSubs(prev => ({ ...prev, [sub.id]: !isExpanded }))}
            >
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-2xs text-lg"
                style={{
                  background: subTheme.iconBg,
                  border: `1px solid ${subTheme.iconBorder}`,
                }}
              >
                {meta.icon}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <p className="font-black text-sm truncate" style={{ color: subTheme.titleColor }}>{sub.name}</p>
                  {sub.routineApplied && (
                    <span
                      className="text-[9px] font-black px-1.5 py-0.5 rounded-full"
                      style={{
                        background: subTheme.iconBg,
                        color: subTheme.titleColor,
                        border: `1px solid ${subTheme.borderColor}`,
                      }}
                    >
                      Routine
                    </span>
                  )}
                  <span
                    className="text-[10px] font-black px-2 py-0.2 rounded-full ml-auto"
                    style={{
                      background: 'rgba(255, 255, 255, 0.8)',
                      color: subTheme.metaColor,
                      border: `1px solid ${subTheme.borderColor}70`,
                    }}
                  >
                    {lessons.length} Lessons
                  </span>
                </div>
                <div className="flex items-center gap-2 mt-1">
                  <div className="flex-1 h-1.5 bg-black/5 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        background: subTheme.iconBorder,
                        width: `${subPct}%`,
                      }}
                    />
                  </div>
                  <span className="text-[10px] font-black shrink-0" style={{ color: subTheme.metaColor }}>{subPct}%</span>
                </div>
              </div>
              {isExpanded ? (
                <ChevronUp size={14} style={{ color: subTheme.iconBorder }} className="shrink-0" />
              ) : (
                <ChevronDown size={14} style={{ color: subTheme.iconBorder }} className="shrink-0" />
              )}
            </div>

            {/* Subject stats strip */}
            <div
              className="flex divide-x"
              style={{
                background: 'rgba(255, 255, 255, 0.65)',
                borderTop: `1px solid ${subTheme.borderColor}40`,
              }}
            >
              <div className="flex-1 py-2 text-center" style={{ borderColor: `${subTheme.borderColor}40` }}>
                <p className="text-[9px] font-semibold" style={{ color: subTheme.metaColor }}>Total Lessons</p>
                <p className="text-xs font-black" style={{ color: subTheme.titleColor }}>{allSubLessons.length}</p>
              </div>
              <div className="flex-1 py-2 text-center" style={{ borderColor: `${subTheme.borderColor}40` }}>
                <p className="text-[9px] font-semibold" style={{ color: subTheme.metaColor }}>Complete</p>
                <p className="text-xs font-black text-emerald-600">{subCompletedLessons}</p>
              </div>
              <div className="flex-1 py-2 text-center" style={{ borderColor: `${subTheme.borderColor}40` }}>
                <p className="text-[9px] font-semibold" style={{ color: subTheme.metaColor }}>Pages Read</p>
                <p className="text-xs font-black text-blue-600">{subReadPages}/{subTotalPages}</p>
              </div>
              <div className="flex-1 py-2 text-center" style={{ borderColor: `${subTheme.borderColor}40` }}>
                <p className="text-[9px] font-semibold" style={{ color: subTheme.metaColor }}>MCQ Done</p>
                <p className="text-xs font-black text-purple-600">{subMcqDone}/{subTotalPages}</p>
              </div>
            </div>

            {/* Lesson list */}
            {isExpanded && (
              <div
                className="px-3 pb-3 pt-2.5 space-y-1.5"
                style={{
                  background: 'rgba(255, 255, 255, 0.4)',
                  borderTop: `1px solid ${subTheme.borderColor}30`,
                }}
              >
                {/* Batching controls if lessons count is large */}
                {lessons.length > BATCH_SIZE && (
                  <div className="flex items-center justify-between p-2 bg-slate-50 rounded-xl border border-slate-200 mb-2 text-[10px] font-bold text-slate-600">
                    <span>
                      {isShowAll 
                        ? `Sabhi ${lessons.length} lessons dikh rahe hain`
                        : `Showing ${currentBatch * BATCH_SIZE + 1}–${Math.min((currentBatch + 1) * BATCH_SIZE, lessons.length)} of ${lessons.length} lessons`
                      }
                    </span>
                    <div className="flex items-center gap-1">
                      {!isShowAll && totalBatches > 1 && (
                        <>
                          <button
                            disabled={currentBatch === 0}
                            onClick={() => setSubjectBatch(prev => ({ ...prev, [sub.id]: Math.max(0, (prev[sub.id] || 0) - 1) }))}
                            className="px-2 py-0.5 bg-white border border-slate-200 rounded text-slate-700 disabled:opacity-30 disabled:cursor-not-allowed"
                          >
                            ← Pehle 15
                          </button>
                          <button
                            disabled={currentBatch >= totalBatches - 1}
                            onClick={() => setSubjectBatch(prev => ({ ...prev, [sub.id]: Math.min(totalBatches - 1, (prev[sub.id] || 0) + 1) }))}
                            className="px-2 py-0.5 bg-white border border-slate-200 rounded text-slate-700 disabled:opacity-30 disabled:cursor-not-allowed"
                          >
                            Agale 15 →
                          </button>
                        </>
                      )}
                      <button
                        onClick={() => setShowAllLessons(prev => ({ ...prev, [sub.id]: !isShowAll }))}
                        className="px-2 py-0.5 bg-indigo-50 border border-indigo-200 text-indigo-700 rounded font-black hover:bg-indigo-100"
                      >
                        {isShowAll ? '15 per page' : 'Sabhi Dekhein'}
                      </button>
                    </div>
                  </div>
                )}

                {visibleLessons.map((lesson, lidx) => {
                  const globalIdx = isShowAll ? lidx : (currentBatch * BATCH_SIZE) + lidx;
                  const tp      = lesson.pages?.length || 0;
                  const lMcq       = isRoutineMcqDone(lesson.id); // lesson-level (any MCQ done)
                  const lScore     = getRoutineMcqScore(lesson.id);
                  // Per-page MCQ: page is 'done' only if read AND that page's MCQ done
                  const lPages  = Array.from({ length: tp }, (_, i) => {
                    const read    = !!snapshot.pageReads[`${lesson.id}__${i}`];
                    const pageMcq = !!snapshot.pageMcqDone?.[`${lesson.id}__${i}`];
                    return (read && pageMcq) ? 'done' : read ? 'read' : 'none';
                  });
                  const lRead   = lPages.filter(s => s !== 'none').length;
                  const lDone   = lPages.filter(s => s === 'done').length;
                  const lMcqPagesCount = Array.from({ length: tp }, (_, i) => !!snapshot.pageMcqDone?.[`${lesson.id}__${i}`]).filter(Boolean).length;
                  const lPagesWithMcq = (lesson.pages || []).filter(p => (p as any).mcqs?.length > 0).length;
                  const lMcqDenom = lPagesWithMcq > 0 ? lPagesWithMcq : tp;
                  const lComplete = lDone === tp && tp > 0;
                  const lExpanded = !!expandedLessons[lesson.id];

                  // Lesson % computation
                  const pageAvgPct  = getLessonPageAvgPercent(lesson.id, tp);
                  const bestAvgPct  = getLessonBestPageAvgPercent(lesson.id, tp);
                  const lessonPct: number | null = pageAvgPct;

                  const pctColor = (p: number) =>
                    p >= 80 ? 'text-emerald-600' : p >= 50 ? 'text-amber-500' : 'text-red-500';
                  const pctBg = (p: number) =>
                    p >= 80 ? 'bg-emerald-50 border-emerald-200' : p >= 50 ? 'bg-amber-50 border-amber-200' : 'bg-red-50 border-red-200';

                  return (
                    <div key={lesson.id} className={`rounded-xl border overflow-hidden ${
                      lComplete ? 'border-emerald-200 bg-emerald-50' :
                      lMcq && lRead > 0 ? 'border-orange-200 bg-orange-50' :
                      'border-slate-100 bg-white'
                    }`}>
                      {/* Lesson row */}
                      <div className="flex items-center gap-2 px-3 py-2.5 cursor-pointer"
                        onClick={() => setExpandedLessons(prev => ({ ...prev, [lesson.id]: !prev[lesson.id] }))}>
                        {/* Lesson number / status */}
                        <div className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-[10px] font-black ${
                          lComplete ? 'bg-emerald-500 text-white' :
                          lMcq ? 'bg-orange-400 text-white' :
                          'bg-slate-100 text-slate-500'
                        }`}>
                          {lComplete ? <Check size={11} /> : globalIdx + 1}
                        </div>

                        {/* Title */}
                        <div className="flex-1 min-w-0">
                          <p className={`text-[11px] font-bold truncate ${
                            lComplete ? 'text-emerald-700' : lMcq ? 'text-orange-700' : 'text-slate-700'
                          }`}>
                            {lesson.lessonTitle || `Lesson ${globalIdx + 1}`}
                          </p>
                          <p className="text-[9px] text-slate-400 mt-0.2">
                            {tp} Topics/Pages · {lRead}/{tp} Read · {lMcqPagesCount}/{lMcqDenom} MCQ
                          </p>
                        </div>

                        {/* Lesson % badge */}
                        {lessonPct !== null ? (
                          <span className={`text-[10px] font-black px-1.5 py-0.5 rounded-lg border shrink-0 ${pctBg(lessonPct)} ${pctColor(lessonPct)}`}>
                            {lessonPct}%
                          </span>
                        ) : (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <div className="w-12 h-1 bg-slate-200 rounded-full overflow-hidden">
                              <div className={`h-full rounded-full ${lComplete ? 'bg-emerald-500' : lRead > 0 ? 'bg-orange-400' : 'bg-slate-200'}`}
                                style={{ width: tp > 0 ? `${(lRead / tp) * 100}%` : '0%' }} />
                            </div>
                            <span className="text-[9px] text-slate-400 font-medium">{lRead}/{tp}</span>
                          </div>
                        )}

                        {lExpanded ? <ChevronUp size={11} className="text-slate-300 shrink-0" /> : <ChevronDown size={11} className="text-slate-300 shrink-0" />}
                      </div>

                      {/* Expanded pages / 30 Topics */}
                      {lExpanded && (
                        <div className="px-3 pb-3 border-t border-slate-100 pt-2.5 space-y-3">
                          {/* Quick Study / Practice buttons for this lesson */}
                          {onOpenLesson && (
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                onClick={() => onOpenLesson(lesson.id)}
                                className="py-2 px-3 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-black flex items-center justify-center gap-1.5 active:scale-95 transition hover:bg-indigo-100"
                              >
                                <BookOpen size={13} />
                                <span>📖 Read Notes ({tp} pgs)</span>
                              </button>
                              <button
                                onClick={() => onOpenLesson(lesson.id)}
                                className="py-2 px-3 rounded-xl bg-violet-600 text-white text-xs font-black flex items-center justify-center gap-1.5 active:scale-95 transition hover:bg-violet-700 shadow-xs"
                              >
                                <Target size={13} />
                                <span>🧠 Practice MCQ</span>
                              </button>
                            </div>
                          )}

                          {tp > 0 ? (
                            <>
                              {/* Lesson mastery card */}
                              {lessonPct !== null && (
                                <div className={`rounded-xl border p-3 ${pctBg(lessonPct)}`}>
                                  <p className="text-[9px] font-black uppercase tracking-widest text-slate-500 mb-2">📊 Lesson Mastery</p>
                                  <div className="flex items-center gap-2 mb-2">
                                    <div className="flex-1 h-2 bg-white/60 rounded-full overflow-hidden border border-white/80">
                                      <div className={`h-full rounded-full transition-all ${lessonPct >= 80 ? 'bg-emerald-500' : lessonPct >= 50 ? 'bg-amber-400' : 'bg-red-400'}`}
                                        style={{ width: `${lessonPct}%` }} />
                                    </div>
                                    <span className={`text-sm font-black ${pctColor(lessonPct)}`}>{lessonPct}%</span>
                                  </div>
                                  <div className="grid grid-cols-2 gap-2 text-center">
                                    <div className="bg-white/70 rounded-lg py-1.5 px-1">
                                      <p className="text-[8px] text-slate-400 font-medium">Page MCQ</p>
                                      <p className={`text-xs font-black ${pageAvgPct !== null ? pctColor(pageAvgPct) : 'text-slate-300'}`}>
                                        {pageAvgPct !== null ? `${pageAvgPct}%` : '—'}
                                      </p>
                                    </div>
                                    <div className="bg-white/70 rounded-lg py-1.5 px-1">
                                      <p className="text-[8px] text-slate-400 font-medium">Best</p>
                                      <p className={`text-xs font-black ${bestAvgPct !== null ? pctColor(bestAvgPct) : 'text-slate-300'}`}>
                                        {bestAvgPct !== null ? `${bestAvgPct}%` : '—'}
                                        {bestAvgPct !== null && pageAvgPct !== null && bestAvgPct > pageAvgPct
                                          ? <span className="text-[8px] text-amber-500 ml-0.5">↑</span>
                                          : null}
                                      </p>
                                    </div>
                                  </div>
                                </div>
                              )}

                              {/* Per-page / topic grid */}
                              <div>
                                <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-2">Topics & Pages ({tp} total)</p>
                                <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${Math.min(tp, 6)}, minmax(0, 1fr))` }}>
                                  {Array.from({ length: tp }, (_, pi) => {
                                    const st      = lPages[pi];
                                    const curPct  = getPageMcqPercent(lesson.id, pi);
                                    const bestPct = getPageMcqBestPercent(lesson.id, pi);
                                    const pageSec = getPageTime(lesson.id, pi);
                                    const pageTopic = lesson.pages?.[pi]?.topic;
                                    const dotColor = st === 'done' ? 'bg-emerald-500' : st === 'read' ? 'bg-orange-400' : 'bg-slate-200';
                                    return (
                                      <div key={pi} className={`rounded-lg border text-center py-1.5 px-1 ${
                                        st === 'done' ? 'border-emerald-200 bg-emerald-50' :
                                        st === 'read' ? 'border-orange-200 bg-orange-50' :
                                        'border-slate-100 bg-slate-50'
                                      }`}
                                      title={pageTopic ? `Topic: ${pageTopic}` : `Page ${pi + 1}`}
                                      >
                                        <div className={`w-4 h-4 rounded-full mx-auto mb-0.5 flex items-center justify-center text-[8px] font-black text-white ${dotColor}`}>
                                          {pi + 1}
                                        </div>
                                        {curPct !== null ? (
                                          <p className={`text-[9px] font-black ${pctColor(curPct)}`}>{curPct}%</p>
                                        ) : (
                                          <p className="text-[9px] text-slate-300">—</p>
                                        )}
                                        {bestPct !== null && curPct !== null && bestPct > curPct && (
                                          <p className="text-[8px] text-amber-400 font-bold">↑{bestPct}%</p>
                                        )}
                                        {pageSec > 0 && (
                                          <p className="text-[7px] text-slate-400">{formatTime(pageSec)}</p>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                                <div className="flex items-center gap-3 mt-1.5">
                                  <span className="flex items-center gap-1 text-[9px] text-slate-400"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />Read+MCQ</span>
                                  <span className="flex items-center gap-1 text-[9px] text-slate-400"><span className="w-2.5 h-2.5 rounded-full bg-orange-400 inline-block" />Sirf padha</span>
                                  <span className="flex items-center gap-1 text-[9px] text-slate-400"><span className="w-2.5 h-2.5 rounded-full bg-slate-200 inline-block" />Baaki</span>
                                </div>
                              </div>

                              {/* Summary strip */}
                              <div className="flex flex-wrap gap-2 bg-white rounded-xl border border-slate-100 px-3 py-2">
                                <div>
                                  <p className="text-[9px] text-slate-400">Pages padhe</p>
                                  <p className="text-xs font-black text-slate-700">{lRead}/{tp}</p>
                                </div>
                                <div>
                                  <p className="text-[9px] text-slate-400">MCQ Pages</p>
                                  <p className={`text-xs font-black ${lMcqPagesCount > 0 ? 'text-emerald-600' : 'text-amber-600'}`}>{lMcqPagesCount}/{lMcqDenom}</p>
                                </div>
                                {lScore && (
                                  <div>
                                    <p className="text-[9px] text-slate-400">🎯 Score</p>
                                    <p className="text-xs font-black text-blue-600">{lScore.correct}/{lScore.total}</p>
                                    <StarBadge lessonId={lesson.id} />
                                  </div>
                                )}
                                {(() => { const t = getLessonTotalTime(lesson.id, tp); return t > 0 ? (
                                  <div>
                                    <p className="text-[9px] text-slate-400">⏱ Time</p>
                                    <p className="text-xs font-black text-indigo-600">{formatTime(t)}</p>
                                  </div>
                                ) : null; })()}
                                {(() => { const m = getMistakeCount(lesson.id); return m > 0 ? (
                                  <div>
                                    <p className="text-[9px] text-slate-400">❌ Galat</p>
                                    <p className="text-xs font-black text-red-500">{m}</p>
                                  </div>
                                ) : null; })()}
                                <div>
                                  <p className="text-[9px] text-slate-400">Status</p>
                                  <p className={`text-xs font-black ${lComplete ? 'text-emerald-600' : 'text-slate-500'}`}>
                                    {lComplete ? '🎉 Done' : lRead > 0 ? '📖 Jari' : '○ Shuru nahi'}
                                  </p>
                                </div>
                              </div>
                            </>
                          ) : (
                            <p className="text-[10px] text-slate-400">No pages data</p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}


// ── Available subject/book slots from notes ───────────────────────────────────
// ── Default subject groups always shown in AddCategorySheet ───────────────────
const DEFAULT_SUBJECT_GROUPS: Array<{ group: string; subjects: string[] }> = [
  { group: 'Mathematics',    subjects: ['math', 'mathematics'] },
  { group: 'Science',        subjects: ['physics', 'chemistry', 'biology'] },
  { group: 'Social Science', subjects: ['history', 'geography', 'polity', 'economics'] },
];

function getAvailableSubjectSlots(notes: LucentEntry[]): Array<{
  bookName: string; classLevel?: string; subjectId: string;
  displayName: string; emoji: string; count: number; isDefault?: boolean;
}> {
  // Count notes per default subject (no bookName/classLevel filter)
  const defaultCounts: Record<string, number> = {};
  DEFAULT_SUBJECT_GROUPS.forEach(({ subjects }) => subjects.forEach(sj => { defaultCounts[sj] = 0; }));

  // Count notes per book/class/subject
  const seen = new Map<string, any>();
  notes.forEach(n => {
    if (!isMultiPageRoutineNote(n)) return;
    const bk = (n as any).bookName?.trim() || '';
    const cl = (n as any).classLevel || '';
    const sj = (n.subject || 'other').toLowerCase().trim();
    if (isRoutineSubjectNameExcluded(bk) || isRoutineSubjectNameExcluded(sj)) return;
    // count into default bucket
    if (defaultCounts[sj] !== undefined) defaultCounts[sj]++;
    if (!bk && !cl) return;
    const key = `${bk}||${cl}||${sj}`;
    if (!seen.has(key)) {
      const bookLabel = bk || (cl ? `Class ${cl}` : 'Other');
      seen.set(key, { bookName: bk, classLevel: cl || undefined, subjectId: sj, displayName: `${bookLabel} · ${capitalise(sj)}`, emoji: getSlotEmoji(sj), count: 0 });
    }
    seen.get(key).count++;
  });

  // Add default subjects that have actual notes
  const defaults: any[] = [];
  DEFAULT_SUBJECT_GROUPS.forEach(({ subjects }) => {
    subjects.forEach(sj => {
      if (defaultCounts[sj] > 0) {
        defaults.push({ bookName: '', classLevel: undefined, subjectId: sj, displayName: capitalise(sj), emoji: getSlotEmoji(sj), count: defaultCounts[sj], isDefault: true });
      }
    });
  });

  // Default subjects (physics, chemistry, biology, history, geography, polity, economics)
  // already shown under their own group — skip them from book/class groups to avoid duplicates.
  const nonDefaultSeen = Array.from(seen.values()).filter(
    item => defaultCounts[item.subjectId] === undefined
  );
  return [...defaults, ...nonDefaultSeen];
}

// ── Routine Setup Sheet (one-time: School/Competition → Class/Books, saved to data) ──

function RoutineSetupSheet({ allNotes, currentMode, currentBoard, currentClass, currentBooks, isUltraUser, userCredits, userDiamonds, unlockedCompetitionBooks, onUnlockBook, onSave, onClose, singleBookNames }: {
  allNotes: LucentEntry[];
  currentMode: 'SCHOOL' | 'COMPETITION' | null;
  currentBoard: string | null;
  currentClass: string | null;
  currentBooks: string[];
  isUltraUser?: boolean;
  userCredits: number;
  userDiamonds: number;
  unlockedCompetitionBooks: Record<string, boolean>;
  onUnlockBook: (book: string, method: 'CREDITS' | 'DIAMONDS') => boolean;
  onSave: (mode: 'SCHOOL' | 'COMPETITION', board: string | null, classLevel: string | null, books: string[]) => void;
  onClose: () => void;
  singleBookNames?: string[];
}) {
  const [mode, setMode] = useState<'SCHOOL' | 'COMPETITION' | null>(currentMode);
  const [board, setBoard] = useState<string | null>(currentBoard || 'BSEB');
  const [classLevel, setClassLevel] = useState(currentClass || '');
  const [selectedBooks, setSelectedBooks] = useState<Set<string>>(() => {
    if (!isUltraUser) {
      const allowedSavedBooks = currentBooks.filter(book =>
        book.toLowerCase() === 'lucent' || !!unlockedCompetitionBooks[book]
      );
      return new Set(currentMode === 'COMPETITION' ? (allowedSavedBooks.length > 0 ? allowedSavedBooks : ['Lucent']) : allowedSavedBooks);
    }
    return new Set(currentMode === 'COMPETITION' ? (currentBooks.length > 0 ? currentBooks : ['Lucent']) : currentBooks);
  });
  const [bookToUnlock, setBookToUnlock] = useState<string | null>(null);

  const availableClasses = useMemo(() => {
    const s = new Set<string>();
    const targetBoard = board || 'BSEB';
    allNotes.forEach(n => {
      const cl = (n as any).classLevel;
      // School mode mein sirf numeric classes dikhao — COMPETITION etc. exclude karo
      if (cl && !isNaN(Number(cl))) {
        const nb = (n as any).board;
        if (targetBoard && targetBoard !== 'ALL_BOARDS' && nb && nb !== targetBoard && nb !== 'ALL_BOARDS') return;
        s.add(String(cl));
      }
    });
    if (s.size === 0) {
      ['9', '10', '11', '12'].forEach(c => s.add(c));
    }
    return Array.from(s).sort((a, b) => Number(a) - Number(b));
  }, [allNotes, board]);

  const availableBooks = useMemo(() => {
    const s = new Set<string>();
    allNotes.forEach(n => {
      if (!isMultiPageRoutineNote(n, singleBookNames)) return;
      if (isAcademicSchoolNote(n)) return;
      const bk = (n as any).bookName?.trim();
      if (bk) {
          const bkLower = bk.toLowerCase();
          if (!isRoutineSubjectNameExcluded(bkLower, singleBookNames) && !ACADEMIC_SUBJECT_NAMES.has(bkLower)) {
              s.add(bk);
          }
      } else if ((n as any).classLevel === 'COMPETITION') {
          s.add('Lucent');
      }
    });

    // Fallback: ensure Lucent is always present as competition book
    s.add('Lucent');

    return Array.from(s).sort();
  }, [allNotes, singleBookNames]);

  const selectedBook = Array.from(selectedBooks)[0] || '';
  const canSave = mode === 'SCHOOL' ? (!!classLevel && !!board) : mode === 'COMPETITION' ? selectedBooks.size > 0 : false;

  return (
    <div className="fixed inset-0 z-[600] flex items-end bg-slate-900/60 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full bg-white rounded-t-3xl" onClick={e => e.stopPropagation()}>
        <div className="flex justify-center pt-3 pb-1"><div className="w-10 h-1 rounded-full bg-slate-200" /></div>
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="text-base font-black text-slate-800">⚙️ Routine Setup</h2>
            <p className="text-[11px] font-medium text-slate-400 mt-0.5">Apna study path chuno</p>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center active:scale-90"><X size={16} /></button>
        </div>
        <div className="px-5 py-5 pb-8 space-y-4">
          <div className="block">
            <span className="block text-xs font-black text-slate-600 mb-1.5">Study path</span>
            <div className="rounded-2xl border border-slate-200 overflow-hidden bg-white">
              {([
                { value: 'SCHOOL', label: 'School', emoji: '🏫' },
                { value: 'COMPETITION', label: 'Competition', emoji: '🏆' },
              ] as { value: 'SCHOOL' | 'COMPETITION'; label: string; emoji: string }[]).map((opt, i, arr) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setMode(opt.value);
                    if (opt.value === 'SCHOOL') setSelectedBooks(new Set());
                    if (opt.value === 'COMPETITION') {
                      if (!isUltraUser) {
                        setSelectedBooks(prev => {
                          const allowed = Array.from(prev).filter(book =>
                            book.toLowerCase() === 'lucent' || !!unlockedCompetitionBooks[book]
                          );
                          return new Set(allowed.length > 0 ? allowed : ['Lucent']);
                        });
                      } else {
                        setSelectedBooks(prev => new Set(prev.size > 0 ? prev : ['Lucent']));
                      }
                      setClassLevel('');
                    }
                  }}
                  className={`w-full flex items-center gap-3 px-4 py-3.5 text-left active:bg-slate-50 transition-colors ${i < arr.length - 1 ? 'border-b border-slate-100' : ''}`}
                >
                  <span className="text-lg">{opt.emoji}</span>
                  <span className={`flex-1 text-sm font-black ${mode === opt.value ? (opt.value === 'COMPETITION' ? 'text-orange-600' : 'text-blue-700') : 'text-slate-700'}`}>{opt.label}</span>
                  {/* Radio circle */}
                  <span className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${mode === opt.value ? (opt.value === 'COMPETITION' ? 'border-orange-500' : 'border-blue-500') : 'border-slate-300'}`}>
                    {mode === opt.value && (
                      <span className={`w-2.5 h-2.5 rounded-full ${opt.value === 'COMPETITION' ? 'bg-orange-500' : 'bg-blue-500'}`} />
                    )}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {mode === 'SCHOOL' && (
            <div className="space-y-3">
              <div>
                <span className="block text-xs font-black text-slate-600 mb-1.5">Board Chuno</span>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'BSEB', label: 'BSEB', sub: 'Bihar Board', icon: '🏛️' },
                    { id: 'NCERT_HI', label: 'NCERT', sub: 'हिंदी माध्यम', icon: '📖' },
                    { id: 'NCERT_EN', label: 'NCERT', sub: 'English Medium', icon: '📘' },
                  ].map(b => {
                    const isSelected = (board || 'BSEB') === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => setBoard(b.id)}
                        className={`p-2.5 rounded-2xl border text-center transition-all ${
                          isSelected
                            ? 'border-blue-600 bg-blue-50 text-blue-900 shadow-sm ring-2 ring-blue-500/20'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <span className="text-xl block mb-1">{b.icon}</span>
                        <span className="text-xs font-black block leading-tight">{b.label}</span>
                        <span className="text-[9px] text-slate-500 font-medium block mt-0.5">{b.sub}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="block">
                <span className="block text-xs font-black text-slate-600 mb-1.5">Class</span>
                <div className="relative">
                  <select
                    value={classLevel}
                    onChange={e => setClassLevel(e.target.value)}
                    className="w-full appearance-none rounded-xl border-2 border-blue-200 bg-blue-50 px-4 py-3 pr-10 text-sm font-black text-blue-800 outline-none focus:border-blue-500"
                  >
                    <option value="">Class chuno</option>
                    {availableClasses.map(cl => <option key={cl} value={cl}>Class {cl}</option>)}
                  </select>
                  <ChevronDown size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-blue-400" />
                </div>
                {availableClasses.length === 0 && (
                  <span className="block text-xs text-slate-400 font-medium mt-2">Koi class notes nahi mili — pehle notes add karo.</span>
                )}
              </label>
            </div>
          )}

          {mode === 'COMPETITION' && (
            <div className="block">
              <span className="block text-xs font-black text-slate-600 mb-1.5">
                 Select Books {!isUltraUser ? '(Lucent Default · Extra books unlock with 20 CR / 5 💎)' : '(Multiple possible)'}
              </span>
              {!isUltraUser && (
                <div className="mb-2 p-2.5 rounded-xl bg-purple-50 border border-purple-200 flex items-center gap-2">
                  <span className="text-xs">👑</span>
                   <p className="text-[11px] font-semibold text-purple-700">Free aur Basic users ke liye Lucent default hai. Extra competition book 20 CR ya 5 💎 se unlock karke routine mein add kar sakte ho.</p>
                </div>
              )}
              <div className="flex flex-col gap-2 max-h-48 overflow-y-auto p-1">
                {availableBooks.map(book => {
                  const isLockedForNonUltra = !isUltraUser
                    && book.toLowerCase() !== 'lucent'
                    && !unlockedCompetitionBooks[book];
                  return (
                    <label
                      key={book}
                      className={`flex items-center gap-3 p-3 rounded-xl border transition-colors ${
                        isLockedForNonUltra
                          ? 'border-slate-200 bg-slate-50 opacity-60 cursor-not-allowed'
                          : 'border-orange-100 bg-orange-50/50 cursor-pointer active:bg-orange-100'
                      }`}
                      onClick={(e) => {
                        if (isLockedForNonUltra) {
                          e.preventDefault();
                           setBookToUnlock(book);
                        }
                      }}
                    >
                      <div className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 ${selectedBooks.has(book) ? 'border-orange-500 bg-orange-500' : 'border-slate-300 bg-white'}`}>
                        {selectedBooks.has(book) && <span className="text-white text-xs font-bold">✓</span>}
                      </div>
                      <span className="text-sm font-black text-orange-800 flex-1">{book}</span>
                      {isLockedForNonUltra && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 border border-purple-200">
                           🔒 20 CR / 5 💎
                        </span>
                      )}
                      <input
                        type="checkbox"
                        disabled={isLockedForNonUltra}
                        className="hidden"
                        checked={selectedBooks.has(book)}
                        onChange={(e) => {
                          if (isLockedForNonUltra) return;
                          setSelectedBooks(prev => {
                            const next = new Set(prev);
                            if (e.target.checked) next.add(book);
                            else next.delete(book);
                            return next;
                          });
                        }}
                      />
                    </label>
                  );
                })}
              </div>
              {availableBooks.length === 0 && (
                <span className="block text-xs text-slate-400 font-medium mt-2">Koi book notes nahi mili — pehle notes add karo.</span>
              )}
            </div>
          )}
        </div>
        <div className="px-5 pb-8 pt-3 border-t border-slate-100 shrink-0 space-y-2.5">
          <button
            onClick={() => {
              if (!canSave) return;
              if (mode === 'SCHOOL') onSave('SCHOOL', board, classLevel, []);
              if (mode === 'COMPETITION') onSave('COMPETITION', null, null, Array.from(selectedBooks));
            }}
            disabled={!canSave}
            className={`w-full py-3.5 rounded-2xl font-black text-sm transition active:scale-[0.98] ${canSave ? mode === 'COMPETITION' ? 'bg-orange-500 text-white shadow-sm' : 'bg-blue-600 text-white shadow-sm' : 'bg-slate-100 text-slate-400'}`}>
            {!mode ? 'Pehle option chuno' : !canSave ? mode === 'SCHOOL' ? 'Class chuno' : 'Kam se kam 1 book chuno' : 'Save Karo ✓'}
          </button>
          {/* Destination hint — tells user where they'll land after saving */}
          <div className="flex items-center justify-center gap-1.5">
            <span className="text-[10px] font-semibold text-slate-400">Save ke baad:</span>
            <span className="inline-flex items-center gap-1 bg-slate-100 rounded-full px-2 py-0.5">
              <span className="text-[10px]">📅</span>
              <span className="text-[10px] font-black text-slate-600">Routine</span>
              <span className="text-[10px] text-slate-400">tab</span>
            </span>
            <span className="text-[10px] text-slate-400">mein dikhega</span>
          </div>
        </div>
        {bookToUnlock && (
          <div className="fixed inset-0 z-[700] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4" onClick={() => setBookToUnlock(null)}>
            <div className="w-full max-w-sm rounded-3xl bg-white shadow-2xl p-5" onClick={e => e.stopPropagation()}>
              <div className="text-center mb-4">
                <div className="text-4xl mb-2">🔒</div>
                <h3 className="text-base font-black text-slate-800">{bookToUnlock} unlock karo</h3>
                <p className="text-xs text-slate-500 mt-1">Free/Basic users ke liye one-time book unlock</p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={userCredits < 20}
                  onClick={() => {
                    if (onUnlockBook(bookToUnlock, 'CREDITS')) {
                      setSelectedBooks(prev => new Set(prev).add(bookToUnlock));
                      setBookToUnlock(null);
                    }
                  }}
                  className="rounded-2xl border-2 border-amber-200 bg-amber-50 p-3 text-center disabled:opacity-40"
                >
                  <span className="block text-lg">🪙</span>
                  <span className="block text-sm font-black text-amber-700">20 CR</span>
                  <span className="block text-[10px] text-amber-600">{userCredits} CR available</span>
                </button>
                <button
                  type="button"
                  disabled={userDiamonds < 5}
                  onClick={() => {
                    if (onUnlockBook(bookToUnlock, 'DIAMONDS')) {
                      setSelectedBooks(prev => new Set(prev).add(bookToUnlock));
                      setBookToUnlock(null);
                    }
                  }}
                  className="rounded-2xl border-2 border-sky-200 bg-sky-50 p-3 text-center disabled:opacity-40"
                >
                  <span className="block text-lg">💎</span>
                  <span className="block text-sm font-black text-sky-700">5 Diamonds</span>
                  <span className="block text-[10px] text-sky-600">{userDiamonds} 💎 available</span>
                </button>
              </div>
              <button type="button" onClick={() => setBookToUnlock(null)} className="w-full mt-3 py-2.5 rounded-xl bg-slate-100 text-slate-600 text-sm font-black">Cancel</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Add Category Sheet ────────────────────────────────────────────────────────
function AddCategorySheet({ allNotes, existingCategories, routineMode, selectedBoard, selectedClass, selectedBook, selectedBooks, onAdd, onClose, singleBookNames }: {
  allNotes: LucentEntry[];
  existingCategories: RoutineCategory[];
  routineMode: 'SCHOOL' | 'COMPETITION' | null;
  selectedBoard?: string | null;
  selectedClass: string | null;
  selectedBook: string | null;
  selectedBooks?: string[];
  onAdd: (cat: Omit<RoutineCategory, 'id'>) => void;
  onClose: () => void;
  singleBookNames?: string[];
}) {
  const [search, setSearch] = useState('');
  const [categoryName, setCategoryName] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // Filter notes by user's chosen mode/board/class/books
  const modeFilteredNotes = useMemo(() => {
    if (routineMode === 'SCHOOL') {
      return allNotes.filter(n => {
        if (!isMultiPageRoutineNote(n, singleBookNames)) return false;
        if (selectedClass && String((n as any).classLevel) !== String(selectedClass)) return false;
        if (selectedBoard && selectedBoard !== 'ALL_BOARDS') {
          const nb = (n as any).board;
          if (nb && nb !== selectedBoard && nb !== 'ALL_BOARDS') return false;
        }
        return true;
      });
    }
    if (routineMode === 'COMPETITION') {
      if (selectedBooks && selectedBooks.length > 0) {
        const bookSet = new Set(selectedBooks);
        const isLucent = bookSet.has('Lucent');
        return allNotes.filter(n => {
          if (!isMultiPageRoutineNote(n, singleBookNames)) return false;
          if (isAcademicSchoolNote(n)) return false;
          const bk = (n as any).bookName?.trim() || '';
          return bookSet.has(bk) || (isLucent && (!bk || bk.toLowerCase() === 'lucent' || (n as any).classLevel === 'COMPETITION'));
        });
      }
      if (selectedBook) {
        const isLucent = selectedBook === 'Lucent';
        return allNotes.filter(n => {
          if (!isMultiPageRoutineNote(n, singleBookNames)) return false;
          if (isAcademicSchoolNote(n)) return false;
          const bk = (n as any).bookName?.trim() || '';
          return bk === selectedBook || (isLucent && (!bk || bk.toLowerCase() === 'lucent' || (n as any).classLevel === 'COMPETITION'));
        });
      }
    }
    return allNotes.filter(n => isMultiPageRoutineNote(n, singleBookNames));
  }, [allNotes, routineMode, selectedBoard, selectedClass, selectedBook, selectedBooks, singleBookNames]);

  const available = useMemo(() => getAvailableSubjectSlots(modeFilteredNotes), [modeFilteredNotes]);

  // Label shown at top of sheet
  const sourceLabel = routineMode === 'SCHOOL' && selectedClass
    ? `📚 ${selectedBoard && selectedBoard !== 'ALL_BOARDS' ? `${selectedBoard} · ` : ''}Class ${selectedClass} ke notes`
    : routineMode === 'COMPETITION'
      ? selectedBooks && selectedBooks.length > 0
        ? `📖 ${selectedBooks.length === 1 ? selectedBooks[0] : `${selectedBooks.length} books`} ke notes`
        : selectedBook ? `📖 ${selectedBook} ke notes` : null
      : null;
  const existingSubjectKeys = useMemo(() => {
    const s = new Set<string>();
    existingCategories.forEach(cat => cat.subjects.forEach(sub => s.add(`${sub.bookName}||${sub.classLevel || ''}||${sub.subjectId}`)));
    return s;
  }, [existingCategories]);
  const filtered = available.filter(item => {
    if (existingSubjectKeys.has(`${item.bookName}||${item.classLevel || ''}||${item.subjectId}`)) return false;
    if (
      isRoutineSubjectNameExcluded(item.bookName, singleBookNames) ||
      isRoutineSubjectNameExcluded(item.subjectId, singleBookNames) ||
      isRoutineSubjectNameExcluded(item.displayName, singleBookNames)
    ) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return item.subjectId.includes(q) || item.displayName.toLowerCase().includes(q) || item.bookName?.toLowerCase().includes(q);
  });

  // Build ordered groups: default groups first, then note-derived book/class groups
  const defaultGroupMap: Record<string, string> = {};
  DEFAULT_SUBJECT_GROUPS.forEach(({ group, subjects }) => subjects.forEach(sj => { defaultGroupMap[sj] = group; }));

  const orderedGroupKeys: string[] = [];
  DEFAULT_SUBJECT_GROUPS.forEach(({ group }) => orderedGroupKeys.push(group));

  const grouped: Record<string, typeof filtered> = {};
  filtered.forEach(item => {
    let key: string;
    if (item.isDefault) {
      key = defaultGroupMap[item.subjectId] || 'Other';
    } else {
      key = item.bookName || (item.classLevel ? `Class ${item.classLevel}` : 'Other');
    }
    if (!grouped[key]) { grouped[key] = []; if (!orderedGroupKeys.includes(key)) orderedGroupKeys.push(key); }
    grouped[key].push(item);
  });
  const groupEntries = orderedGroupKeys.filter(k => grouped[k]?.length).map(k => [k, grouped[k]] as const);

  const toggleSelect = (key: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const handleSave = () => {
    const name = categoryName.trim();
    const selectedItems = available.filter(item => {
      const key = `${item.bookName}||${item.classLevel || ''}||${item.subjectId}`;
      return selected.has(key);
    });
    if (selectedItems.length === 0) return;
    onAdd({
      categoryName: name || capitalise(selectedItems[0].subjectId),
      emoji: selectedItems[0].emoji,
      subjects: selectedItems.map(item => ({
        subjectId: item.subjectId,
        bookName: item.bookName,
        classLevel: item.classLevel,
        board: routineMode === 'SCHOOL' ? (selectedBoard || 'BSEB') : undefined,
        displayName: item.displayName,
        emoji: item.emoji,
        currentLessonIndex: 0,
        totalLessons: item.count,
      })),
      currentSubjectIndex: 0,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[600] flex items-end bg-slate-900/60 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full bg-white rounded-t-3xl max-h-[90dvh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex justify-center pt-3 pb-1 shrink-0"><div className="w-10 h-1 rounded-full bg-slate-200" /></div>
        <div className="px-5 py-3 border-b border-slate-100 shrink-0 flex items-center justify-between">
          <div>
            <h2 className="text-base font-black text-slate-800">📚 Category Add Karo</h2>
            {sourceLabel && (
              <p className="text-[11px] font-bold text-blue-600 mt-0.5">{sourceLabel} dikh rahe hain</p>
            )}
            {!sourceLabel && (
              <p className="text-[11px] font-medium text-slate-400 mt-0.5">Pehle Routine Setup mein class/book chunein</p>
            )}
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center active:scale-90"><X size={16} /></button>
        </div>

        {/* Category Name Input */}
        <div className="px-4 pt-3 pb-1 shrink-0">
          <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1.5">Category ka Naam (Optional)</p>
          <input type="text" value={categoryName} onChange={e => setCategoryName(e.target.value)}
            placeholder="e.g. Morning Set, Science Group..."
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-medium focus:outline-none focus:border-blue-400" />
        </div>

        <div className="px-4 pt-1 pb-1 shrink-0">
          <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Subjects Chuno</p>
        </div>

        <div className="flex-1 overflow-y-auto px-4 pb-[72px]">
          {filtered.length === 0 ? (
            <div className="text-center py-10">
              <p className="text-sm font-bold text-slate-400">
                {sourceLabel
                  ? `${sourceLabel.replace(' dikh rahe hain', '')} mein koi notes nahi — pehle notes add karo`
                  : 'Sab subjects already add hain!'}
              </p>
            </div>
          ) : groupEntries.map(([groupLabel, items]) => (
            <div key={groupLabel} className="mb-4 mt-2">
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">{groupLabel}</p>
              <div className="space-y-1.5">
                {items.map(item => {
                  const key = `${item.bookName}||${item.classLevel || ''}||${item.subjectId}`;
                  const isSelected = selected.has(key);
                  const subtitle = item.isDefault
                    ? (item.count > 0 ? `${item.count} lessons available` : 'Default subject')
                    : `${item.bookName || (item.classLevel ? `Class ${item.classLevel}` : '')} · ${item.count} lessons`;
                  return (
                    <button key={key}
                      onClick={() => toggleSelect(key)}
                      className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl border transition-all text-left ${isSelected ? 'bg-blue-50 border-blue-400' : 'border-slate-200 bg-white'}`}>
                      <span className="text-xl shrink-0">{item.emoji}</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-black text-slate-800">{capitalise(item.subjectId)}</p>
                        <p className="text-[11px] text-slate-500 font-medium">{subtitle}</p>
                      </div>
                      <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-all ${isSelected ? 'bg-blue-500 border-blue-500' : 'border-slate-300'}`}>
                        {isSelected && <span className="text-white text-[10px] font-black">✓</span>}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* Rotation Preview + Save */}
        <div className="px-4 pb-28 pt-3 shrink-0 border-t border-slate-100">
          {selected.size > 0 && (() => {
            const selectedItems = available.filter(item =>
              selected.has(`${item.bookName}||${item.classLevel || ''}||${item.subjectId}`)
            );
            return (
              <div className="mb-3">
                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">
                  🔄 Rotation Order — Har lesson complete hone par agla subject aayega
                </p>
                <div className="flex items-center gap-1 flex-wrap bg-blue-50 rounded-xl px-3 py-2.5 border border-blue-100">
                  {selectedItems.map((item, idx) => (
                    <div key={idx} className="flex items-center gap-1">
                      <span className="flex items-center gap-1 bg-white border border-blue-200 rounded-full px-2.5 py-1 text-[11px] font-black text-slate-700 shadow-sm">
                        <span>{item.emoji}</span>
                        <span>{capitalise(item.subjectId)}</span>
                      </span>
                      {idx < selectedItems.length - 1 && (
                        <span className="text-blue-300 font-black text-xs">→</span>
                      )}
                      {idx === selectedItems.length - 1 && selectedItems.length > 1 && (
                        <span className="text-blue-300 font-black text-xs">↩</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}
          <button onClick={handleSave} disabled={selected.size === 0}
            className={`w-full py-3.5 rounded-2xl font-black text-sm transition active:scale-[0.98] ${selected.size > 0 ? 'bg-blue-600 text-white shadow-sm' : 'bg-slate-100 text-slate-400'}`}>
            {selected.size === 0 ? 'Koi subject nahi chuna' : `Add Karo (${selected.size} subject${selected.size > 1 ? 's' : ''})`}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Slot row for Category Manager ─────────────────────────────────────────────
function SlotRow({ icon, label, count, unlocked, cost, userCredits, locked, lockHint, onUnlock }: {
  icon: string; label: string; count: number; unlocked: boolean; cost: number;
  userCredits?: number; locked?: boolean; lockHint?: string; onUnlock?: () => void;
}) {
  if (unlocked) return (
    <div className="flex items-center gap-3 py-2.5 border-b border-slate-100 last:border-0">
      <span className="text-xl shrink-0">{icon}</span>
      <p className="flex-1 text-[12px] font-bold text-emerald-700">{label}</p>
      <span className="text-[11px] font-black text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full">+{count} ✅</span>
    </div>
  );
  if (locked) return (
    <div className="flex items-center gap-3 py-2.5 border-b border-slate-100 last:border-0">
      <span className="text-xl shrink-0 opacity-40">{icon}</span>
      <div className="flex-1 min-w-0">
        <p className="text-[12px] font-bold text-slate-400">{label}</p>
        {lockHint && <p className="text-[10px] text-slate-300 font-medium">{lockHint}</p>}
      </div>
      <span className="text-[10px] font-black text-slate-300">+{count} 🔒</span>
    </div>
  );
  const canAfford = (userCredits || 0) >= cost;
  return (
    <div className="flex items-center gap-3 py-2.5 border-b border-slate-100 last:border-0">
      <span className="text-xl shrink-0">{icon}</span>
      <div className="flex-1 min-w-0">
        <p className="text-[12px] font-bold text-slate-700">{label}</p>
        <p className="text-[10px] text-amber-600 font-medium">{cost}🪙 mein unlock karo</p>
      </div>
      {onUnlock && (
        <button onClick={onUnlock} disabled={!canAfford}
          className={`px-3 py-1.5 rounded-xl text-[11px] font-black transition active:scale-95 shrink-0 ${canAfford ? 'bg-amber-500 text-white shadow-sm' : 'bg-slate-100 text-slate-400'}`}>
          {canAfford ? 'Unlock' : 'Coins kam'}
        </button>
      )}
    </div>
  );
}

// ── Category Edit Sheet ───────────────────────────────────────────────────────
function CategoryEditSheet({ category, allNotes, existingCategories, routineMode, selectedBoard, selectedClass, selectedBook, selectedBooks, onUpdateSubjects, onClose }: {
  category: RoutineCategory;
  allNotes: LucentEntry[];
  existingCategories: RoutineCategory[];
  routineMode: 'SCHOOL' | 'COMPETITION' | null;
  selectedBoard?: string | null;
  selectedClass: string | null;
  selectedBook: string | null;
  selectedBooks?: string[];
  onUpdateSubjects: (catId: string, subjects: RoutineCategorySubject[]) => void;
  onClose: () => void;
}) {
  const [subjects, setSubjects] = useState<RoutineCategorySubject[]>(category.subjects);

  // Available notes filtered by mode and board
  const modeFilteredNotes = useMemo(() => {
    if (routineMode === 'SCHOOL') {
      return allNotes.filter(n => {
        if (!isMultiPageRoutineNote(n)) return false;
        if (selectedClass && String((n as any).classLevel) !== String(selectedClass)) return false;
        if (selectedBoard && selectedBoard !== 'ALL_BOARDS') {
          const nb = (n as any).board;
          if (nb && nb !== selectedBoard && nb !== 'ALL_BOARDS') return false;
        }
        return true;
      });
    }
    if (routineMode === 'COMPETITION') {
      if (selectedBooks && selectedBooks.length > 0) {
        const bookSet = new Set(selectedBooks);
        const isLucent = bookSet.has('Lucent');
        return allNotes.filter(n => {
          if (!isMultiPageRoutineNote(n)) return false;
          if (isAcademicSchoolNote(n)) return false;
          const bk = (n as any).bookName?.trim() || '';
          return bookSet.has(bk) || (isLucent && (!bk || bk.toLowerCase() === 'lucent' || (n as any).classLevel === 'COMPETITION'));
        });
      }
      if (selectedBook) {
        const isLucent = selectedBook === 'Lucent';
        return allNotes.filter(n => {
          if (!isMultiPageRoutineNote(n)) return false;
          if (isAcademicSchoolNote(n)) return false;
          const bk = (n as any).bookName?.trim() || '';
          return bk === selectedBook || (isLucent && (!bk || bk.toLowerCase() === 'lucent' || (n as any).classLevel === 'COMPETITION'));
        });
      }
    }
    return allNotes.filter(n => isMultiPageRoutineNote(n));
  }, [allNotes, routineMode, selectedBoard, selectedClass, selectedBook, selectedBooks]);

  const available = useMemo(() => getAvailableSubjectSlots(modeFilteredNotes), [modeFilteredNotes]);

  // Subjects in OTHER categories (already locked elsewhere)
  const otherCatSubjectKeys = useMemo(() => {
    const s = new Set<string>();
    existingCategories.forEach(cat => {
      if (cat.id === category.id) return;
      cat.subjects.forEach(sub => s.add(`${sub.bookName}||${sub.classLevel || ''}||${sub.subjectId}`));
    });
    return s;
  }, [existingCategories, category.id]);

  // Current subject keys (already in this category)
  const currentKeys = useMemo(() => new Set(subjects.map(s => `${s.bookName}||${s.classLevel || ''}||${s.subjectId}`)), [subjects]);

  // Available to add (not in this category, not in other categories)
  const addable = available.filter(item => {
    const key = `${item.bookName}||${item.classLevel || ''}||${item.subjectId}`;
    return !currentKeys.has(key) && !otherCatSubjectKeys.has(key);
  });

  const removeSubject = (key: string) => {
    if (subjects.length <= 1) return; // can't remove last
    const next = subjects.filter(s => `${s.bookName}||${s.classLevel || ''}||${s.subjectId}` !== key);
    setSubjects(next);
    onUpdateSubjects(category.id, next);
  };

  const addSubject = (item: ReturnType<typeof getAvailableSubjectSlots>[0]) => {
    const newSub: RoutineCategorySubject = {
      subjectId: item.subjectId,
      bookName: item.bookName,
      classLevel: item.classLevel,
      board: routineMode === 'SCHOOL' ? (selectedBoard || 'BSEB') : undefined,
      displayName: item.displayName,
      emoji: item.emoji,
      currentLessonIndex: 0,
      totalLessons: item.count,
    };
    const next = [...subjects, newSub];
    setSubjects(next);
    onUpdateSubjects(category.id, next);
  };

  return (
    <div className="fixed inset-0 z-[650] flex items-end bg-slate-900/60 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full bg-white rounded-t-3xl max-h-[90dvh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex justify-center pt-3 pb-1 shrink-0"><div className="w-10 h-1 rounded-full bg-slate-200" /></div>
        <div className="px-5 py-3 border-b border-slate-100 shrink-0 flex items-center justify-between">
          <div>
            <h2 className="text-base font-black text-slate-800">✏️ Category Edit Karo</h2>
            <p className="text-[11px] text-slate-500 font-medium mt-0.5">
              {category.emoji} {category.categoryName} · {subjects.length} subject{subjects.length !== 1 ? 's' : ''}
            </p>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center active:scale-90"><X size={16} /></button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4 pb-[72px] space-y-5">

          {/* Current subjects */}
          <div>
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Is Category Ke Subjects</p>
            <div className="bg-[#f5f2eb] rounded-3xl border border-[#e8e4db] overflow-hidden shadow-sm">
              {subjects.map((sub, i) => {
                const key = `${sub.bookName}||${sub.classLevel || ''}||${sub.subjectId}`;
                const canRemove = subjects.length > 1;
                const notes = getNotesForSubject(sub, allNotes);
                return (
                  <div key={key} className={`flex items-center gap-3 px-4 py-3 ${i < subjects.length - 1 ? 'border-b border-slate-100' : ''}`}>
                    <span className="text-xl shrink-0">{sub.emoji}</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-black text-slate-800">{capitalise(sub.subjectId)}</p>
                      <p className="text-[11px] text-slate-400 font-medium">
                        {sub.bookName || (sub.classLevel ? `Class ${sub.classLevel}` : 'Default')} · {notes.length} lessons
                      </p>
                    </div>
                    <button
                      onClick={() => removeSubject(key)}
                      disabled={!canRemove}
                      className={`w-8 h-8 rounded-xl flex items-center justify-center active:scale-90 transition shrink-0 border ${
                        canRemove
                          ? 'bg-red-50 border-red-200 text-red-500'
                          : 'bg-slate-50 border-slate-100 text-slate-300'
                      }`}
                      title={canRemove ? 'Remove karo' : 'Akela subject nahi hat sakta'}
                    >
                      <X size={14} />
                    </button>
                  </div>
                );
              })}
            </div>
            {subjects.length === 1 && (
              <p className="text-[10px] text-slate-400 font-medium mt-1.5 px-1">
                ⚠️ Kam se kam 1 subject zaroori hai — pehle naya add karo, phir hata sakte ho
              </p>
            )}
          </div>

          {/* Add more subjects */}
          {addable.length > 0 && (
            <div>
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Add Karo</p>
              <div className="space-y-1.5">
                {addable.map(item => {
                  const key = `${item.bookName}||${item.classLevel || ''}||${item.subjectId}`;
                  return (
                    <button key={key} onClick={() => addSubject(item)}
                      className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl border border-slate-200 bg-white active:bg-blue-50 active:border-blue-300 transition text-left">
                      <span className="text-xl shrink-0">{item.emoji}</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-black text-slate-800">{capitalise(item.subjectId)}</p>
                        <p className="text-[11px] text-slate-400 font-medium">
                          {item.bookName || (item.classLevel ? `Class ${item.classLevel}` : 'Default')} · {item.count} lessons
                        </p>
                      </div>
                      <div className="w-7 h-7 rounded-full bg-blue-600 flex items-center justify-center shrink-0">
                        <Plus size={14} className="text-white" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {addable.length === 0 && subjects.length > 0 && (
            <div className="bg-slate-50 rounded-2xl border border-slate-100 p-4 text-center">
              <p className="text-sm font-bold text-slate-400">Sabhi available subjects already add hain ✅</p>
            </div>
          )}
        </div>

        <div className="px-4 pb-6 pt-3 shrink-0 border-t border-slate-100">
          <button onClick={onClose}
            className="w-full py-3.5 rounded-2xl font-black text-sm bg-emerald-600 text-white shadow-sm active:scale-[0.98] transition">
            ✅ Done — Changes Save Ho Gaye
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Category Manager Sheet ────────────────────────────────────────────────────
function CategoryManagerSheet({ categories, tier, level, userCredits, data, onRemove, onEdit, onUnlockTier, onAddOpen, onClose }: {
  categories: RoutineCategory[]; tier: UserSubTier; level: number; userCredits: number;
  data: RoutineData; onRemove: (id: string) => void; onEdit: (catId: string) => void;
  onUnlockTier: () => void;
  onAddOpen: () => void; onClose: () => void;
}) {
  const theme = useAppTheme();
  const base = getBaseSlotCount(tier);
  const actualMax = getActualMaxSlots(tier, level, data);
  const tierCost = getTierSlotCost(tier);
  const usedCount = categories.length;
  const freeBase = ROUTINE_FREE_BASE_SLOTS;
  const exclusiveBase = Math.max(0, base - freeBase);

  return (
    <div className="fixed inset-0 z-[500] flex items-end bg-slate-900/60 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full bg-white rounded-t-3xl max-h-[92dvh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex justify-center pt-3 pb-1 shrink-0"><div className="w-10 h-1 rounded-full bg-slate-200" /></div>
        <div className="px-5 py-3 border-b border-slate-100 shrink-0 flex items-center justify-between">
          <div>
            <h2 className="text-base font-black text-slate-800">⚙️ My Categories</h2>
            <p className="text-[11px] text-slate-500 font-medium mt-0.5">{usedCount}/{actualMax} slots · 1 lesson/day per slot</p>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center active:scale-90"><X size={16} /></button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4 pb-[72px] space-y-4">
          {usedCount < actualMax ? (
            <button onClick={onAddOpen}
              className="w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl text-white font-black text-sm active:scale-[0.98] transition shadow-sm"
              style={{ background: theme.btnGrad || theme.primary }}>
              <Plus size={16} /> Category Add Karo
            </button>
          ) : (
            <div className="w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl bg-slate-100 text-slate-400 font-black text-sm border border-slate-200">
              <Lock size={14} /> Sab slots bhar gaye ({usedCount}/{actualMax})
            </div>
          )}

          {categories.length > 0 ? (
            <div className="bg-[#f5f2eb] rounded-3xl border border-[#e8e4db] overflow-hidden shadow-sm">
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-4 pt-3 pb-1">Active Categories</p>
              {categories.map((cat, i) => (
                <div key={cat.id} className={`flex items-center gap-3 px-4 py-3 ${i < categories.length - 1 ? 'border-b border-slate-100' : ''}`}>
                  <span className="text-xl shrink-0">{cat.emoji}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-black text-slate-800 truncate">{cat.categoryName}</p>
                    <p className="text-[11px] text-slate-500 font-medium truncate">
                      {cat.subjects.map(s => capitalise(s.subjectId)).join(', ')} · {cat.subjects.length} subject{cat.subjects.length > 1 ? 's' : ''}
                    </p>
                  </div>
                  <button onClick={() => onEdit(cat.id)}
                    className="w-8 h-8 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center active:scale-90 transition shrink-0 mr-1">
                    <span className="text-[13px]">✏️</span>
                  </button>
                  <button onClick={() => onRemove(cat.id)}
                    className="w-8 h-8 rounded-xl bg-red-50 border border-red-200 flex items-center justify-center active:scale-90 transition shrink-0">
                    <Trash2 size={14} className="text-red-500" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="bg-blue-50 rounded-2xl border border-blue-200 p-5 text-center">
              <p className="text-sm font-black text-blue-700 mb-1">Koi category nahi hai abhi</p>
              <p className="text-xs text-blue-600 font-medium">Upar "Category Add Karo" tap karo</p>
            </div>
          )}

          <div className="bg-slate-50 rounded-2xl border border-slate-200 p-4">
            <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1">Slot Breakdown</p>
            <SlotRow icon="🔓" label="Free Slots (sabke liye)" count={freeBase} unlocked={true} cost={0} />
            {exclusiveBase > 0 && (
              <SlotRow icon="⭐" label={`${tier === 'MAX_PRO' ? 'Ultra' : 'Basic'} Plan Slots`} count={exclusiveBase} unlocked={true} cost={0} />
            )}
            <SlotRow icon="🪙" label="Extra Slot (Coin Unlock)" count={1}
              unlocked={data.unlockedTierSlot} cost={tierCost} userCredits={userCredits}
              onUnlock={!data.unlockedTierSlot ? onUnlockTier : undefined} />
            <SlotRow icon="🏆" label="Level 5 Bonus Slot" count={1}
              unlocked={level >= 5} cost={0} userCredits={userCredits}
              locked={level < 5} lockHint={level < 5 ? `Level 5 achieve karo — auto unlock hoga! (aap Level ${level} par hain)` : undefined} />
            <SlotRow icon="🏆" label="Level 8 Bonus Slot" count={1}
              unlocked={level >= 8} cost={0} userCredits={userCredits}
              locked={level < 8} lockHint={level < 8 ? `Level 8 achieve karo — auto unlock hoga! (aap Level ${level} par hain)` : undefined} />
            <div className="mt-3 pt-3 border-t border-slate-200 flex items-center justify-between">
              <p className="text-xs font-black text-slate-700">Total Available</p>
              <span className="text-sm font-black text-blue-600">{actualMax} slots</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── MAIN COMPONENT ────────────────────────────────────────────────────────────
interface MyRoutineProps {
  user: {
    id: string; totalScore?: number; level?: number;
    isPremium?: boolean; subscriptionLevel?: string; subscriptionEndDate?: string;
    mcqHistory?: any[];
    credits?: number; bonusCredits?: number; giftedCredits?: number; giftedCreditsExpiry?: string;
    diamonds?: number; role?: string;
    board?: string; classLevel?: string;
  };
  activeBoard?: string;
  activeClass?: string;
  lucentNotes?: any[];
  onBack: () => void;
  onUserUpdate?: (u: any) => void;
  /** Navigate to Revision Hub tab — receives lessonId so caller can apply 50-coin discount */
  onGoToRevision?: (lessonId: string, lessonTitle?: string) => void;
  settings?: any;
  onOpenRevisionHub?: (lessonId?: string, lessonTitle?: string, autoStartMcq?: boolean) => void;
  onPracticeMistakes?: (mistakes: any[]) => void;
  onOpenLesson?: (lessonId: string) => void;
  onStartChallenge20?: (challenge: any) => void;
  onClaimChallenge20?: (challenge: any) => void | Promise<void>;
  challenge20s?: any[];
  isTopBarHidden?: boolean;
  bottomNav?: React.ReactNode;
}

export const MyRoutine: React.FC<MyRoutineProps> = ({ user, activeBoard, activeClass, lucentNotes = [], onBack, onUserUpdate, onGoToRevision, settings, onOpenRevisionHub, onPracticeMistakes, onOpenLesson, onStartChallenge20, onClaimChallenge20, challenge20s = [], isTopBarHidden = false, bottomNav }) => {
  const theme = useAppTheme();
  const userId = user?.id || 'guest';
  const mcqHistory: any[] = user?.mcqHistory || [];
  const subTier: UserSubTier = getUserSubTier(user);
  const userLevel = getLevelInfo(user?.totalScore || 0).level;
  const allNotes: LucentEntry[] = useMemo(() => {
    const list = Array.isArray(lucentNotes) ? [...lucentNotes] : [];
    const existingIds = new Set(list.map((n: any) => n.id));
    const missing = CLASS_10_FAKE_LESSONS.filter(l => !existingIds.has(l.id));
    return [...list, ...missing];
  }, [lucentNotes]);

  // Single-subject books from admin settings (One Page / One Subject Books)
  const singleBookNames = useMemo(() => {
    const list = (settings?.customBooks || []) as any[];
    const names = list
      .filter(b => b.type === 'single')
      .map(b => (b.name || '').toLowerCase().trim())
      .filter(Boolean);
    const ids = list
      .filter(b => b.type === 'single')
      .map(b => (b.id || '').toLowerCase().trim())
      .filter(Boolean);
    return [...names, ...ids];
  }, [settings?.customBooks]);

  // Pedro Voice on-demand routine listener (only when enabled in Admin)
  const isPedroEnabled = settings?.pedroConfig?.enabled === true;
  const [isSpeakingRoutine, setIsSpeakingRoutine] = useState(false);
  const handleSpeakPedroRoutine = () => {
    if (!isPedroEnabled) return;
    if (isSpeakingRoutine) {
      stopPedroVoice();
      setIsSpeakingRoutine(false);
      return;
    }
    const speech = getRoutineSpeechSummary(userId, user);
    setIsSpeakingRoutine(true);
    pedroSpeak(speech, {
      pitch: 1.12,
      rate: 1.08,
      onEnd: () => setIsSpeakingRoutine(false)
    });
  };

  // data must be declared before routineNotes useMemo — dep array references data.routineMode
  // (declaring after causes TDZ crash in production builds)
  const [data, setDataRaw] = useState<RoutineData>(() => {
    const d = loadRoutineData(userId);
    const reset = checkAndResetDaily(d);
    const effBoard = reset.selectedBoard || activeBoard || (user as any)?.board || 'BSEB';
    const effClass = reset.selectedClass || activeClass || (user as any)?.classLevel || '10';
    const initialMode = reset.routineMode || 'SCHOOL';
    const ensured: RoutineData = {
      ...reset,
      routineCategories: sanitizeRoutineCategories(reset.routineCategories || [], singleBookNames),
      routineMode: initialMode,
      selectedBoard: initialMode === 'COMPETITION' ? null : effBoard,
      selectedClass: initialMode === 'COMPETITION' ? null : (reset.selectedClass || effClass),
    };
    return ensureTodayClaimEntry(ensured, getUserSubTier(user));
  });

  // Routine notes must strictly be multi-page books, excluding Sar Sangrah
  // and respecting the user's selected book(s) and board/class.
  const routineNotes = useMemo(() => {
    const effectiveBoard = data.routineMode === 'SCHOOL'
      ? (data.selectedBoard || activeBoard || (user as any)?.board || 'BSEB')
      : null;
    return allNotes.filter(n => {
      if (!isMultiPageRoutineNote(n, singleBookNames)) return false;

      if (data.routineMode === 'SCHOOL') {
        if ((n as any).classLevel === 'COMPETITION') return false;

        // Strict filter by user's selected board
        if (effectiveBoard && effectiveBoard !== 'ALL_BOARDS') {
           const noteBoard = (n as any).board;
           if (noteBoard && noteBoard !== effectiveBoard && noteBoard !== 'ALL_BOARDS') return false;
        }

        // Filter by user's selected class
        if (data.selectedClass && (n as any).classLevel && String((n as any).classLevel) !== String(data.selectedClass)) {
          return false;
        }
      } else if (data.routineMode === 'COMPETITION') {
        // In competition mode, only show chosen books
        const noteBook = ((n as any).bookName || '').trim();
        if (data.selectedBooks && data.selectedBooks.length > 0) {
          if (!data.selectedBooks.includes(noteBook)) return false;
        } else if (data.selectedBook) {
          if (noteBook !== data.selectedBook) return false;
        }
      }
      return true;
    });
  }, [allNotes, data.routineMode, data.selectedBoard, activeBoard, (user as any)?.board, data.selectedClass, data.selectedBooks, data.selectedBook, singleBookNames]);
  const [showCatManager, setShowCatManager] = useState(false);
  const [showAddCat, setShowAddCat] = useState(false);
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [showRoutineSetup, setShowRoutineSetup] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const [showSlotUnlock, setShowSlotUnlock] = useState(false);
  const [show7DayModal, setShow7DayModal] = useState(false);
  const [showSmartWizard, setShowSmartWizard] = useState(false);
  const [activeView, setActiveView] = useState<'home' | 'subjects' | 'tracking'>('home');
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' | 'info' | 'coin' } | null>(null);
  const [tick, setTick] = useState(0);

  const showToast = useCallback((msg: string, type: 'success' | 'error' | 'info' | 'coin' = 'info') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  }, []);

  const setData = useCallback((updater: (prev: RoutineData) => RoutineData) => {
    setDataRaw(prev => {
      const next = updater(prev);
      if (next !== prev) {
        const sanitizedNext: RoutineData = {
          ...next,
          routineCategories: sanitizeRoutineCategories(next.routineCategories || [], singleBookNames),
        };
        setTimeout(() => {
          saveRoutineData(userId, sanitizedNext);
          scheduleRoutineSync(userId, sanitizedNext); // debounced Firebase backup
        }, 0);
        return sanitizedNext;
      }
      return next;
    });
  }, [userId, singleBookNames]);

  useEffect(() => {
    const handler = () => setTick(t => t + 1);
    window.addEventListener('focus', handler);
    return () => window.removeEventListener('focus', handler);
  }, []);

  // Firebase hydration — reload state when cloud restore completes on this device
  useEffect(() => {
    const handler = () => {
      const fresh = loadRoutineData(userId);
      const reset = checkAndResetDaily(fresh);
      setDataRaw(reset);
    };
    window.addEventListener('iic-routine-hydrated', handler);
    return () => window.removeEventListener('iic-routine-hydrated', handler);
  }, [userId]);

  // Sync totalLessons for categories when notes load
  useEffect(() => {
    if (!routineNotes.length) return;
    setData(prev => {
      const cats = (prev.routineCategories || []).map(cat => {
        const subjects = cat.subjects.map(sub => {
          const count = getNotesForSubject(sub, routineNotes).length;
          return count !== sub.totalLessons ? { ...sub, totalLessons: count } : sub;
        });
        const changed = subjects.some((s, i) => s !== cat.subjects[i]);
        return changed ? { ...cat, subjects } : cat;
      });
      if (cats.every((c, i) => c === (prev.routineCategories || [])[i])) return prev;
      return { ...prev, routineCategories: cats };
    });
  }, [allNotes.length]);

  // All notes from all category subjects (for Subjects/Tracking tabs)
  const allSlotNotes = useMemo(() => {
    const cats = data.routineCategories || [];
    if (!cats.length) return [];
    const seen = new Set<string>();
    const result: LucentEntry[] = [];
    for (const cat of cats) {
      for (const sub of cat.subjects) {
        for (const n of getNotesForSubject(sub, routineNotes)) {
          if (!seen.has(n.id)) { seen.add(n.id); result.push(n); }
        }
      }
    }
    return result;
  }, [data.routineCategories, routineNotes, tick]);

  const subjectGroups = useMemo(() => buildSubjectGroups(allSlotNotes), [allSlotNotes]);
  const subjects = useMemo(() => buildSubjectConfigs(allSlotNotes, data.subjects), [allSlotNotes, data.subjects]);

  // ── Category management ───────────────────────────────────────────────────────
  const handleAddCategory = useCallback((catData: Omit<RoutineCategory, 'id'>) => {
    const newCat: RoutineCategory = {
      ...catData,
      id: `cat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      subjects: catData.subjects.map(sub => ({
        ...sub,
        totalLessons: getNotesForSubject(sub, routineNotes).length,
        currentLessonIndex: 0,
      })),
    };
    setData(prev => ({ ...prev, routineCategories: [...(prev.routineCategories || []), newCat] }));
    showToast(`✅ "${catData.categoryName}" add ho gaya!`, 'success');
  }, [allNotes, showToast]);

  const handleRemoveCategory = useCallback((catId: string) => {
    setData(prev => ({ ...prev, routineCategories: (prev.routineCategories || []).filter(c => c.id !== catId) }));
    showToast('Category remove ho gayi', 'info');
  }, [showToast]);

  const handleUpdateCategorySubjects = useCallback((catId: string, newSubjects: RoutineCategorySubject[]) => {
    setData(prev => ({
      ...prev,
      routineCategories: (prev.routineCategories || []).map(c =>
        c.id === catId
          ? { ...c, subjects: newSubjects, currentSubjectIndex: Math.min(c.currentSubjectIndex, Math.max(0, newSubjects.length - 1)) }
          : c
      ),
    }));
  }, []);

  const SUBJECT_SWITCH_COST = 500;

  const handleSwitchSubject = useCallback((catId: string, newSubjectIndex: number, taskIsLive: boolean) => {
    const cost = taskIsLive ? SUBJECT_SWITCH_COST : 0;
    if (cost > 0) {
      const balance = (user.credits || 0) + (user.bonusCredits || 0);
      if (balance < cost) { showToast(`Coins kam hain! Chahiye: ${cost}🪙 subject switch ke liye`, 'error'); return; }
      if (onUserUpdate) { const u = { ...user, credits: Math.max(0, (user.credits || 0) - cost) }; onUserUpdate(u); try { saveUserToLive(u); } catch (_) {} }
      showToast(`Subject switch! −${cost}🪙`, 'coin');
    }
    setData(prev => {
      const cats = (prev.routineCategories || []).map(c =>
        c.id === catId ? { ...c, currentSubjectIndex: newSubjectIndex } : c
      );
      return { ...prev, routineCategories: cats };
    });
  }, [user, onUserUpdate, showToast]);

  const deductCoins = useCallback((cost: number, onSuccess: () => void) => {
    const isFreeMode = (user?.studyMode || 'WITHOUT_CREDIT') !== 'CREDIT' || Boolean(user?.isPremium || user?.subscriptionLevel === 'BASIC' || user?.subscriptionLevel === 'ULTRA' || user?.subscriptionTier === 'BASIC' || user?.subscriptionTier === 'ULTRA');
    if (isFreeMode) {
      onSuccess();
      return;
    }
    const balance = (user.credits || 0);
    if (balance < cost) { showToast(`Coins kam hain! Chahiye: ${cost}🪙`, 'error'); return; }
    if (onUserUpdate) { const u = { ...user, credits: balance - cost }; onUserUpdate(u); try { saveUserToLive(u); } catch (_) {} }
    onSuccess();
  }, [user, onUserUpdate, showToast]);

  const handleUnlockTierSlot = useCallback(() => {
    const isFreeMode = (user?.studyMode || 'WITHOUT_CREDIT') !== 'CREDIT' || Boolean(user?.isPremium || user?.subscriptionLevel === 'BASIC' || user?.subscriptionLevel === 'ULTRA' || user?.subscriptionTier === 'BASIC' || user?.subscriptionTier === 'ULTRA');
    if (isFreeMode) {
      setData(prev => ({ ...prev, unlockedTierSlot: true }));
      setShowSlotUnlock(false);
      return;
    }
    setShowSlotUnlock(true);
  }, [user, setData]);

  const unlockCompetitionBook = useCallback((book: string, method: 'CREDITS' | 'DIAMONDS'): boolean => {
    const isFreeMode = (user?.studyMode || 'WITHOUT_CREDIT') !== 'CREDIT' || Boolean(user?.isPremium || user?.subscriptionLevel === 'BASIC' || user?.subscriptionLevel === 'ULTRA' || user?.subscriptionTier === 'BASIC' || user?.subscriptionTier === 'ULTRA');
    if (subTier === 'MAX_PRO' || book.toLowerCase() === 'lucent' || isFreeMode) return true;
    if (method === 'CREDITS') {
      const updated = applyDeduction(user as any, 20);
      if (!updated) {
        showToast('Credits kam hain! 20 CR chahiye.', 'error');
        return false;
      }
      onUserUpdate?.(updated);
      try { saveUserToLive(updated); } catch (_) {}
      showToast(`📖 ${book} unlock! −20 CR`, 'coin');
    } else {
      const current = user.diamonds || 0;
      if (current < 5) {
        showToast('Diamonds kam hain! 5 💎 chahiye.', 'error');
        return false;
      }
      const updated = { ...user, diamonds: current - 5 };
      onUserUpdate?.(updated);
      try { saveUserToLive(updated); } catch (_) {}
      showToast(`📖 ${book} unlock! −5 💎`, 'coin');
    }
    setData(prev => ({
      ...prev,
      unlockedCompetitionBooks: { ...(prev.unlockedCompetitionBooks || {}), [book]: true },
    }));
    return true;
  }, [subTier, user, onUserUpdate, setData, showToast]);

  const unlockExtraSlotWithCredits = useCallback(() => {
    const isFreeMode = (user?.studyMode || 'WITHOUT_CREDIT') !== 'CREDIT' || Boolean(user?.isPremium || user?.subscriptionLevel === 'BASIC' || user?.subscriptionLevel === 'ULTRA' || user?.subscriptionTier === 'BASIC' || user?.subscriptionTier === 'ULTRA');
    if (isFreeMode) {
      setData(prev => ({ ...prev, unlockedTierSlot: true }));
      setShowSlotUnlock(false);
      return;
    }
    const cost = getTierSlotCost(subTier);
    const updated = applyDeduction(user as any, cost);
    if (!updated) {
      showToast(`Credits kam hain! ${cost} CR chahiye.`, 'error');
      return;
    }
    onUserUpdate?.(updated);
    try { saveUserToLive(updated); } catch (_) {}
    setData(prev => ({ ...prev, unlockedTierSlot: true }));
    setShowSlotUnlock(false);
    showToast(`🎉 Extra slot unlock! −${cost} CR`, 'coin');
  }, [subTier, user, onUserUpdate, setData, showToast]);

  const unlockExtraSlotWithDiamonds = useCallback(() => {
    const current = user.diamonds || 0;
    if (current < TIER_SLOT_DIAMOND_COST) {
      showToast(`Diamonds kam hain! ${TIER_SLOT_DIAMOND_COST} 💎 chahiye.`, 'error');
      return;
    }
    const updated = { ...user, diamonds: current - TIER_SLOT_DIAMOND_COST };
    onUserUpdate?.(updated);
    try { saveUserToLive(updated); } catch (_) {}
    setData(prev => ({ ...prev, unlockedTierSlot: true }));
    setShowSlotUnlock(false);
    showToast(`🎉 Extra slot unlock! −${TIER_SLOT_DIAMOND_COST} 💎`, 'coin');
  }, [user, onUserUpdate, setData, showToast]);

  // ── Category lesson complete: advance lesson within subject, then rotate to next subject ──
  const handleCategoryLessonComplete = useCallback((catId: string, lessonId: string) => {
    if (isLessonRewarded(lessonId)) return;
    markLessonRewarded(lessonId);
    setData(prev => {
      const cats = [...(prev.routineCategories || [])];
      const ci = cats.findIndex(c => c.id === catId);
      if (ci >= 0) {
        const cat = { ...cats[ci] };
        const subjects = [...cat.subjects];
        const si = cat.currentSubjectIndex % subjects.length;
        const sub = { ...subjects[si] };
        // Advance lesson within this subject
        const notes = getNotesForSubject(sub, routineNotes);
        const total = notes.length;
        let nextLesson = sub.currentLessonIndex + 1;
        if (total > 0 && nextLesson >= total) nextLesson = 0;
        subjects[si] = { ...sub, currentLessonIndex: nextLesson, totalLessons: total };
        // Rotate to next subject
        cat.subjects = subjects;
        cat.currentSubjectIndex = (si + 1) % subjects.length;
        cats[ci] = cat;
      }
      let next = { ...prev, coins: prev.coins + LESSON_COMPLETE_REWARD, routineCategories: cats };
      next = unlockRevisionLesson(next, lessonId);
      return next;
    });
    const note = allNotes.find(n => n.id === lessonId);
    try {
      const catCount = Math.max(1, (data.routineCategories || []).length);
      const breakRes = recordSubjectCompletedForBreak({
        userId,
        subjectKey: catId || lessonId,
        subjectLabel: (note as any)?.subject || (note as any)?.lessonTitle || 'Subject',
        dailyTarget: catCount,
      });
      if (breakRes.action !== 'ALREADY_COUNTED') {
        showToast(breakRes.message, breakRes.action === 'DAILY_UNLOCKED' ? 'coin' : 'info');
      }
    } catch {}
    let calculatedSyllabusPct = 100;
    try {
      const snap = getAutoTrackSnapshot();
      const lessonsList = (allLessons && allLessons.length > 0) ? allLessons : (allNotes as any[]);
      const totPages = lessonsList.reduce((s, l) => s + (l.pages?.length || 0), 0);
      if (totPages > 0) {
        const totRead = lessonsList.reduce((s, l) => {
          const tp = l.pages?.length || 0;
          return s + Array.from({ length: tp }, (_, i) => snap.pageReads[`${l.id}__${i}`] ? 1 : 0).reduce((a, b) => a + b, 0);
        }, 0);
        const totMcq = lessonsList.reduce((s, l) => {
          const tp = l.pages?.length || 0;
          return s + Array.from({ length: tp }, (_, i) => !!snap.pageMcqDone?.[`${l.id}__${i}`] ? 1 : 0).reduce((a, b) => a + b, 0);
        }, 0);
        const rPct = Math.round((totRead / totPages) * 100);
        const mPct = Math.round((totMcq / totPages) * 100);
        calculatedSyllabusPct = Math.max(1, Math.min(100, Math.round((rPct + mPct) / 2)));
      }
    } catch {}

    void notifyStudyProgressMilestone({
      recipientIds: [user?.id].filter(Boolean),
      senderId: user?.id,
      milestone: 100,
      lessonTitle: (note as any)?.lessonTitle || lessonId,
      subjectName: (note as any)?.subject,
      percentComplete: calculatedSyllabusPct,
    });

    // ── Schedule completed lesson for Revision Hub review (due tomorrow) ──
    try {
      scheduleRoutineLessonForRevision({
        lessonId,
        subjectId: (note as any)?.subject || 'routine',
        subjectName: (note as any)?.subject,
        lessonTitle: (note as any)?.lessonTitle || lessonId,
      });
    } catch { /* ignore — revision scheduling is non-critical */ }
    import('../utils/sessionNotify').then(({ fireSessionComplete }) => {
      const ptsEarned = 25; // 25 pts per lesson (notes or mcq)
      const noteContentType = (note as any)?.contentType as string | undefined;
      const activityType = noteContentType === 'NOTES'
        ? 'Reading'
        : noteContentType === 'MCQ'
          ? 'MCQ'
          : 'Reading';
      fireSessionComplete({
        type: 'LESSON',
        subject: (note as any)?.subject || 'Routine',
        chapter: (note as any)?.lessonTitle || lessonId,
        timeSecs: 0,
        coinsEarned: LESSON_COMPLETE_REWARD,
        activityType,
        sessionScore: ptsEarned,
      });
    }).catch(() => {});
  }, [allNotes, userId, data.routineCategories, showToast]);

  // ── Subjects tab helpers ─────────────────────────────────────────────────────
  const handleToggleApply = (subId: string) => {
    setData(prev => ({ ...prev, subjects: prev.subjects.map(s => s.id === subId ? { ...s, routineApplied: !s.routineApplied } : s) }));
  };
  const handleCatChangeStart = (catId: string, subjectId: string, newIdx: number) => {
    const cats = data.routineCategories || [];
    const cat = cats.find(c => c.id === catId);
    if (!cat) return;
    const sub = cat.subjects.find(s => s.subjectId === subjectId);
    if (!sub) return;

    const cost = getSkipCost(sub.currentLessonIndex, newIdx);
    const userCredits = (user.credits || 0) + (user.bonusCredits || 0);

    if (cost > userCredits) {
      showToast(`Coins kam hain! Chahiye: ${cost}🪙`, 'error');
      return;
    }

    if (cost > 0 && onUserUpdate) {
      const u = { ...user, credits: Math.max(0, (user.credits || 0) - cost) };
      onUserUpdate(u);
      try { saveUserToLive(u); } catch (_) {}
    }

    setData(prev => {
      const currentCats = [...(prev.routineCategories || [])];
      const ci = currentCats.findIndex(c => c.id === catId);
      if (ci === -1) return prev;

      const targetCat = { ...currentCats[ci] };
      const subjects = [...targetCat.subjects];
      const si = subjects.findIndex(s => s.subjectId === subjectId);
      if (si === -1) return prev;

      subjects[si] = { ...subjects[si], currentLessonIndex: newIdx };
      targetCat.subjects = subjects;
      currentCats[ci] = targetCat;

      const next = { ...prev, routineCategories: currentCats };
      setTimeout(() => syncRoutineNow(userId, next), 0);
      return next;
    });
  };

  const handleChangeStart = (subId: string, newIdx: number) => {
    const sub = data.subjects.find(s => s.id === subId);
    if (!sub) return;
    const cost = getSkipCost(sub.startLessonIndex, newIdx);
    const userCredits = (user.credits || 0) + (user.bonusCredits || 0);
    if (cost > userCredits) { showToast(`Coins kam hain! Chahiye: ${cost}🪙`, 'error'); return; }
    if (cost > 0 && onUserUpdate) { const u = { ...user, credits: Math.max(0, (user.credits || 0) - cost) }; onUserUpdate(u); try { saveUserToLive(u); } catch (_) {} }
    setData(prev => ({ ...prev, subjects: prev.subjects.map(s => s.id === subId ? { ...s, startLessonIndex: newIdx, currentLessonIndex: newIdx } : s) }));
  };

  const toggleRoutine = () => {
    const on = !data.enabled;
    setData(prev => ({ ...prev, enabled: on }));
    showToast(on ? 'Routine ON! 🎯 Daily tasks active' : 'Routine OFF', on ? 'success' : 'info');
  };


  const dailyAmount = getDailyClaimAmount(subTier);
  const userCredits = (user.credits || 0) + (user.bonusCredits || 0);
  const categories = data.routineCategories || [];
  const actualMaxSlots = getActualMaxSlots(subTier, userLevel, data);

  return (
    <div
      id="my-routine-fullscreen-root"
      data-wallpaper-active={settings?.routineBackgroundImage ? "true" : undefined}
      className="fixed inset-0 z-[9999] flex flex-col h-[100dvh] w-screen overflow-hidden transition-colors"
      style={{ background: settings?.routineBackgroundImage ? 'transparent' : (theme.appBg || theme.appBgColor || '#f8fafc') }}
    >
      {/* Background Wallpaper (Admin Configured Live Wallpaper) */}
      {settings?.routineBackgroundImage && (
        <div
          className="absolute inset-0 pointer-events-none z-0 overflow-hidden"
          style={{
            backgroundImage: `url(${resolveTelegramUrl(settings.routineBackgroundImage)})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            opacity: typeof settings.routineBackgroundOpacity === 'number' ? settings.routineBackgroundOpacity : 0.22,
          }}
        />
      )}

      {showRoutineSetup && (
        <RoutineSetupSheet
          allNotes={allNotes}
          currentMode={data.routineMode}
          currentBoard={data.selectedBoard ?? null}
          currentClass={data.selectedClass}
          currentBooks={data.selectedBooks || []}
          isUltraUser={subTier === 'MAX_PRO'}
          userCredits={getTotalCredits(user as any)}
          userDiamonds={user.diamonds || 0}
          unlockedCompetitionBooks={data.unlockedCompetitionBooks || {}}
          onUnlockBook={unlockCompetitionBook}
          singleBookNames={singleBookNames}
          onSave={(mode, board, classLevel, books) => {
            setData(prev => {
              // Build storage key for the current (old) class/book context
              const oldKey = prev.routineMode === 'SCHOOL' && prev.selectedClass
                ? `SCHOOL_${prev.selectedBoard || 'BSEB'}_${prev.selectedClass}`
                : prev.routineMode === 'COMPETITION' && (prev.selectedBooks || []).length > 0
                  ? `COMPETITION_${[...(prev.selectedBooks || [])].sort().join('+')}`
                  : null;

              // Build storage key for the new class/book context
              const newKey = mode === 'SCHOOL' && classLevel
                ? `SCHOOL_${board || 'BSEB'}_${classLevel}`
                : mode === 'COMPETITION' && books.length > 0
                  ? `COMPETITION_${[...books].sort().join('+')}`
                  : null;

              // Save current categories under old key (so switching back restores them)
              const byClass: Record<string, any[]> = { ...(prev.routineCategoriesByClass || {}) };
              if (oldKey) {
                byClass[oldKey] = prev.routineCategories || [];
              }

              // Restore saved categories for new key, or start fresh if never used before
              const restoredCats = (newKey && byClass[newKey]) ? byClass[newKey] : [];

              const next = {
                ...prev,
                routineMode: mode,
                selectedBoard: board,
                selectedClass: classLevel,
                selectedBooks: books,
                selectedBook: books[0] || null,
                routineCategories: restoredCats,
                routineCategoriesByClass: byClass,
              };
              // Immediate Firebase sync — config change is important
              setTimeout(() => {
                syncRoutineNow(userId, next);
                window.dispatchEvent(new CustomEvent('iic-routine-updated'));
              }, 0);
              return next;
            });
            setShowRoutineSetup(false);
          }}
          onClose={() => setShowRoutineSetup(false)}
        />
      )}
      {showSlotUnlock && (
        <CreditConfirmationModal
          title="Extra Routine Slot"
          cost={getTierSlotCost(subTier)}
          userCredits={getTotalCredits(user as any)}
          diamondCost={TIER_SLOT_DIAMOND_COST}
          userDiamonds={user.diamonds || 0}
          isAutoEnabledInitial={false}
          onCancel={() => setShowSlotUnlock(false)}
          onConfirm={() => unlockExtraSlotWithCredits()}
          onConfirmDiamonds={() => unlockExtraSlotWithDiamonds()}
        />
      )}
      {showCatManager && (
        <CategoryManagerSheet categories={categories} tier={subTier} level={userLevel} userCredits={userCredits} data={data}
          onRemove={handleRemoveCategory}
          onEdit={catId => { setShowCatManager(false); setEditingCatId(catId); }}
          onUnlockTier={handleUnlockTierSlot}
          onAddOpen={() => {
            if (!data.routineMode) { setShowCatManager(false); setShowRoutineSetup(true); return; }
            setShowCatManager(false); setShowAddCat(true);
          }}
          onClose={() => setShowCatManager(false)} />
      )}
      {editingCatId && (() => {
        const editCat = categories.find(c => c.id === editingCatId);
        if (!editCat) return null;
        return (
          <CategoryEditSheet
            category={editCat}
            allNotes={allNotes}
            existingCategories={categories}
            routineMode={data.routineMode}
            selectedBoard={data.selectedBoard || activeBoard || (user as any)?.board || 'BSEB'}
            selectedClass={data.selectedClass}
            selectedBook={data.selectedBook}
            selectedBooks={data.selectedBooks || []}
            onUpdateSubjects={handleUpdateCategorySubjects}
            onClose={() => { setEditingCatId(null); setShowCatManager(true); }}
          />
        );
      })()}
      {showAddCat && (
        <AddCategorySheet
          allNotes={allNotes}
          existingCategories={categories}
          onAdd={handleAddCategory}
          routineMode={data.routineMode}
          selectedBoard={data.selectedBoard || activeBoard || (user as any)?.board || 'BSEB'}
          selectedClass={data.selectedClass}
          selectedBook={data.selectedBook}
          selectedBooks={data.selectedBooks || []}
          singleBookNames={singleBookNames}
          onClose={() => { setShowAddCat(false); setShowCatManager(true); }}
        />
      )}

      {showInfo && (
        <div className="fixed inset-0 z-[500] flex items-end bg-slate-900/60 backdrop-blur-sm" onClick={() => setShowInfo(false)}>
          <div className="w-full bg-white rounded-t-3xl max-h-[90dvh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="flex justify-center pt-3 pb-1"><div className="w-10 h-1 rounded-full bg-slate-200" /></div>
            <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100">
              <h2 className="text-base font-black text-slate-800">Routine se kya fayda?</h2>
              <button onClick={() => setShowInfo(false)} className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center"><X size={16} /></button>
            </div>
            <div className="px-5 py-4 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                {([
                  { title: '✅ Routine ON', color: 'green', items: ['Lesson complete → +10🪙', 'Revision Hub permanently unlock', 'Multiple subjects daily!'] },
                  { title: '❌ Routine OFF', color: 'red', items: ['Koi coin reward nahi', 'Revision Hub unlock nahi', 'Normal access'] },
                ] as const).map(col => (
                  <div key={col.title} className={`rounded-2xl border-2 p-3.5 ${col.color === 'green' ? 'border-green-200 bg-green-50' : 'border-red-100 bg-red-50'}`}>
                    <p className={`text-xs font-black uppercase tracking-wide mb-2.5 ${col.color === 'green' ? 'text-green-700' : 'text-red-600'}`}>{col.title}</p>
                    {col.items.map((pt, i) => (
                      <div key={i} className="flex items-start gap-1.5 mb-1.5">
                        {col.color === 'green'
                          ? <CheckCircle2 size={12} className="text-green-500 mt-0.5 shrink-0" />
                          : <XCircle size={12} className="text-red-400 mt-0.5 shrink-0" />}
                        <p className={`text-[11px] font-medium leading-snug ${col.color === 'green' ? 'text-green-800' : 'text-red-700'}`}>{pt}</p>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
              <div className="bg-slate-50 rounded-2xl border border-slate-200 p-4">
                <p className="text-xs font-black text-slate-600 mb-2">Slot Types</p>
                {[
                  { icon: '🔓', text: 'Free — sabke liye (5 slots)' },
                  { icon: '⭐', text: 'Basic/Ultra plan exclusive slots' },
                  { icon: '🪙', text: 'Coins se unlock karo (tier ke hisaab se price)' },
                  { icon: '🏆', text: 'Level reward (Level 5 & Level 8 par milega)' },
                ].map((item, i) => (
                  <div key={i} className="flex items-center gap-2 py-1.5 border-b border-slate-100 last:border-0">
                    <span className="text-base">{item.icon}</span>
                    <p className="text-[11px] text-slate-600 font-medium">{item.text}</p>
                  </div>
                ))}
              </div>
            </div>
            <div className="px-5 pb-6">
              <button onClick={() => setShowInfo(false)} className="w-full py-3 rounded-2xl text-white font-black text-sm active:scale-[0.98] transition shadow-sm" style={{ background: theme.btnGrad || theme.primary }}>Samajh gaya! 👍</button>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      {!isTopBarHidden && (
        <div
          className="sticky top-0 z-10 border-b shrink-0 transition-colors shadow-xs"
          style={{
            background: theme.cardBg || '#ffffff',
            borderColor: `${theme.primary}20`,
          }}
        >
          {/* Row 1: back · title · actions */}
          <div className="px-4 pt-3 pb-2 flex items-center gap-2">
            <button
              id="routine-back-btn"
              onClick={onBack}
              className="w-9 h-9 rounded-full flex items-center justify-center active:scale-90 transition shrink-0"
              style={{ background: `${theme.primary}12`, color: theme.primary }}
            >
              <ChevronLeft size={20} />
            </button>
            <div className="flex-1 min-w-0 flex items-center gap-2">
              <h1 className="font-black text-sm flex items-center gap-1.5" style={{ color: theme.textPrimary || '#0f172a' }}>
                <CalendarCheck size={16} className="shrink-0" style={{ color: theme.primary }} /> My Routine
              </h1>
              {isPedroEnabled && (
                <button
                  id="routine-pedro-listen-btn"
                  onClick={handleSpeakPedroRoutine}
                  className="px-2 py-0.5 rounded-full text-[10px] font-black flex items-center gap-1 transition active:scale-95 border cursor-pointer shrink-0"
                  style={{
                    background: isSpeakingRoutine ? `${theme.primary}25` : `${theme.primary}10`,
                    borderColor: `${theme.primary}35`,
                    color: theme.primary,
                  }}
                  title="Pedro se routine summary suniye"
                >
                  <span>{isSpeakingRoutine ? '🔊' : '🎙️'}</span>
                  <span>Pedro se suniye</span>
                </button>
              )}
            </div>
            {/* Routine ON/OFF toggle — compact */}
            <button
              id="routine-toggle-switch"
              onClick={toggleRoutine}
              className="relative w-12 h-6 rounded-full transition-all duration-300 shrink-0"
              style={{ background: data.enabled ? (theme.btnGrad || theme.primary) : '#cbd5e1' }}
              title={data.enabled ? 'Routine ON' : 'Routine OFF'}>
              <span className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow-md transition-all duration-300 ${data.enabled ? 'left-6' : 'left-0.5'}`} />
            </button>
            <button
              id="routine-info-btn"
              onClick={() => setShowInfo(true)} className="w-8 h-8 rounded-full border flex items-center justify-center active:scale-90 shrink-0 transition"
              style={{ background: `${theme.primary}12`, borderColor: `${theme.primary}25`, color: theme.primary }}>
              <HelpCircle size={15} />
            </button>
            {/* Settings button — Class & Category */}
            <div className="relative shrink-0">
              <button
                id="routine-settings-btn"
                onClick={() => setShowSettingsMenu(s => !s)}
                className="w-8 h-8 rounded-full flex items-center justify-center active:scale-90 transition"
                style={{ background: `${theme.primary}12`, color: theme.primary }}
              >
                <Settings size={15} />
              </button>
              {showSettingsMenu && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setShowSettingsMenu(false)} />
                  <div className="absolute right-0 top-10 z-50 bg-white rounded-2xl shadow-xl border w-52 overflow-hidden" style={{ borderColor: `${theme.primary}25` }}>
                    <p className="text-[9px] font-black uppercase tracking-widest px-4 pt-3 pb-1" style={{ color: theme.primary }}>Settings</p>
                    <button
                      onClick={() => { setShowSettingsMenu(false); setShowSmartWizard(true); }}
                      className="w-full flex items-center gap-3 px-4 py-3 hover:bg-slate-50 active:bg-slate-100 transition text-left"
                    >
                      <span className="text-base">🎯</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-[12px] font-black text-slate-800">Smart Setup (Q&A)</p>
                        <p className="text-[10px] text-slate-400">Questions se routine banayein</p>
                      </div>
                      <span className="text-slate-400 text-xs">✨</span>
                    </button>
                    <div className="h-px bg-slate-100 mx-4" />
                    <button
                      onClick={() => { setShowSettingsMenu(false); setShow7DayModal(true); }}
                      className="w-full flex items-center gap-3 px-4 py-3 hover:bg-slate-50 active:bg-slate-100 transition text-left"
                    >
                      <span className="text-base">📅</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-[12px] font-black text-slate-800">7-Day Routine</p>
                        <p className="text-[10px] text-slate-400">Full 7 days schedule timetable</p>
                      </div>
                      <span className="text-slate-400 text-xs">↗</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
          {/* Tab bar — always visible */}
          {(() => {
            return (
              <div className="mx-4 mb-2 flex rounded-2xl p-1 gap-1" style={{ background: `${theme.primary}12` }}>
                <button
                  id="routine-tab-daily-hub"
                  onClick={() => setActiveView('home')}
                  className={`flex-1 flex items-center justify-center gap-1 py-2 rounded-xl text-[11px] font-black transition-all cursor-pointer ${activeView === 'home' ? 'shadow-sm' : 'text-slate-500'}`}
                  style={activeView === 'home' ? { background: '#ffffff', color: theme.primary, border: `1px solid ${theme.primary}25`, boxShadow: `0 2px 8px ${theme.primary}20` } : {}}>
                  🎯 Daily Hub
                </button>
                <button
                  id="routine-tab-subjects"
                  onClick={() => setActiveView('subjects')}
                  className={`flex-1 flex items-center justify-center gap-1 py-2 rounded-xl text-[11px] font-black transition-all cursor-pointer ${activeView === 'subjects' ? 'shadow-sm' : 'text-slate-500'}`}
                  style={activeView === 'subjects' ? { background: '#ffffff', color: theme.primary, border: `1px solid ${theme.primary}25`, boxShadow: `0 2px 8px ${theme.primary}20` } : {}}>
                  📚 Subjects
                </button>
                <button
                  id="routine-tab-syllabus"
                  onClick={() => setActiveView('tracking')}
                  className={`flex-1 flex items-center justify-center gap-1 py-2 rounded-xl text-[11px] font-black transition-all cursor-pointer ${activeView === 'tracking' ? 'shadow-sm' : 'text-slate-500'}`}
                  style={activeView === 'tracking' ? { background: '#ffffff', color: theme.primary, border: `1px solid ${theme.primary}25`, boxShadow: `0 2px 8px ${theme.primary}20` } : {}}>
                  📖 My Syllabus
                </button>
              </div>
            );
          })()}
        </div>
      )}

      {toast && (
        <div className={`fixed top-16 left-4 right-4 z-[600] py-3 px-4 rounded-2xl font-black text-sm text-center shadow-xl ${
          toast.type === 'success' ? 'bg-emerald-500 text-white' :
          toast.type === 'error' ? 'bg-red-500 text-white' :
          toast.type === 'coin' ? 'bg-amber-400 text-white' :
          'bg-slate-800 text-white'
        }`}>{toast.msg}</div>
      )}

      <div id="routine-slots-container" className="flex-1 overflow-y-auto overscroll-contain pb-24">

        {/* TODAY */}
        {activeView === 'home' && (
          <div className="mx-4 mt-4 space-y-3">
            {!data.enabled ? (
              <div
                className="rounded-3xl p-8 text-center"
                style={{
                  background: (theme as any)?.soft || (theme as any)?.profileCardBg || '#f5f2eb',
                  border: `1.5px solid ${(theme as any)?.borderSoft || (theme as any)?.cardBorder || '#e8e4db'}`,
                  boxShadow: `0 4px 20px ${theme.primary}0a`,
                }}
              >
                <CalendarCheck size={44} className="mx-auto mb-3" style={{ color: theme.primary }} />
                <p className="font-black text-slate-800 mb-1">Routine OFF Hai</p>
                <p className="text-sm text-slate-500 mb-4">ON karo daily tasks dekhne ke liye</p>
                <button
                  onClick={toggleRoutine}
                  className="px-6 py-2.5 rounded-xl text-white font-black text-sm active:scale-95 transition shadow-sm"
                  style={{ background: theme.btnGrad || theme.primary }}
                >
                  Routine ON Karo
                </button>
              </div>
            ) : categories.length === 0 ? (
              <>
                <DailyEventPage
                  user={user as any}
                  settings={settings}
                  onBack={onBack}
                  onOpenRoutine={() => setActiveView('subjects')}
                  onOpenRevisionHub={onOpenRevisionHub || (() => {})}
                  onPracticeMistakes={onPracticeMistakes || (() => {})}
                  onOpenSubjects={() => setActiveView('subjects')}
                  onOpenTracking={() => setActiveView('tracking')}
                  onOpenLesson={onOpenLesson}
                   onUpdateUser={onUserUpdate}
                  challenge20s={challenge20s}
                  onStartChallenge20={onStartChallenge20}
                   onClaimChallenge20={onClaimChallenge20}
                />
                <div
                  className="rounded-3xl p-8 text-center"
                  style={{
                    background: (theme as any)?.soft || (theme as any)?.profileCardBg || '#f5f2eb',
                    border: `1.5px solid ${(theme as any)?.borderSoft || (theme as any)?.cardBorder || '#e8e4db'}`,
                    boxShadow: `0 4px 20px ${theme.primary}0a`,
                  }}
                >
                  <span className="text-5xl mb-3 block">🎯</span>
                  <p className="font-black text-slate-800 mb-1">Routine Setup Nahi Hai</p>
                  <p className="text-sm text-slate-500 mb-4">Sawal aur options chunein — app apne aap aapka timetable bana dega!</p>
                  <div className="flex flex-col sm:flex-row items-center justify-center gap-2">
                    <button
                      onClick={() => setShowSmartWizard(true)}
                      className="w-full sm:w-auto px-6 py-2.5 rounded-xl text-white font-black text-sm active:scale-95 transition shadow-sm flex items-center justify-center gap-1.5"
                      style={{ background: theme.btnGrad || theme.primary }}
                    >
                      <span>✨</span>
                      <span>Smart Routine Wizard Shuru Karein</span>
                    </button>
                    <button
                      onClick={() => setShowCatManager(true)}
                      className="text-xs font-bold text-slate-500 hover:text-slate-800 py-2 px-3"
                    >
                      Manual Category Setup
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <DailyEventPage
                user={user as any}
                settings={settings}
                onBack={onBack}
                onOpenRoutine={() => setActiveView('subjects')}
                onOpenRevisionHub={onOpenRevisionHub || (() => {})}
                onPracticeMistakes={onPracticeMistakes || (() => {})}
                onOpenSubjects={() => setActiveView('subjects')}
                onOpenTracking={() => setActiveView('tracking')}
                onOpenLesson={onOpenLesson}
                 onUpdateUser={onUserUpdate}
                challenge20s={challenge20s}
                onStartChallenge20={onStartChallenge20}
                 onClaimChallenge20={onClaimChallenge20}
              />
            )}
          </div>
        )}

        {/* SUBJECTS */}
        {activeView === 'subjects' && (
          <div className="mx-4 mt-4 space-y-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-black text-slate-500 uppercase tracking-widest">{categories.length} Categories</p>
            </div>

            {categories.length === 0 ? (
              <div
                className="rounded-3xl border p-6 text-center"
                style={{
                  background: (theme as any)?.soft || (theme as any)?.profileCardBg || '#f8fafc',
                  border: `1.5px solid ${(theme as any)?.borderSoft || (theme as any)?.cardBorder || `${theme.primary}25`}`,
                }}
              >
                <p className="text-sm text-slate-400">Daily Hub mein categories add karo pehle</p>
              </div>
            ) : categories.map(cat => (
              <div
                key={cat.id}
                className="rounded-2xl border p-3 shadow-sm space-y-3 transition-colors"
                style={{
                  background: (theme as any)?.soft || (theme as any)?.profileCardBg || '#f8fafc',
                  border: `1.5px solid ${(theme as any)?.borderSoft || (theme as any)?.cardBorder || `${theme.primary}25`}`,
                }}
              >
                <div className="flex items-center gap-2 px-1">
                  <span className="text-xl">{cat.emoji}</span>
                  <h3 className="font-black text-sm" style={{ color: theme.textPrimary || '#1e293b' }}>{cat.categoryName}</h3>
                </div>
                <div className="space-y-3">
                  {cat.subjects.map(sub => (
                    <CatSubjectCard
                      key={`${cat.id}-${sub.subjectId}`}
                      catId={cat.id}
                      sub={sub}
                      lessons={getNotesForSubject(sub, routineNotes)}
                      mcqHistory={mcqHistory}
                      coins={userCredits}
                      onChangeStart={handleCatChangeStart}
                      onCoinFlash={(msg) => showToast(msg, msg.includes('kam') ? 'error' : msg.includes('−') ? 'coin' : 'success')}
                      onOpenLesson={onOpenLesson}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* TRACKING */}
        {activeView === 'tracking' && (
          <div className="mx-4 mt-4">
            <TrackingView
              subjectGroups={subjectGroups}
              subjects={subjects}
              mcqHistory={mcqHistory}
              onOpenLesson={onOpenLesson}
            />
          </div>
        )}

      </div>

      {show7DayModal && (
        <SevenDayRoutineModal
          isOpen={show7DayModal}
          onClose={() => setShow7DayModal(false)}
          categories={data.routineCategories || []}
          allNotes={routineNotes}
          studyMode={(user as any)?.studyMode || data.studyMode || 'WITHOUT_CREDIT'}
        />
      )}

      {showSmartWizard && (
        <SmartRoutineWizard
          isOpen={showSmartWizard}
          onClose={() => setShowSmartWizard(false)}
          allNotes={allNotes}
          user={user}
          userLevel={userLevel}
          subTier={subTier}
          routineData={data}
          userCredits={userCredits}
          onUnlockSlotWithCredits={unlockExtraSlotWithCredits}
          singleBookNames={singleBookNames}
          onComplete={(cfg) => {
            setData(prev => ({
              ...prev,
              routineMode: cfg.routineMode,
              selectedBoard: cfg.selectedBoard,
              selectedClass: cfg.selectedClass,
              selectedBooks: cfg.selectedBooks,
              selectedBook: cfg.selectedBooks[0] || null,
              routineCategories: cfg.routineCategories,
              enabled: true,
            }));
            setShowSmartWizard(false);
            showToast('🎉 Routine Safalta Se Ban Gaya!', 'success');
          }}
        />
      )}

      {/* Persistent Bottom Navigation */}
      {bottomNav && (
        <div className="shrink-0 z-[650] relative w-full border-t border-slate-200/50 dark:border-slate-800/50 shadow-md">
          {bottomNav}
        </div>
      )}
    </div>
  );
};
