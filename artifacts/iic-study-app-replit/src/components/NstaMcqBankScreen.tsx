import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Shuffle,
  Search,
  X,
  Clock,
  Trophy,
  RotateCcw,
  CheckCircle2,
  XCircle,
  Loader2,
  BookOpen,
} from 'lucide-react';
import type { User, SystemSettings, MCQItem } from '../types';
import {
  loadBankManifest,
  tupleToMcqItem,
  deriveCleanLessonTitle,
  matchesBoardLanguage,
  type QuestionBankManifest,
  type SubjectQuestionBankPayload,
} from '../services/defaultQuestionBank';
import { recordAttempt, applyInitialSchedule, bucketKey, getAllBuckets } from '../utils/revisionTrackerV2';
import { syncAllRevisionBuckets } from '../utils/revisionFirebase';
import { playSoundClick } from '../utils/soundEffects';
import { renderMathInHtml } from '../utils/mathUtils';
import McqPracticeCard from './McqPracticeCard';
import McqQuestionNavigator from './McqQuestionNavigator';

type LangFilter = 'ALL' | 'HI' | 'EN';
type SourceFilter = 'ALL' | 'CORE' | 'NCERT';

interface UnifiedSubjectDef {
  id: string;
  name: string;
  hindiName: string;
  compKeys: string[]; // suffix after competition_
  schoolKeys: string[]; // suffix after (cbse|bseb)_c{6..12}_
  order: number;
}

interface BankLessonItem {
  id: string;
  subjectId: string;
  subjectName: string;
  title: string;
  source: 'CORE' | 'NCERT';
  lang: 'HI' | 'EN';
  items: MCQItem[];
}

interface QuizSession {
  title: string;
  subjectId: string;
  subjectName: string;
  chapterId: string;
  questions: MCQItem[];
}

const UNIFIED_SUBJECTS: UnifiedSubjectDef[] = [
  { id: 'physics', name: 'Physics', hindiName: 'भौतिक विज्ञान', compKeys: ['physics'], schoolKeys: ['physics'], order: 1 },
  { id: 'chemistry', name: 'Chemistry', hindiName: 'रसायन विज्ञान', compKeys: ['chemistry'], schoolKeys: ['chemistry'], order: 2 },
  { id: 'biology', name: 'Biology', hindiName: 'जीव विज्ञान', compKeys: ['biology'], schoolKeys: ['biology'], order: 3 },
  { id: 'science_technology', name: 'Science & Tech', hindiName: 'विज्ञान एवं प्रौद्योगिकी', compKeys: ['science_technology'], schoolKeys: [], order: 4 },
  { id: 'history', name: 'History', hindiName: 'भारतीय इतिहास', compKeys: ['history'], schoolKeys: ['history'], order: 5 },
  { id: 'polity', name: 'Polity', hindiName: 'भारतीय संविधान', compKeys: ['polity'], schoolKeys: ['polity'], order: 6 },
  { id: 'geography', name: 'Geography', hindiName: 'भारत का भूगोल', compKeys: ['geography'], schoolKeys: ['geography'], order: 7 },
  { id: 'economics', name: 'Economics', hindiName: 'अर्थशास्त्र', compKeys: ['economics'], schoolKeys: ['economics'], order: 8 },
  { id: 'mathematics', name: 'Mathematics', hindiName: 'गणित एवं अभिक्षमता', compKeys: ['aptitude_math'], schoolKeys: ['mathematics'], order: 9 },
  { id: 'reasoning', name: 'Reasoning', hindiName: 'तर्कशक्ति', compKeys: ['reasoning'], schoolKeys: [], order: 10 },
  { id: 'computer', name: 'Computer', hindiName: 'कंप्यूटर', compKeys: ['computer'], schoolKeys: ['computer'], order: 11 },
  { id: 'environment_ecology', name: 'Environment', hindiName: 'पर्यावरण एवं पारिस्थितिकी', compKeys: ['environment_ecology'], schoolKeys: [], order: 12 },
  { id: 'bihar_special', name: 'Bihar Special', hindiName: 'बिहार विशेष', compKeys: ['bihar_special'], schoolKeys: [], order: 13 },
  { id: 'world_history', name: 'World History', hindiName: 'विश्व इतिहास', compKeys: ['world_history'], schoolKeys: [], order: 14 },
  { id: 'world_geography', name: 'World Geography', hindiName: 'विश्व भूगोल', compKeys: ['world_geography'], schoolKeys: [], order: 15 },
  { id: 'art_culture', name: 'Art & Culture', hindiName: 'कला एवं संस्कृति', compKeys: ['art_culture'], schoolKeys: [], order: 16 },
  { id: 'sports', name: 'Sports', hindiName: 'खेलकूद', compKeys: ['sports'], schoolKeys: [], order: 17 },
  { id: 'hindi_grammar', name: 'Hindi Grammar', hindiName: 'हिंदी व्याकरण', compKeys: ['hindi_grammar'], schoolKeys: ['hindi'], order: 18 },
  { id: 'miscellaneous', name: 'Miscellaneous', hindiName: 'विविध', compKeys: ['miscellaneous'], schoolKeys: [], order: 19 },
];

