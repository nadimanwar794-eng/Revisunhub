// @ts-nocheck
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { User, MCQItem, MCQResult, TopicItem, SystemSettings } from '../types';
import { X, CheckCircle, ArrowRight, Loader2, BrainCircuit, AlertCircle, List, Tag, Trophy, TrendingDown, Minus, TrendingUp, Star, Calendar, ChevronRight, ChevronLeft, Tv, RotateCw, Maximize2, Minimize2, LayoutGrid, Volume2, VolumeX, Clock, Sparkles, RotateCcw, FastForward, CheckCircle2 } from 'lucide-react';
import { renderMathInHtml, formatExplanationHtml } from '../utils/mathUtils';
import { getSkipDurationSeconds, getQuestionTimerDurationSeconds, formatDurationLabel, SkipEntry } from '../utils/officialMcqBank';
import { rotateScreen } from '../utils/displayPrefs';
import { getChapterData, saveUserToLive, saveTestResult, saveUserHistory, saveDemand } from '../firebase';
import { storage } from '../utils/storage';
import { generateAnalysisJson } from '../utils/analysisUtils';
import { recordAttempt as recordRevisionAttempt, applyInitialSchedule, markMcqDone, bucketKey, getTrackerMap } from '../utils/revisionTrackerV2';
import { syncAllRevisionBuckets } from '../utils/revisionFirebase';
import { addMistakes, removeMistakeByQuestion } from '../utils/mistakeBank';
import { getEffectiveDailyLimit, getLevelInfo, UNLIMITED } from '../utils/levelSystem';
import { SubscriptionEngine } from '../utils/engines/subscriptionEngine';
import { tryEarnScore, subtractDailyScore, getMcqStreakBonus } from '../utils/scoreSystem';
import { hapticCorrect, hapticWrong } from '../utils/haptic';
import { playSoundClick, playSoundCorrect, playSoundWrong, playSoundVictory, isSoundEnabled, setSoundEnabled } from '../utils/soundEffects';
import { loadRoutineData } from '../utils/routineStorage';
import { deferStudyCoins } from '../utils/studyRewards';
import McqQuestionNavigator from './McqQuestionNavigator';
import McqQuestionDisplay from './McqQuestionDisplay';
import { acquireExamLock, releaseExamLock } from '../utils/pwaUpdateManager';

interface InterleavedQ extends MCQItem {
    _topicIndex: number;
    _topicName: string;
    _chapterId: string;
    _chapterName: string;
    _subjectId: string;
    _subjectName: string;
}

interface AttemptHistoryEntry {
    accuracy: number;
    tier: 'weak' | 'average' | 'strong' | 'mastered';
    at: number;
}

interface TopicSessionResult {
    topicName: string;
    chapterName: string;
    subjectName: string;
    correct: number;
    total: number;
    percentage: number;
    tier: 'weak' | 'average' | 'strong' | 'mastered';
    nextRevisionDays: number;
    // Internal fields used to enrich results post-loop
    _subjectId?: string;
    _chapterId?: string;
    // sessionHistory[0] = current (just completed), [1] = previous, [2] = 2 back
    sessionHistory?: AttemptHistoryEntry[];
}

interface Props {
    user: User;
    topics: TopicItem[];
    onClose: () => void;
    onComplete: (results: MCQResult[], questions?: any[]) => void;
    settings?: SystemSettings | null;
    onTrackAnswer?: (isCorrect: boolean) => boolean;
    onUpdateUser?: (user: User) => void;
}

