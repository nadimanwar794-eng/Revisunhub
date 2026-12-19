import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  BarChart3,
  RefreshCw,
  CheckSquare,
  Square as UncheckedIcon,
  Copy,
  Check,
  MessageSquareCode,
  ChevronDown,
  ChevronUp,
  Zap,
  AlertCircle,
  CheckCircle2,
  Search,
  X,
} from 'lucide-react';
import {
  loadBankManifest,
  loadCustomZipBank,
  DEFAULT_BANK_UPDATED_EVENT,
  type SubjectQuestionBankPayload,
  type CompactQuestionTuple,
} from '../../services/defaultQuestionBank';
import { FULL_SYLLABUS } from '../../utils/full_syllabus_data';
import type { SystemSettings } from '../../types';
import { hapticLight, hapticStrong } from '../../utils/haptic';

export interface ClassAuditSummaryPayload {
  builtInTotal: number;
  zipTotal: number;
  combinedTotal: number;
  cbseTotalMcqs: number;
  bsebTotalMcqs: number;
  c68TotalChapters: number;
  c68Under50: number;
  c912TotalChapters: number;
  c912Under80: number;
}

interface Props {
  settings?: SystemSettings | null;
  defaultOpen?: boolean;
  autoScan?: boolean;
  forcedBoard?: 'ALL' | 'CBSE' | 'BSEB';
  onAuditReady?: (summary: ClassAuditSummaryPayload) => void;
}

interface SubjectMapping {
  fileSubj: string;
  short: string;
  labelHi: string;
}

const SUBJ_MAP: Record<string, SubjectMapping> = {
  Mathematics: { fileSubj: 'mathematics', short: 'math', labelHi: 'गणित' },
  Physics: { fileSubj: 'physics', short: 'phy', labelHi: 'भौतिक विज्ञान' },
  Chemistry: { fileSubj: 'chemistry', short: 'che', labelHi: 'रसायन विज्ञान' },
  Biology: { fileSubj: 'biology', short: 'bio', labelHi: 'जीव विज्ञान' },
  History: { fileSubj: 'history', short: 'his', labelHi: 'इतिहास' },
  Geography: { fileSubj: 'geography', short: 'geo', labelHi: 'भूगोल' },
  'Political Science': { fileSubj: 'polity', short: 'pol', labelHi: 'राजनीति विज्ञान' },
  Economics: { fileSubj: 'economics', short: 'eco', labelHi: 'अर्थशास्त्र' },
  Hindi: { fileSubj: 'hindi', short: 'hin', labelHi: 'हिन्दी' },
  English: { fileSubj: 'english', short: 'eng', labelHi: 'अंग्रेजी' },
  Sanskrit: { fileSubj: 'sanskrit', short: 'san', labelHi: 'संस्कृत' },
  'Computer Science': { fileSubj: 'computer', short: 'comp', labelHi: 'कंप्यूटर विज्ञान' },
  Accountancy: { fileSubj: 'accountancy', short: 'acc', labelHi: 'लेखाशास्त्र' },
  'Business Studies': { fileSubj: 'business_studies', short: 'bst', labelHi: 'व्यवसाय अध्ययन' },
};

interface ChapterAuditRow {
  compositeKey: string;
  board: 'CBSE' | 'BSEB';
  bankBoard: 'cbse' | 'bseb';
  classNum: number;
  subjectEn: string;
  subjectHi: string;
  fileKey: string;
  lessonKey: string;
  chapterNum: number;
  chapterTitle: string;
  builtInCount: number;
  zipCount: number;
  combinedCount: number;
  targetCount: number;
}

interface ClassSummaryRow {
  classNum: number;
  cbseMcqs: number;
  bsebMcqs: number;
  totalMcqs: number;
  totalChapters: number;
  underTarget: number;
  zeroCount: number;
  targetCount: number;
}

interface AuditSnapshot {
  scannedAt: string;
  builtInTotal: number;
  zipTotal: number;
  combinedTotal: number;
  c68TotalChapters: number;
  c68Under50: number;
  c68Zero: number;
  c68OneTo49: number;
  c912TotalChapters: number;
  c912Under80: number;
  c912Zero: number;
  c912OneTo79: number;
  classRows: ClassSummaryRow[];
  chapters: ChapterAuditRow[];
}