const _filePayloadCache = new Map<string, SubjectQuestionBankPayload | null>();

function normalizeQuestionKey(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/<[^>]+>/g, ' ')
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanDisplayTitle(raw: string): string {
  return String(raw || '')
    .replace(/^\[COMPETITION\]\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function matchFileToSubject(fileKey: string): { subjectId: string; source: 'CORE' | 'NCERT'; lang: 'HI' | 'EN' } | null {
  if (fileKey.startsWith('competition_')) {
    const rawSub = fileKey.slice('competition_'.length);
    const def = UNIFIED_SUBJECTS.find((s) => s.compKeys.includes(rawSub));
    if (!def) return null;
    return { subjectId: def.id, source: 'CORE', lang: 'HI' };
  }
  const m = fileKey.match(/^(bseb|cbse)_c(\d+)_(.+)$/);
  if (!m) return null;
  const board = m[1];
  const cls = parseInt(m[2], 10);
  const rawSub = m[3];
  if (cls < 6 || cls > 12) return null;
  const def = UNIFIED_SUBJECTS.find((s) => s.schoolKeys.includes(rawSub));
  if (!def) return null;
  return { subjectId: def.id, source: 'NCERT', lang: board === 'bseb' ? 'HI' : 'EN' };
}

function matchLessonKeyToFile(lessonKey: string, files: string[]): string | null {
  // Manifest counts keys look like comp_his_16 or bseb_c10_bio_6 or cbse_c9_math_3
  if (lessonKey.startsWith('comp_')) {
    const prefixMap: Record<string, string> = {
      comp_am_: 'competition_aptitude_math',
      comp_art_: 'competition_art_culture',
      comp_bih_: 'competition_bihar_special',
      comp_bio_: 'competition_biology',
      comp_che_: 'competition_chemistry',
      comp_comp_: 'competition_computer',
      comp_eco_: 'competition_economics',
      comp_env_: 'competition_environment_ecology',
      comp_geo_: 'competition_geography',
      comp_hg_: 'competition_hindi_grammar',
      comp_his_: 'competition_history',
      comp_misc_: 'competition_miscellaneous',
      comp_phy_: 'competition_physics',
      comp_pol_: 'competition_polity',
      comp_reas_: 'competition_reasoning',
      comp_st_: 'competition_science_technology',
      comp_sp_: 'competition_sports',
      comp_wg_: 'competition_world_geography',
      comp_wh_: 'competition_world_history',
    };
    for (const [pfx, file] of Object.entries(prefixMap)) {
      if (lessonKey.startsWith(pfx) && files.includes(file)) return file;
    }
    return null;
  }
  // Matches bseb_c10_bio_6, cbse_c9_math_3, bseb_c11_hin_mixed, and short CBSE keys like c9_phy_5 or c11_bst_mixed
  const m = lessonKey.match(/^(?:(bseb|cbse)_)?c(\d+)_([a-z]+)_/);
  if (!m) return null;
  const [, rawBoard, cls, abbr] = m;
  const board = rawBoard || 'cbse';
  const abbrMap: Record<string, string> = {
    acc: 'accountancy',
    bio: 'biology',
    bst: 'business_studies',
    che: 'chemistry',
    comp: 'computer',
    eco: 'economics',
    eng: 'english',
    geo: 'geography',
    hin: 'hindi',
    his: 'history',
    math: 'mathematics',
    phy: 'physics',
    pol: 'polity',
    san: 'sanskrit',
  };
  const full = abbrMap[abbr];
  if (!full) return null;
  const candidate = `${board}_c${cls}_${full}`;
  return files.includes(candidate) ? candidate : null;
}

async function fetchBankFile(fileKey: string): Promise<SubjectQuestionBankPayload | null> {
  if (_filePayloadCache.has(fileKey)) {
    return _filePayloadCache.get(fileKey) ?? null;
  }
  try {
    const res = await fetch(`/data/mcq-bank/${fileKey}.json`);
    if (!res.ok) {
      _filePayloadCache.set(fileKey, null);
      return null;
    }
    const data = (await res.json()) as SubjectQuestionBankPayload;
    _filePayloadCache.set(fileKey, data);
    return data;
  } catch {
    _filePayloadCache.set(fileKey, null);
    return null;
  }
}

interface Props {
  user: User;
  settings?: SystemSettings | null;
  onBack: () => void;
  onUpdateUser?: (u: User) => void;
}

export const NstaMcqBankScreen: React.FC<Props> = ({ user, settings, onBack, onUpdateUser }) => {
  const [manifest, setManifest] = useState<QuestionBankManifest | null>(null);
  const [loadingManifest, setLoadingManifest] = useState(true);
  const [langFilter, setLangFilter] = useState<LangFilter>('HI');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('ALL');

  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(null);
  const [subjectLessons, setSubjectLessons] = useState<BankLessonItem[]>([]);
  const [loadingSubject, setLoadingSubject] = useState(false);
  const [loadingMix, setLoadingMix] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Active quiz session state (no live right/wrong reveal, no 50:50, option change allowed)
  const [session, setSession] = useState<QuizSession | null>(null);
  const [qIndex, setQIndex] = useState(0);
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  const [bookmarks, setBookmarks] = useState<Set<number>>(new Set());
  const [showNavigator, setShowNavigator] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [submitted, setSubmitted] = useState(false);
  const [reviewFilter, setReviewFilter] = useState<'ALL' | 'CORRECT' | 'WRONG' | 'SKIPPED'>('ALL');

  useEffect(() => {
    let active = true;
    loadBankManifest()
      .then((m) => {
        if (active) setManifest(m);
      })
      .finally(() => {
        if (active) setLoadingManifest(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Quiz timer
  useEffect(() => {
    if (!session || submitted) return;
    const t = window.setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [session, submitted]);

  // Compute fast subject metadata from manifest
  const subjectCards = useMemo(() => {
    if (!manifest) return [];
    const fileSet = new Set(manifest.files);
    const statsMap: Record<string, { coreQs: number; ncertHiQs: number; ncertEnQs: number; lessons: number; files: string[] }> = {};
    UNIFIED_SUBJECTS.forEach((s) => {
      statsMap[s.id] = { coreQs: 0, ncertHiQs: 0, ncertEnQs: 0, lessons: 0, files: [] };
    });

    manifest.files.forEach((fk) => {
      const m = matchFileToSubject(fk);
      if (m && statsMap[m.subjectId]) {
        statsMap[m.subjectId].files.push(fk);
      }
    });

    Object.entries(manifest.counts || {}).forEach(([lessonKey, cnt]) => {
      const file = matchLessonKeyToFile(lessonKey, manifest.files);
      if (!file || !fileSet.has(file)) return;
      const m = matchFileToSubject(file);
      if (!m || !statsMap[m.subjectId]) return;
      const st = statsMap[m.subjectId];
      st.lessons += 1;
      if (m.source === 'CORE') st.coreQs += Number(cnt) || 0;
      else if (m.lang === 'HI') st.ncertHiQs += Number(cnt) || 0;
      else st.ncertEnQs += Number(cnt) || 0;
    });

    return UNIFIED_SUBJECTS.map((def) => {
      const st = statsMap[def.id];
      const visibleQs =
        (sourceFilter !== 'NCERT' && langFilter !== 'EN' ? st.coreQs : 0) +
        (sourceFilter !== 'CORE' && langFilter !== 'EN' ? st.ncertHiQs : 0) +
        (sourceFilter !== 'CORE' && langFilter !== 'HI' ? st.ncertEnQs : 0);
      return {
        ...def,
        ...st,
        visibleQs,
      };
    }).filter((s) => s.files.length > 0 && s.visibleQs > 0);
  }, [manifest, langFilter, sourceFilter]);

  const selectedSubject = useMemo(
    () => UNIFIED_SUBJECTS.find((s) => s.id === selectedSubjectId) || null,
    [selectedSubjectId]
  );

  // Lazy-load all JSON files for the selected subject
  const loadSubject = useCallback(
    async (subjectId: string) => {
      if (!manifest) return;
      setLoadingSubject(true);
      setSubjectLessons([]);
      try {
        const matchedFiles = manifest.files.filter((fk) => {
          const m = matchFileToSubject(fk);
          return m && m.subjectId === subjectId;
        });

        const payloads = await Promise.all(
          matchedFiles.map(async (fk) => ({ fk, meta: matchFileToSubject(fk)!, data: await fetchBankFile(fk) }))
        );

        const def = UNIFIED_SUBJECTS.find((s) => s.id === subjectId);
        const subjectName = def?.name || subjectId;
        const collected: BankLessonItem[] = [];
        const seenTitle = new Set<string>();

        // Core competition lessons first, then NCERT lessons sorted naturally
        payloads.sort((a, b) => {
          if (a.meta.source !== b.meta.source) return a.meta.source === 'CORE' ? -1 : 1;
          return a.fk.localeCompare(b.fk);
        });

        for (const entry of payloads) {
          const { meta, data } = entry;
          if (!data || !data.lessons) continue;
          const sortedEntries = Object.entries(data.lessons).sort(([a], [b]) => {
            const aMixed = a.endsWith('_mixed');
            const bMixed = b.endsWith('_mixed');
            if (aMixed !== bMixed) return aMixed ? 1 : -1;
            const ma = a.match(/(\d+)([a-z])?$/i);
            const mb = b.match(/(\d+)([a-z])?$/i);
            const na = ma ? parseInt(ma[1], 10) : 999;
            const nb = mb ? parseInt(mb[1], 10) : 999;
            if (na !== nb) return na - nb;
            return a.localeCompare(b);
          });

          for (const [lessonId, tuples] of sortedEntries) {
            if (lessonId.startsWith('_') || !Array.isArray(tuples) || tuples.length === 0) continue;
            const effLangBoard = data.board === 'competition' ? 'COMPETITION' : data.board;
            const items: MCQItem[] = [];
            const seenQ = new Set<string>();
            tuples.forEach((t, idx) => {
              const item = tupleToMcqItem(t, lessonId, data.board, String(data.classLevel), data.subjectId, idx);
              if (!item) return;
              if (!matchesBoardLanguage(item.question, effLangBoard, data.subjectId)) return;
              const qKey = normalizeQuestionKey(item.question);
              if (!qKey || seenQ.has(qKey)) return;
              seenQ.add(qKey);
              items.push(item);
            });
            if (items.length === 0) continue;

            const rawTitle = lessonId.endsWith('_mixed')
              ? (data.board === 'cbse' ? 'General & Mixed Practice' : 'विविध एवं मिश्रित अभ्यास (Mixed)')
              : deriveCleanLessonTitle(
                  lessonId,
                  data.board,
                  String(data.classLevel),
                  data.subjectId,
                  tuples
                );
            const cleanTitle = cleanDisplayTitle(rawTitle);
            // If exact same title+source+lang already exists, append distinct counter cleanly
            let displayTitle = cleanTitle;
            const titleKey = `${meta.source}|${meta.lang}|${cleanTitle.toLowerCase()}`;
            if (seenTitle.has(titleKey)) {
              displayTitle = `${cleanTitle} (Set)`;
            }
            seenTitle.add(titleKey);

            collected.push({
              id: lessonId,
              subjectId,
              subjectName,
              title: displayTitle,
              source: meta.source,
              lang: meta.lang,
              items,
            });
          }
        }

        setSubjectLessons(collected);
      } finally {
        setLoadingSubject(false);
      }
    },
    [manifest]
  );

  const openSubject = (subjectId: string) => {
    playSoundClick();
    setSelectedSubjectId(subjectId);
    setSearchQuery('');
    setShowSearch(false);
    loadSubject(subjectId);
  };

  // Filtered lessons inside selected subject
  const visibleLessons = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return subjectLessons.filter((l) => {
      if (langFilter !== 'ALL' && l.lang !== langFilter) return false;
      if (sourceFilter !== 'ALL' && l.source !== sourceFilter) return false;
      if (q && !l.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [subjectLessons, langFilter, sourceFilter, searchQuery]);

  const startSession = (title: string, subjectId: string, subjectName: string, chapterId: string, questions: MCQItem[]) => {
    if (questions.length === 0) return;
    playSoundClick();
    setSession({ title, subjectId, subjectName, chapterId, questions });
    setQIndex(0);
    setAnswers(new Array(questions.length).fill(null));
    setBookmarks(new Set());
    setShowNavigator(false);
    setElapsedSeconds(0);
    setSubmitted(false);
    setReviewFilter('ALL');
  };

  // Deduplicated Subject Mix MCQ
  const startSubjectMix = (count: number) => {
    if (!selectedSubject) return;
    const seen = new Set<string>();
    const pool: MCQItem[] = [];
    for (const lesson of visibleLessons) {
      for (const item of lesson.items) {
        const key = normalizeQuestionKey(item.question);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        pool.push({ ...item, topic: lesson.title });
      }
    }
    const picked = shuffleArray(pool).slice(0, Math.min(count, pool.length));
    startSession(
      `${selectedSubject.name} Mix (${picked.length})`,
      selectedSubject.id,
      selectedSubject.name,
      `nsta_mix_${selectedSubject.id}`,
      picked
    );
  };

  // Deduplicated All-Subject Mix MCQ (fast sample across core + NCERT matching filters)
  const startAllSubjectMix = async (count: number) => {
    if (!manifest) return;
    setLoadingMix(true);
    try {
      const candidateFiles = manifest.files.filter((fk) => {
        const m = matchFileToSubject(fk);
        if (!m) return false;
        if (sourceFilter !== 'ALL' && m.source !== sourceFilter) return false;
        if (langFilter !== 'ALL' && m.lang !== langFilter) return false;
        return true;
      });
      // Sample up to 14 files across subjects so mix loads rapidly on mobile
      const chosen = shuffleArray(candidateFiles).slice(0, 14);
      const payloads = await Promise.all(chosen.map((fk) => fetchBankFile(fk)));
      const seen = new Set<string>();
      const pool: MCQItem[] = [];
      payloads.forEach((data, idx) => {
        if (!data || !data.lessons) return;
        const fk = chosen[idx];
        const meta = matchFileToSubject(fk);
        const def = UNIFIED_SUBJECTS.find((s) => s.id === meta?.subjectId);
        const effLangBoard = data.board === 'competition' ? 'COMPETITION' : data.board;
        Object.entries(data.lessons).forEach(([lessonId, tuples]) => {
          if (lessonId.startsWith('_') || !Array.isArray(tuples)) return;
          tuples.forEach((t, ti) => {
            const item = tupleToMcqItem(t, lessonId, data.board, String(data.classLevel), data.subjectId, ti);
            if (!item) return;
            if (!matchesBoardLanguage(item.question, effLangBoard, data.subjectId)) return;
            const key = normalizeQuestionKey(item.question);
            if (!key || seen.has(key)) return;
            seen.add(key);
            pool.push({
              ...item,
              topic: def?.name || cleanDisplayTitle(deriveCleanLessonTitle(lessonId, data.board, String(data.classLevel), data.subjectId, tuples)),
            });
          });
        });
      });
      const picked = shuffleArray(pool).slice(0, Math.min(count, pool.length));
      startSession(`All-Subject Mix (${picked.length})`, 'miscellaneous', 'NSTA MCQ Bank', 'nsta_all_mix', picked);
    } finally {
      setLoadingMix(false);
    }
  };

  // Option select: allows changing freely, always neutral click sound (no cheating leak!)
  const handleSelectOption = (optIdx: number) => {
    if (submitted) return;
    if (answers[qIndex] === optIdx) return;
    playSoundClick();
    setAnswers((prev) => {
      const next = [...prev];
      next[qIndex] = optIdx;
      return next;
    });
  };

  const handleSubmitSession = () => {
    if (!session) return;
    const answeredCount = answers.filter((a) => a !== null && a !== undefined).length;
    if (answeredCount === 0) return;
    playSoundClick();
    setSubmitted(true);
    setShowNavigator(false);

    // Sync wrong & attempted questions directly into Revision Hub Lite tracker (zero duplication)
    try {
      const topicMap: Record<string, { questions: MCQItem[]; answers: (number | null)[] }> = {};
      session.questions.forEach((q, i) => {
        if (answers[i] === null || answers[i] === undefined) return;
        const topic = String(q.topic || session.title || 'General').trim();
        if (!topicMap[topic]) topicMap[topic] = { questions: [], answers: [] };
        topicMap[topic].questions.push(q);
        topicMap[topic].answers.push(answers[i]);
      });

      const revCfg = (settings as any)?.revisionConfig;
      Object.entries(topicMap).forEach(([topic, bucketData]) => {
        try {
          recordAttempt({
            subjectId: session.subjectId,
            subjectName: session.subjectName,
            chapterId: session.chapterId,
            chapterTitle: session.title,
            pageKey: session.chapterId,
            questions: bucketData.questions as any,
            userAnswers: bucketData.answers,
          });
          const correct = bucketData.answers.filter((a, idx) => a !== null && a === bucketData.questions[idx].correctAnswer).length;
          const accuracy = bucketData.questions.length > 0 ? correct / bucketData.questions.length : 0;
          const bk = bucketKey(session.subjectId, session.chapterId, session.chapterId, topic);
          applyInitialSchedule(bk, accuracy, revCfg);
        } catch {}
      });

      // Fire-and-forget Firebase sync
      if (user?.id) {
        const allBuckets = getAllBuckets();
        const bucketMap: Record<string, any> = {};
        allBuckets.forEach((b: any) => {
          const k = `${b.subjectId}::${b.chapterId}::${b.pageKey}::${b.topic}`;
          bucketMap[k] = b;
        });
        syncAllRevisionBuckets(user.id, bucketMap);
      }

      // Append lightweight history entry if parent allows user updates
      if (onUpdateUser && user?.id) {
        const totalCorrect = session.questions.reduce(
          (acc, q, i) => acc + (answers[i] !== null && answers[i] === q.correctAnswer ? 1 : 0),
          0
        );
        const entry = {
          id: `nstabank-${Date.now()}`,
          testId: `nstabank-${Date.now()}`,
          chapterId: session.chapterId,
          chapterTitle: session.title,
          subjectId: session.subjectId,
          subjectName: session.subjectName,
          userId: user.id,
          date: new Date().toISOString(),
          totalQuestions: answeredCount,
          correctCount: totalCorrect,
          wrongCount: answeredCount - totalCorrect,
          score: totalCorrect,
          totalTimeSeconds: elapsedSeconds,
          averageTimePerQuestion: answeredCount > 0 ? Math.round(elapsedSeconds / answeredCount) : 0,
          performanceTag: totalCorrect / answeredCount >= 0.8 ? 'EXCELLENT' : totalCorrect / answeredCount >= 0.5 ? 'GOOD' : 'NEEDS_IMPROVEMENT',
          type: 'REVISION_MCQ',
        };
        const prevHistory = Array.isArray((user as any).mcqHistory) ? (user as any).mcqHistory : [];
        onUpdateUser({ ...user, mcqHistory: [entry, ...prevHistory].slice(0, 120) } as User);
      }
    } catch {}
  };

  const handleBackClick = () => {
    playSoundClick();
    if (session) {
      setSession(null);
      setSubmitted(false);
      return;
    }
    if (selectedSubjectId) {
      setSelectedSubjectId(null);
      setSubjectLessons([]);
      setSearchQuery('');
      setShowSearch(false);
      return;
    }
    onBack();
  };

  const formatTime = (s: number) =>
    `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  // Results summary
  const summary = useMemo(() => {
    if (!session || !submitted) return null;
    let correct = 0;
    let wrong = 0;
    let skipped = 0;
    session.questions.forEach((q, i) => {
      const a = answers[i];
      if (a === null || a === undefined) skipped++;
      else if (a === q.correctAnswer) correct++;
      else wrong++;
    });
    const total = session.questions.length;
    const pct = total > 0 ? Math.round((correct / total) * 100) : 0;
    return { correct, wrong, skipped, total, pct };
  }, [session, submitted, answers]);

  const totalVisibleMixPool = useMemo(() => {
    const seen = new Set<string>();
    visibleLessons.forEach((l) => l.items.forEach((it) => seen.add(normalizeQuestionKey(it.question))));
    return seen.size;
  }, [visibleLessons]);

  const currentQ = session ? session.questions[qIndex] : null;
  const answeredCount = answers.filter((a) => a !== null && a !== undefined).length;

  return (
    <div className="fixed inset-0 z-[999998] flex flex-col bg-white text-slate-900" style={{ height: '100dvh' }}>
      {/* ── Compact Single-Row Top Bar (~48px) ── */}
      <header className="flex items-center gap-2 px-3 h-12 bg-white border-b border-slate-200/80 shrink-0">
        <button
          type="button"
          onClick={handleBackClick}
          className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 active:scale-95 flex items-center justify-center shrink-0 transition"
          aria-label="Back"
        >
          <ArrowLeft size={16} className="text-slate-700" />
        </button>

        <div className="flex-1 min-w-0">
          <h1 className="text-sm font-black text-slate-900 truncate leading-tight">
            {session ? session.title : selectedSubject ? selectedSubject.name : 'NSTA MCQ Bank'}
          </h1>
          {session && !submitted && (
            <p className="text-[10px] text-slate-500 leading-none mt-0.5 tabular-nums">
              Q {qIndex + 1}/{session.questions.length} · {answeredCount} answered
            </p>
          )}
        </div>

        {/* Right slot: Language toggle when browsing, navigator button during quiz */}
        {!session ? (
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200/80 shrink-0">
            {(['HI', 'EN', 'ALL'] as LangFilter[]).map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => {
                  playSoundClick();
                  setLangFilter(lang);
                }}
                className={`px-2 py-1 rounded-md text-[10px] font-bold transition whitespace-nowrap ${
                  langFilter === lang ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {lang === 'ALL' ? 'All' : lang}
              </button>
            ))}
          </div>
        ) : !submitted ? (
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="inline-flex items-center gap-1 text-[11px] font-mono font-bold text-slate-700 bg-slate-100 px-2 py-1 rounded-lg tabular-nums">
              <Clock size={11} className="text-slate-500" />
              {formatTime(elapsedSeconds)}
            </span>
            <button
              type="button"
              onClick={() => setShowNavigator((v) => !v)}
              className="h-8 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700"
            >
              Grid
            </button>
          </div>
        ) : null}
      </header>

      {/* ── Body ── */}
      <main className="flex-1 overflow-y-auto bg-slate-50/40">
        {/* ══ 1. ACTIVE QUIZ SESSION ══ */}
        {session && !submitted && currentQ && (
          <div className="p-3 max-w-xl mx-auto space-y-3 pb-36">
            {showNavigator && (
              <div className="p-2.5 rounded-xl bg-white border border-slate-200">
                <McqQuestionNavigator
                  total={session.questions.length}
                  currentIndex={qIndex}
                  answers={answers.reduce((acc: Record<number, number>, val, idx) => {
                    if (val !== null && val !== undefined) acc[idx] = val;
                    return acc;
                  }, {})}
                  skipped={new Set()}
                  onJump={(idx) => {
                    setQIndex(idx);
                    setShowNavigator(false);
                    playSoundClick();
                  }}
                />
              </div>
            )}

            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 px-0.5 tabular-nums">
              <span className="truncate">{currentQ.topic || session.subjectName}</span>
              <span className="shrink-0 ml-2">
                {qIndex + 1}/{session.questions.length}
              </span>
            </div>

            <McqPracticeCard
              q={currentQ}
              questionNumber={qIndex + 1}
              selectedOption={answers[qIndex] ?? null}
              answered={answers[qIndex] !== null && answers[qIndex] !== undefined}
              onSelect={handleSelectOption}
              isBookmarked={bookmarks.has(qIndex)}
              onToggleBookmark={() => {
                setBookmarks((prev) => {
                  const next = new Set(prev);
                  if (next.has(qIndex)) next.delete(qIndex);
                  else next.add(qIndex);
                  return next;
                });
                playSoundClick();
              }}
            />

            {/* Fixed bottom navigation bar */}
            <div className="fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 px-3 py-2.5">
              <div className="max-w-xl mx-auto space-y-2">
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={qIndex === 0}
                    onClick={() => {
                      if (qIndex > 0) setQIndex((i) => i - 1);
                      playSoundClick();
                    }}
                    className="h-10 px-4 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-bold disabled:opacity-35 active:scale-[0.98] transition"
                  >
                    Pichla
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      playSoundClick();
                      if (qIndex < session.questions.length - 1) setQIndex((i) => i + 1);
                      else handleSubmitSession();
                    }}
                    className="flex-1 h-10 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold active:scale-[0.98] transition"
                  >
                    {qIndex < session.questions.length - 1 ? 'Agla' : 'Finish & Submit'}
                  </button>
                </div>
                <button
                  type="button"
                  disabled={answeredCount === 0}
                  onClick={handleSubmitSession}
                  className={`w-full h-9 rounded-xl text-xs font-bold transition ${
                    answeredCount > 0
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white active:scale-[0.99]'
                      : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                  }`}
                >
                  {answeredCount > 0
                    ? `Submit (${answeredCount}/${session.questions.length})`
                    : 'Ek option chunein'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ══ 2. RESULTS & FULL EXPLANATION REVIEW ══ */}
        {session && submitted && summary && (
          <div className="p-3 max-w-2xl mx-auto space-y-3 pb-10">
            <div className="rounded-xl bg-white border border-slate-200 p-4 text-center space-y-2">
              <Trophy size={26} className="mx-auto text-indigo-600" />
              <p className="text-lg font-black text-slate-900 tabular-nums">
                {summary.correct} / {summary.total} ({summary.pct}%)
              </p>
              <div className="flex items-center justify-center gap-2 text-xs text-slate-600 tabular-nums">
                <span className="font-semibold text-emerald-700">{summary.correct} Sahi</span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="font-semibold text-rose-700">{summary.wrong} Galat</span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span>{summary.skipped} Skipped</span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span>{formatTime(elapsedSeconds)}</span>
              </div>
              {summary.wrong > 0 && (
                <p className="text-[11px] text-slate-500">
                  Galat sawaal automatically Revision Hub Lite me add kar diye gaye hain.
                </p>
              )}
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => startSession(session.title, session.subjectId, session.subjectName, session.chapterId, session.questions)}
                  className="h-9 px-3.5 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <RotateCcw size={13} /> Reattempt
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSession(null);
                    setSubmitted(false);
                  }}
                  className="h-9 px-3.5 rounded-lg bg-slate-900 text-white text-xs font-bold"
                >
                  Wapas Lessons
                </button>
              </div>
            </div>

            {/* Filter tabs */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {([
                { id: 'ALL', label: `All (${summary.total})` },
                { id: 'WRONG', label: `Galat (${summary.wrong})` },
                { id: 'CORRECT', label: `Sahi (${summary.correct})` },
                { id: 'SKIPPED', label: `Skipped (${summary.skipped})` },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setReviewFilter(tab.id)}
                  className={`h-8 px-3 rounded-lg text-xs font-bold whitespace-nowrap border transition tabular-nums ${
                    reviewFilter === tab.id
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-white border-slate-200 text-slate-600'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="space-y-2.5">
              {session.questions.map((q, idx) => {
                const picked = answers[idx];
                const isSkipped = picked === null || picked === undefined;
                const isCorrect = !isSkipped && picked === q.correctAnswer;
                const isWrong = !isSkipped && !isCorrect;
                if (reviewFilter === 'CORRECT' && !isCorrect) return null;
                if (reviewFilter === 'WRONG' && !isWrong) return null;
                if (reviewFilter === 'SKIPPED' && !isSkipped) return null;
                return (
                  <div key={q.id || idx} className="p-3 rounded-xl bg-white border border-slate-200 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-slate-900 tabular-nums">Q{idx + 1}.</span>
                      <span className={`font-semibold inline-flex items-center gap-1 ${isCorrect ? 'text-emerald-700' : isWrong ? 'text-rose-700' : 'text-slate-500'}`}>
                        {isCorrect ? <><CheckCircle2 size={13} /> Sahi</> : isWrong ? <><XCircle size={13} /> Galat</> : 'Skipped'}
                      </span>
                    </div>
                    <p
                      className="text-sm font-semibold text-slate-800 leading-relaxed"
                      dangerouslySetInnerHTML={{ __html: renderMathInHtml(q.question) }}
                    />
                    <div className="space-y-1 text-xs">
                      {(q.options || []).map((opt, oi) => {
                        const isAns = oi === q.correctAnswer;
                        const isPick = oi === picked;
                        const cls = isAns
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-semibold'
                          : isPick
                          ? 'bg-rose-50 border-rose-300 text-rose-900'
                          : 'bg-slate-50 border-slate-100 text-slate-600';
                        return (
                          <div key={oi} className={`px-2.5 py-1.5 rounded-lg border ${cls}`}>
                            <span className="font-bold mr-1.5">{String.fromCharCode(65 + oi)}.</span>
                            <span dangerouslySetInnerHTML={{ __html: renderMathInHtml(opt) }} />
                          </div>
                        );
                      })}
                    </div>
                    {q.explanation && (
                      <div className="pt-2 border-t border-slate-100 text-xs text-slate-600 leading-relaxed">
                        <strong className="text-slate-800">Explanation: </strong>
                        <span dangerouslySetInnerHTML={{ __html: renderMathInHtml(q.explanation) }} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ══ 3. SUBJECTS LIST (NO CLASS PICKER) ══ */}
        {!session && !selectedSubjectId && (
          <div className="p-3 max-w-3xl mx-auto space-y-2.5 pb-10">
            {/* Compact Source Filter + All-Subject Mix strip */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200/80">
                {([
                  { id: 'ALL', label: 'All' },
                  { id: 'CORE', label: 'Core' },
                  { id: 'NCERT', label: 'NCERT' },
                ] as const).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      playSoundClick();
                      setSourceFilter(s.id);
                    }}
                    className={`h-7 px-2.5 rounded-md text-[11px] font-bold transition whitespace-nowrap ${
                      sourceFilter === s.id ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                {[25, 50, 100].map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    disabled={loadingMix || loadingManifest}
                    onClick={() => startAllSubjectMix(cnt)}
                    className="h-8 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-[11px] font-bold inline-flex items-center gap-1 active:scale-95 transition whitespace-nowrap tabular-nums"
                  >
                    {loadingMix ? <Loader2 size={11} className="animate-spin" /> : <Shuffle size={11} />}
                    <span>Mix {cnt}</span>
                  </button>
                ))}
              </div>
            </div>

            {loadingManifest ? (
              <div className="py-12 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                <Loader2 size={15} className="animate-spin" /> Loading MCQ Bank…
              </div>
            ) : subjectCards.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">
                Is filter ke liye koi subject nahi mila.
              </div>
            ) : (
              <div className="divide-y divide-slate-200/70 rounded-xl border border-slate-200 bg-white overflow-hidden">
                {subjectCards.map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => openSubject(sub.id)}
                    className="w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 active:bg-slate-100 transition"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {langFilter === 'EN' ? sub.name : sub.hindiName}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                        {sub.visibleQs.toLocaleString()} Qs · {sub.lessons} lessons
                      </p>
                    </div>
                    <ChevronRight size={16} className="text-slate-400 shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ══ 4. UNIFIED LESSONS LIST (Core + Class 6–12 combined, NO Class label) ══ */}
        {!session && selectedSubjectId && (
          <div className="p-3 max-w-3xl mx-auto space-y-2.5 pb-10">
            {/* Compact controls row: Source toggle + Mix buttons + Search toggle */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200/80">
                {([
                  { id: 'ALL', label: 'All' },
                  { id: 'CORE', label: 'Core' },
                  { id: 'NCERT', label: 'NCERT' },
                ] as const).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      playSoundClick();
                      setSourceFilter(s.id);
                    }}
                    className={`h-7 px-2.5 rounded-md text-[11px] font-bold transition whitespace-nowrap ${
                      sourceFilter === s.id ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                {totalVisibleMixPool > 0 &&
                  [25, 50, 100].map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => startSubjectMix(cnt)}
                      className="h-8 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold inline-flex items-center gap-1 active:scale-95 transition whitespace-nowrap tabular-nums"
                    >
                      <Shuffle size={11} />
                      <span>{Math.min(cnt, totalVisibleMixPool)}</span>
                    </button>
                  ))}
                <button
                  type="button"
                  onClick={() => {
                    setShowSearch((v) => !v);
                    if (showSearch) setSearchQuery('');
                  }}
                  className={`w-8 h-8 rounded-lg border flex items-center justify-center transition ${
                    showSearch ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white border-slate-200 text-slate-600'
                  }`}
                  aria-label="Search lessons"
                >
                  <Search size={14} />
                </button>
              </div>
            </div>

            {showSearch && (
              <div className="relative">
                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search lesson..."
                  className="w-full h-9 pl-8 pr-8 rounded-lg border border-slate-200 bg-white text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label="Clear search"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            )}

            {loadingSubject ? (
              <div className="py-12 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                <Loader2 size={15} className="animate-spin" /> Loading lessons…
              </div>
            ) : visibleLessons.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500 space-y-1">
                <BookOpen size={20} className="mx-auto text-slate-300" />
                <p>Is filter ke liye koi lesson nahi mila.</p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200/70 rounded-xl border border-slate-200 bg-white overflow-hidden">
                {visibleLessons.map((lesson) => (
                  <button
                    key={`${lesson.id}_${lesson.source}_${lesson.lang}`}
                    type="button"
                    onClick={() =>
                      startSession(lesson.title, lesson.subjectId, lesson.subjectName, lesson.id, lesson.items)
                    }
                    className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 active:bg-slate-100 transition"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-bold text-slate-900 leading-snug line-clamp-2">
                        {lesson.title}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                        {lesson.items.length} Qs · {lesson.source === 'CORE' ? 'Core' : 'NCERT'} · {lesson.lang}
                      </p>
                    </div>
                    <ChevronRight size={15} className="text-slate-400 shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