export const TodayMcqSession: React.FC<Props> = ({ user, topics, onClose, onComplete, settings, onTrackAnswer, onUpdateUser }) => {
    const userRef = useRef(user);
    useEffect(() => { userRef.current = user; }, [user]);
    const [loading, setLoading] = useState(true);
    const [loadingMsg, setLoadingMsg] = useState('Sab topics load ho rahe hain...');
    const [interleavedQuestions, setInterleavedQuestions] = useState<InterleavedQ[]>([]);
    const [qIndex, setQIndex] = useState(0);
    const [answers, setAnswers] = useState<Record<number, number>>({});
    const [showSidebar, setShowSidebar] = useState(false);
    const [totalTime, setTotalTime] = useState(0);
    const [noMcqTopics, setNoMcqTopics] = useState<string[]>([]);

    // Result screen state
    const [sessionSummary, setSessionSummary] = useState<TopicSessionResult[] | null>(null);
    const pendingCompleteRef = useRef<{ results: MCQResult[]; questions: any[] } | null>(null);

    // Lock PWA mid-session updates/reloads while Today MCQ session is active
    useEffect(() => {
        const active = !loading && interleavedQuestions.length > 0 && sessionSummary === null;
        if (active) {
            acquireExamLock('today_mcq_exam');
        } else {
            releaseExamLock('today_mcq_exam');
        }
        return () => {
            releaseExamLock('today_mcq_exam');
        };
    }, [loading, interleavedQuestions.length, sessionSummary]);

    // Touch swipe navigation for questions
    const sessionTouchStartX = useRef<number | null>(null);
    const sessionTouchStartY = useRef<number | null>(null);

    // ── MCQ Score Popup ────────────────────────────────────────────────────────
    const [mcqScorePopup, setMcqScorePopup] = useState<number | null>(null);
    const [mcqScoreCredits, setMcqScoreCredits] = useState<number | null>(null);
    const [mcqScoreVisible, setMcqScoreVisible] = useState(false);
    const mcqPopupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const showMcqScore = (pts: number, credits?: number) => {
        if (mcqPopupTimerRef.current) clearTimeout(mcqPopupTimerRef.current);
        setMcqScorePopup(pts);
        setMcqScoreCredits(credits ?? null);
        setMcqScoreVisible(true);
        mcqPopupTimerRef.current = setTimeout(() => setMcqScoreVisible(false), 1800);
    };

    const [mcqStreak, setMcqStreak] = useState(0);
    const [soundActive, setSoundActive] = useState<boolean>(() => isSoundEnabled());

    // ── Auto-Skip Ladder & 2nd Chance Re-attempt State ──
    const [todaySkipEntries, setTodaySkipEntries] = useState<Record<number, SkipEntry>>({});
    const [todaySkipped, setTodaySkipped] = useState<Set<number>>(new Set());
    const [isReattemptPhase, setIsReattemptPhase] = useState<boolean>(false);
    const [reattemptRound, setReattemptRound] = useState<number>(0); // 0 = 30s, 1 = 2nd chance (1m), 2 = 3rd & last chance (5m)
    const [roundInitialCount, setRoundInitialCount] = useState<number>(0);
    const [todaySecondsLeft, setTodaySecondsLeft] = useState<number>(30);
    const [todayMaxSeconds, setTodayMaxSeconds] = useState<number>(30);

    const [todaySkipToast, setTodaySkipToast] = useState<{
        id: number;
        questionNumber: number;
        nextDurationSeconds: number;
        message: string;
        subMessage?: string;
        isAuto: boolean;
    } | null>(null);

    const [secondChanceModal, setSecondChanceModal] = useState<{
        isOpen: boolean;
        unsolvedCount: number;
        initialRoundCount?: number;
        remainingIndexes: number[];
        round: number;
        chanceLabel: string;
        nextDuration: number;
    } | null>(null);
    const [reattemptIndices, setReattemptIndices] = useState<number[]>([]);

    const getChanceLabel = (round: number) => {
        if (round <= 1) return '2nd Chance';
        return '3rd Chance';
    };

    // ── 2nd Chance Unsolved Live Tracker (e.g. 1/10, 2/10) ──
    const activeUnsolvedIndices = useMemo(() => {
        if (!isReattemptPhase) return [];
        if (reattemptIndices.length > 0) return reattemptIndices;
        return interleavedQuestions.map((_, i) => i).filter(i => answers[i] === undefined);
    }, [isReattemptPhase, reattemptIndices, interleavedQuestions, answers]);

    const currentUnsolvedPos = useMemo(() => {
        if (!isReattemptPhase) return 1;
        const idx = activeUnsolvedIndices.indexOf(qIndex);
        return idx >= 0 ? idx + 1 : 1;
    }, [isReattemptPhase, activeUnsolvedIndices, qIndex]);

    const totalUnsolvedInRound = useMemo(() => {
        if (!isReattemptPhase) return 0;
        return roundInitialCount || activeUnsolvedIndices.length || 1;
    }, [isReattemptPhase, roundInitialCount, activeUnsolvedIndices]);

    const toggleSound = () => {
        const next = !soundActive;
        setSoundActive(next);
        setSoundEnabled(next);
        if (next) playSoundClick();
    };

    // ── Projector Mode ─────────────────────────────────────────────────────────
    const [isProjectorMode, setIsProjectorMode] = useState(false);
    const [projectorQIdx, setProjectorQIdx] = useState(0);
    const [projectorSelected, setProjectorSelected] = useState<number | null>(null);
    const [projectorAnswered, setProjectorAnswered] = useState<Set<number>>(new Set());
    const [projectorCorrect, setProjectorCorrect] = useState(0);
    const [projectorWrong, setProjectorWrong] = useState(0);
    const [projectorRotated, setProjectorRotated] = useState(false);
    const [projectorFocused, setProjectorFocused] = useState(false);
    const [projectorNavigatorOpen, setProjectorNavigatorOpen] = useState(false);

    // Keyboard shortcuts in Projector Mode (M for mute/unmute)
    useEffect(() => {
        if (!isProjectorMode) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
            if (e.key === 'm' || e.key === 'M') {
                e.preventDefault();
                toggleSound();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isProjectorMode, soundActive]);

    // Timer: Active MCQ session awards 30 XP per active minute (0 credit) per user mandate
    useEffect(() => {
        const timer = setInterval(() => {
            setTotalTime(prev => {
                const next = prev + 1;
                if (next > 0 && next % 60 === 0 && user?.id) {
                    try {
                        tryEarnScore(user.id, 30, user.subscriptionLevel, user.isPremium, 0, 'TODAY_MCQ_ACTIVE_TIME', undefined, undefined, 'Today MCQ Active Minute');
                    } catch (_) {}
                }
                return next;
            });
        }, 1000);
        return () => clearInterval(timer);
    }, [user?.id, user?.subscriptionLevel, user?.isPremium]);

    // ── Load ALL topics upfront, then interleave ──────────────────────────
    useEffect(() => {
        const loadAll = async () => {
            setLoading(true);
            const board = user.board || 'CBSE';
            const classLevel = user.classLevel || '10';
            const streamKey = (classLevel === '11' || classLevel === '12') && user.stream ? `-${user.stream}` : '';

            // Collect MCQs per topic
            const topicBuckets: InterleavedQ[][] = [];
            const skipped: string[] = [];

            for (let i = 0; i < topics.length; i++) {
                const topic = topics[i];
                setLoadingMsg(`Topic load ho raha hai: ${i + 1} / ${topics.length} — ${topic.name}`);

                try {
                    let data: any = null;
                    const subject = topic.subjectName || 'Unknown';
                    const strictKey = `nst_content_${board}_${classLevel}${streamKey}_${subject}_${topic.chapterId}`;
                    data = await storage.getItem(strictKey);
                    if (!data) data = await getChapterData(strictKey);
                    if (!data) data = await getChapterData(topic.chapterId);

                    let mcqs: MCQItem[] = [];
                    if (data && data.manualMcqData) {
                        const norm = topic.name.toLowerCase().trim();
                        mcqs = data.manualMcqData.filter((q: any) => q.topic && q.topic.toLowerCase().trim() === norm);
                        if (mcqs.length === 0) {
                            mcqs = data.manualMcqData.filter((q: any) => q.topic && q.topic.toLowerCase().includes(norm));
                        }
                        if (mcqs.length === 0) {
                            mcqs = data.manualMcqData;
                        }
                    }

                    if (mcqs.length === 0) {
                        skipped.push(topic.name);
                        saveDemand(user.id, `Missing MCQs for Revision: ${topic.name} (${topic.chapterName})`);
                        continue;
                    }

                    // Fisher-Yates shuffle within topic
                    for (let k = mcqs.length - 1; k > 0; k--) {
                        const j = Math.floor(Math.random() * (k + 1));
                        [mcqs[k], mcqs[j]] = [mcqs[j], mcqs[k]];
                    }

                    // Cap per topic at 20 to avoid burnout
                    const capped = mcqs.slice(0, 20);

                    // Tag with topic metadata
                    const tagged: InterleavedQ[] = capped.map(q => ({
                        ...q,
                        _topicIndex: i,
                        _topicName: topic.name,
                        _chapterId: topic.chapterId,
                        _chapterName: topic.chapterName,
                        _subjectId: topic.subjectId || 'REVISION',
                        _subjectName: topic.subjectName || 'Revision',
                    }));

                    topicBuckets.push(tagged);
                } catch (e) {
                    console.error('Failed to load topic', topic.name, e);
                    skipped.push(topic.name);
                }
            }

            setNoMcqTopics(skipped);

            if (topicBuckets.length === 0) {
                setLoading(false);
                return;
            }

            // ── Round-robin interleave ─────────────────────────────────────
            // T1-Q1, T2-Q1, T3-Q1, T1-Q2, T2-Q2 ...
            const interleaved: InterleavedQ[] = [];
            const maxLen = Math.max(...topicBuckets.map(b => b.length));
            for (let row = 0; row < maxLen; row++) {
                for (let col = 0; col < topicBuckets.length; col++) {
                    if (row < topicBuckets[col].length) {
                        interleaved.push(topicBuckets[col][row]);
                    }
                }
            }

            setInterleavedQuestions(interleaved);
            setLoading(false);
        };

        loadAll();
    }, []);

    // ── Sync per-question timer duration whenever qIndex or round changes ──
    useEffect(() => {
        if (interleavedQuestions.length === 0) return;

        const skipEntry = todaySkipEntries[qIndex];
        const currentQ = interleavedQuestions[qIndex];
        let duration = 30;
        if (isReattemptPhase && skipEntry) {
            duration = getQuestionTimerDurationSeconds(currentQ, skipEntry.skipCount);
        } else if (isReattemptPhase) {
            duration = getQuestionTimerDurationSeconds(currentQ, reattemptRound);
        } else {
            duration = getQuestionTimerDurationSeconds(currentQ, 0);
        }
        setTodaySecondsLeft(duration);
        setTodayMaxSeconds(duration);
    }, [qIndex, isReattemptPhase, reattemptRound, interleavedQuestions.length]);

    // ── Per-question countdown timer interval (runs continuously; auto-advances if option chosen, auto-skips if not) ──
    useEffect(() => {
        if (loading || interleavedQuestions.length === 0 || (secondChanceModal && secondChanceModal.isOpen)) return;

        const interval = setInterval(() => {
            setTodaySecondsLeft(prev => {
                if (prev <= 1) {
                    clearInterval(interval);
                    setTimeout(() => {
                        const isOptionChosen = answers[qIndex] !== undefined;
                        if (isOptionChosen) {
                            handleTodayNext();
                        } else {
                            handleTodayAutoSkip(qIndex, false);
                        }
                    }, 0);
                    return 0;
                }
                return prev - 1;
            });
        }, 1000);

        return () => clearInterval(interval);
    }, [qIndex, answers[qIndex], loading, interleavedQuestions.length, secondChanceModal, isReattemptPhase]);

    // ── Auto-skip notification toast ──
    const showTodaySkipToast = (qNum: number, nextDuration: number, isAuto: boolean, curDuration: number, isFinalChance: boolean = false) => {
        if (soundActive) playSoundWrong();
        setTodaySkipToast({
            id: Date.now(),
            questionNumber: qNum,
            nextDurationSeconds: isFinalChance ? 0 : nextDuration,
            message: isAuto
                ? `⏳ ${formatDurationLabel(curDuration)} Time Up! Q#${qNum} Auto-Skip ho gaya`
                : `⏭️ Q#${qNum} Skip kiya gaya`,
            subMessage: isFinalChance
                ? `⚠️ Yeh aakhri (3rd) chance tha — iske baad aur chance nahi milega!`
                : `Agla mauka ${formatDurationLabel(nextDuration)} timer ke sath aayega!`,
            isAuto,
        });
    };

    useEffect(() => {
        if (!todaySkipToast) return;
        const t = setTimeout(() => setTodaySkipToast(null), 4500);
        return () => clearTimeout(t);
    }, [todaySkipToast]);

    // ── Auto-skip / Manual-skip Handler for Today Session ──
    const handleTodayAutoSkip = (qIdx: number, isManual: boolean = false) => {
        const total = interleavedQuestions.length;
        if (total === 0) return;
        if (answers[qIdx] !== undefined) {
            handleTodayNext();
            return;
        }

        const prevSkips = todaySkipEntries[qIdx]?.skipCount || 0;
        const newSkipCount = isReattemptPhase ? reattemptRound + 1 : Math.max(1, prevSkips + 1);
        const nextDur = getSkipDurationSeconds(newSkipCount);
        const curDur = todayMaxSeconds || 30;
        const isFinalChance = isReattemptPhase && reattemptRound >= 2;

        showTodaySkipToast(qIdx + 1, nextDur, !isManual, curDur, isFinalChance);

        const updatedSkips: Record<number, SkipEntry> = {
            ...todaySkipEntries,
            [qIdx]: {
                skipCount: newSkipCount,
                lastSkippedAt: Date.now(),
                nextDurationSeconds: nextDur,
            },
        };
        setTodaySkipEntries(updatedSkips);
        setTodaySkipped(prev => new Set(prev).add(qIdx));

        if (isReattemptPhase) {
            const remaining = interleavedQuestions
                .map((_, i) => i)
                .filter(i => answers[i] === undefined && i !== qIdx);

            const nextIdx = remaining.find(i => i > qIdx);
            if (nextIdx !== undefined) {
                // Move to next unanswered question in this round without popup
                setQIndex(nextIdx);
            } else {
                // Reached end of this re-attempt round pass!
                const stillUnsolved: number[] = [];
                for (let i = 0; i < total; i++) {
                    if (answers[i] === undefined) stillUnsolved.push(i);
                }
                if (answers[qIdx] === undefined && !stillUnsolved.includes(qIdx)) {
                    stillUnsolved.push(qIdx);
                }

                if (stillUnsolved.length === 0 || reattemptRound >= 2) {
                    // 3rd chance (reattemptRound === 2) is the LAST chance — no 4th chance!
                    finishSession(answers);
                } else {
                    const nextRound = reattemptRound + 1;
                    const nextDur = getSkipDurationSeconds(nextRound);
                    const label = getChanceLabel(nextRound);
                    setSecondChanceModal({
                        isOpen: true,
                        unsolvedCount: stillUnsolved.length,
                        initialRoundCount: roundInitialCount || total,
                        remainingIndexes: stillUnsolved,
                        round: nextRound,
                        chanceLabel: label,
                        nextDuration: nextDur,
                    });
                }
            }
        } else {
            if (qIdx < total - 1) {
                setQIndex(qIdx + 1);
            } else {
                const stillUnsolved: number[] = [];
                for (let i = 0; i < total; i++) {
                    if (answers[i] === undefined && i !== qIdx) stillUnsolved.push(i);
                }
                if (answers[qIdx] === undefined && !stillUnsolved.includes(qIdx)) {
                    stillUnsolved.push(qIdx);
                }

                if (stillUnsolved.length > 0) {
                    setSecondChanceModal({
                        isOpen: true,
                        unsolvedCount: stillUnsolved.length,
                        initialRoundCount: total,
                        remainingIndexes: stillUnsolved,
                        round: 1,
                        chanceLabel: '2nd Chance',
                        nextDuration: getSkipDurationSeconds(1),
                    });
                } else {
                    finishSession(answers);
                }
            }
        }
    };

    const handleTodayNext = () => {
        const total = interleavedQuestions.length;
        if (isReattemptPhase) {
            const remaining = interleavedQuestions
                .map((_, i) => i)
                .filter(i => answers[i] === undefined && i !== qIndex);
            
            const nextIdx = remaining.find(i => i > qIndex);
            if (nextIdx !== undefined) {
                // Move to next question without popup
                setQIndex(nextIdx);
            } else {
                // Reached end of this re-attempt round pass!
                const stillUnsolved: number[] = [];
                for (let i = 0; i < total; i++) {
                    if (answers[i] === undefined) stillUnsolved.push(i);
                }

                if (stillUnsolved.length === 0 || reattemptRound >= 2) {
                    // 3rd chance (reattemptRound === 2) is the LAST chance — no 4th chance!
                    finishSession(answers);
                } else {
                    const nextRound = reattemptRound + 1;
                    const nextDur = getSkipDurationSeconds(nextRound);
                    const label = getChanceLabel(nextRound);
                    setSecondChanceModal({
                        isOpen: true,
                        unsolvedCount: stillUnsolved.length,
                        initialRoundCount: roundInitialCount || total,
                        remainingIndexes: stillUnsolved,
                        round: nextRound,
                        chanceLabel: label,
                        nextDuration: nextDur,
                    });
                }
            }
        } else {
            if (qIndex < total - 1) {
                setQIndex(prev => prev + 1);
            } else {
                const stillUnsolved: number[] = [];
                for (let i = 0; i < total; i++) {
                    if (answers[i] === undefined) stillUnsolved.push(i);
                }
                if (stillUnsolved.length > 0) {
                    setSecondChanceModal({
                        isOpen: true,
                        unsolvedCount: stillUnsolved.length,
                        initialRoundCount: total,
                        remainingIndexes: stillUnsolved,
                        round: 1,
                        chanceLabel: '2nd Chance',
                        nextDuration: getSkipDurationSeconds(1),
                    });
                } else {
                    finishSession(answers);
                }
            }
        }
    };

    const handleAcceptTodaySecondChance = () => {
        if (!secondChanceModal) return;
        if (soundActive) playSoundClick();

        const remaining = secondChanceModal.remainingIndexes || [];
        const firstTarget = remaining.length > 0 ? remaining[0] : 0;
        const targetRound = secondChanceModal.round;

        setIsReattemptPhase(true);
        setReattemptRound(targetRound);
        setRoundInitialCount(secondChanceModal.initialRoundCount || remaining.length);
        setReattemptIndices(remaining);
        setSecondChanceModal(null);
        setQIndex(firstTarget);

        const dur = secondChanceModal.nextDuration || 60;
        setTodaySecondsLeft(dur);
        setTodayMaxSeconds(dur);

        const updatedSkips = { ...todaySkipEntries };
        remaining.forEach((idx) => {
            const prevSkip = updatedSkips[idx]?.skipCount || 0;
            const newSkipCount = Math.max(targetRound, prevSkip + 1);
            updatedSkips[idx] = {
                skipCount: newSkipCount,
                lastSkippedAt: Date.now(),
                nextDurationSeconds: dur,
            };
        });
        setTodaySkipEntries(updatedSkips);

        setTodaySkipToast({
            id: Date.now(),
            questionNumber: firstTarget + 1,
            nextDurationSeconds: dur,
            message: `🎯 ${secondChanceModal.chanceLabel} Round Shuru!`,
            subMessage: `${remaining.length} Unsolved Questions ke liye har question par ${formatDurationLabel(dur)} mila hai!`,
            isAuto: false,
        });
    };

    const handleDeclineTodaySecondChance = () => {
        setSecondChanceModal(null);
        finishSession(answers);
    };

    const handleTodaySubmitClick = () => {
        const total = interleavedQuestions.length;
        const stillUnsolved: number[] = [];
        for (let i = 0; i < total; i++) {
            if (answers[i] === undefined) stillUnsolved.push(i);
        }

        if (stillUnsolved.length > 0 && (!isReattemptPhase || reattemptRound < 2)) {
            const nextRound = isReattemptPhase ? reattemptRound + 1 : 1;
            const nextDurSeconds = getSkipDurationSeconds(nextRound);
            const label = getChanceLabel(nextRound);
            setSecondChanceModal({
                isOpen: true,
                unsolvedCount: stillUnsolved.length,
                initialRoundCount: isReattemptPhase ? (roundInitialCount || stillUnsolved.length) : total,
                remainingIndexes: stillUnsolved,
                round: nextRound,
                chanceLabel: label,
                nextDuration: nextDurSeconds,
            });
        } else {
            finishSession(answers);
        }
    };

    // ── Answer handler ────────────────────────────────────────────────────
    const handleAnswer = (optionIdx: number) => {
        if (answers[qIndex] !== undefined) return;

        // Today Revision Hub MCQs — NO daily MCQ limit applies here
        const isCorrect = interleavedQuestions[qIndex]?.correctAnswer === optionIdx;
        if (onTrackAnswer) {
            if (!onTrackAnswer(isCorrect)) return;
        }

        // ── MCQ Scoring: +2 correct, -1 wrong, streak bonuses ─────────────────
        if (user.id) {
            const _subValid = SubscriptionEngine.isPremium(user);
            const _tier = _subValid && user.subscriptionLevel === 'ULTRA' ? 'ULTRA' :
                          _subValid && user.subscriptionLevel === 'BASIC' ? 'BASIC' : 'FREE';
            if (isCorrect) {
                playSoundCorrect();
                hapticCorrect();
                const newStreak = mcqStreak + 1;
                setMcqStreak(newStreak);
                const pts = tryEarnScore(user.id, 5, _tier, _subValid, 0, 'REVISION_MCQ_CORRECT');
                const bonus = getMcqStreakBonus(newStreak);
                const bonusPts = bonus > 0 ? tryEarnScore(user.id, bonus, _tier, _subValid, 0, `REVISION_MCQ_STREAK_${newStreak}`) : 0;
                const totalPts = pts + bonusPts;
                // Credits = ⅙ (routine on) ya ⅛ (routine off) of pts earned (Only if Credit Economy is ON)
                const isCreditEconomy = user.studyMode === 'CREDIT';
                const _routineOn = loadRoutineData(user.id).enabled;
                const _creditRatio = _routineOn ? (1 / 6) : (1 / 8);
                const _creditsEarned = (isCreditEconomy && totalPts > 0) ? Math.max(1, Math.floor(totalPts * _creditRatio)) : 0;
                if (totalPts > 0) {
                    const _u = userRef.current;
                    if (_u && onUpdateUser) {
                        if (_creditsEarned > 0) {
                            deferStudyCoins(_u.id, _creditsEarned);
                        }
                        const updated = {
                            ..._u,
                            totalScore: (_u.totalScore || 0) + totalPts,
                        };
                        onUpdateUser(updated);
                        saveUserToLive(updated);
                        // Home-sync key update — yahi pts ab credit sync se skip honge
                        try { localStorage.setItem(`nst_credit_sync_score_${_u.id}`, String((_u.totalScore || 0) + totalPts)); } catch {}
                    }
                    showMcqScore(totalPts, isCreditEconomy ? _creditsEarned : undefined);
                }
            } else {
                playSoundWrong();
                hapticWrong();
                setMcqStreak(0);
                subtractDailyScore(user.id, 2);
                const _u = userRef.current;
                if (_u && onUpdateUser) {
                    const updated = { ..._u, totalScore: Math.max(0, (_u.totalScore || 0) - 2) };
                    onUpdateUser(updated);
                    saveUserToLive(updated);
                }
                showMcqScore(-2);
            }
        }

        const newAnswers = { ...answers, [qIndex]: optionIdx };
        setAnswers(newAnswers);

        // Remove from skipped list if answered
        setTodaySkipped(prev => {
            const next = new Set(prev);
            next.delete(qIndex);
            return next;
        });

        setTimeout(() => {
            if (isReattemptPhase) {
                const remaining = interleavedQuestions
                    .map((_, i) => i)
                    .filter(i => newAnswers[i] === undefined && i !== qIndex);
                
                const nextIdx = remaining.find(i => i > qIndex);
                if (nextIdx !== undefined) {
                    setQIndex(nextIdx);
                } else {
                    // Reached end of this re-attempt round pass!
                    const stillUnsolved: number[] = [];
                    for (let i = 0; i < interleavedQuestions.length; i++) {
                        if (newAnswers[i] === undefined) stillUnsolved.push(i);
                    }

                    if (stillUnsolved.length === 0) {
                        finishSession(newAnswers);
                    } else {
                        const nextRound = reattemptRound + 1;
                        const nextDur = getSkipDurationSeconds(nextRound);
                        const label = getChanceLabel(nextRound);
                        setSecondChanceModal({
                            isOpen: true,
                            unsolvedCount: stillUnsolved.length,
                            initialRoundCount: roundInitialCount || interleavedQuestions.length,
                            remainingIndexes: stillUnsolved,
                            round: nextRound,
                            chanceLabel: label,
                            nextDuration: nextDur,
                        });
                    }
                }
            } else {
                if (qIndex < interleavedQuestions.length - 1) {
                    setQIndex(prev => prev + 1);
                } else {
                    const stillUnsolved: number[] = [];
                    for (let i = 0; i < interleavedQuestions.length; i++) {
                        if (newAnswers[i] === undefined) stillUnsolved.push(i);
                    }
                    if (stillUnsolved.length > 0) {
                        setSecondChanceModal({
                            isOpen: true,
                            unsolvedCount: stillUnsolved.length,
                            initialRoundCount: interleavedQuestions.length,
                            remainingIndexes: stillUnsolved,
                            round: 1,
                            chanceLabel: '2nd Chance',
                            nextDuration: 60,
                        });
                    } else {
                        finishSession(newAnswers);
                    }
                }
            }
        }, 500);
    };

    // ── Finish: reconstruct per-topic results + mega result ───────────────
    const finishSession = (finalAnswers: Record<number, number>) => {
        if (interleavedQuestions.length === 0) {
            onClose();
            return;
        }

        const thresholds = settings?.revisionConfig?.thresholds ?? { strong: 65, average: 50, mastery: 80 };
        const intervals = settings?.revisionConfig?.intervals ?? {
            weak:     { revision: 86400 },
            average:  { revision: 259200 },
            strong:   { revision: 604800 },
            mastered: { revision: 2592000 },
        };

        // Group questions + answers by topic
        const topicGroups: Record<number, { qs: InterleavedQ[]; ans: Record<number, number>; meta: InterleavedQ }> = {};
        interleavedQuestions.forEach((q, idx) => {
            const ti = q._topicIndex;
            if (!topicGroups[ti]) {
                topicGroups[ti] = { qs: [], ans: {}, meta: q };
            }
            const localIdx = topicGroups[ti].qs.length;
            topicGroups[ti].qs.push(q);
            if (finalAnswers[idx] !== undefined) {
                topicGroups[ti].ans[localIdx] = finalAnswers[idx];
            }
        });

        const sessionResults: MCQResult[] = [];
        const topicSummary: TopicSessionResult[] = [];

        Object.entries(topicGroups).forEach(([_ti, group]) => {
            const { qs, ans, meta } = group;
            const topic = topics[meta._topicIndex];

            let correct = 0;
            const topicAnalysis: Record<string, { correct: number; total: number; percentage: number }> = {};
            const omrData: any[] = [];
            const wrongQuestions: any[] = [];

            qs.forEach((q, localIdx) => {
                const t = (q.topic || 'General').trim();
                if (!topicAnalysis[t]) topicAnalysis[t] = { correct: 0, total: 0, percentage: 0 };
                topicAnalysis[t].total += 1;

                const selected = ans[localIdx] ?? -1;
                omrData.push({ qIndex: localIdx, selected, correct: q.correctAnswer, timeSpent: 0 });

                if (selected === q.correctAnswer) {
                    correct++;
                    topicAnalysis[t].correct += 1;
                    removeMistakeByQuestion(q.question, q.correctAnswer);
                } else if (selected !== -1) {
                    wrongQuestions.push({ question: q.question, qIndex: localIdx, explanation: q.explanation, correctAnswer: q.correctAnswer });
                }
            });

            Object.keys(topicAnalysis).forEach(t => {
                const s = topicAnalysis[t];
                s.percentage = s.total > 0 ? Math.round((s.correct / s.total) * 100) : 0;
            });

            const total = qs.length;
            const percentage = total > 0 ? (correct / total) * 100 : 0;
            const accuracy = total > 0 ? correct / total : 0;

            // Compute tier
            let tier: 'weak' | 'average' | 'strong' | 'mastered';
            let nextRevisionDays: number;
            const pct = accuracy * 100;
            if (pct >= thresholds.mastery) {
                tier = 'mastered';
                nextRevisionDays = Math.round((intervals.mastered?.revision ?? 2592000) / 86400);
            } else if (pct >= thresholds.strong) {
                tier = 'strong';
                nextRevisionDays = Math.round((intervals.strong?.revision ?? 604800) / 86400);
            } else if (pct >= thresholds.average) {
                tier = 'average';
                nextRevisionDays = Math.round((intervals.average?.revision ?? 259200) / 86400);
            } else {
                tier = 'weak';
                nextRevisionDays = Math.round((intervals.weak?.revision ?? 86400) / 86400);
            }

            topicSummary.push({
                topicName: meta._topicName,
                chapterName: meta._chapterName,
                subjectName: meta._subjectName,
                correct,
                total,
                percentage: Math.round(percentage),
                tier,
                nextRevisionDays,
                _subjectId: meta._subjectId,
                _chapterId: meta._chapterId,
            });

            // Mistake bank
            try {
                const wrongPayload = qs
                    .map((q, localIdx) => {
                        const selected = ans[localIdx];
                        if (selected !== undefined && selected !== q.correctAnswer) {
                            return {
                                question: q.question,
                                options: q.options || [],
                                correctAnswer: q.correctAnswer,
                                explanation: q.explanation,
                                topic: q.topic || meta._topicName,
                                chapterTitle: meta._chapterName,
                                subjectName: meta._subjectName,
                                classLevel: user.classLevel,
                                board: user.board,
                                source: 'REVISION',
                            };
                        }
                        return null;
                    })
                    .filter(Boolean);
                if (wrongPayload.length > 0) addMistakes(wrongPayload);
            } catch (_) {}

            // Revision tracker
            try {
                const userAnswersArr = qs.map((_, localIdx) => ans[localIdx] ?? null);
                recordRevisionAttempt({
                    subjectId: meta._subjectId,
                    subjectName: meta._subjectName,
                    chapterId: meta._chapterId,
                    chapterTitle: meta._chapterName,
                    pageKey: meta._chapterId,
                    questions: qs,
                    userAnswers: userAnswersArr,
                });
                if (topic) {
                    const bk = bucketKey(meta._subjectId, meta._chapterId, meta._chapterId, meta._topicName);
                    applyInitialSchedule(bk, accuracy, settings?.revisionConfig);
                    markMcqDone(bk, accuracy, settings?.revisionConfig, {
                        total,
                        got: correct,
                    });
                }
            } catch (_) {}

            const analysisJson = generateAnalysisJson(qs, ans, user.mcqHistory, meta._chapterId);

            const result: MCQResult = {
                id: `mcq-rev-${Date.now()}-${meta._topicIndex}`,
                userId: user.id,
                chapterId: meta._chapterId,
                chapterTitle: meta._chapterName,
                subjectId: meta._subjectId,
                subjectName: meta._subjectName,
                date: new Date().toISOString(),
                score: correct,
                totalQuestions: total,
                correctCount: correct,
                wrongCount: total - correct,
                totalTimeSeconds: totalTime,
                averageTimePerQuestion: totalTime / (total || 1),
                performanceTag: percentage >= 80 ? 'EXCELLENT' : percentage >= 50 ? 'GOOD' : 'BAD',
                ultraAnalysisReport: analysisJson,
                topicAnalysis,
                omrData,
                wrongQuestions,
                topic: meta._topicName,
                questions: qs,
            };

            saveTestResult(user.id, result);
            sessionResults.push(result);
        });

        // ── Mega combined result ──────────────────────────────────────────
        let totalQ = 0, totalScore = 0, totalCorrect = 0, totalWrong = 0;
        let megaOmrData: any[] = [];
        let megaWrongQuestions: any[] = [];
        let megaTopicAnalysis: Record<string, any> = {};

        sessionResults.forEach(res => {
            const startIdx = megaOmrData.length;
            totalQ += res.totalQuestions;
            totalScore += res.score;
            totalCorrect += res.correctCount;
            totalWrong += res.wrongCount;

            if (res.omrData) res.omrData.forEach(o => megaOmrData.push({ ...o, qIndex: startIdx + o.qIndex }));
            if (res.wrongQuestions) res.wrongQuestions.forEach(wq => megaWrongQuestions.push({ ...wq, qIndex: startIdx + wq.qIndex }));

            if (res.topicAnalysis) {
                Object.entries(res.topicAnalysis).forEach(([key, val]: [string, any]) => {
                    if (!megaTopicAnalysis[key]) megaTopicAnalysis[key] = { correct: 0, total: 0, percentage: 0 };
                    megaTopicAnalysis[key].total += val.total;
                    megaTopicAnalysis[key].correct += val.correct;
                });
            }
        });

        Object.keys(megaTopicAnalysis).forEach(t => {
            const s = megaTopicAnalysis[t];
            s.percentage = s.total > 0 ? Math.round((s.correct / s.total) * 100) : 0;
        });

        const effUserId = String(user?.id || (user as any)?.uid || (user as any)?._id || localStorage.getItem('nst_last_user_id') || 'anonymous');

        const megaResult: MCQResult = {
            id: `mcq-mega-${Date.now()}`,
            userId: effUserId,
            chapterId: sessionResults[0]?.chapterId || 'revision',
            chapterTitle: `Revision Analysis (${Object.keys(topicGroups).length} Topics)`,
            subjectId: 'REVISION',
            subjectName: 'Revision Hub',
            date: new Date().toISOString(),
            score: totalScore,
            totalQuestions: totalQ,
            correctCount: totalCorrect,
            wrongCount: totalWrong,
            totalTimeSeconds: totalTime,
            averageTimePerQuestion: totalTime / (totalQ || 1),
            performanceTag: totalQ > 0 && (totalCorrect / totalQ) >= 0.8 ? 'EXCELLENT' : totalQ > 0 && (totalCorrect / totalQ) >= 0.5 ? 'GOOD' : 'BAD',
            topicAnalysis: megaTopicAnalysis,
            omrData: megaOmrData,
            wrongQuestions: megaWrongQuestions,
            questions: interleavedQuestions,
        };

        // Immediate background persistence to localStorage and Firebase
        if (effUserId && effUserId !== 'anonymous') {
            try {
                const existing = JSON.parse(localStorage.getItem(`nst_test_results_${effUserId}`) || '[]');
                localStorage.setItem(`nst_test_results_${effUserId}`, JSON.stringify([megaResult, ...existing].slice(0, 50)));
            } catch (_) {}
            saveTestResult(effUserId, megaResult).catch(e => console.warn('[IIC] TodayMcqSession saveTestResult error:', e));
            saveUserHistory(effUserId, megaResult).catch(e => console.warn('[IIC] TodayMcqSession saveUserHistory error:', e));
        }

        // Enrich topicSummary with sessionHistory from revision tracker
        // (applyInitialSchedule above has already written sessionHistory[0] = current attempt)
        try {
            const trackerMap = getTrackerMap();
            topicSummary.forEach((item: any) => {
                if (item._subjectId && item._chapterId) {
                    const bk = bucketKey(item._subjectId, item._chapterId, item._chapterId, item.topicName);
                    item.sessionHistory = trackerMap[bk]?.sessionHistory;
                }
            });
            if (effUserId && effUserId !== 'anonymous') {
                syncAllRevisionBuckets(effUserId, trackerMap);
            }
            window.dispatchEvent(new CustomEvent('iic-revision-updated'));
        } catch (_) {}

        // Store results + show summary screen instead of immediately closing
        pendingCompleteRef.current = { results: [megaResult], questions: interleavedQuestions };
        playSoundVictory();
        setSessionSummary(topicSummary);
    };

    // ── Tier helpers ──────────────────────────────────────────────────────
    const tierConfig = {
        weak:     { label: 'Weak',     icon: TrendingDown, bg: 'bg-rose-50',    border: 'border-rose-200',    text: 'text-rose-700',    badge: 'bg-rose-100 text-rose-700',    bar: 'bg-rose-500' },
        average:  { label: 'Average',  icon: Minus,        bg: 'bg-amber-50',   border: 'border-amber-200',   text: 'text-amber-700',   badge: 'bg-amber-100 text-amber-700',   bar: 'bg-amber-500' },
        strong:   { label: 'Strong',   icon: TrendingUp,   bg: 'bg-emerald-50', border: 'border-emerald-200', text: 'text-emerald-700', badge: 'bg-emerald-100 text-emerald-700', bar: 'bg-emerald-500' },
        mastered: { label: 'Mastered', icon: Star,         bg: 'bg-indigo-50',  border: 'border-indigo-200',  text: 'text-indigo-700',  badge: 'bg-indigo-100 text-indigo-700',  bar: 'bg-indigo-500' },
    };

    // ── Result Summary Screen ─────────────────────────────────────────────
    if (sessionSummary !== null) {
        const totalQ = sessionSummary.reduce((s, r) => s + r.total, 0);
        const totalCorrect = sessionSummary.reduce((s, r) => s + r.correct, 0);
        const overallPct = totalQ > 0 ? Math.round((totalCorrect / totalQ) * 100) : 0;
        const weakCount = sessionSummary.filter(r => r.tier === 'weak').length;
        const avgCount = sessionSummary.filter(r => r.tier === 'average').length;
        const strongCount = sessionSummary.filter(r => r.tier === 'strong').length;
        const masteredCount = sessionSummary.filter(r => r.tier === 'mastered').length;

        const overallTier = overallPct >= (settings?.revisionConfig?.thresholds?.mastery ?? 80) ? 'mastered'
            : overallPct >= (settings?.revisionConfig?.thresholds?.strong ?? 65) ? 'strong'
            : overallPct >= (settings?.revisionConfig?.thresholds?.average ?? 50) ? 'average'
            : 'weak';
        const overallCfg = tierConfig[overallTier];

        return (
            <div className="fixed inset-0 z-[100] bg-slate-50 flex flex-col overflow-hidden">
                {/* Header */}
                <div className="shrink-0 bg-white border-b border-slate-200 px-4 py-4 shadow-sm">
                    <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-xl ${overallCfg.bg} ${overallCfg.text} flex items-center justify-center`}>
                            <Trophy size={20} />
                        </div>
                        <div className="flex-1 min-w-0">
                            <h2 className="text-base font-black text-slate-800">MCQ Session Complete!</h2>
                            <p className="text-[11px] text-slate-500">{sessionSummary.length} topic{sessionSummary.length !== 1 ? 's' : ''} attempt kiye · {Math.floor(totalTime / 60)}m {totalTime % 60}s</p>
                        </div>
                    </div>

                    {/* Overall score pill */}
                    <div className={`mt-3 flex items-center gap-3 px-4 py-3 rounded-2xl ${overallCfg.bg} border ${overallCfg.border}`}>
                        <div className="flex-1">
                            <p className={`text-2xl font-black ${overallCfg.text}`}>{overallPct}%</p>
                            <p className="text-[11px] text-slate-500 font-semibold">{totalCorrect} / {totalQ} sahi · {overallCfg.label}</p>
                        </div>
                        {/* Mini tier summary */}
                        <div className="flex gap-2 flex-wrap justify-end">
                            {weakCount > 0 && (
                                <span className="text-[10px] font-black bg-rose-100 text-rose-700 px-2 py-1 rounded-full">{weakCount} Weak</span>
                            )}
                            {avgCount > 0 && (
                                <span className="text-[10px] font-black bg-amber-100 text-amber-700 px-2 py-1 rounded-full">{avgCount} Avg</span>
                            )}
                            {strongCount > 0 && (
                                <span className="text-[10px] font-black bg-emerald-100 text-emerald-700 px-2 py-1 rounded-full">{strongCount} Strong</span>
                            )}
                            {masteredCount > 0 && (
                                <span className="text-[10px] font-black bg-indigo-100 text-indigo-700 px-2 py-1 rounded-full">{masteredCount} ⭐</span>
                            )}
                        </div>
                    </div>
                </div>

                {/* Topic-wise list */}
                <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 pb-[calc(env(safe-area-inset-bottom,0px)+100px)]">
                    <p className="text-[11px] font-black text-slate-400 uppercase tracking-wider px-1">Topic-wise Performance</p>

                    {sessionSummary.map((result, idx) => {
                        const cfg = tierConfig[result.tier];
                        const TierIcon = cfg.icon;
                        return (
                            <div key={idx} className={`rounded-2xl border-2 ${cfg.border} ${cfg.bg} overflow-hidden`}>
                                {/* Topic header row */}
                                <div className="px-4 pt-3 pb-2 flex items-start gap-3">
                                    <div className={`w-9 h-9 rounded-xl ${cfg.badge} flex items-center justify-center shrink-0 mt-0.5`}>
                                        <TierIcon size={16} />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <p className="text-sm font-black text-slate-800 leading-snug">{result.topicName}</p>
                                        <p className="text-[10px] text-slate-500 truncate">{result.subjectName}{result.chapterName ? ` · ${result.chapterName}` : ''}</p>
                                    </div>
                                    {/* Score */}
                                    <div className="shrink-0 text-right">
                                        <p className={`text-lg font-black ${cfg.text}`}>{result.percentage}%</p>
                                        <p className="text-[10px] text-slate-500">{result.correct}/{result.total}</p>
                                    </div>
                                </div>

                                {/* Progress bar */}
                                <div className="px-4 pb-2">
                                    <div className="h-2 bg-white/70 rounded-full overflow-hidden">
                                        <div
                                            className={`h-full rounded-full ${cfg.bar} transition-all`}
                                            style={{ width: `${result.percentage}%` }}
                                        />
                                    </div>
                                </div>

                                {/* Attempt Comparison — shown only if there are previous attempts */}
                                {result.sessionHistory && result.sessionHistory.length >= 2 && (() => {
                                    // sessionHistory[0] = current, [1] = previous, [2] = 2 back
                                    const tierColors: Record<string, string> = {
                                        weak:     'bg-rose-100 text-rose-700',
                                        average:  'bg-amber-100 text-amber-700',
                                        strong:   'bg-emerald-100 text-emerald-700',
                                        mastered: 'bg-indigo-100 text-indigo-700',
                                    };
                                    const tierLabels: Record<string, string> = {
                                        weak: 'Weak', average: 'Avg', strong: 'Strong', mastered: '⭐'
                                    };
                                    const entries = result.sessionHistory.slice(0, 3).reverse(); // oldest → newest
                                    // Arrow between entries: up if better, down if worse, same
                                    return (
                                        <div className="mx-4 mb-2 px-3 py-2 bg-white/60 rounded-xl border border-slate-200/80">
                                            <p className="text-[9px] font-black text-slate-400 uppercase tracking-wider mb-1.5">Pichhle Attempts</p>
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                {entries.map((e, i) => {
                                                    const pct = Math.round(e.accuracy * 100);
                                                    const isCurrent = i === entries.length - 1;
                                                    const prevEntry = i > 0 ? entries[i - 1] : null;
                                                    const trend = prevEntry
                                                        ? e.accuracy > prevEntry.accuracy ? '↑' : e.accuracy < prevEntry.accuracy ? '↓' : '→'
                                                        : null;
                                                    return (
                                                        <React.Fragment key={i}>
                                                            {trend && (
                                                                <span className={`text-[10px] font-black ${trend === '↑' ? 'text-emerald-500' : trend === '↓' ? 'text-rose-400' : 'text-slate-400'}`}>
                                                                    {trend}
                                                                </span>
                                                            )}
                                                            <div className={`flex flex-col items-center px-2 py-1 rounded-lg ${tierColors[e.tier] || 'bg-slate-100 text-slate-600'} ${isCurrent ? 'ring-2 ring-offset-1 ring-indigo-400' : 'opacity-70'}`}>
                                                                <span className="text-[11px] font-black leading-none">{pct}%</span>
                                                                <span className="text-[8px] font-semibold leading-none mt-0.5">
                                                                    {isCurrent ? 'Abhi' : i === 0 && entries.length === 3 ? '2 Pehle' : 'Pichhla'}
                                                                </span>
                                                            </div>
                                                        </React.Fragment>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    );
                                })()}

                                {/* Tier badge + next revision */}
                                <div className="px-4 pb-3 flex items-center justify-between gap-2">
                                    <span className={`inline-flex items-center gap-1 text-[10px] font-black px-2.5 py-1 rounded-full ${cfg.badge}`}>
                                        <TierIcon size={10} />
                                        {cfg.label}
                                    </span>
                                    <div className="flex items-center gap-1 text-[10px] text-slate-500 font-semibold">
                                        <Calendar size={10} className="text-slate-400" />
                                        {result.tier === 'mastered'
                                            ? `${result.nextRevisionDays} din baad (🎉 Mastered!)`
                                            : result.nextRevisionDays === 1
                                                ? 'Kal phir aayega'
                                                : `${result.nextRevisionDays} din baad revision`
                                        }
                                    </div>
                                </div>
                            </div>
                        );
                    })}

                    {/* Explanation */}
                    <div className="rounded-2xl bg-white border border-slate-200 px-4 py-3 mt-2">
                        <p className="text-[11px] font-black text-slate-500 uppercase tracking-wider mb-2">Aage kya hoga?</p>
                        <div className="space-y-1.5">
                            {weakCount > 0 && (
                                <div className="flex items-center gap-2 text-[11px] text-rose-700">
                                    <div className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                                    <span><b>Weak topics</b> — kal phir se Notes + MCQ milega</span>
                                </div>
                            )}
                            {avgCount > 0 && (
                                <div className="flex items-center gap-2 text-[11px] text-amber-700">
                                    <div className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                                    <span><b>Average topics</b> — 3 din baad revision milega</span>
                                </div>
                            )}
                            {strongCount > 0 && (
                                <div className="flex items-center gap-2 text-[11px] text-emerald-700">
                                    <div className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                                    <span><b>Strong topics</b> — 7 din baad revision milega</span>
                                </div>
                            )}
                            {masteredCount > 0 && (
                                <div className="flex items-center gap-2 text-[11px] text-indigo-700">
                                    <div className="w-2 h-2 rounded-full bg-indigo-500 shrink-0" />
                                    <span><b>Mastered topics</b> — 30 din baad revision milega ⭐</span>
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {/* Bottom action button */}
                <div className="shrink-0 bg-white border-t border-slate-200 px-4 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+76px)]">
                    <button
                        onClick={() => {
                            if (pendingCompleteRef.current) {
                                onComplete(pendingCompleteRef.current.results, pendingCompleteRef.current.questions);
                            } else {
                                onClose();
                            }
                        }}
                        className="w-full flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 active:scale-[0.98] text-white font-black py-4 rounded-2xl text-sm shadow-lg shadow-indigo-200 transition-all"
                    >
                        <CheckCircle size={18} />
                        Revision Hub pe Wapas Jao
                    </button>
                </div>
            </div>
        );
    }

    // ── Loading Screen ────────────────────────────────────────────────────
    if (loading) {
        return (
            <div className="fixed inset-0 z-[100] bg-white flex flex-col items-center justify-center gap-4 p-8">
                <Loader2 size={48} className="text-indigo-600 animate-spin" />
                <p className="font-bold text-slate-600 text-center animate-pulse">{loadingMsg}</p>
                <p className="text-xs text-slate-400">Sab topics ke MCQ ek saath load ho rahe hain...</p>
            </div>
        );
    }

    // ── No MCQs found ─────────────────────────────────────────────────────
    if (interleavedQuestions.length === 0) {
        return (
            <div className="fixed inset-0 z-[100] bg-white flex flex-col items-center justify-center p-8 text-center">
                <AlertCircle size={52} className="text-amber-400 mb-4" />
                <h2 className="text-xl font-black text-slate-800 mb-2">MCQ Nahi Mila</h2>
                <p className="text-sm text-slate-500 mb-1">
                    In {topics.length} topic{topics.length > 1 ? 's' : ''} ke liye abhi tak MCQ upload nahi hua hai.
                </p>
                <p className="text-xs text-slate-400 mb-8">
                    Admin ko demand bhej diya gaya hai — jaldi MCQ aa jayega!
                </p>
                <button onClick={onClose} className="px-8 py-3 bg-indigo-600 text-white font-black rounded-2xl shadow-lg active:scale-95 transition-all">
                    Wapas Jao
                </button>
            </div>
        );
    }

    const question = interleavedQuestions[qIndex];
    const topicColor = [
        'bg-blue-100 text-blue-700',
        'bg-purple-100 text-purple-700',
        'bg-green-100 text-green-700',
        'bg-orange-100 text-orange-700',
        'bg-rose-100 text-rose-700',
        'bg-teal-100 text-teal-700',
    ][question._topicIndex % 6];

    // Count unique topics done so far
    const topicsDoneSet = new Set(interleavedQuestions.slice(0, qIndex + 1).map(q => q._topicIndex));

    return (
        <div className="fixed inset-0 z-[100] bg-white flex flex-col">
            {/* MCQ Score Popup */}
            {mcqScorePopup !== null && (
                <div style={{
                    position: 'fixed', bottom: 80, right: 20, zIndex: 9999,
                    background: mcqScorePopup < 0 ? 'linear-gradient(135deg,#ef4444,#dc2626)' : 'linear-gradient(135deg,#6366f1,#8b5cf6)',
                    color: '#fff', borderRadius: 14, padding: '8px 16px',
                    fontSize: 14, fontWeight: 900,
                    boxShadow: mcqScorePopup < 0 ? '0 6px 20px rgba(239,68,68,0.4)' : '0 6px 20px rgba(99,102,241,0.4)',
                    opacity: mcqScoreVisible ? 1 : 0,
                    transform: mcqScoreVisible ? 'translateY(0) scale(1)' : 'translateY(8px) scale(0.95)',
                    transition: 'opacity 0.25s, transform 0.25s',
                    pointerEvents: 'none',
                    display: 'flex', alignItems: 'center', gap: 6,
                }}>
                    <span>{mcqScorePopup < 0 ? `❌ ${mcqScorePopup} pts` : `⭐ +${mcqScorePopup} pts`}</span>
                    {mcqScoreCredits !== null && mcqScoreCredits > 0 && (
                        <span style={{ fontSize: 12, opacity: 0.9, borderLeft: '1px solid rgba(255,255,255,0.4)', paddingLeft: 6 }}>
                            +{mcqScoreCredits} 🪙
                        </span>
                    )}
                </div>
            )}
            {/* ── FLOATING SKIP TOAST NOTIFICATION ── */}
            {todaySkipToast && (
                <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 max-w-sm w-[92%] bg-slate-900/95 text-white p-3.5 rounded-2xl shadow-2xl border border-amber-500/40 backdrop-blur-md animate-in slide-in-from-top duration-200">
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center shrink-0">
                            <Clock className="w-5 h-5 text-amber-400 animate-pulse" />
                        </div>
                        <div className="flex-1 min-w-0">
                            <p className="text-xs font-black text-amber-300 leading-snug">{todaySkipToast.message}</p>
                            <p className="text-[11px] font-bold text-slate-300 mt-0.5">{todaySkipToast.subMessage}</p>
                        </div>
                        <button 
                            type="button" 
                            onClick={() => setTodaySkipToast(null)} 
                            className="p-1 rounded-lg text-slate-400 hover:text-white"
                        >
                            <X size={14} />
                        </button>
                    </div>
                </div>
            )}

            {/* Header */}
            <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-white sticky top-0 z-10 shadow-sm">
                <div className="flex items-center gap-2">
                    <button onClick={() => {
                        if (Object.keys(answers).length > 0) handleTodaySubmitClick();
                        else onClose();
                    }} className="p-2 bg-slate-100 rounded-full text-slate-600 hover:bg-slate-200">
                        <ArrowRight size={18} className="rotate-180" />
                    </button>
                    <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                            {isReattemptPhase ? (
                                <>
                                    <span className="text-xs font-black text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                                        ⚡ {getChanceLabel(reattemptRound)}: {currentUnsolvedPos}/{totalUnsolvedInRound} Unsolved
                                    </span>
                                    <span className="text-[11px] font-bold text-slate-500">
                                        (Q {qIndex + 1} / {interleavedQuestions.length})
                                    </span>
                                </>
                            ) : (
                                <>
                                    <p className="text-xs font-black text-slate-800">Q {qIndex + 1} / {interleavedQuestions.length}</p>
                                    <span className="px-1.5 py-0.5 rounded-md bg-purple-50 border border-purple-200 text-purple-700 font-bold text-[9px]">
                                        🎯 Round 1
                                    </span>
                                </>
                            )}
                        </div>
                        <p className="text-[10px] text-slate-400">
                            {isReattemptPhase
                                ? `${totalUnsolvedInRound - (currentUnsolvedPos - 1)} bache hue hain`
                                : `${topicsDoneSet.size} topic${topicsDoneSet.size !== 1 ? 's' : ''} chal rahe hain`
                            }
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-2">
                    {/* Active Question Countdown Timer */}
                    {answers[qIndex] !== undefined ? (
                        <span className="flex items-center gap-1 text-[11px] font-black px-2 py-1 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-300">
                            <CheckCircle2 size={12} className="text-emerald-600" />
                            <span>Solved</span>
                        </span>
                    ) : (
                        <div 
                            className={`flex items-center gap-1 font-mono font-black text-xs px-2.5 py-1 rounded-xl border transition-all ${
                                todaySecondsLeft <= 5
                                    ? 'bg-rose-100 text-rose-700 border-rose-300 animate-pulse'
                                    : todaySecondsLeft <= 15
                                    ? 'bg-amber-100 text-amber-800 border-amber-300'
                                    : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                            }`}
                            title={`${todaySecondsLeft}s remaining before auto-skip`}
                        >
                            <Clock size={12} className={todaySecondsLeft <= 5 ? 'text-rose-600 animate-spin' : 'text-emerald-600'} />
                            <span>{todaySecondsLeft}s</span>
                        </div>
                    )}

                    <button
                        onClick={() => setShowSidebar(prev => !prev)}
                        aria-label={showSidebar ? 'Hide question switcher' : 'Show question switcher'}
                        aria-expanded={showSidebar}
                        className={`p-2 rounded-lg transition-all ${
                            showSidebar
                                ? 'bg-indigo-100 text-indigo-700 ring-1 ring-indigo-300'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                    >
                        <List size={20} />
                    </button>
                    <div className="flex flex-col items-end">
                        <span className="text-[10px] font-bold text-slate-500 uppercase">Time</span>
                        <span className="text-xs font-mono font-bold text-slate-700">
                            {Math.floor(totalTime / 60)}:{String(totalTime % 60).padStart(2, '0')}
                        </span>
                    </div>
                    <button
                        onClick={() => { setProjectorQIdx(0); setProjectorSelected(null); setProjectorAnswered(new Set()); setProjectorCorrect(0); setProjectorWrong(0); setProjectorRotated(false); setProjectorFocused(false); setIsProjectorMode(true); }}
                        className="w-8 h-8 flex items-center justify-center rounded-xl bg-amber-100 border border-amber-300 text-amber-600 active:scale-90 transition-all shrink-0"
                        title="Projector Mode"
                    >
                        <Tv size={15} />
                    </button>
                    <button
                        type="button"
                        onClick={toggleSound}
                        aria-label={soundActive ? 'Mute sound effects' : 'Enable sound effects'}
                        title={soundActive ? 'Sound Effects: ON (Click to Mute)' : 'Sound Effects: OFF (Click to Unmute)'}
                        className={`w-8 h-8 flex items-center justify-center rounded-xl border transition-all active:scale-90 shrink-0 ${
                            soundActive
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-600'
                                : 'bg-slate-100 border-slate-200 text-slate-400'
                        }`}
                    >
                        {soundActive ? <Volume2 size={15} /> : <VolumeX size={15} />}
                    </button>
                    <button
                        onClick={handleTodaySubmitClick}
                        className="bg-green-600 text-white px-3 py-1.5 rounded-lg text-xs font-bold shadow hover:bg-green-700 active:scale-95"
                    >
                        Submit
                    </button>
                </div>
            </div>

            {/* Progress bar (overall) */}
            <div className="h-1.5 bg-slate-100 w-full">
                <div
                    className="h-full bg-indigo-500 transition-all duration-300"
                    style={{ width: `${((qIndex + 1) / interleavedQuestions.length) * 100}%` }}
                />
            </div>

            {/* Per-question countdown bar */}
            {answers[qIndex] === undefined && todayMaxSeconds > 0 && (
                <div className="h-1 bg-slate-100 w-full overflow-hidden">
                    <div 
                        className={`h-full transition-all duration-1000 ease-linear ${
                            todaySecondsLeft <= 5 ? 'bg-rose-500' : todaySecondsLeft <= 15 ? 'bg-amber-500' : 'bg-emerald-500'
                        }`}
                        style={{ width: `${Math.max(0, (todaySecondsLeft / todayMaxSeconds) * 100)}%` }}
                    />
                </div>
            )}

            {showSidebar && (
                <div className="px-4 pt-3 bg-slate-50 border-b border-slate-100">
                    <div className="max-w-xl mx-auto">
                        <McqQuestionNavigator
                            total={interleavedQuestions.length}
                            currentIndex={qIndex}
                            answers={answers}
                            onJump={(index) => {
                                setQIndex(index);
                                setShowSidebar(false);
                            }}
                            className="mb-1"
                        />
                    </div>
                </div>
            )}

            {/* Question */}
            <div className="flex-1 overflow-y-auto p-6 pb-24">
                {/* Topic badge */}
                <div className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold mb-4 ${topicColor}`}>
                    <Tag size={10} />
                    {question._topicName}
                </div>

                <div className="mb-8">
                    <McqQuestionDisplay
                        q={question}
                        questionClassName="text-lg font-bold text-slate-800 leading-relaxed"
                        stmtClassName="text-base font-semibold text-slate-700 bg-sky-50 border-l-4 border-sky-400 rounded-xl px-3.5 py-2 my-2"
                    />
                </div>

                <div className="space-y-2">
                    {question.options.map((opt: string, idx: number) => {
                        const isSelected = answers[qIndex] === idx;
                        const answered = answers[qIndex] !== undefined;
                        let bg = 'bg-slate-50'; let border = 'border-slate-200'; let text = 'text-slate-800';
                        let radioBorder = 'border-slate-400'; let radioFill = false;
                        if (answered) {
                            if (isSelected) { bg = 'bg-blue-50'; border = 'border-blue-400'; text = 'text-blue-800'; radioBorder = 'border-blue-500'; radioFill = true; }
                            else { bg = 'bg-white'; border = 'border-slate-100'; text = 'text-slate-400'; }
                        }
                        return (
                            <button
                                key={idx}
                                onClick={() => handleAnswer(idx)}
                                disabled={answered}
                                className={`w-full px-4 py-3 rounded-xl border text-left font-medium transition-all flex items-center gap-3 ${bg} ${border} ${text}`}
                            >
                                <span className={`w-5 h-5 rounded-full border-2 flex-shrink-0 flex items-center justify-center ${radioBorder} ${radioFill ? 'bg-blue-500' : 'bg-transparent'}`}>
                                    {radioFill && <span className="w-2 h-2 rounded-full bg-white" />}
                                </span>
                                <span className="flex-1" dangerouslySetInnerHTML={{ __html: renderMathInHtml(opt) }} />
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* ── 2ND CHANCE CONFIRMATION MODAL (Ladder Re-attempt) ── */}
            {secondChanceModal && secondChanceModal.isOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-md p-4 animate-in fade-in duration-200">
                    <div className="max-w-md w-full rounded-3xl p-6 bg-white border border-slate-200 text-slate-900 shadow-2xl flex flex-col gap-4 text-center transform transition-all animate-in zoom-in-95">
                        <div className="mx-auto w-16 h-16 rounded-3xl bg-gradient-to-tr from-amber-500 via-orange-500 to-amber-600 flex items-center justify-center text-white shadow-xl shadow-orange-500/30">
                            <Sparkles size={32} className="animate-pulse" />
                        </div>

                        <div className="flex flex-col gap-1.5">
                            <div className="inline-flex items-center gap-1.5 mx-auto px-3 py-1 rounded-full text-xs font-black bg-amber-100 text-amber-800 border border-amber-300">
                                <RotateCcw size={12} />
                                <span>Round Complete • Re-attempt Choice</span>
                            </div>
                            <h3 className="text-xl sm:text-2xl font-black text-slate-900 leading-tight">
                                {secondChanceModal.initialRoundCount && secondChanceModal.initialRoundCount > secondChanceModal.unsolvedCount ? (
                                    <span>
                                        Aapne {secondChanceModal.initialRoundCount} me se{' '}
                                        <span className="text-emerald-600 underline font-black">
                                            {Math.max(0, secondChanceModal.initialRoundCount - secondChanceModal.unsolvedCount)}
                                        </span>{' '}
                                        solve kiye,{' '}
                                        <span className="text-amber-600 underline decoration-amber-500 underline-offset-4">
                                            {secondChanceModal.unsolvedCount}
                                        </span>{' '}
                                        abhi bhi baaki hain!
                                    </span>
                                ) : (
                                    <span>
                                        Aap <span className="text-amber-600 underline decoration-amber-500 underline-offset-4">{secondChanceModal.unsolvedCount}</span> Question nahi bana paye!
                                    </span>
                                )}
                            </h3>
                            <p className="text-sm font-bold text-slate-600">
                                Kya aapko {secondChanceModal.chanceLabel} chahiye? 🎯
                            </p>
                        </div>

                        {/* Status Summary Card */}
                        <div className="p-3 rounded-2xl bg-amber-50/70 border border-amber-200/80 text-xs text-amber-950 font-semibold text-center leading-relaxed">
                            📌 <strong className="font-bold">Round Summary:</strong> Aapne{' '}
                            <span className="font-black text-slate-900">{secondChanceModal.initialRoundCount || interleavedQuestions.length}</span> me se{' '}
                            <span className="font-black text-emerald-700">
                                {Math.max(0, (secondChanceModal.initialRoundCount || interleavedQuestions.length) - secondChanceModal.unsolvedCount)}
                            </span>{' '}
                            solve kiye,{' '}
                            <span className="font-black text-amber-700">{secondChanceModal.unsolvedCount}</span> abhi bhi baaki hain.
                        </div>

                        <div className="grid grid-cols-2 gap-2 p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs">
                            <div className="flex flex-col items-center justify-center p-2 rounded-xl bg-emerald-50 border border-emerald-200">
                                <span className="text-[10px] font-bold text-emerald-700 uppercase">Hal Kiye Gaye</span>
                                <span className="text-base font-black text-emerald-600">
                                    {Object.keys(answers).length}
                                </span>
                            </div>
                            <div className="flex flex-col items-center justify-center p-2 rounded-xl bg-amber-50 border border-amber-200">
                                <span className="text-[10px] font-bold text-amber-700 uppercase">Nahi Bane (Remaining)</span>
                                <span className="text-base font-black text-amber-600">
                                    {secondChanceModal.unsolvedCount}
                                </span>
                            </div>
                        </div>

                        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-left text-amber-900 leading-relaxed flex items-start gap-2.5">
                            <Clock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                            <div>
                                <strong className="font-bold">{secondChanceModal.chanceLabel} Rule:</strong> Chhute huye questions ko hal karne ke liye har question par <span className="font-black underline">{formatDurationLabel(secondChanceModal.nextDuration)}</span> ka timer milega!{secondChanceModal.round >= 2 ? ' ⚠️ Yeh aakhri (3rd) chance hai — iske baad 4th chance nahi milega!' : ' Agar abhi score jama karna chahte hain toh Submit button dabayein.'}
                            </div>
                        </div>

                        <div className="flex flex-col gap-2.5 mt-1">
                            <button
                                type="button"
                                onClick={handleAcceptTodaySecondChance}
                                className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-700 hover:from-emerald-500 hover:to-teal-600 text-white font-black text-sm sm:text-base shadow-lg shadow-emerald-600/30 flex items-center justify-center gap-2 cursor-pointer active:scale-98 transition-all"
                            >
                                <RotateCcw size={18} />
                                <span>Haan, {secondChanceModal.chanceLabel} Chahiye ⚡ ({formatDurationLabel(secondChanceModal.nextDuration)} Timer)</span>
                            </button>

                            <button
                                type="button"
                                onClick={handleDeclineTodaySecondChance}
                                className="w-full py-3 px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 font-bold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer active:scale-98 transition-all"
                            >
                                <CheckCircle2 size={16} className="text-slate-500" />
                                <span>Nahi, Test Submit Karein 📤 (Final Result)</span>
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ── Projector Mode Overlay ── */}
            {isProjectorMode && interleavedQuestions.length > 0 && createPortal((() => {
                const pq = interleavedQuestions[projectorQIdx];
                if (!pq) return null;
                const total = interleavedQuestions.length;
                const optionLetters = ['A','B','C','D','E'];
                const overlayStyle: React.CSSProperties = {
                    position: 'fixed', inset: 0, zIndex: 99999,
                    background: '#ffffff', display: 'flex', flexDirection: 'column', overflow: 'hidden',
                };
                const closeProjector = async () => {
                    setIsProjectorMode(false); setProjectorRotated(false); setProjectorFocused(false);
                    try { await (screen as any).orientation?.lock?.('portrait'); } catch {}
                };
                return (
                    <div style={overlayStyle}>
                        {!projectorFocused && (
                            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'10px 16px', borderBottom:'3px solid #e2e8f0', background:'#1e293b', flexShrink:0 }}>
                                <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                                    <Tv size={22} color="#fbbf24" />
                                    <span style={{ color:'#fbbf24', fontWeight:900, fontSize:15, letterSpacing:2 }}>PROJECTOR MODE</span>
                                </div>
                                <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                                    <span style={{ color:'#94a3b8', fontWeight:700, fontSize:13 }}>{projectorQIdx + 1}/{total}</span>
                                    {(projectorCorrect > 0 || projectorWrong > 0) && (
                                        <span style={{ background:'#0f172a', borderRadius:20, padding:'3px 8px', fontSize:12, fontWeight:800, display:'flex', alignItems:'center', gap:5 }}>
                                            <span style={{ color:'#4ade80' }}>✓{projectorCorrect}</span>
                                            <span style={{ color:'#94a3b8' }}>·</span>
                                            <span style={{ color:'#f87171' }}>✗{projectorWrong}</span>
                                        </span>
                                    )}
                                    <button
                                        onClick={() => { setProjectorNavigatorOpen(v => !v); playSoundClick(); }}
                                        title="All Questions"
                                        style={{ background: projectorNavigatorOpen ? '#6366f1' : '#334155', color:'#fff', border:'none', borderRadius:8, padding:'6px 10px', fontSize:12, fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', gap:5 }}>
                                        <LayoutGrid size={14} />
                                        Palette
                                    </button>
                                    <button
                                        onClick={toggleSound}
                                        title={soundActive ? 'Sound Effects: ON (M to mute)' : 'Sound Effects: OFF (M to unmute)'}
                                        style={{ background: soundActive ? '#059669' : '#334155', color:'#fff', border:'none', borderRadius:8, padding:'6px 10px', fontSize:12, fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', gap:5 }}>
                                        {soundActive ? <Volume2 size={14} /> : <VolumeX size={14} />}
                                        {soundActive ? 'Sound ON' : 'Muted'}
                                    </button>
                                    <button
                                        onClick={async () => {
                                            const result = await rotateScreen();
                                            setProjectorRotated(result === 'landscape');
                                            playSoundClick();
                                        }}
                                        title={projectorRotated ? 'Mobile mode' : 'Desktop/Laptop mode'}
                                        style={{ background: projectorRotated ? '#6366f1' : '#334155', color:'#fff', border:'none', borderRadius:8, padding:'6px 10px', fontSize:12, fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', gap:5 }}>
                                        <RotateCw size={14} />
                                        {projectorRotated ? 'Desktop ON' : 'Desktop'}
                                    </button>
                                    <button onClick={closeProjector} title="Band Karo" style={{ background:'#ef4444', color:'#fff', border:'none', borderRadius:8, padding:'6px 8px', fontSize:14, fontWeight:900, cursor:'pointer', display:'flex', alignItems:'center' }}>
                                        <X size={16} />
                                    </button>
                                </div>
                            </div>
                        )}
                        <div style={{ flex:1, overflowY:'auto', padding: projectorFocused ? '24px' : '18px 24px 12px', display:'flex', flexDirection:'column', gap:14, minHeight:0 }}>
                            {projectorNavigatorOpen && (
                                <div style={{ marginBottom: 16 }}>
                                    <McqQuestionNavigator
                                        total={total}
                                        currentIndex={projectorQIdx}
                                        answers={Object.fromEntries(Array.from(projectorAnswered).map(i => [i, 0]))}
                                        themeMode="light"
                                        onJump={(index) => {
                                            setProjectorQIdx(index);
                                            setProjectorSelected(null);
                                            setProjectorNavigatorOpen(false);
                                            playSoundClick();
                                        }}
                                    />
                                </div>
                            )}
                            <div style={{ display:'flex', alignItems:'flex-start', gap:12 }}>
                                <span style={{ background:'#3b82f6', color:'#fff', borderRadius:999, width:36, height:36, display:'flex', alignItems:'center', justifyContent:'center', fontSize:16, fontWeight:900, flexShrink:0 }}>{projectorQIdx + 1}</span>
                                <div style={{ flex:1 }}>
                                    <McqQuestionDisplay
                                        q={pq}
                                        questionClassName="text-xl font-extrabold text-slate-800 leading-relaxed"
                                        stmtClassName="text-base font-semibold text-slate-700 bg-sky-50 border-l-4 border-sky-400 rounded-xl px-3.5 py-2 my-2"
                                    />
                                </div>
                            </div>
                            <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
                                {pq.options.map((opt: string, oi: number) => {
                                    const isCorrect = pq.correctAnswer === oi;
                                    const isSelected = projectorSelected === oi;
                                    const answered = projectorSelected !== null;
                                    let bg = '#f8fafc'; let borderCol = '#e2e8f0'; let color = '#1e293b';
                                    let radioBorder = '#94a3b8'; let radioFill = 'transparent';
                                    if (answered) {
                                        if (isCorrect) { bg='#f0fdf4'; borderCol='#4ade80'; color='#166534'; radioBorder='#4ade80'; radioFill='#4ade80'; }
                                        else if (isSelected) { bg='#fef2f2'; borderCol='#f87171'; color='#991b1b'; radioBorder='#f87171'; radioFill='#f87171'; }
                                    } else if (isSelected) { bg='#eff6ff'; borderCol='#3b82f6'; radioBorder='#3b82f6'; radioFill='#3b82f6'; }
                                    return (
                                        <button key={oi}
                                            onClick={() => {
                                                if (answered || projectorAnswered.has(projectorQIdx)) return;
                                                setProjectorSelected(oi);
                                                const newA = new Set(projectorAnswered); newA.add(projectorQIdx); setProjectorAnswered(newA);
                                                if (isCorrect) {
                                                    playSoundCorrect();
                                                    hapticCorrect();
                                                    setProjectorCorrect(c => c + 1);
                                                } else {
                                                    playSoundWrong();
                                                    hapticWrong();
                                                    setProjectorWrong(w => w + 1);
                                                }
                                            }}
                                            style={{ textAlign:'left', padding:'12px 16px', borderRadius:14, border:`1px solid ${borderCol}`, background:bg, color, fontSize:17, fontWeight:500, cursor: answered ? 'default' : 'pointer', display:'flex', alignItems:'center', gap:12, transition:'all 0.15s' }}>
                                            <span style={{ width:22, height:22, borderRadius:'50%', border:`2px solid ${radioBorder}`, background: radioFill, flexShrink:0, display:'flex', alignItems:'center', justifyContent:'center' }}>
                                                {radioFill !== 'transparent' && <span style={{ width:10, height:10, borderRadius:'50%', background:'#fff' }} />}
                                            </span>
                                            <span dangerouslySetInnerHTML={{ __html: renderMathInHtml(opt) }} />
                                        </button>
                                    );
                                })}
                            </div>
                            {pq.explanation && projectorSelected !== null && (
                                <div style={{ fontSize:14, color:'#64748b', marginTop:4 }} dangerouslySetInnerHTML={{ __html: formatExplanationHtml(pq.explanation) }} />
                            )}
                        </div>
                        {/* Nav footer */}
                        {!projectorFocused && (
                            <div style={{ display:'flex', gap:12, padding:'12px 20px', borderTop:'2px solid #e2e8f0', background:'#f8fafc', flexShrink:0, alignItems: 'center' }}>
                                <button onClick={() => { setProjectorQIdx(i => Math.max(0, i-1)); setProjectorSelected(null); playSoundClick(); }} disabled={projectorQIdx === 0}
                                    style={{ flex:1, padding:'12px', borderRadius:12, border:'2px solid #e2e8f0', background:'#fff', fontWeight:800, fontSize:15, cursor: projectorQIdx === 0 ? 'not-allowed' : 'pointer', opacity: projectorQIdx === 0 ? 0.4 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                                    <ChevronLeft size={18} /> Pichla
                                </button>
                                <button
                                    onClick={() => { setProjectorFocused(true); playSoundClick(); }}
                                    title="Focus Mode"
                                    style={{ background:'#f0fdf4', border:'2px solid #bbf7d0', borderRadius:12, color:'#16a34a', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', padding: '12px 14px', flexShrink: 0 }}>
                                    <Maximize2 size={20} />
                                </button>
                                {projectorQIdx < total - 1 ? (
                                    <button onClick={() => { setProjectorQIdx(i => i+1); setProjectorSelected(null); playSoundClick(); }}
                                        style={{ flex:1, padding:'12px', borderRadius:12, border:'none', background:'#1e293b', color:'#fff', fontWeight:800, fontSize:15, cursor:'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                                        Agla <ChevronRight size={18} />
                                    </button>
                                ) : (
                                    <button onClick={closeProjector}
                                        style={{ flex:1, background:'linear-gradient(135deg,#16a34a,#15803d)', color:'#fff', border:'none', borderRadius:12, padding:'12px', fontSize:15, fontWeight:900, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', gap:8, boxShadow:'0 2px 12px rgba(22,163,74,0.35)' }}>
                                        <CheckCircle size={18} /> Submit
                                    </button>
                                )}
                            </div>
                        )}
                        {/* Focus mode floating controls */}
                        {projectorFocused && (
                            <div style={{ position:'absolute', bottom:16, left:'50%', transform:'translateX(-50%)', display:'flex', alignItems:'center', gap:12, zIndex:20 }}>
                                <button
                                    onClick={() => { setProjectorQIdx(i => Math.max(0, i-1)); setProjectorSelected(null); playSoundClick(); }}
                                    disabled={projectorQIdx === 0}
                                    style={{ background: projectorQIdx===0 ? 'rgba(30,41,59,0.4)' : 'rgba(30,41,59,0.85)', color: projectorQIdx===0 ? 'rgba(255,255,255,0.3)' : '#fff', border:'none', borderRadius:10, padding:'10px 20px', fontSize:15, fontWeight:900, cursor: projectorQIdx===0 ? 'not-allowed' : 'pointer', backdropFilter:'blur(6px)', display:'flex', alignItems:'center', gap:6 }}>
                                    <ChevronLeft size={18} /> Pichla
                                </button>
                                <button
                                    onClick={() => { setProjectorFocused(false); playSoundClick(); }}
                                    style={{ background:'rgba(239,68,68,0.9)', color:'#fff', border:'2px solid #fca5a5', borderRadius:10, padding:'10px 14px', fontSize:15, fontWeight:900, cursor:'pointer', backdropFilter:'blur(6px)', display:'flex', alignItems:'center' }}>
                                    <Minimize2 size={16} />
                                </button>
                                <button
                                    onClick={() => {
                                        if (projectorQIdx < total - 1) {
                                            setProjectorQIdx(i => i+1); setProjectorSelected(null);
                                            playSoundClick();
                                        } else {
                                            closeProjector();
                                        }
                                    }}
                                    style={{ background: 'rgba(30,41,59,0.85)', color: '#fff', border:'none', borderRadius:10, padding:'10px 20px', fontSize:15, fontWeight:900, cursor: 'pointer', backdropFilter:'blur(6px)', display:'flex', alignItems:'center', gap:6 }}>
                                    {projectorQIdx < total - 1 ? (
                                        <>Agla <ChevronRight size={18} /></>
                                    ) : (
                                        <><CheckCircle size={18} /> Submit</>
                                    )}
                                </button>
                            </div>
                        )}
                    </div>
                );
            })(), document.body)}
        </div>
    );
};