const copyTextSafely = async (text: string): Promise<boolean> => {
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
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

const normStem = (text: string): string =>
  String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const fetchBuiltInPayloadSafe = async (
  fk: string,
  remoteBase: string
): Promise<SubjectQuestionBankPayload | null> => {
  try {
    const urls = [`/data/mcq-bank/${fk}.json`];
    if (remoteBase) urls.push(`${remoteBase}/${fk}.json`);
    for (const u of urls) {
      const res = await fetch(u);
      if (!res.ok) continue;
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html')) continue;
      const payload = (await res.json()) as SubjectQuestionBankPayload;
      if (payload && payload.lessons) return payload;
    }
  } catch {
    // ignore fetch error
  }
  return null;
};

export const ClassBankAuditPanel: React.FC<Props> = ({
  settings,
  defaultOpen = false,
  autoScan = false,
  forcedBoard,
  onAuditReady,
}) => {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [loading, setLoading] = useState(false);
  const [scanStatus, setScanStatus] = useState('');
  const [audit, setAudit] = useState<AuditSnapshot | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  // Filters
  const [rangeFilter, setRangeFilter] = useState<'6_8' | '9_12' | 'ALL'>('ALL');
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [boardFilter, setBoardFilter] = useState<'ALL' | 'CBSE' | 'BSEB'>(forcedBoard || 'ALL');
  const [statusFilter, setStatusFilter] = useState<'UNDER' | 'ZERO' | 'PARTIAL' | 'READY' | 'ALL'>('UNDER');
  const [searchQuery, setSearchQuery] = useState('');

  // Selection & Chat Prompt Builder
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [showPromptBox, setShowPromptBox] = useState(false);
  const [batchSize, setBatchSize] = useState<number>(2);
  const [copiedBatchIds, setCopiedBatchIds] = useState<Set<number>>(new Set());
  const [justCopiedBatchId, setJustCopiedBatchId] = useState<number | null>(null);
  const [expandedBatches, setExpandedBatches] = useState<Set<number>>(new Set());
  const [summaryCopied, setSummaryCopied] = useState(false);
  const [loadingPromptStems, setLoadingPromptStems] = useState(false);
  const [existingStemsByChapter, setExistingStemsByChapter] = useState<Record<string, string[]>>({});
  const builtInPayloadsRef = useRef<Record<string, SubjectQuestionBankPayload>>({});
  const customFilesRef = useRef<Record<string, SubjectQuestionBankPayload>>({});

  const runLiveAudit = async () => {
    setIsOpen(true);
    setLoading(true);
    setErrorMsg('');
    setScanStatus('Manifest aur ZIP IndexedDB load ho raha hai...');

    try {
      const [manifest, customStore] = await Promise.all([
        loadBankManifest(),
        loadCustomZipBank(),
      ]);

      const remoteBase = String(settings?.mcqBankBaseUrl || '')
        .trim()
        .replace(/\/+$/, '');

      const builtInCounts: Record<string, number> = { ...(manifest?.counts || {}) };
      const builtInFilesSet = new Set<string>(manifest?.files || []);
      const customFiles = customStore?.files || {};

      // Deduplicate any fileKeys that exist in BOTH built-in & custom ZIP
      const overlappingKeys = Object.keys(customFiles).filter((fk) =>
        builtInFilesSet.has(fk)
      );

      const builtInPayloads: Record<string, SubjectQuestionBankPayload> = {};
      if (overlappingKeys.length > 0) {
        setScanStatus(
          `Built-in + ZIP overlap dedupe ho raha hai (${overlappingKeys.length} files)...`
        );
        await Promise.all(
          overlappingKeys.map(async (fk) => {
            const payload = await fetchBuiltInPayloadSafe(fk, remoteBase);
            if (payload) builtInPayloads[fk] = payload;
          })
        );
      }
      customFilesRef.current = customFiles;
      builtInPayloadsRef.current = { ...builtInPayloads };

      // Compute total built-in and ZIP MCQs
      const builtInTotal = Object.entries(builtInCounts).reduce(
        (acc, [k, v]) => acc + (k.startsWith('_') ? 0 : Number(v || 0)),
        0
      );

      let zipTotal = 0;
      Object.values(customFiles).forEach((p) => {
        if (!p?.lessons) return;
        Object.entries(p.lessons).forEach(([lid, arr]) => {
          if (!lid.startsWith('_') && Array.isArray(arr)) zipTotal += arr.length;
        });
      });

      // Helper to get builtIn + zip + deduplicated combined count per fileKey + chapterNum
      const chapterMap = new Map<
        string,
        { builtIn: number; zip: number; combined: number; resolvedKey?: string }
      >();

      const addLessonToMap = (
        fileKey: string,
        lid: string,
        tuplesOrCount: CompactQuestionTuple[] | number,
        source: 'builtin' | 'zip'
      ) => {
        if (lid.startsWith('_')) return;
        const m = lid.match(/(?:^|[_-])(\d+)[a-z]?$/i);
        if (!m) return;
        const chNum = parseInt(m[1], 10);
        if (!Number.isFinite(chNum) || chNum < 1) return;
        const mapKey = `${fileKey}::ch_${chNum}`;
        const cur = chapterMap.get(mapKey) || { builtIn: 0, zip: 0, combined: 0 };
        const cnt = typeof tuplesOrCount === 'number' ? tuplesOrCount : tuplesOrCount.length;
        if (source === 'builtin') cur.builtIn += cnt;
        else cur.zip += cnt;
        if (!cur.resolvedKey) cur.resolvedKey = lid;
        chapterMap.set(mapKey, cur);
      };

      // Map built-in manifest lesson IDs to fileKeys
      const SHORT_TO_FILE_SUBJ: Record<string, string> = {
        math: 'mathematics',
        phy: 'physics',
        che: 'chemistry',
        bio: 'biology',
        his: 'history',
        geo: 'geography',
        pol: 'polity',
        eco: 'economics',
        hin: 'hindi',
        eng: 'english',
        san: 'sanskrit',
        comp: 'computer',
        acc: 'accountancy',
        bst: 'business_studies',
      };

      Object.entries(builtInCounts).forEach(([lid, cnt]) => {
        if (lid.startsWith('_') || lid.startsWith('comp_')) return;
        const m = lid.match(/^(bseb_)?c(\d+)_([a-z]+)_/i);
        if (!m) return;
        const b = m[1] ? 'bseb' : 'cbse';
        const cls = m[2];
        const fileSubj = SHORT_TO_FILE_SUBJ[m[3].toLowerCase()];
        if (!fileSubj) return;
        addLessonToMap(`${b}_c${cls}_${fileSubj}`, lid, Number(cnt || 0), 'builtin');
      });

      Object.entries(customFiles).forEach(([fileKey, payload]) => {
        if (!payload?.lessons) return;
        Object.entries(payload.lessons).forEach(([lid, arr]) => {
          if (Array.isArray(arr)) addLessonToMap(fileKey, lid, arr, 'zip');
        });
      });

      // Exact deduplication per fileKey + chapter when both built-in payload & custom ZIP exist
      chapterMap.forEach((entry, mapKey) => {
        const [fileKey, chTag] = mapKey.split('::');
        const chNum = parseInt(chTag.replace('ch_', ''), 10);
        const biPayload = builtInPayloads[fileKey];
        const zipPayload = customFiles[fileKey];

        if (biPayload && zipPayload) {
          const seen = new Set<string>();
          const collect = (p: SubjectQuestionBankPayload) => {
            Object.entries(p.lessons || {}).forEach(([lid, arr]) => {
              if (lid.startsWith('_') || !Array.isArray(arr)) return;
              const mm = lid.match(/(?:^|[_-])(\d+)[a-z]?$/i);
              if (!mm || parseInt(mm[1], 10) !== chNum) return;
              arr.forEach((t) => {
                const q = String(t?.[1] || '').trim().toLowerCase();
                if (q) seen.add(q);
              });
            });
          };
          collect(biPayload);
          collect(zipPayload);
          entry.combined = seen.size;
        } else {
          entry.combined = entry.builtIn + entry.zip;
        }
      });

      // Also compute exact combined total across ALL files (including Competition)
      const allFileKeys = new Set<string>([
        ...Array.from(builtInFilesSet),
        ...Object.keys(customFiles),
      ]);
      let combinedTotal = 0;
      allFileKeys.forEach((fk) => {
        const biP = builtInPayloads[fk];
        const zipP = customFiles[fk];
        if (biP && zipP) {
          const seen = new Set<string>();
          Object.values(biP.lessons || {}).forEach((arr) => {
            if (Array.isArray(arr))
              arr.forEach((t) => {
                const q = String(t?.[1] || '').trim().toLowerCase();
                if (q) seen.add(q);
              });
          });
          Object.values(zipP.lessons || {}).forEach((arr) => {
            if (Array.isArray(arr))
              arr.forEach((t) => {
                const q = String(t?.[1] || '').trim().toLowerCase();
                if (q) seen.add(q);
              });
          });
          combinedTotal += seen.size;
        } else if (zipP) {
          Object.entries(zipP.lessons || {}).forEach(([lid, arr]) => {
            if (!lid.startsWith('_') && Array.isArray(arr)) combinedTotal += arr.length;
          });
        } else if (builtInFilesSet.has(fk)) {
          // Sum from builtInCounts for this fk
          if (fk.startsWith('competition_')) {
            // handled separately below if needed
          }
        }
      });
      // Simpler exact combinedTotal = builtInTotal + zipTotal - overlapDuplicates
      let overlapSavedDupes = 0;
      overlappingKeys.forEach((fk) => {
        const biP = builtInPayloads[fk];
        const zipP = customFiles[fk];
        if (!biP || !zipP) return;
        const biSet = new Set<string>();
        Object.values(biP.lessons || {}).forEach((arr) => {
          if (Array.isArray(arr))
            arr.forEach((t) => {
              const q = String(t?.[1] || '').trim().toLowerCase();
              if (q) biSet.add(q);
            });
        });
        Object.values(zipP.lessons || {}).forEach((arr) => {
          if (Array.isArray(arr))
            arr.forEach((t) => {
              const q = String(t?.[1] || '').trim().toLowerCase();
              if (q && biSet.has(q)) overlapSavedDupes += 1;
            });
        });
      });
      combinedTotal = Math.max(0, builtInTotal + zipTotal - overlapSavedDupes);

      // Walk FULL_SYLLABUS for Class 6-12 (CBSE + BSEB)
      const chapters: ChapterAuditRow[] = [];
      const classSummaryMap = new Map<number, ClassSummaryRow>();
      for (let c = 6; c <= 12; c++) {
        classSummaryMap.set(c, {
          classNum: c,
          cbseMcqs: 0,
          bsebMcqs: 0,
          totalMcqs: 0,
          totalChapters: 0,
          underTarget: 0,
          zeroCount: 0,
          targetCount: c <= 8 ? 50 : 80,
        });
      }

      let c68TotalChapters = 0;
      let c68Under50 = 0;
      let c68Zero = 0;
      let c68OneTo49 = 0;

      let c912TotalChapters = 0;
      let c912Under80 = 0;
      let c912Zero = 0;
      let c912OneTo79 = 0;

      for (const [sylKey, chList] of Object.entries(FULL_SYLLABUS)) {
        const m = sylKey.match(/^(BSEB|CBSE)-(\d+)-(.+)$/);
        if (!m) continue;
        const board = m[1] as 'CBSE' | 'BSEB';
        const bankBoard = board.toLowerCase() as 'cbse' | 'bseb';
        const classNum = Number(m[2]);
        const subjectEn = m[3];
        if (classNum < 6 || classNum > 12) continue;
        if (subjectEn === 'Science' || subjectEn === 'Social Science') continue;

        const mapInfo = SUBJ_MAP[subjectEn];
        if (!mapInfo || !Array.isArray(chList)) continue;

        const fileKey = `${bankBoard}_c${classNum}_${mapInfo.fileSubj}`;
        const targetCount = classNum <= 8 ? 50 : 80;
        const clsRow = classSummaryMap.get(classNum)!;

        chList.forEach((chTitle, idx) => {
          const chNum = idx + 1;
          const mapKey = `${fileKey}::ch_${chNum}`;
          const counts = chapterMap.get(mapKey);
          const builtInCount = counts?.builtIn || 0;
          const zipCount = counts?.zip || 0;
          const combinedCount = counts?.combined || 0;
          const defaultLessonKey =
            counts?.resolvedKey ||
            (bankBoard === 'bseb'
              ? `bseb_c${classNum}_${mapInfo.short}_${chNum}`
              : `c${classNum}_${mapInfo.short}_${chNum}`);

          chapters.push({
            compositeKey: `${fileKey}::${defaultLessonKey}`,
            board,
            bankBoard,
            classNum,
            subjectEn,
            subjectHi: mapInfo.labelHi,
            fileKey,
            lessonKey: defaultLessonKey,
            chapterNum: chNum,
            chapterTitle: chTitle,
            builtInCount,
            zipCount,
            combinedCount,
            targetCount,
          });

          clsRow.totalChapters += 1;
          clsRow.totalMcqs += combinedCount;
          if (board === 'CBSE') clsRow.cbseMcqs += combinedCount;
          else clsRow.bsebMcqs += combinedCount;

          if (combinedCount < targetCount) clsRow.underTarget += 1;
          if (combinedCount === 0) clsRow.zeroCount += 1;

          if (classNum <= 8) {
            c68TotalChapters += 1;
            if (combinedCount < 50) c68Under50 += 1;
            if (combinedCount === 0) c68Zero += 1;
            else if (combinedCount < 50) c68OneTo49 += 1;
          } else {
            c912TotalChapters += 1;
            if (combinedCount < 80) c912Under80 += 1;
            if (combinedCount === 0) c912Zero += 1;
            else if (combinedCount < 80) c912OneTo79 += 1;
          }
        });
      }

      chapters.sort((a, b) => {
        if (a.classNum !== b.classNum) return a.classNum - b.classNum;
        if (a.board !== b.board) return a.board.localeCompare(b.board);
        if (a.subjectEn !== b.subjectEn) return a.subjectEn.localeCompare(b.subjectEn);
        return a.chapterNum - b.chapterNum;
      });

      const classRows = Array.from(classSummaryMap.values());
      const cbseTotalMcqs = classRows.reduce((acc, r) => acc + r.cbseMcqs, 0);
      const bsebTotalMcqs = classRows.reduce((acc, r) => acc + r.bsebMcqs, 0);

      setAudit({
        scannedAt: new Date().toLocaleTimeString(),
        builtInTotal,
        zipTotal,
        combinedTotal,
        c68TotalChapters,
        c68Under50,
        c68Zero,
        c68OneTo49,
        c912TotalChapters,
        c912Under80,
        c912Zero,
        c912OneTo79,
        classRows,
        chapters,
      });

      onAuditReady?.({
        builtInTotal,
        zipTotal,
        combinedTotal,
        cbseTotalMcqs,
        bsebTotalMcqs,
        c68TotalChapters,
        c68Under50,
        c912TotalChapters,
        c912Under80,
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Audit scan fail ho gaya.');
    } finally {
      setLoading(false);
      setScanStatus('');
    }
  };

  // Optional auto-scan on mount (used inside AdminUnifiedMcqStudio)
  useEffect(() => {
    if (autoScan && !audit && !loading) {
      void runLiveAudit();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoScan]);

  // Sync forcedBoard prop when user switches board tabs in AdminUnifiedMcqStudio
  useEffect(() => {
    if (forcedBoard) {
      setBoardFilter(forcedBoard);
    }
  }, [forcedBoard]);

  // Re-run automatically if already open and ZIP bank changes
  useEffect(() => {
    const onUpdate = () => {
      if (isOpen) void runLiveAudit();
    };
    window.addEventListener(DEFAULT_BANK_UPDATED_EVENT, onUpdate);
    return () => window.removeEventListener(DEFAULT_BANK_UPDATED_EVENT, onUpdate);
  }, [isOpen]);

  const filteredChapters = useMemo(() => {
    if (!audit) return [];
    const needle = searchQuery.trim().toLowerCase();
    return audit.chapters.filter((ch) => {
      if (rangeFilter === '6_8' && ch.classNum > 8) return false;
      if (rangeFilter === '9_12' && ch.classNum < 9) return false;
      if (classFilter !== 'ALL' && String(ch.classNum) !== classFilter) return false;
      if (boardFilter !== 'ALL' && ch.board !== boardFilter) return false;

      if (statusFilter === 'UNDER' && ch.combinedCount >= ch.targetCount) return false;
      if (statusFilter === 'ZERO' && ch.combinedCount > 0) return false;
      if (
        statusFilter === 'PARTIAL' &&
        (ch.combinedCount === 0 || ch.combinedCount >= ch.targetCount)
      )
        return false;
      if (statusFilter === 'READY' && ch.combinedCount < ch.targetCount) return false;

      if (needle) {
        const hit =
          ch.chapterTitle.toLowerCase().includes(needle) ||
          ch.subjectEn.toLowerCase().includes(needle) ||
          ch.subjectHi.toLowerCase().includes(needle) ||
          ch.lessonKey.toLowerCase().includes(needle);
        if (!hit) return false;
      }
      return true;
    });
  }, [audit, rangeFilter, classFilter, boardFilter, statusFilter, searchQuery]);

  const toggleKey = (key: string) => {
    hapticLight();
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const quickSelectNext = (count: number) => {
    hapticLight();
    const picks = filteredChapters
      .filter((ch) => ch.combinedCount < ch.targetCount)
      .slice(0, count);
    setSelectedKeys(new Set(picks.map((p) => p.compositeKey)));
  };

  const handleOpenPromptBox = async () => {
    if (selectedKeys.size === 0 || !audit) return;
    hapticStrong();
    setLoadingPromptStems(true);
    try {
      const remoteBase = String(settings?.mcqBankBaseUrl || '')
        .trim()
        .replace(/\/+$/, '');
      const lookup = new Map<string, ChapterAuditRow>();
      audit.chapters.forEach((c) => lookup.set(c.compositeKey, c));
      const selectedRows = Array.from(selectedKeys)
        .map((k) => lookup.get(k))
        .filter((x): x is ChapterAuditRow => Boolean(x));

      const missingFileKeys = Array.from(
        new Set(
          selectedRows
            .filter((r) => r.builtInCount > 0 && !builtInPayloadsRef.current[r.fileKey])
            .map((r) => r.fileKey)
        )
      );

      if (missingFileKeys.length > 0) {
        await Promise.all(
          missingFileKeys.map(async (fk) => {
            const payload = await fetchBuiltInPayloadSafe(fk, remoteBase);
            if (payload) builtInPayloadsRef.current[fk] = payload;
          })
        );
      }

      const stemUpdates: Record<string, string[]> = {};
      selectedRows.forEach((row) => {
        const mapKey = `${row.fileKey}::ch_${row.chapterNum}`;
        const seen = new Set<string>();
        const stems: string[] = [];
        const collectFrom = (p?: SubjectQuestionBankPayload) => {
          if (!p?.lessons) return;
          Object.entries(p.lessons).forEach(([lid, arr]) => {
            if (lid.startsWith('_') || !Array.isArray(arr)) return;
            const mm = lid.match(/(?:^|[_-])(\d+)[a-z]?$/i);
            if (!mm || parseInt(mm[1], 10) !== row.chapterNum) return;
            arr.forEach((t) => {
              const clean = String(t?.[1] || '').replace(/\s+/g, ' ').trim();
              const norm = normStem(clean);
              if (!norm || seen.has(norm)) return;
              seen.add(norm);
              stems.push(clean.length > 95 ? `${clean.slice(0, 95)}...` : clean);
            });
          });
        };
        collectFrom(customFilesRef.current[row.fileKey]);
        collectFrom(builtInPayloadsRef.current[row.fileKey]);
        stemUpdates[mapKey] = stems;
      });

      setExistingStemsByChapter((prev) => ({ ...prev, ...stemUpdates }));
    } finally {
      setLoadingPromptStems(false);
      setCopiedBatchIds(new Set());
      setShowPromptBox(true);
    }
  };

  const promptBatches = useMemo(() => {
    if (!showPromptBox || !audit || selectedKeys.size === 0) return [];
    const lookup = new Map<string, ChapterAuditRow>();
    audit.chapters.forEach((c) => lookup.set(c.compositeKey, c));
    const items = Array.from(selectedKeys)
      .map((k) => lookup.get(k))
      .filter((x): x is ChapterAuditRow => Boolean(x));
    if (items.length === 0) return [];

    const size = batchSize <= 0 ? items.length : Math.max(1, batchSize);
    const out: Array<{
      batchNum: number;
      items: ChapterAuditRow[];
      totalNeeded: number;
      existingStemsCount: number;
      promptText: string;
    }> = [];

    for (let i = 0; i < items.length; i += size) {
      const slice = items.slice(i, i + size);
      const batchNum = Math.floor(i / size) + 1;
      const lines = slice.map((it, idx) => {
        const needed = Math.max(5, it.targetCount - it.combinedCount);
        const lang = it.board === 'BSEB' ? 'Hindi (देवनागरी)' : 'English (NCERT)';
        return `${idx + 1}. ${it.board} Class ${it.classNum} ${it.subjectEn} (${lang}) | file: artifacts/iic-study-app-replit/public/data/mcq-bank/${it.fileKey}.json | lessonKey: ${it.lessonKey} | Chapter ${it.chapterNum}: "${it.chapterTitle}" | Abhi (Built-in+ZIP): ${it.combinedCount} | Target: ${it.targetCount} (+${needed} new)`;
      });
      const totalNeeded = slice.reduce(
        (acc, it) => acc + Math.max(5, it.targetCount - it.combinedCount),
        0
      );

      let existingStemsCount = 0;
      const antiRepeatSections = slice.map((it) => {
        const mapKey = `${it.fileKey}::ch_${it.chapterNum}`;
        const stems = existingStemsByChapter[mapKey] || [];
        existingStemsCount += stems.length;
        if (stems.length === 0) {
          return `[Ch ${it.chapterNum}: ${it.chapterTitle}] -> Abhi 0 MCQs hain (fresh chapter).`;
        }
        const limit = 50;
        const shown = stems.slice(0, limit).map((s) => `  • ${s}`);
        const extra =
          stems.length > limit
            ? [
                `  ... (+${stems.length - limit} aur MCQs pehle se maujood hain — alag concepts/facts par hi naye sawal banayein)`,
              ]
            : [];
        return `[Ch ${it.chapterNum}: ${it.chapterTitle}] (${stems.length} pehle se maujood):\n${[
          ...shown,
          ...extra,
        ].join('\n')}`;
      });

      const promptText = [
        `Bina API Key ke neeche diye gaye Class 6-12 chapters ke liye syllabus-accurate, non-repeat 8-Format MCQs bana kar JSON format me do (ya direct project JSON files + manifest.json update kar do):`,
        ``,
        ...lines,
        ``,
        `Pehle se maujood MCQs (Anti-Repeat List — inhe ya inse milte-julte sawal BILKUL mat banana):`,
        ...antiRepeatSections,
        ``,
        `Rules:`,
        `- ANTI-REPEAT RULE: Upar di gayi 'Pehle se maujood MCQs' list ke kisi bhi sawal ko repeat, rephrase ya paraphrase bilkul na karein — har naya MCQ bilkul alag concept/fact/angle par hona chahiye.`,
        `- Class 6-8 target 50 MCQs aur Class 9-12 target 80 MCQs ke hisaab se exact missing count complete karein.`,
        `- 8 formats balance rakhein: DIRECT_MCQ, MULTI_STATEMENT, ASSERTION_REASON, MATCH_COLUMN, CHRONOLOGICAL, DATA_SUFFICIENCY, CASE_STUDY, NEGATIVE_NOT.`,
        `- Format: [id, question, [4 options], correctAnswer(0-3), explanation, "8-Type AI", subjectEn, chapterTitle, meta].`,
      ].join('\n');

      out.push({ batchNum, items: slice, totalNeeded, existingStemsCount, promptText });
    }
    return out;
  }, [showPromptBox, audit, selectedKeys, batchSize, existingStemsByChapter]);

  const handleCopyReportSummary = async () => {
    if (!audit) return;
    const lines = [
      `NSTA Live Class 6-12 Bank Report (Built-in + ZIP Combined):`,
      `Built-in: ${audit.builtInTotal.toLocaleString()} | ZIP: +${audit.zipTotal.toLocaleString()} | Total Combined: ${audit.combinedTotal.toLocaleString()}`,
      `Class 6-8 (< 50 MCQs): ${audit.c68Under50} / ${audit.c68TotalChapters} chapters (0 MCQ: ${audit.c68Zero}, 1-49 MCQ: ${audit.c68OneTo49})`,
      `Class 9-12 (< 80 MCQs): ${audit.c912Under80} / ${audit.c912TotalChapters} chapters (0 MCQ: ${audit.c912Zero}, 1-79 MCQ: ${audit.c912OneTo79})`,
      ...audit.classRows.map(
        (r) =>
          `Class ${r.classNum}: ${r.totalMcqs} MCQs (CBSE ${r.cbseMcqs}, BSEB ${r.bsebMcqs}) | <${r.targetCount}: ${r.underTarget}/${r.totalChapters} (0 MCQ: ${r.zeroCount})`
      ),
    ].join('\n');
    const ok = await copyTextSafely(lines);
    if (ok) {
      setSummaryCopied(true);
      setTimeout(() => setSummaryCopied(false), 2500);
    }
  };

  return (
    <div className="rounded-xl border border-indigo-200 bg-white overflow-hidden">
      {/* Compact Trigger Header */}
      <div className="p-3 bg-gradient-to-r from-indigo-50 via-white to-amber-50 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <BarChart3 size={15} className="text-indigo-600 shrink-0" />
            <span className="text-xs font-black text-slate-900">
              Live Bank Check (Built-in + ZIP Combined) · Class 6–12
            </span>
          </div>
          <p className="text-[10px] text-slate-600 mt-0.5">
            Class 6–8 (&lt;50) aur Class 9–12 (&lt;80) me ZIP ke +52k MCQs jodkar exact check aur Copy Chat Prompt
          </p>
        </div>

        <button
          type="button"
          onClick={() => void runLiveAudit()}
          disabled={loading}
          className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          <span>{loading ? 'Checking...' : audit ? 'Re-Check (6–12)' : 'Abhi Check Karein'}</span>
        </button>
      </div>

      {isOpen && (
        <div className="p-3 border-t border-indigo-100 space-y-3">
          {loading && (
            <div className="p-3 rounded-lg bg-indigo-50 text-indigo-800 text-xs font-bold flex items-center gap-2">
              <RefreshCw size={14} className="animate-spin shrink-0" />
              <span>{scanStatus || 'Scanning...'}</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-2">
              <AlertCircle size={14} />
              <span>{errorMsg}</span>
            </div>
          )}

          {audit && !loading && (
            <>
              {/* Big Highlight Summary Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase text-amber-800">
                      Class 6 se 8 (&lt; 50 MCQs)
                    </span>
                    <span className="text-[10px] font-bold text-amber-700">
                      Total {audit.c68TotalChapters} ch
                    </span>
                  </div>
                  <div className="text-xl font-black text-amber-950">
                    {audit.c68Under50} jagah &lt; 50 MCQs
                  </div>
                  <div className="text-[11px] font-bold text-amber-800">
                    0 MCQ: {audit.c68Zero} · 1–49 MCQ: {audit.c68OneTo49} · Complete (50+):{' '}
                    {audit.c68TotalChapters - audit.c68Under50}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase text-rose-800">
                      Class 9 se 12 (&lt; 80 MCQs)
                    </span>
                    <span className="text-[10px] font-bold text-rose-700">
                      Total {audit.c912TotalChapters} ch
                    </span>
                  </div>
                  <div className="text-xl font-black text-rose-950">
                    {audit.c912Under80} jagah &lt; 80 MCQs
                  </div>
                  <div className="text-[11px] font-bold text-rose-800">
                    0 MCQ: {audit.c912Zero} · 1–79 MCQ: {audit.c912OneTo79} · Complete (80+):{' '}
                    {audit.c912TotalChapters - audit.c912Under80}
                  </div>
                </div>
              </div>

              {/* Combined Total + Copy Summary Report */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-[11px]">
                <div className="font-bold text-slate-700">
                  Combined Bank: <strong className="text-indigo-700">{audit.combinedTotal.toLocaleString()} MCQs</strong>{' '}
                  <span className="text-slate-500">
                    (Built-in {audit.builtInTotal.toLocaleString()} + ZIP {audit.zipTotal.toLocaleString()})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCopyReportSummary}
                  className="px-2.5 py-1 rounded-md bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 font-black text-[10px] flex items-center gap-1 cursor-pointer"
                >
                  {summaryCopied ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                  <span>{summaryCopied ? 'Report Copied!' : 'Report Copy Karein'}</span>
                </button>
              </div>

              {/* Class-by-Class Table */}
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-[11px] text-left">
                  <thead className="bg-slate-100 text-slate-700 font-black">
                    <tr>
                      <th className="px-2.5 py-1.5">Class</th>
                      <th className="px-2 py-1.5">CBSE</th>
                      <th className="px-2 py-1.5">BSEB</th>
                      <th className="px-2 py-1.5">Total MCQs</th>
                      <th className="px-2 py-1.5">Target</th>
                      <th className="px-2.5 py-1.5">Kam Chapters</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {audit.classRows.map((row) => (
                      <tr key={row.classNum} className="hover:bg-slate-50">
                        <td className="px-2.5 py-1.5 font-black text-slate-900">
                          Class {row.classNum}
                        </td>
                        <td className="px-2 py-1.5 text-slate-700">
                          {row.cbseMcqs.toLocaleString()}
                        </td>
                        <td className="px-2 py-1.5 text-slate-700">
                          {row.bsebMcqs.toLocaleString()}
                        </td>
                        <td className="px-2 py-1.5 font-black text-indigo-700">
                          {row.totalMcqs.toLocaleString()}
                        </td>
                        <td className="px-2 py-1.5 font-bold text-slate-500">
                          {row.targetCount}+
                        </td>
                        <td className="px-2.5 py-1.5 font-black text-rose-700">
                          {row.underTarget}/{row.totalChapters}{' '}
                          <span className="text-[10px] font-semibold text-slate-500">
                            (0: {row.zeroCount})
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Filter & Chat Prompt Controls */}
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <select
                    value={rangeFilter}
                    onChange={(e) => {
                      setRangeFilter(e.target.value as any);
                      setClassFilter('ALL');
                    }}
                    className="px-2 py-1.5 rounded-lg bg-white border border-slate-300 text-[11px] font-bold text-slate-800"
                  >
                    <option value="6_8">Class 6–8 (&lt;50)</option>
                    <option value="9_12">Class 9–12 (&lt;80)</option>
                    <option value="ALL">All (6–12)</option>
                  </select>

                  <select
                    value={classFilter}
                    onChange={(e) => setClassFilter(e.target.value)}
                    className="px-2 py-1.5 rounded-lg bg-white border border-slate-300 text-[11px] font-bold text-slate-800"
                  >
                    <option value="ALL">All Classes</option>
                    {[6, 7, 8, 9, 10, 11, 12].map((c) => (
                      <option key={c} value={String(c)}>
                        Class {c}
                      </option>
                    ))}
                  </select>

                  <select
                    value={boardFilter}
                    onChange={(e) => setBoardFilter(e.target.value as any)}
                    className="px-2 py-1.5 rounded-lg bg-white border border-slate-300 text-[11px] font-bold text-slate-800"
                  >
                    <option value="ALL">CBSE + BSEB</option>
                    <option value="CBSE">CBSE Only</option>
                    <option value="BSEB">BSEB Only</option>
                  </select>

                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as any)}
                    className="px-2 py-1.5 rounded-lg bg-white border border-slate-300 text-[11px] font-bold text-slate-800"
                  >
                    <option value="UNDER">Target se kam</option>
                    <option value="PARTIAL">1 to Target-1</option>
                    <option value="ZERO">0 MCQ (Khali)</option>
                    <option value="READY">Complete ✅</option>
                    <option value="ALL">Sabhi Chapters</option>
                  </select>

                  <div className="relative col-span-2 sm:col-span-1">
                    <Search size={12} className="absolute left-2 top-2 text-slate-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Chapter / Subject..."
                      className="w-full pl-6 pr-2 py-1.5 rounded-lg bg-white border border-slate-300 text-[11px] text-slate-800"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => quickSelectNext(2)}
                      className="px-2.5 py-1 rounded-lg bg-indigo-100 hover:bg-indigo-200 text-indigo-800 text-[10px] font-black flex items-center gap-1 cursor-pointer"
                    >
                      <Zap size={11} /> Next 2
                    </button>
                    <button
                      type="button"
                      onClick={() => quickSelectNext(10)}
                      className="px-2.5 py-1 rounded-lg bg-purple-100 hover:bg-purple-200 text-purple-800 text-[10px] font-black cursor-pointer"
                    >
                      Next 10
                    </button>
                    {selectedKeys.size > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedKeys(new Set());
                          setShowPromptBox(false);
                        }}
                        className="px-2 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 text-[10px] font-bold cursor-pointer"
                      >
                        Clear ({selectedKeys.size})
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={selectedKeys.size === 0 || loadingPromptStems}
                    onClick={() => void handleOpenPromptBox()}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 text-[11px] font-black flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-40"
                  >
                    <MessageSquareCode size={13} />
                    <span>
                      {loadingPromptStems
                        ? 'Anti-Repeat List Load ho rahi...'
                        : `📋 Chat Prompt बनाएं (${selectedKeys.size}) · Bina API Key`}
                    </span>
                  </button>
                </div>
              </div>

              {/* Prompt Batches Box */}
              {showPromptBox && promptBatches.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-black text-amber-950 flex items-center gap-1.5">
                      <MessageSquareCode size={14} className="text-amber-700" />
                      <span>
                        Copy Prompt ({copiedBatchIds.size}/{promptBatches.length} copied)
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={batchSize}
                        onChange={(e) => setBatchSize(Number(e.target.value))}
                        className="px-2 py-1 rounded-lg bg-white border border-amber-300 text-[10px] font-bold text-slate-800"
                      >
                        <option value={1}>1 Ch / Prompt</option>
                        <option value={2}>2 Ch / Prompt</option>
                        <option value={3}>3 Ch / Prompt</option>
                        <option value={0}>All Selected</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => setShowPromptBox(false)}
                        className="p-1 rounded-lg bg-white border border-amber-300 text-slate-600 cursor-pointer"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {promptBatches.map((b) => {
                      const isJust = justCopiedBatchId === b.batchNum;
                      const isDone = copiedBatchIds.has(b.batchNum);
                      const isExp = expandedBatches.has(b.batchNum);
                      return (
                        <div
                          key={b.batchNum}
                          className={`p-2.5 rounded-lg border bg-white space-y-1.5 ${
                            isDone ? 'border-emerald-300' : 'border-amber-200'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-[11px] min-w-0 flex-1">
                              <div className="font-black text-slate-900">
                                Batch #{b.batchNum} · {b.items.length} ch · +{b.totalNeeded} MCQs
                                {b.existingStemsCount > 0 && (
                                  <span className="ml-1.5 text-[10px] font-bold text-indigo-700">
                                    · 🛡️ {b.existingStemsCount} Anti-Repeat Qs
                                  </span>
                                )}
                                {isDone && (
                                  <span className="ml-2 text-emerald-600">✓ Copied</span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-600 truncate">
                                {b.items
                                  .map(
                                    (it) =>
                                      `${it.board} C${it.classNum} ${it.subjectEn} Ch.${it.chapterNum} (${it.combinedCount}/${it.targetCount})`
                                  )
                                  .join(' · ')}
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedBatches((prev) => {
                                    const n = new Set(prev);
                                    if (n.has(b.batchNum)) n.delete(b.batchNum);
                                    else n.add(b.batchNum);
                                    return n;
                                  })
                                }
                                className="px-2 py-1 rounded bg-slate-100 text-slate-700 text-[10px] font-bold flex items-center gap-0.5 cursor-pointer"
                              >
                                {isExp ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                                <span>View</span>
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const ok = await copyTextSafely(b.promptText);
                                  if (ok) {
                                    setCopiedBatchIds((p) => new Set(p).add(b.batchNum));
                                    setJustCopiedBatchId(b.batchNum);
                                    setTimeout(() => setJustCopiedBatchId(null), 2000);
                                  } else {
                                    setExpandedBatches((p) => new Set(p).add(b.batchNum));
                                  }
                                }}
                                className={`px-2.5 py-1 rounded text-[10px] font-black flex items-center gap-1 cursor-pointer ${
                                  isJust
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-amber-500 hover:bg-amber-600 text-slate-950'
                                }`}
                              >
                                {isJust ? <Check size={11} /> : <Copy size={11} />}
                                <span>{isJust ? 'Copied!' : 'Copy'}</span>
                              </button>
                            </div>
                          </div>

                          {isExp && (
                            <textarea
                              readOnly
                              value={b.promptText}
                              onFocus={(e) => e.currentTarget.select()}
                              rows={5}
                              className="w-full p-2 rounded border border-slate-200 bg-slate-50 text-[10px] font-mono text-slate-800"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Filtered Chapters List */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 px-1">
                  <span>Matching Chapters: {filteredChapters.length}</span>
                  <span>Built-in + ZIP Combined</span>
                </div>
                <div className="max-h-72 overflow-y-auto space-y-1 pr-1">
                  {filteredChapters.slice(0, 200).map((ch) => {
                    const checked = selectedKeys.has(ch.compositeKey);
                    const isOk = ch.combinedCount >= ch.targetCount;
                    return (
                      <button
                        key={ch.compositeKey}
                        type="button"
                        onClick={() => toggleKey(ch.compositeKey)}
                        className={`w-full p-2 rounded-lg border text-left flex items-center justify-between gap-2 transition cursor-pointer ${
                          checked
                            ? 'bg-indigo-50 border-indigo-400'
                            : 'bg-white border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          {checked ? (
                            <CheckSquare size={15} className="text-indigo-600 shrink-0" />
                          ) : (
                            <UncheckedIcon size={15} className="text-slate-400 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="text-[11px] font-bold text-slate-900 truncate">
                              {ch.chapterNum}. {ch.chapterTitle}
                            </div>
                            <div className="text-[10px] text-slate-500 truncate">
                              {ch.board} · Class {ch.classNum} · {ch.subjectEn} ·{' '}
                              <span className="font-mono">{ch.lessonKey}</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                              isOk
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : ch.combinedCount > 0
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-rose-50 text-rose-700 border-rose-200'
                            }`}
                          >
                            {ch.combinedCount} / {ch.targetCount}
                          </span>
                          {isOk && <CheckCircle2 size={13} className="text-emerald-600" />}
                        </div>
                      </button>
                    );
                  })}
                  {filteredChapters.length > 200 && (
                    <div className="text-center text-[10px] text-slate-500 py-1">
                      Pehle 200 chapters dikh rahe hain — Class ya Subject filter lagayein.
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
