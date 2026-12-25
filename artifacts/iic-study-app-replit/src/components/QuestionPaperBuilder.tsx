import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Award,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Edit3,
  FileCode2,
  FileJson,
  FileText,
  History,
  Layers,
  Loader2,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Settings2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { SUPPORT_EMAIL, SUPPORT_PHONE } from '../constants';
import type { SystemSettings } from '../types';
import {
  formatSelfStudyExplanationHtml,
  parseSelfStudyInput,
  SELF_STUDY_SAMPLE_JSON,
} from '../utils/selfStudyParser';
import {
  loadSelfStudyIndex,
  loadSelfStudyLesson,
  type SelfStudyIndex,
} from '../utils/selfStudyStore';
import { renderMathInText } from '../utils/mathUtils';
import { saveTextUniversal } from '../utils/universalDownload';
import {
  buildPaperIdCode,
  deleteQuestionPaper,
  duplicateQuestionPaper,
  exportQuestionPaperJson,
  loadQuestionPaper,
  loadQuestionPaperIndex,
  restoreQuestionPaperVersion,
  saveQuestionPaper,
  selfStudyMcqsToPaperItems,
  type ExamCategoryType,
  type PaperSection,
  type QuestionPaperHeaderConfig,
  type QuestionPaperItem,
  type QuestionPaperMeta,
  type SavedQuestionPaper,
} from '../utils/questionPaperStore';
import {
  buildQuestionPaperBundle,
  buildStandalonePrintableHtml,
  measureAndPaginateQuestionPaper,
  printQuestionPaperDirect,
  type PaperOutputMode,
} from '../utils/questionPaperPrint';
import {
  deriveCleanLessonTitle,
  type CompactQuestionTuple,
  type QuestionBankBoard,
  type SubjectQuestionBankPayload,
} from '../services/defaultQuestionBank';

interface BankLessonOption {
  key: string;
  title: string;
  items: QuestionPaperItem[];
  count: number;
}

const BANK_SUBJECT_LABELS: Record<string, string> = {
  physics: 'Physics (भौतिकी)',
  chemistry: 'Chemistry (रसायन शास्त्र)',
  biology: 'Biology (जीव विज्ञान)',
  mathematics: 'Mathematics (गणित)',
  math: 'Mathematics (गणित)',
  science: 'Science (विज्ञान)',
  sst: 'Social Science (सामाजिक विज्ञान)',
  social_science: 'Social Science (सामाजिक विज्ञान)',
  history: 'History (इतिहास)',
  geography: 'Geography (भूगोल)',
  polity: 'Political Science (राजनीति विज्ञान)',
  economics: 'Economics (अर्थशास्त्र)',
  hindi: 'Hindi (हिन्दी)',
  english: 'English (अंग्रेज़ी)',
  sanskrit: 'Sanskrit (संस्कृत)',
  computer: 'Computer Science',
  computer_science: 'Computer Science',
  accountancy: 'Accountancy',
  accounts: 'Accountancy',
  business_studies: 'Business Studies',
  business: 'Business Studies',
  world_history: 'World History',
  world_geography: 'World Geography',
  environment_ecology: 'Environment & Ecology',
  science_technology: 'Science & Technology',
  art_culture: 'Art & Culture',
  sports: 'Sports',
  miscellaneous: 'Miscellaneous GK',
  bihar_special: 'Bihar Special',
  hindi_grammar: 'Hindi Grammar',
  aptitude_math: 'Aptitude Maths',
  reasoning: 'Reasoning',
  ancient_india: 'Ancient India',
  medieval_india: 'Medieval India',
  modern_india: 'Modern India',
  india_geography: 'India Geography',
  indian_constitution: 'Indian Constitution',
  indian_economy: 'Indian Economy',
};

function parseBankFileMeta(fileName: string): { board: QuestionBankBoard; classLevel: string; subject: string } | null {
  const compMatch = fileName.match(/^competition_(.+)$/);
  if (compMatch) return { board: 'competition', classLevel: 'COMP', subject: compMatch[1] };
  const boardMatch = fileName.match(/^(cbse|bseb)_c(\d+)_(.+)$/);
  if (boardMatch) {
    return {
      board: boardMatch[1] as QuestionBankBoard,
      classLevel: boardMatch[2],
      subject: boardMatch[3],
    };
  }
  return null;
}

function formatBankSubject(raw: string): string {
  return BANK_SUBJECT_LABELS[raw] || raw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function fisherYatesShuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

interface QuestionPaperBuilderProps {
  settings?: Partial<SystemSettings> | null;
  onBack: () => void;
}

const SECTION_META: Record<
  PaperSection,
  { label: string; shortLabel: string; desc: string; defaultMarks: number }
> = {
  A: { label: "SECTION – A (Objective / MCQ)", shortLabel: 'Sec A (MCQ)', desc: 'वस्तुनिष्ठ प्रश्न', defaultMarks: 1 },
  B: { label: "SECTION – B (Very Short)", shortLabel: 'Sec B (VSA)', desc: 'अति लघु उत्तरीय', defaultMarks: 2 },
  C: { label: "SECTION – C (Short Answer)", shortLabel: 'Sec C (SA)', desc: 'लघु उत्तरीय', defaultMarks: 3 },
  D: { label: "SECTION – D (Long Answer / OR)", shortLabel: 'Sec D (LA)', desc: 'दीर्घ उत्तरीय', defaultMarks: 5 },
  E: { label: "SECTION – E (Case-Based)", shortLabel: 'Sec E (Case)', desc: 'केस आधारित प्रश्न', defaultMarks: 4 },
};

const EXAM_PRESETS: Array<{ category: ExamCategoryType; label: string }> = [
  { category: 'MOCK_TEST', label: 'MOCK TEST EXAMINATION' },
  { category: 'ENTRANCE', label: 'ADMISSION ENTRANCE EXAMINATION' },
  { category: 'UNIT_TEST', label: 'UNIT TEST / PERIODIC ASSESSMENT' },
  { category: 'HALF_YEARLY', label: 'HALF-YEARLY EXAMINATION' },
  { category: 'PRE_BOARD', label: 'PRE-BOARD EXAMINATION' },
  { category: 'ANNUAL', label: 'ANNUAL EXAMINATION' },
  { category: 'GENERAL', label: 'CHAPTER PRACTICE TEST' },
];

const DEFAULT_INSTRUCTIONS = [
  'कृपया जाँच कर लें कि इस प्रश्न-पत्र में मुद्रित पृष्ठ {PAGES} हैं।',
  'प्रश्न-पत्र में दाहिने हाथ की ओर दिए गए कोड नम्बर को छात्र उत्तर-पुस्तिका के मुख पृष्ठ पर लिखें।',
  'कृपया जाँच कर लें कि इस प्रश्न-पत्र में {QUESTIONS} प्रश्न हैं।',
  'कृपया प्रश्न का उत्तर लिखना शुरू करने से पहले, प्रश्न का क्रमांक अवश्य लिखें।',
];

const DEFAULT_GENERAL_LINE =
  '(1) सभी वस्तुनिष्ठ प्रश्न अनिवार्य हैं। (All objective questions are compulsory.)  (2) प्रत्येक सही उत्तर के लिए 1 अंक निर्धारित है।';

const DEFAULT_SAMPLE_QUESTIONS: QuestionPaperItem[] = [
  {
    id: 'sample_q1',
    section: 'A',
    qNo: 1,
    subject: 'Science',
    question: 'अवतल लेंस को अपसारी लेंस क्यों कहा जाता है?',
    options: [
      'यह प्रकाश को एक बिंदु पर केंद्रित करता है',
      'यह प्रकाश की किरणों को फैला देता है',
      'यह प्रकाश को अवशोषित कर लेता है',
      'इनमें से कोई नहीं',
    ],
    correctIndex: 1,
    explanation: 'अवतल लेंस आपतित समांतर किरणों को अपसृत (फैला) देता है, इसलिए इसे अपसारी लेंस कहते हैं।',
    marks: 1,
  },
  {
    id: 'sample_q2',
    section: 'A',
    qNo: 2,
    subject: 'Science',
    question: 'जब प्रकाश की एक किरण सघन माध्यम से विरल माध्यम में प्रवेश करती है, तो यह:',
    options: [
      'अभिलंब की ओर झुक जाती है',
      'अभिलंब से दूर हट जाती है',
      'बिना किसी विचलन के सीधी निकल जाती है',
      'परावर्तित हो जाती है',
    ],
    correctIndex: 1,
    explanation: 'सघन से विरल माध्यम में जाने पर प्रकाश की किरण अभिलंब से दूर हट जाती है।',
    marks: 1,
  },
  {
    id: 'sample_q3',
    section: 'A',
    qNo: 3,
    subject: 'Science',
    question: 'एक लेंस की फोकस दूरी 10 cm है। इस लेंस की क्षमता (D में) कितनी होगी?',
    options: ['11 D', '9 D', '10 D', '0 D'],
    correctIndex: 2,
    explanation: 'P = 100 / f(cm) = 100 / 10 = 10 D।',
    marks: 1,
  },
  {
    id: 'sample_q4',
    section: 'A',
    qNo: 4,
    subject: 'Science',
    question: 'निर्वात में प्रकाश की चाल होती है:',
    options: ['3 × 10⁸ m/s', '2 × 10⁸ m/s', '3 × 10⁶ m/s', '3 × 10¹⁰ m/s'],
    correctIndex: 0,
    explanation: 'निर्वात या वायु में प्रकाश की चाल 3 × 10⁸ मीटर प्रति सेकंड होती है।',
    marks: 1,
  },
];

function makePaperId(prefix = 'qp'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function buildDefaultHeader(_settings?: Partial<SystemSettings> | null): QuestionPaperHeaderConfig {
  const logoUrl = '/branding/nsta-logo.png';
  const contactParts: string[] = [];
  if (SUPPORT_PHONE) contactParts.push(`Ph: ${SUPPORT_PHONE}`);
  if (SUPPORT_EMAIL) contactParts.push(`Email: ${SUPPORT_EMAIL}`);
  contactParts.push('App: NSTA');
  return {
    fullFormTitle: 'NATIONAL STUDY & TRACKING APP',
    shortBrand: 'NSTA',
    tagline: 'Learn Smarter · Track Daily · Crack Every Exam',
    addressLine: 'Smart Study Platform • CBSE • BSEB • Competition Exams',
    contactLine: contactParts.join(' | '),
    logoUrl,
    logoPosition: 'left',
    grayscaleLogo: false,
    setCode: 'SET-01',
    showWatermark: true,
    showStudentStrip: true,
    showInvigilatorSign: true,
  };
}

export const QuestionPaperBuilder: React.FC<QuestionPaperBuilderProps> = ({ settings, onBack }) => {
  const [subTab, setSubTab] = useState<'BUILDER' | 'LIBRARY'>('BUILDER');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const flash = (type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => setNotice((prev) => (prev?.text === text ? null : prev)), 4000);
  };

  // Current Paper State
  const [paperId, setPaperId] = useState<string>(() => makePaperId('qp'));
  const [paperIdCode, setPaperIdCode] = useState<string>('');
  const [paperVersion, setPaperVersion] = useState<number>(1);
  const [versionHistory, setVersionHistory] = useState<SavedQuestionPaper['versionHistory']>([]);
  const [createdAt, setCreatedAt] = useState<string>(() => new Date().toISOString());

  const [paperTitle, setPaperTitle] = useState('MOCK TEST EXAMINATION');
  const [examCategory, setExamCategory] = useState<ExamCategoryType>('MOCK_TEST');
  const [sessionLabel, setSessionLabel] = useState('2026-27');
  const [classLabel, setClassLabel] = useState('Class 10');
  const [subjectLabel, setSubjectLabel] = useState('Science (भौतिकी)');
  const [examDate, setExamDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [fullMarks, setFullMarks] = useState(40);
  const [header, setHeader] = useState<QuestionPaperHeaderConfig>(() => buildDefaultHeader(settings));
  const [instructions, setInstructions] = useState<string[]>(DEFAULT_INSTRUCTIONS);
  const [generalInstructionLine, setGeneralInstructionLine] = useState(DEFAULT_GENERAL_LINE);
  const [twoColumnObjective, setTwoColumnObjective] = useState(true);
  const [density, setDensity] = useState<'ultra' | 'compact' | 'standard'>('compact');
  const [fontSizePx, setFontSizePx] = useState<number>(9.0);
  const [questions, setQuestions] = useState<QuestionPaperItem[]>(DEFAULT_SAMPLE_QUESTIONS);

  // Panels & Modals
  const [showHeaderSettings, setShowHeaderSettings] = useState(false);
  const [showInstructionsEditor, setShowInstructionsEditor] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importText, setImportText] = useState('');
  const [importMode, setImportMode] = useState<'APPEND' | 'REPLACE'>('APPEND');
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Import from Self Study
  const [showSelfStudyImport, setShowSelfStudyImport] = useState(false);
  const [ssIndex, setSsIndex] = useState<SelfStudyIndex | null>(null);
  const [ssLoading, setSsLoading] = useState(false);
  const [ssImportingId, setSsImportingId] = useState<string | null>(null);

  // Import from Default App Question Bank (CBSE / BSEB / COMPETITION)
  const [showDefaultBankModal, setShowDefaultBankModal] = useState(false);
  const [bankManifestFiles, setBankManifestFiles] = useState<string[]>([]);
  const [bankLoading, setBankLoading] = useState(false);
  const [bankLessonsLoading, setBankLessonsLoading] = useState(false);
  const [bankError, setBankError] = useState<string | null>(null);
  const [bankBoard, setBankBoard] = useState<QuestionBankBoard>('bseb');
  const [bankClass, setBankClass] = useState<string>('10');
  const [bankSubjectFile, setBankSubjectFile] = useState<string>('');
  const [bankLessons, setBankLessons] = useState<BankLessonOption[]>([]);
  const [bankSelectedLessons, setBankSelectedLessons] = useState<string[]>([]);
  const [bankLimit, setBankLimit] = useState<number>(0);
  const [bankShuffle, setBankShuffle] = useState<boolean>(false);
  const previewIframeRef = useRef<HTMLIFrameElement | null>(null);
  const qpStageRef = useRef<HTMLDivElement | null>(null);
  const [qpFitScale, setQpFitScale] = useState(1);

  // Single Question Add/Edit Modal
  const [showQModal, setShowQModal] = useState(false);
  const [editingQ, setEditingQ] = useState<QuestionPaperItem | null>(null);
  const [qSection, setQSection] = useState<PaperSection>('A');
  const [qSubject, setQSubject] = useState('Science');
  const [qMarks, setQMarks] = useState(1);
  const [qText, setQText] = useState('');
  const [qHasOpts, setQHasOpts] = useState(true);
  const [qOpts, setQOpts] = useState<[string, string, string, string]>(['', '', '', '']);
  const [qCorrectIdx, setQCorrectIdx] = useState<number>(0);
  const [qExplanation, setQExplanation] = useState('');
  const [qOrText, setQOrText] = useState('');

  // Confirmations
  const [confirmDeleteQId, setConfirmDeleteQId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [savingPaper, setSavingPaper] = useState(false);

  // Library State
  const [libraryPapers, setLibraryPapers] = useState<QuestionPaperMeta[]>([]);
  const [libLoading, setLibLoading] = useState(true);
  const [libSearch, setLibSearch] = useState('');
  const [libClassFilter, setLibClassFilter] = useState('ALL');
  const [libSessionFilter, setLibSessionFilter] = useState('ALL');
  const [confirmLibDeleteId, setConfirmLibDeleteId] = useState<string | null>(null);
  const [historyPaper, setHistoryPaper] = useState<SavedQuestionPaper | null>(null);
  const [cloneTargetMeta, setCloneTargetMeta] = useState<QuestionPaperMeta | null>(null);
  const [cloneSession, setCloneSession] = useState('2027-28');
  const [cloneSetCode, setCloneSetCode] = useState('SET-02');
  const [cloneTitle, setCloneTitle] = useState('');

  // Print Preview State
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewMode, setPreviewMode] = useState<PaperOutputMode>('full');
  const [previewPaperOverride, setPreviewPaperOverride] = useState<SavedQuestionPaper | null>(null);

  useEffect(() => {
    if (!previewOpen) return;
    const el = qpStageRef.current;
    if (!el) return;
    const measure = () => {
      const availW = Math.max(260, el.clientWidth - 16);
      setQpFitScale(Math.min(1, availW / 794));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [previewOpen]);

  const refreshLibrary = async () => {
    setLibLoading(true);
    try {
      const idx = await loadQuestionPaperIndex();
      setLibraryPapers(idx.papers || []);
    } finally {
      setLibLoading(false);
    }
  };

  useEffect(() => {
    void refreshLibrary();
  }, []);

  const totalAddedMarks = useMemo(
    () => questions.reduce((sum, q) => sum + (Number(q.marks) || 1), 0),
    [questions],
  );

  const renumber = (list: QuestionPaperItem[]): QuestionPaperItem[] => {
    const order: PaperSection[] = ['A', 'B', 'C', 'D', 'E'];
    let n = 1;
    const out: QuestionPaperItem[] = [];
    for (const sec of order) {
      for (const q of list.filter((x) => (x.section || 'A') === sec)) {
        out.push({ ...q, qNo: n++ });
      }
    }
    return out;
  };

  const currentPaperSnapshot = (): SavedQuestionPaper => ({
    id: paperId,
    paperIdCode:
      paperIdCode ||
      buildPaperIdCode(header.shortBrand, classLabel, subjectLabel, libraryPapers.length + 1),
    paperTitle,
    examCategory,
    sessionLabel,
    classLabel,
    subjectLabel,
    examDate,
    durationMinutes,
    fullMarks,
    setCode: header.setCode,
    header,
    instructions,
    generalInstructionLine,
    twoColumnObjective,
    fontSizePx,
    density,
    questions: renumber(questions),
    version: paperVersion,
    versionHistory,
    createdAt,
    updatedAt: new Date().toISOString(),
  });

  const loadPaperIntoBuilder = (p: SavedQuestionPaper) => {
    setPaperId(p.id);
    setPaperIdCode(p.paperIdCode);
    setPaperVersion(p.version || 1);
    setVersionHistory(p.versionHistory || []);
    setCreatedAt(p.createdAt || new Date().toISOString());
    setPaperTitle(p.paperTitle);
    setExamCategory(p.examCategory || 'MOCK_TEST');
    setSessionLabel(p.sessionLabel || '2026-27');
    setClassLabel(p.classLabel || 'Class 10');
    setSubjectLabel(p.subjectLabel || 'Science');
    setExamDate(p.examDate || new Date().toISOString().split('T')[0]);
    setDurationMinutes(p.durationMinutes || 60);
    setFullMarks(p.fullMarks || 40);
    setHeader(p.header || buildDefaultHeader(settings));
    setInstructions(p.instructions?.length ? p.instructions : DEFAULT_INSTRUCTIONS);
    setGeneralInstructionLine(p.generalInstructionLine || DEFAULT_GENERAL_LINE);
    setTwoColumnObjective(p.twoColumnObjective ?? true);
    setDensity(p.density || 'compact');
    setFontSizePx(p.fontSizePx || 9.0);
    setQuestions(p.questions || []);
    setSubTab('BUILDER');
  };

  const handleSaveCurrentPaper = async () => {
    if (questions.length === 0) {
      flash('err', 'Kam se kam 1 question add karein save karne se pehle.');
      return;
    }
    setSavingPaper(true);
    try {
      const { saved, index } = await saveQuestionPaper(currentPaperSnapshot());
      setPaperId(saved.id);
      setPaperIdCode(saved.paperIdCode);
      setPaperVersion(saved.version);
      setVersionHistory(saved.versionHistory || []);
      setLibraryPapers(index.papers);
      flash('ok', `Paper save ho gaya! (${saved.paperIdCode} • v${saved.version})`);
    } catch {
      flash('err', 'Paper save karne me dikkat aayi.');
    } finally {
      setSavingPaper(false);
    }
  };

  const handleStartNewPaper = () => {
    setPaperId(makePaperId('qp'));
    setPaperIdCode('');
    setPaperVersion(1);
    setVersionHistory([]);
    setCreatedAt(new Date().toISOString());
    setQuestions([]);
    setFullMarks(20);
    flash('ok', 'Naya blank paper ready hai. JSON ya Self Study se MCQ import karein.');
  };

  // Import JSON or Raw Text via existing selfStudyParser
  const handleRunImport = () => {
    setImportError(null);
    const trimmed = importText.trim();
    if (!trimmed) {
      setImportError('Kripya JSON ya MCQ text paste karein (ya .json file upload karein).');
      return;
    }
    const parsed = parseSelfStudyInput(trimmed);
    const allMcqs = parsed.topics.flatMap((t) => t.mcqs);
    if (allMcqs.length === 0) {
      setImportError('Koi valid MCQ nahi mila. JSON format ya Q1./A)/B)/C)/D)/Answer: check karein.');
      return;
    }
    const startNo = importMode === 'REPLACE' ? 1 : questions.length + 1;
    const items = selfStudyMcqsToPaperItems(allMcqs, subjectLabel, startNo, 1);
    const nextList = importMode === 'REPLACE' ? items : renumber([...questions, ...items]);
    setQuestions(nextList);
    setFullMarks(nextList.reduce((s, q) => s + (Number(q.marks) || 1), 0));
    setImportText('');
    setShowImportModal(false);
    flash('ok', `${items.length} MCQs ${importMode === 'REPLACE' ? 'load' : 'add'} ho gaye! (${parsed.format})`);
  };

  const handleJsonFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      setImportText(content);
      setImportError(null);
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  // Import from Self Study Lessons
  const openSelfStudyImporter = async () => {
    setShowSelfStudyImport(true);
    setSsLoading(true);
    try {
      const idx = await loadSelfStudyIndex();
      setSsIndex(idx);
    } finally {
      setSsLoading(false);
    }
  };

  const handleImportFromSelfStudyLesson = async (lessonId: string, mode: 'APPEND' | 'REPLACE') => {
    setSsImportingId(lessonId);
    try {
      const lesson = await loadSelfStudyLesson(lessonId);
      if (!lesson) {
        flash('err', 'Lesson load nahi ho saka.');
        return;
      }
      const mcqs = lesson.topics.flatMap((t) => t.mcqs);
      if (mcqs.length === 0) {
        flash('err', 'Is lesson me koi MCQ nahi hai.');
        return;
      }
      const startNo = mode === 'REPLACE' ? 1 : questions.length + 1;
      const items = selfStudyMcqsToPaperItems(mcqs, lesson.subjectName || subjectLabel, startNo, 1);
      const nextList = mode === 'REPLACE' ? items : renumber([...questions, ...items]);
      setQuestions(nextList);
      setFullMarks(nextList.reduce((s, q) => s + (Number(q.marks) || 1), 0));
      if (mode === 'REPLACE' && lesson.subjectName) setSubjectLabel(lesson.subjectName);
      setShowSelfStudyImport(false);
      flash('ok', `"${lesson.title}" se ${items.length} MCQs paper me aa gaye!`);
    } finally {
      setSsImportingId(null);
    }
  };

  // Default Question Bank Importer (CBSE / BSEB / COMPETITION)
  const bankAvailableClasses = useMemo(() => {
    if (bankBoard === 'competition') return [];
    const set = new Set<string>();
    bankManifestFiles.forEach((f) => {
      const m = parseBankFileMeta(f);
      if (m && m.board === bankBoard) set.add(m.classLevel);
    });
    return Array.from(set).sort((a, b) => Number(a) - Number(b));
  }, [bankManifestFiles, bankBoard]);

  const bankAvailableSubjects = useMemo(() => {
    const out: Array<{ file: string; subject: string; label: string }> = [];
    bankManifestFiles.forEach((f) => {
      const m = parseBankFileMeta(f);
      if (!m || m.board !== bankBoard) return;
      if (bankBoard !== 'competition' && m.classLevel !== bankClass) return;
      out.push({ file: f, subject: m.subject, label: formatBankSubject(m.subject) });
    });
    return out.sort((a, b) => a.label.localeCompare(b.label));
  }, [bankManifestFiles, bankBoard, bankClass]);

  const loadBankSubjectFile = async (fileName: string) => {
    if (!fileName) {
      setBankLessons([]);
      setBankSelectedLessons([]);
      return;
    }
    setBankLessonsLoading(true);
    setBankError(null);
    try {
      const res = await fetch(`/data/mcq-bank/${encodeURIComponent(fileName)}.json`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = (await res.json()) as SubjectQuestionBankPayload;
      const meta = parseBankFileMeta(fileName);
      const effBoard: QuestionBankBoard = payload.board || meta?.board || bankBoard;
      const effClass = String(payload.classLevel || meta?.classLevel || bankClass);
      const effSubject = payload.subjectId || meta?.subject || 'general';
      const subjLabel = formatBankSubject(effSubject).split('(')[0].trim();

      const lessonsObj = payload.lessons || {};
      const parsed: BankLessonOption[] = Object.entries(lessonsObj)
        .map(([key, tuples]) => {
          const validTuples = Array.isArray(tuples) ? (tuples as CompactQuestionTuple[]) : [];
          const items: QuestionPaperItem[] = [];
          validTuples.forEach((t, idx) => {
            if (!Array.isArray(t) || !t[1] || !Array.isArray(t[2]) || t[2].length < 2) return;
            const opts = t[2].slice(0, 4).map((o) => String(o ?? '').trim());
            const ansIdx = typeof t[3] === 'number' && t[3] >= 0 && t[3] < opts.length ? t[3] : 0;
            items.push({
              id: makePaperId(`bk_${idx}`),
              section: 'A',
              qNo: idx + 1,
              subject: subjLabel,
              question: String(t[1]).trim(),
              options: opts,
              correctIndex: ansIdx,
              explanation: String(t[4] || '').trim(),
              marks: 1,
            });
          });
          if (items.length === 0) return null;
          let title = key;
          try {
            title = deriveCleanLessonTitle(key, effBoard, effClass, effSubject, validTuples) || key;
          } catch {
            title = key.replace(/_/g, ' ');
          }
          return { key, title, items, count: items.length };
        })
        .filter((x): x is BankLessonOption => Boolean(x));

      setBankLessons(parsed);
      setBankSelectedLessons(parsed.map((l) => l.key));
    } catch {
      setBankError('Is subject ke questions load nahi hue. Dobara try karein.');
      setBankLessons([]);
      setBankSelectedLessons([]);
    } finally {
      setBankLessonsLoading(false);
    }
  };

  const openDefaultBankImporter = async () => {
    setShowDefaultBankModal(true);
    setBankError(null);
    if (bankManifestFiles.length > 0) return;
    setBankLoading(true);
    try {
      const res = await fetch('/data/mcq-bank/manifest.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { files?: string[] };
      const files = Array.isArray(data?.files) ? data.files : [];
      setBankManifestFiles(files);
      if (files.length === 0) {
        setBankError('App ke default question bank me koi file nahi mili.');
      }
    } catch {
      setBankError('Question bank list load nahi ho payi.');
    } finally {
      setBankLoading(false);
    }
  };

  useEffect(() => {
    if (!showDefaultBankModal || bankManifestFiles.length === 0) return;
    if (bankBoard !== 'competition' && bankAvailableClasses.length > 0 && !bankAvailableClasses.includes(bankClass)) {
      setBankClass(bankAvailableClasses.includes('10') ? '10' : bankAvailableClasses[0]);
      return;
    }
    const stillValid = bankAvailableSubjects.some((s) => s.file === bankSubjectFile);
    if (!stillValid) {
      const nextFile = bankAvailableSubjects[0]?.file || '';
      setBankSubjectFile(nextFile);
    }
  }, [showDefaultBankModal, bankManifestFiles, bankBoard, bankClass, bankAvailableClasses, bankAvailableSubjects, bankSubjectFile]);

  useEffect(() => {
    if (!showDefaultBankModal || !bankSubjectFile) return;
    void loadBankSubjectFile(bankSubjectFile);
  }, [showDefaultBankModal, bankSubjectFile]);

  const bankSelectedCount = useMemo(
    () =>
      bankLessons
        .filter((l) => bankSelectedLessons.includes(l.key))
        .reduce((sum, l) => sum + l.count, 0),
    [bankLessons, bankSelectedLessons],
  );

  const handleImportDefaultBank = (mode: 'APPEND' | 'REPLACE') => {
    let pool: QuestionPaperItem[] = [];
    bankLessons.forEach((les) => {
      if (bankSelectedLessons.includes(les.key)) {
        pool.push(...les.items.map((item) => ({ ...item, id: makePaperId('bq') })));
      }
    });
    if (pool.length === 0) {
      setBankError('Kam se kam 1 chapter select karein.');
      return;
    }
    if (bankShuffle) pool = fisherYatesShuffle(pool);
    const limit = Math.max(0, Math.floor(Number(bankLimit) || 0));
    if (limit > 0 && pool.length > limit) {
      pool = pool.slice(0, limit);
    }
    const nextList = mode === 'REPLACE' ? renumber(pool) : renumber([...questions, ...pool]);
    setQuestions(nextList);
    setFullMarks(nextList.reduce((s, q) => s + (Number(q.marks) || 1), 0));
    if (mode === 'REPLACE') {
      const meta = parseBankFileMeta(bankSubjectFile);
      if (meta) {
        setClassLabel(
          meta.board === 'competition'
            ? 'Competition Exam'
            : `${meta.board.toUpperCase()} Class ${meta.classLevel}`,
        );
        setSubjectLabel(formatBankSubject(meta.subject));
      }
    }
    setShowDefaultBankModal(false);
    flash(
      'ok',
      `Default Bank se ${pool.length} MCQs ${mode === 'REPLACE' ? 'paper me set' : 'add'} ho gaye!`,
    );
  };

  // Add / Edit Question Modal
  const openAddQModal = (sec: PaperSection = 'A') => {
    setEditingQ(null);
    setQSection(sec);
    setQSubject(subjectLabel.split('(')[0].trim() || 'General');
    setQMarks(SECTION_META[sec].defaultMarks);
    setQText('');
    setQHasOpts(sec === 'A');
    setQOpts(['', '', '', '']);
    setQCorrectIdx(0);
    setQExplanation('');
    setQOrText('');
    setShowQModal(true);
  };

  const openEditQModal = (q: QuestionPaperItem) => {
    setEditingQ(q);
    setQSection(q.section || 'A');
    setQSubject(q.subject || subjectLabel);
    setQMarks(q.marks || 1);
    setQText(q.question || '');
    const hasO = Array.isArray(q.options) && q.options.length > 0;
    setQHasOpts(hasO);
    setQOpts(
      hasO
        ? [q.options?.[0] || '', q.options?.[1] || '', q.options?.[2] || '', q.options?.[3] || '']
        : ['', '', '', ''],
    );
    setQCorrectIdx(typeof q.correctIndex === 'number' ? q.correctIndex : 0);
    setQExplanation(q.explanation || q.modelAnswer || '');
    setQOrText(q.orQuestion || '');
    setShowQModal(true);
  };

  const handleSaveQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!qText.trim()) return;
    const item: QuestionPaperItem = {
      id: editingQ?.id || makePaperId('q'),
      section: qSection,
      qNo: editingQ?.qNo || questions.length + 1,
      subject: qSubject.trim() || subjectLabel,
      question: qText.trim(),
      options: qHasOpts ? qOpts.map((o) => o.trim()) : undefined,
      correctIndex: qHasOpts ? qCorrectIdx : undefined,
      explanation: qExplanation.trim(),
      modelAnswer: !qHasOpts ? qExplanation.trim() : undefined,
      orQuestion: qOrText.trim() || undefined,
      marks: Math.max(1, Number(qMarks) || 1),
    };
    const next = editingQ
      ? renumber(questions.map((x) => (x.id === editingQ.id ? item : x)))
      : renumber([...questions, item]);
    setQuestions(next);
    setShowQModal(false);
    flash('ok', editingQ ? 'Question update ho gaya.' : 'Question add ho gaya.');
  };

  const handleDeleteQuestion = (id: string) => {
    if (confirmDeleteQId !== id) {
      setConfirmDeleteQId(id);
      return;
    }
    setQuestions((prev) => renumber(prev.filter((q) => q.id !== id)));
    setConfirmDeleteQId(null);
  };

  const handleMoveQ = (id: string, dir: -1 | 1) => {
    setQuestions((prev) => {
      const idx = prev.findIndex((q) => q.id === id);
      if (idx === -1) return prev;
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      if (prev[idx].section !== prev[target].section) return prev;
      const copy = [...prev];
      [copy[idx], copy[target]] = [copy[target], copy[idx]];
      return renumber(copy);
    });
  };

  // Compute live A4 Bundle for Preview / Print / Download (uses real DOM measurement when preview is open)
  const activeBundle = useMemo(() => {
    const src = previewPaperOverride || {
      paperTitle,
      sessionLabel,
      classLabel,
      subjectLabel,
      examDate,
      durationMinutes,
      fullMarks,
      setCode: header.setCode,
      header,
      instructions,
      generalInstructionLine,
      twoColumnObjective,
      fontSizePx,
      density,
      questions,
    };
    const renderInput = {
      paperTitle: src.paperTitle,
      sessionLabel: src.sessionLabel,
      classLabel: src.classLabel,
      subjectLabel: src.subjectLabel,
      examDate: src.examDate,
      durationMinutes: src.durationMinutes,
      fullMarks: src.fullMarks,
      setCode: src.header.setCode || src.setCode,
      header: src.header,
      instructions: src.instructions,
      generalInstructionLine: src.generalInstructionLine,
      twoColumnObjective: src.twoColumnObjective,
      fontSizePx,
      density,
      questions: src.questions,
      mode: previewMode,
    };
    return previewOpen
      ? measureAndPaginateQuestionPaper(renderInput)
      : buildQuestionPaperBundle(renderInput);
  }, [
    previewOpen,
    previewPaperOverride,
    paperTitle,
    sessionLabel,
    classLabel,
    subjectLabel,
    examDate,
    durationMinutes,
    fullMarks,
    header,
    instructions,
    generalInstructionLine,
    twoColumnObjective,
    fontSizePx,
    density,
    questions,
    previewMode,
  ]);

  const openPreview = (mode: PaperOutputMode = 'full', override?: SavedQuestionPaper | null) => {
    if (override) {
      if (typeof override.fontSizePx === 'number') setFontSizePx(override.fontSizePx);
      if (override.density) setDensity(override.density);
    }
    setPreviewPaperOverride(override || null);
    setPreviewMode(mode);
    setPreviewOpen(true);
  };

  const handleDownloadHtml = () => {
    const html = buildStandalonePrintableHtml(activeBundle);
    void saveTextUniversal(html, activeBundle.docTitle, 'html', 'text/html;charset=utf-8').then((res) => {
      if (res.method === 'cancelled') return;
      if (res.ok) {
        flash(
          'ok',
          res.method === 'share'
            ? 'HTML ready — Files/Save select karke PDF Print kar sakte hain.'
            : 'Printable A4 HTML download ho gayi (open karke PDF Save kar sakte hain).',
        );
      } else {
        flash('err', 'HTML download nahi ho paya — dubara try karein.');
      }
    });
  };

  const handleDownloadJsonBackup = (p: SavedQuestionPaper) => {
    const rawName = `${(p.paperIdCode || p.paperTitle).replace(/[^a-zA-Z0-9_-]+/g, '_')}_v${p.version}`;
    void saveTextUniversal(exportQuestionPaperJson(p), rawName, 'json', 'application/json').then((res) => {
      if (res.method === 'cancelled') return;
      flash(res.ok ? 'ok' : 'err', res.ok ? 'JSON backup download ho gaya.' : 'JSON download fail hua.');
    });
  };

  const handleLogoFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setHeader((prev) => ({ ...prev, logoUrl: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Library Filters
  const libClasses = useMemo(
    () => Array.from(new Set(libraryPapers.map((p) => p.classLabel).filter(Boolean))),
    [libraryPapers],
  );
  const libSessions = useMemo(
    () => Array.from(new Set(libraryPapers.map((p) => p.sessionLabel).filter(Boolean))).sort().reverse(),
    [libraryPapers],
  );
  const filteredLibrary = useMemo(() => {
    const q = libSearch.trim().toLowerCase();
    return libraryPapers.filter((p) => {
      if (libClassFilter !== 'ALL' && p.classLabel !== libClassFilter) return false;
      if (libSessionFilter !== 'ALL' && p.sessionLabel !== libSessionFilter) return false;
      if (!q) return true;
      return (
        p.paperIdCode.toLowerCase().includes(q) ||
        p.paperTitle.toLowerCase().includes(q) ||
        p.subjectLabel.toLowerCase().includes(q) ||
        p.classLabel.toLowerCase().includes(q)
      );
    });
  }, [libraryPapers, libSearch, libClassFilter, libSessionFilter]);

  const sectionsOrder: PaperSection[] = ['A', 'B', 'C', 'D', 'E'];

  return (
    <div className="space-y-5 max-w-7xl mx-auto pb-16">
      {/* Top Bar */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 text-white shadow-xl space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer shrink-0"
              title="Back to Dashboard"
            >
              <ArrowLeft size={18} />
            </button>
            <div className="min-w-0">
              <h2 className="text-lg sm:text-xl font-black tracking-tight flex items-center gap-2 flex-wrap">
                <FileText className="w-5 h-5 text-amber-400 shrink-0" />
                <span>Question Paper Builder &amp; Answer Key</span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {header.fullFormTitle} • 2-Column A4 Exam Layout + Official Answer Key
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSubTab('BUILDER')}
              className={`px-3.5 py-2 rounded-xl text-xs font-black cursor-pointer transition ${
                subTab === 'BUILDER'
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              Paper Builder
            </button>
            <button
              type="button"
              onClick={() => setSubTab('LIBRARY')}
              className={`px-3.5 py-2 rounded-xl text-xs font-black cursor-pointer transition flex items-center gap-1.5 ${
                subTab === 'LIBRARY'
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              <Archive size={14} />
              <span>Saved Library ({libraryPapers.length})</span>
            </button>
          </div>
        </div>

        {notice && (
          <div
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border ${
              notice.type === 'ok'
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                : 'bg-rose-500/15 border-rose-500/40 text-rose-200'
            }`}
          >
            {notice.text}
          </div>
        )}

        {subTab === 'BUILDER' && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={() => setShowHeaderSettings((s) => !s)}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Settings2 size={14} className="text-sky-400" />
              <span>Header &amp; Logo</span>
            </button>
            <button
              type="button"
              onClick={() => setShowInstructionsEditor((s) => !s)}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <BookOpen size={14} className="text-emerald-400" />
              <span>Instructions</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSaveCurrentPaper()}
              disabled={savingPaper}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {savingPaper ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              <span>Save Paper</span>
            </button>
            <button
              type="button"
              onClick={() => openPreview('full')}
              disabled={questions.length === 0}
              className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Printer size={14} />
              <span>Preview &amp; Print A4</span>
            </button>
            <button
              type="button"
              onClick={() => openPreview('answer_key_only')}
              disabled={questions.length === 0}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-amber-400/30 text-amber-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Award size={14} />
              <span>Answer Key</span>
            </button>
            <button
              type="button"
              onClick={() => handleDownloadJsonBackup(currentPaperSnapshot())}
              disabled={questions.length === 0}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <FileCode2 size={14} className="text-amber-300" />
              <span>JSON Backup</span>
            </button>
            <button
              type="button"
              onClick={handleStartNewPaper}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs font-bold ml-auto cursor-pointer"
            >
              + New Blank Paper
            </button>
          </div>
        )}
      </div>

      {/* ────────────────────────── BUILDER TAB ────────────────────────── */}
      {subTab === 'BUILDER' && (
        <div className="space-y-4">
          {/* Header & Logo Settings (Collapsible) */}
          {showHeaderSettings && (
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                <h3 className="text-sm font-black text-slate-900">
                  Paper Header &amp; Branding (Page 1 Masthead)
                </h3>
                <button
                  type="button"
                  onClick={() => setShowHeaderSettings(false)}
                  className="text-xs font-bold text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Close ✕
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="md:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">
                    App Full Form / Heading (Bold Capital)
                  </label>
                  <input
                    type="text"
                    value={header.fullFormTitle}
                    onChange={(e) => setHeader({ ...header, fullFormTitle: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold uppercase"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Set Code (Top Right Box)</label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={header.setCode}
                      onChange={(e) => setHeader({ ...header, setCode: e.target.value.toUpperCase() })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-black uppercase"
                    />
                    {['SET-01', 'SET-02', 'SET-03'].map((sc) => (
                      <button
                        key={sc}
                        type="button"
                        onClick={() => setHeader({ ...header, setCode: sc })}
                        className="px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-[10px] font-bold shrink-0 cursor-pointer"
                      >
                        {sc.replace('SET-', '')}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Tagline (Italic)</label>
                  <input
                    type="text"
                    value={header.tagline}
                    onChange={(e) => setHeader({ ...header, tagline: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Address / Platform Subtitle</label>
                  <input
                    type="text"
                    value={header.addressLine}
                    onChange={(e) => setHeader({ ...header, addressLine: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Phone / Email / Website</label>
                  <input
                    type="text"
                    value={header.contactLine}
                    onChange={(e) => setHeader({ ...header, contactLine: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">Logo URL or Upload</label>
                  <div className="flex items-center gap-2">
                    <img
                      src={header.logoUrl || '/branding/nsta-logo.png'}
                      alt="Logo"
                      className={`w-10 h-10 rounded-full object-contain border border-slate-300 bg-white shrink-0 ${
                        header.grayscaleLogo ? 'grayscale contrast-125' : ''
                      }`}
                    />
                    <input
                      type="text"
                      value={header.logoUrl}
                      onChange={(e) => setHeader({ ...header, logoUrl: e.target.value })}
                      className="flex-1 px-3 py-2 border border-slate-300 rounded-xl"
                      placeholder="/branding/nsta-logo.png"
                    />
                    <label className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 font-bold cursor-pointer shrink-0">
                      Upload
                      <input type="file" accept="image/*" onChange={handleLogoFileUpload} className="hidden" />
                    </label>
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Logo Position</label>
                  <select
                    value={header.logoPosition}
                    onChange={(e) =>
                      setHeader({ ...header, logoPosition: e.target.value as 'left' | 'center' })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                  >
                    <option value="left">Left of Heading (PDF style)</option>
                    <option value="center">Center Above Heading</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs pt-2 border-t border-slate-100">
                <label className="flex items-center gap-1.5 font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={header.grayscaleLogo}
                    onChange={(e) => setHeader({ ...header, grayscaleLogo: e.target.checked })}
                  />
                  Black &amp; White Print Logo
                </label>
                <label className="flex items-center gap-1.5 font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={header.showStudentStrip}
                    onChange={(e) => setHeader({ ...header, showStudentStrip: e.target.checked })}
                  />
                  Name / Roll No / Sec Box
                </label>
                <label className="flex items-center gap-1.5 font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={header.showInvigilatorSign}
                    onChange={(e) => setHeader({ ...header, showInvigilatorSign: e.target.checked })}
                  />
                  Invigilator Sign Box
                </label>
                <label className="flex items-center gap-1.5 font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={header.showWatermark}
                    onChange={(e) => setHeader({ ...header, showWatermark: e.target.checked })}
                  />
                  Watermark 0.3 ({header.shortBrand})
                </label>
              </div>
            </div>
          )}

          {/* Instructions Editor (Collapsible) */}
          {showInstructionsEditor && (
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3 text-xs">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                <h3 className="text-sm font-black text-slate-900">
                  General Instructions (Auto placeholders: {'{PAGES}'}, {'{QUESTIONS}'}, {'{MARKS}'})
                </h3>
                <button
                  type="button"
                  onClick={() => setShowInstructionsEditor(false)}
                  className="text-xs font-bold text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Close ✕
                </button>
              </div>
              <textarea
                rows={4}
                value={instructions.join('\n')}
                onChange={(e) => setInstructions(e.target.value.split('\n'))}
                className="w-full p-3 border border-slate-300 rounded-xl leading-relaxed"
              />
              <div>
                <label className="block font-bold text-slate-700 mb-1">Bottom Bold General Instructions Line</label>
                <input
                  type="text"
                  value={generalInstructionLine}
                  onChange={(e) => setGeneralInstructionLine(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>
            </div>
          )}

          {/* Exam Config Card */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-600 mb-1">Exam Name / Paper Banner</label>
                <div className="flex gap-2">
                  <select
                    value={examCategory}
                    onChange={(e) => {
                      const cat = e.target.value as ExamCategoryType;
                      setExamCategory(cat);
                      const preset = EXAM_PRESETS.find((x) => x.category === cat);
                      if (preset) setPaperTitle(preset.label);
                    }}
                    className="w-2/5 px-2.5 py-2 border border-slate-300 rounded-xl font-bold bg-slate-50"
                  >
                    {EXAM_PRESETS.map((p) => (
                      <option key={p.category} value={p.category}>
                        {p.category.replace('_', ' ')}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={paperTitle}
                    onChange={(e) => setPaperTitle(e.target.value)}
                    className="w-3/5 px-3 py-2 border border-slate-300 rounded-xl font-bold uppercase"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Session</label>
                <input
                  type="text"
                  value={sessionLabel}
                  onChange={(e) => setSessionLabel(e.target.value)}
                  placeholder="2026-27"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Class / Exam</label>
                <input
                  type="text"
                  value={classLabel}
                  onChange={(e) => setClassLabel(e.target.value)}
                  placeholder="Class 10 / SSC / BPSC"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Subject</label>
                <input
                  type="text"
                  value={subjectLabel}
                  onChange={(e) => setSubjectLabel(e.target.value)}
                  placeholder="Science (भौतिकी)"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Time (Minutes)</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={15}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Math.max(15, Number(e.target.value) || 60))}
                    className="w-20 px-2.5 py-2 border border-slate-300 rounded-xl font-bold"
                  />
                  {[30, 60, 90, 120, 180].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setDurationMinutes(m)}
                      className={`px-2 py-1.5 rounded-lg text-[10px] font-bold cursor-pointer ${
                        durationMinutes === m ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {m >= 60 ? `${m / 60}h` : `${m}m`}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Full Marks (F.M.)</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={1}
                    value={fullMarks}
                    onChange={(e) => setFullMarks(Math.max(1, Number(e.target.value) || 1))}
                    className="w-20 px-2.5 py-2 border border-slate-300 rounded-xl font-black"
                  />
                  <button
                    type="button"
                    onClick={() => setFullMarks(Math.max(1, totalAddedMarks))}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[10px] font-bold cursor-pointer"
                  >
                    Match Qs ({totalAddedMarks})
                  </button>
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">A4 Layout</label>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTwoColumnObjective(true)}
                    className={`flex-1 py-2 rounded-xl text-[11px] font-bold border cursor-pointer ${
                      twoColumnObjective
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-600 border-slate-300'
                    }`}
                  >
                    2-Col (95% Pack)
                  </button>
                  <button
                    type="button"
                    onClick={() => setTwoColumnObjective(false)}
                    className={`flex-1 py-2 rounded-xl text-[11px] font-bold border cursor-pointer ${
                      !twoColumnObjective
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-600 border-slate-300'
                    }`}
                  >
                    1-Col
                  </button>
                </div>
              </div>
              <div className="col-span-2 lg:col-span-4 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                  <span className="text-[11px] font-black text-slate-700 whitespace-nowrap">Font Size:</span>
                  <button
                    type="button"
                    onClick={() => setFontSizePx((v) => Math.max(6.5, Number((v - 0.25).toFixed(2))))}
                    className="w-7 h-7 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 font-black text-sm leading-none cursor-pointer"
                    aria-label="Decrease font size"
                  >
                    −
                  </button>
                  <input
                    type="range"
                    min={6.5}
                    max={13.5}
                    step={0.25}
                    value={fontSizePx}
                    onChange={(e) => setFontSizePx(Number(e.target.value))}
                    className="flex-1 min-w-[90px] accent-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => setFontSizePx((v) => Math.min(13.5, Number((v + 0.25).toFixed(2))))}
                    className="w-7 h-7 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 font-black text-sm leading-none cursor-pointer"
                    aria-label="Increase font size"
                  >
                    +
                  </button>
                  <span className="font-mono font-black text-[11px] text-slate-900 w-12 text-right">
                    {fontSizePx.toFixed(2).replace(/\.00$/, '.0')}px
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-600">Spacing:</span>
                  {(['ultra', 'compact', 'standard'] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDensity(d)}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase border cursor-pointer ${
                        density === d
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Balance & Import Action Strip */}
            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void openDefaultBankImporter()}
                  className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-sm"
                >
                  <BookOpen size={14} />
                  <span>Default Bank (CBSE/BSEB)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setImportError(null);
                    setShowImportModal(true);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <FileJson size={14} />
                  <span>Paste / Upload JSON or MCQ Text</span>
                </button>
                <button
                  type="button"
                  onClick={() => void openSelfStudyImporter()}
                  className="px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <Layers size={14} />
                  <span>Import from Self Study</span>
                </button>
                <button
                  type="button"
                  onClick={() => openAddQModal('A')}
                  className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus size={14} />
                  <span>Add Question</span>
                </button>
              </div>

              <div className="flex items-center gap-2 text-xs">
                <span className="font-bold text-slate-600">
                  {questions.length} Qs • <strong className="text-slate-900">{totalAddedMarks} / {fullMarks}</strong> Marks
                </span>
                {totalAddedMarks === fullMarks ? (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold flex items-center gap-1">
                    <CheckCircle2 size={12} /> Balanced
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold">
                    {totalAddedMarks < fullMarks ? `${fullMarks - totalAddedMarks} left` : `+${totalAddedMarks - fullMarks} extra`}
                  </span>
                )}
                {questions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!confirmClearAll) {
                        setConfirmClearAll(true);
                        return;
                      }
                      setQuestions([]);
                      setConfirmClearAll(false);
                    }}
                    onBlur={() => setConfirmClearAll(false)}
                    className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                      confirmClearAll ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-500 hover:bg-rose-50 hover:text-rose-600'
                    }`}
                  >
                    {confirmClearAll ? 'Confirm Clear?' : 'Clear All'}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Questions List by Section */}
          <div className="space-y-4">
            {sectionsOrder.map((sec) => {
              const secItems = questions.filter((q) => (q.section || 'A') === sec);
              if (sec !== 'A' && secItems.length === 0) return null;
              return (
                <div key={sec} className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs sm:text-sm font-black text-slate-900">{SECTION_META[sec].label}</h4>
                      <p className="text-[11px] text-slate-500">
                        {SECTION_META[sec].desc} • {secItems.length} Questions •{' '}
                        {secItems.reduce((s, q) => s + (Number(q.marks) || 1), 0)} Marks
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {sec === 'A' &&
                        (['B', 'C', 'D', 'E'] as PaperSection[]).map((other) => (
                          <button
                            key={other}
                            type="button"
                            onClick={() => openAddQModal(other)}
                            className="hidden sm:inline-flex px-2 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-[10px] font-bold text-slate-700 cursor-pointer"
                          >
                            + Sec {other}
                          </button>
                        ))}
                      <button
                        type="button"
                        onClick={() => openAddQModal(sec)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Plus size={12} /> Add
                      </button>
                    </div>
                  </div>

                  <div className="p-3 sm:p-4 space-y-2.5">
                    {secItems.length === 0 ? (
                      <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-300 rounded-xl">
                        Abhi koi question nahi hai. Upar <strong>Paste / Upload JSON</strong>, <strong>Import from Self Study</strong>, ya <strong>Add Question</strong> dabayein.
                      </div>
                    ) : (
                      secItems.map((q) => (
                        <div
                          key={q.id}
                          className="p-3 rounded-xl border border-slate-200 hover:border-slate-300 bg-white space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2 min-w-0 flex-1">
                              <span className="px-2 py-0.5 rounded bg-slate-900 text-white text-[11px] font-black shrink-0">
                                Q.{q.qNo}
                              </span>
                              <div
                                className="text-xs font-semibold text-slate-900 whitespace-pre-line break-words min-w-0"
                                dangerouslySetInnerHTML={{ __html: renderMathInText(q.question) }}
                              />
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-black">
                                {q.marks}M
                              </span>
                              <button
                                type="button"
                                onClick={() => handleMoveQ(q.id, -1)}
                                className="p-1 rounded hover:bg-slate-100 text-slate-500 cursor-pointer"
                                title="Move Up"
                              >
                                <ChevronUp size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleMoveQ(q.id, 1)}
                                className="p-1 rounded hover:bg-slate-100 text-slate-500 cursor-pointer"
                                title="Move Down"
                              >
                                <ChevronDown size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditQModal(q)}
                                className="p-1 rounded hover:bg-slate-100 text-indigo-600 cursor-pointer"
                                title="Edit"
                              >
                                <Edit3 size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteQuestion(q.id)}
                                onBlur={() => setConfirmDeleteQId((p) => (p === q.id ? null : p))}
                                className={`p-1 rounded text-[10px] font-bold flex items-center gap-0.5 cursor-pointer ${
                                  confirmDeleteQId === q.id
                                    ? 'bg-rose-600 text-white px-1.5'
                                    : 'hover:bg-rose-50 text-rose-500'
                                }`}
                                title="Delete"
                              >
                                <Trash2 size={14} />
                                {confirmDeleteQId === q.id && <span>Confirm</span>}
                              </button>
                            </div>
                          </div>

                          {Array.isArray(q.options) && q.options.length > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-1.5 pl-9">
                              {q.options.map((opt, oi) => (
                                <div
                                  key={oi}
                                  className={`px-2 py-1 rounded-lg text-[11px] border ${
                                    q.correctIndex === oi
                                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-bold'
                                      : 'bg-slate-50 border-slate-200 text-slate-700'
                                  }`}
                                >
                                  <span className="font-black mr-1">({String.fromCharCode(97 + oi)})</span>
                                  <span dangerouslySetInnerHTML={{ __html: renderMathInText(opt) }} />
                                </div>
                              ))}
                            </div>
                          )}

                          {q.orQuestion && (
                            <div className="ml-9 px-2.5 py-1.5 rounded-lg bg-slate-50 border-l-2 border-slate-700 text-[11px] text-slate-700">
                              <strong className="mr-1">अथवा / OR:</strong>
                              {q.orQuestion}
                            </div>
                          )}

                          {(q.explanation || q.modelAnswer) && (
                            <div className="ml-9 text-[11px] text-slate-600 bg-slate-50 px-2.5 py-1 rounded-lg">
                              <strong className="text-slate-800">Key: </strong>
                              <span
                                className="inline-block align-top space-y-0.5"
                                dangerouslySetInnerHTML={{
                                  __html: formatSelfStudyExplanationHtml(q.explanation || q.modelAnswer || ''),
                                }}
                              />
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ────────────────────────── LIBRARY TAB ────────────────────────── */}
      {subTab === 'LIBRARY' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs shadow-sm">
            <div className="relative sm:col-span-2">
              <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                value={libSearch}
                onChange={(e) => setLibSearch(e.target.value)}
                placeholder="Search paper ID, title, class, subject..."
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl"
              />
            </div>
            <select
              value={libClassFilter}
              onChange={(e) => setLibClassFilter(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-xl font-bold"
            >
              <option value="ALL">All Classes</option>
              {libClasses.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={libSessionFilter}
              onChange={(e) => setLibSessionFilter(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-xl font-bold"
            >
              <option value="ALL">All Sessions</option>
              {libSessions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          {libLoading ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
              <Loader2 className="animate-spin text-indigo-600" />
              Saved papers load ho rahe hain...
            </div>
          ) : filteredLibrary.length === 0 ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-10 text-center space-y-2">
              <Archive className="mx-auto text-slate-400" size={32} />
              <p className="text-sm font-black text-slate-800">Abhi koi saved question paper nahi hai</p>
              <p className="text-xs text-slate-500">Paper Builder me paper banakar "Save Paper" dabayein.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredLibrary.map((m) => (
                <div
                  key={m.id}
                  className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded bg-slate-900 text-amber-300 font-mono text-[10px] font-black">
                        {m.paperIdCode}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-bold">
                        {m.classLabel}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px] font-bold">
                        {m.sessionLabel}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                        {m.setCode}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-violet-100 text-violet-800 text-[10px] font-bold">
                        v{m.version}
                      </span>
                    </div>
                    <h4 className="text-sm font-black text-slate-900">
                      {m.paperTitle} <span className="text-indigo-700">· {m.subjectLabel}</span>
                    </h4>
                    <p className="text-[11px] text-slate-500 flex items-center gap-3 flex-wrap">
                      <span>F.M.: <strong>{m.fullMarks}</strong></span>
                      <span className="inline-flex items-center gap-1">
                        <Clock size={11} /> {m.durationMinutes} min
                      </span>
                      <span>{m.totalQuestions} Qs ({m.objectiveCount} Obj · {m.subjectiveCount} Subj)</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        const full = await loadQuestionPaper(m.id);
                        if (full) loadPaperIntoBuilder(full);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 size={12} /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const full = await loadQuestionPaper(m.id);
                        if (full) openPreview('full', full);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Printer size={12} className="text-amber-400" /> Print A4
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCloneTargetMeta(m);
                        setCloneTitle(m.paperTitle);
                        setCloneSetCode(m.setCode === 'SET-01' ? 'SET-02' : 'SET-01');
                        setCloneSession(m.sessionLabel);
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Copy size={12} /> Clone
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const full = await loadQuestionPaper(m.id);
                        if (full) setHistoryPaper(full);
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-violet-50 border border-violet-200 text-violet-800 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <History size={12} /> Versions
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const full = await loadQuestionPaper(m.id);
                        if (full) handleDownloadJsonBackup(full);
                      }}
                      className="px-2.5 py-1.5 rounded-xl border border-slate-300 text-slate-700 text-[11px] font-bold cursor-pointer"
                    >
                      JSON
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (confirmLibDeleteId !== m.id) {
                          setConfirmLibDeleteId(m.id);
                          return;
                        }
                        const idx = await deleteQuestionPaper(m.id);
                        setLibraryPapers(idx.papers);
                        setConfirmLibDeleteId(null);
                        flash('ok', 'Paper delete ho gaya.');
                      }}
                      onBlur={() => setConfirmLibDeleteId((p) => (p === m.id ? null : p))}
                      className={`px-2 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer ${
                        confirmLibDeleteId === m.id
                          ? 'bg-rose-600 text-white'
                          : 'text-rose-500 hover:bg-rose-50'
                      }`}
                    >
                      {confirmLibDeleteId === m.id ? 'Confirm?' : <Trash2 size={14} />}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ────────────────── IMPORT JSON / RAW TEXT MODAL ────────────────── */}
      {showImportModal && (
        <div className="fixed inset-0 z-[210] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
              <h3 className="text-sm font-black flex items-center gap-2">
                <FileJson size={16} className="text-amber-400" />
                <span>Paste / Upload JSON ya Raw MCQ Text</span>
              </h3>
              <button type="button" onClick={() => setShowImportModal(false)} className="cursor-pointer">
                <X size={18} />
              </button>
            </div>
            <div className="p-5 space-y-3 overflow-y-auto text-xs">
              <p className="text-slate-600">
                Wahi 8-format JSON (Self Study / Revision Hub wala) ya seedha Q1./A)/B)/C)/D)/Answer: Hindi/English MCQ text yahan paste karein ya <code>.json</code> file upload karein.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <label className="px-3 py-2 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-700 font-bold flex items-center gap-1.5 cursor-pointer">
                  <Upload size={14} /> Upload .JSON File
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json,.txt"
                    onChange={handleJsonFileUpload}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setImportText(SELF_STUDY_SAMPLE_JSON)}
                  className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 cursor-pointer"
                >
                  Load Sample JSON
                </button>
                <div className="ml-auto flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setImportMode('APPEND')}
                    className={`px-2.5 py-1.5 rounded-lg font-bold cursor-pointer ${
                      importMode === 'APPEND' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    Append
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportMode('REPLACE')}
                    className={`px-2.5 py-1.5 rounded-lg font-bold cursor-pointer ${
                      importMode === 'REPLACE' ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    Replace All
                  </button>
                </div>
              </div>
              <textarea
                rows={10}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder='{ "topic": "...", "questions": [ ... ] } ya Q1. ... A) ... B) ... C) ... D) ... Answer: B'
                className="w-full p-3 border border-slate-300 rounded-xl font-mono text-[11px]"
              />
              {importError && <p className="text-rose-600 font-bold">{importError}</p>}
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRunImport}
                className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black cursor-pointer"
              >
                Import MCQs
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ────────────────── IMPORT FROM SELF STUDY MODAL ────────────────── */}
      {showSelfStudyImport && (
        <div className="fixed inset-0 z-[210] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl overflow-hidden max-h-[85vh] flex flex-col">
            <div className="px-5 py-3.5 bg-teal-700 text-white flex items-center justify-between">
              <h3 className="text-sm font-black flex items-center gap-2">
                <Layers size={16} />
                <span>Self Study Lessons se MCQs Import karein</span>
              </h3>
              <button type="button" onClick={() => setShowSelfStudyImport(false)} className="cursor-pointer">
                <X size={18} />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-2.5 flex-1 text-xs">
              {ssLoading ? (
                <div className="py-10 text-center text-slate-500">Loading lessons...</div>
              ) : !ssIndex || ssIndex.lessons.length === 0 ? (
                <div className="py-10 text-center text-slate-500">
                  Self Study me abhi koi lesson saved nahi hai.
                </div>
              ) : (
                ssIndex.lessons.map((les) => (
                  <div
                    key={les.id}
                    className="p-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-black text-slate-900">{les.title}</div>
                      <div className="text-[11px] text-slate-500">
                        {les.subjectName} • {les.totalMcqs} MCQs
                      </div>
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        disabled={ssImportingId === les.id}
                        onClick={() => void handleImportFromSelfStudyLesson(les.id, 'APPEND')}
                        className="px-3 py-1.5 rounded-lg bg-teal-600 text-white font-bold text-[11px] cursor-pointer disabled:opacity-50"
                      >
                        + Append
                      </button>
                      <button
                        type="button"
                        disabled={ssImportingId === les.id}
                        onClick={() => void handleImportFromSelfStudyLesson(les.id, 'REPLACE')}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-bold text-[11px] cursor-pointer disabled:opacity-50"
                      >
                        Replace
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ────────────────── IMPORT FROM DEFAULT APP QUESTION BANK MODAL ────────────────── */}
      {showDefaultBankModal && (
        <div className="fixed inset-0 z-[212] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-4 sm:px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <BookOpen size={17} className="text-amber-400" />
                <div>
                  <h3 className="text-sm font-black leading-tight">Default Question Bank Se Paper Banayein</h3>
                  <p className="text-[10px] text-slate-300">Board (CBSE / BSEB / Competition) → Class → Subject → Chapters</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDefaultBankModal(false)}
                className="p-1.5 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs flex-1">
              {bankLoading ? (
                <div className="py-12 text-center text-slate-500 flex flex-col items-center gap-2">
                  <Loader2 size={22} className="animate-spin text-amber-500" />
                  <span>Question Bank load ho raha hai...</span>
                </div>
              ) : (
                <>
                  {/* Board Selector */}
                  <div>
                    <label className="block font-black text-slate-700 mb-1.5">1. Board / Exam Type</label>
                    <div className="grid grid-cols-3 gap-2">
                      {([
                        ['bseb', 'BSEB (Bihar)'],
                        ['cbse', 'CBSE (NCERT)'],
                        ['competition', 'Competition'],
                      ] as const).map(([val, lbl]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => {
                            setBankBoard(val);
                            setBankSubjectFile('');
                          }}
                          className={`py-2 px-2 rounded-xl font-black text-[11px] border cursor-pointer transition ${
                            bankBoard === val
                              ? 'bg-slate-900 text-amber-300 border-slate-900'
                              : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Class + Subject */}
                  <div className={`grid gap-3 ${bankBoard === 'competition' ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}>
                    {bankBoard !== 'competition' && (
                      <div>
                        <label className="block font-black text-slate-700 mb-1.5">2. Class</label>
                        <select
                          value={bankClass}
                          onChange={(e) => {
                            setBankClass(e.target.value);
                            setBankSubjectFile('');
                          }}
                          className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                        >
                          {bankAvailableClasses.map((cls) => (
                            <option key={cls} value={cls}>
                              Class {cls}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div>
                      <label className="block font-black text-slate-700 mb-1.5">
                        {bankBoard === 'competition' ? '2. Subject' : '3. Subject'}
                      </label>
                      <select
                        value={bankSubjectFile}
                        onChange={(e) => setBankSubjectFile(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                      >
                        {bankAvailableSubjects.map((s) => (
                          <option key={s.file} value={s.file}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Chapter Checklist */}
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                      <label className="font-black text-slate-700">
                        {bankBoard === 'competition' ? '3. Topics / Chapters' : '4. Chapters'} ({bankSelectedLessons.length}/{bankLessons.length} selected • {bankSelectedCount} MCQs)
                      </label>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setBankSelectedLessons(bankLessons.map((l) => l.key))}
                          className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold text-[10px] cursor-pointer"
                        >
                          Select All
                        </button>
                        <button
                          type="button"
                          onClick={() => setBankSelectedLessons([])}
                          className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold text-[10px] cursor-pointer"
                        >
                          Clear
                        </button>
                      </div>
                    </div>

                    {bankLessonsLoading ? (
                      <div className="py-8 text-center text-slate-500 border border-dashed border-slate-300 rounded-xl flex items-center justify-center gap-2">
                        <Loader2 size={16} className="animate-spin" /> Chapters load ho rahe hain...
                      </div>
                    ) : bankLessons.length === 0 ? (
                      <div className="py-6 text-center text-slate-500 border border-dashed border-slate-300 rounded-xl">
                        Is subject me abhi koi MCQ chapter nahi mila.
                      </div>
                    ) : (
                      <div className="max-h-52 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 bg-slate-50/50">
                        {bankLessons.map((les) => {
                          const checked = bankSelectedLessons.includes(les.key);
                          return (
                            <label
                              key={les.key}
                              className={`flex items-center justify-between gap-3 px-3 py-2 cursor-pointer hover:bg-amber-50/60 ${
                                checked ? 'bg-amber-50/40' : ''
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => {
                                    setBankSelectedLessons((prev) =>
                                      prev.includes(les.key)
                                        ? prev.filter((k) => k !== les.key)
                                        : [...prev, les.key],
                                    );
                                  }}
                                  className="w-4 h-4 accent-slate-900 shrink-0"
                                />
                                <span className="font-bold text-slate-800 truncate">{les.title}</span>
                              </div>
                              <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 font-black text-[10px] shrink-0">
                                {les.count} Qs
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Limit & Shuffle Controls */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block font-black text-slate-700 mb-1.5">Question Count Limit</label>
                      <div className="flex flex-wrap gap-1">
                        {[0, 10, 20, 25, 30, 40, 50, 60, 80, 100].map((num) => (
                          <button
                            key={num}
                            type="button"
                            onClick={() => setBankLimit(num)}
                            className={`px-2 py-1 rounded-lg text-[10px] font-black border cursor-pointer ${
                              bankLimit === num
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            {num === 0 ? 'All' : num}
                          </button>
                        ))}
                        <input
                          type="number"
                          min={0}
                          max={500}
                          value={bankLimit || ''}
                          onChange={(e) => setBankLimit(Math.max(0, Number(e.target.value) || 0))}
                          placeholder="Custom"
                          className="w-16 px-2 py-1 border border-slate-300 rounded-lg text-[10px] font-bold bg-white"
                        />
                      </div>
                    </div>
                    <div className="flex items-end">
                      <label className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-slate-100 border border-slate-200 cursor-pointer font-bold text-slate-800">
                        <input
                          type="checkbox"
                          checked={bankShuffle}
                          onChange={(e) => setBankShuffle(e.target.checked)}
                          className="w-4 h-4 accent-slate-900"
                        />
                        <span>Random Shuffle (Mix Chapters)</span>
                      </label>
                    </div>
                  </div>

                  {bankError && (
                    <div className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-bold">
                      {bankError}
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="px-4 sm:px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="text-[11px] font-bold text-slate-600">
                Ready:{' '}
                <strong className="text-slate-900">
                  {bankLimit > 0 ? Math.min(bankSelectedCount, bankLimit) : bankSelectedCount} MCQs
                </strong>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={bankSelectedCount === 0 || bankLessonsLoading}
                  onClick={() => handleImportDefaultBank('APPEND')}
                  className="px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-black text-xs cursor-pointer disabled:opacity-50"
                >
                  + Append to Paper
                </button>
                <button
                  type="button"
                  disabled={bankSelectedCount === 0 || bankLessonsLoading}
                  onClick={() => handleImportDefaultBank('REPLACE')}
                  className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-amber-300 font-black text-xs cursor-pointer disabled:opacity-50"
                >
                  Replace Paper
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ────────────────── ADD / EDIT SINGLE QUESTION MODAL ────────────────── */}
      {showQModal && (
        <div className="fixed inset-0 z-[210] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
              <h3 className="text-sm font-black">
                {editingQ ? `Edit Question Q.${editingQ.qNo}` : 'Add New Question'}
              </h3>
              <button type="button" onClick={() => setShowQModal(false)} className="cursor-pointer">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveQuestion} className="p-5 space-y-3 overflow-y-auto text-xs">
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Section</label>
                  <select
                    value={qSection}
                    onChange={(e) => {
                      const s = e.target.value as PaperSection;
                      setQSection(s);
                      setQMarks(SECTION_META[s].defaultMarks);
                      setQHasOpts(s === 'A');
                    }}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-xl font-bold"
                  >
                    {sectionsOrder.map((s) => (
                      <option key={s} value={s}>
                        {SECTION_META[s].shortLabel}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Subject Tag</label>
                  <input
                    type="text"
                    value={qSubject}
                    onChange={(e) => setQSubject(e.target.value)}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Marks</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={qMarks}
                    onChange={(e) => setQMarks(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-xl font-black"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-600 mb-1">Question</label>
                <textarea
                  required
                  rows={3}
                  value={qText}
                  onChange={(e) => setQText(e.target.value)}
                  className="w-full p-2.5 border border-slate-300 rounded-xl"
                />
              </div>

              <div className="space-y-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <label className="flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={qHasOpts}
                    onChange={(e) => setQHasOpts(e.target.checked)}
                  />
                  Include 4 MCQ Options (a, b, c, d)
                </label>
                {qHasOpts && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(['a', 'b', 'c', 'd'] as const).map((lbl, idx) => (
                      <div key={lbl} className="flex items-center gap-1.5">
                        <input
                          type="radio"
                          name="correctOpt"
                          checked={qCorrectIdx === idx}
                          onChange={() => setQCorrectIdx(idx)}
                          title="Mark as correct answer"
                        />
                        <span className="font-black text-slate-700">({lbl})</span>
                        <input
                          type="text"
                          value={qOpts[idx]}
                          onChange={(e) => {
                            const copy = [...qOpts] as [string, string, string, string];
                            copy[idx] = e.target.value;
                            setQOpts(copy);
                          }}
                          placeholder={`Option ${lbl.toUpperCase()}`}
                          className="flex-1 px-2 py-1.5 border border-slate-300 rounded-lg bg-white"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {!qHasOpts && (
                <div>
                  <label className="block font-bold text-slate-600 mb-1">OR / अथवा Question (Optional)</label>
                  <textarea
                    rows={2}
                    value={qOrText}
                    onChange={(e) => setQOrText(e.target.value)}
                    className="w-full p-2.5 border border-slate-300 rounded-xl"
                  />
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  {qHasOpts ? 'Explanation / Key Hint (Answer Key me dikhega)' : 'Model Answer / Marking Key'}
                </label>
                <textarea
                  rows={2}
                  value={qExplanation}
                  onChange={(e) => setQExplanation(e.target.value)}
                  className="w-full p-2.5 border border-slate-300 rounded-xl"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowQModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-slate-900 text-white font-black cursor-pointer"
                >
                  {editingQ ? 'Update Question' : 'Add Question'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ────────────────── CLONE PAPER MODAL ────────────────── */}
      {cloneTargetMeta && (
        <div className="fixed inset-0 z-[210] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden text-xs">
            <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
              <h3 className="text-sm font-black">Clone as New Set / Session</h3>
              <button type="button" onClick={() => setCloneTargetMeta(null)} className="cursor-pointer">
                <X size={18} />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div>
                <label className="block font-bold text-slate-600 mb-1">New Paper Title</label>
                <input
                  type="text"
                  value={cloneTitle}
                  onChange={(e) => setCloneTitle(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Session</label>
                  <input
                    type="text"
                    value={cloneSession}
                    onChange={(e) => setCloneSession(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Set Code</label>
                  <input
                    type="text"
                    value={cloneSetCode}
                    onChange={(e) => setCloneSetCode(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold uppercase"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCloneTargetMeta(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const src = await loadQuestionPaper(cloneTargetMeta.id);
                    if (!src) return;
                    const { saved, index } = await duplicateQuestionPaper(src, {
                      paperTitle: cloneTitle,
                      sessionLabel: cloneSession,
                      setCode: cloneSetCode,
                    });
                    setLibraryPapers(index.papers);
                    setCloneTargetMeta(null);
                    loadPaperIntoBuilder(saved);
                    flash('ok', `Clone ready (${saved.paperIdCode} • ${saved.setCode})`);
                  }}
                  className="px-4 py-2 rounded-xl bg-sky-600 text-white font-black cursor-pointer"
                >
                  Create Clone &amp; Edit
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ────────────────── VERSION HISTORY MODAL ────────────────── */}
      {historyPaper && (
        <div className="fixed inset-0 z-[210] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden max-h-[85vh] flex flex-col text-xs">
            <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
              <h3 className="text-sm font-black">Version History · {historyPaper.paperIdCode}</h3>
              <button type="button" onClick={() => setHistoryPaper(null)} className="cursor-pointer">
                <X size={18} />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-2.5 flex-1">
              <div className="p-3 rounded-xl border-2 border-emerald-400 bg-emerald-50 flex items-center justify-between">
                <div>
                  <div className="font-black text-emerald-900">v{historyPaper.version} (Current)</div>
                  <div className="text-[11px] text-slate-600">
                    {historyPaper.questions.length} Qs • F.M. {historyPaper.fullMarks}
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-black">ACTIVE</span>
              </div>
              {(historyPaper.versionHistory || []).length === 0 ? (
                <p className="text-center text-slate-500 py-4">Abhi koi purana version nahi hai.</p>
              ) : (
                historyPaper.versionHistory.map((snap) => (
                  <div
                    key={`${snap.version}_${snap.savedAt}`}
                    className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-bold text-slate-900">
                        v{snap.version} {snap.note ? `(${snap.note})` : ''}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {snap.questions.length} Qs • F.M. {snap.fullMarks} • {snap.savedAt.slice(0, 10)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await restoreQuestionPaperVersion(historyPaper, snap.version);
                        if (res) {
                          setHistoryPaper(res.saved);
                          setLibraryPapers(res.index.papers);
                          if (paperId === res.saved.id) loadPaperIntoBuilder(res.saved);
                          flash('ok', `v${snap.version} restore ho gaya!`);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-violet-600 text-white font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw size={12} /> Restore
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ────────────────── A4 PRINT PREVIEW OVERLAY ────────────────── */}
      {previewOpen && (
        <div className="fixed inset-0 z-[220] bg-slate-950/90 backdrop-blur-sm flex flex-col p-1.5 sm:p-3">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl px-3 sm:px-4 py-2.5 text-white flex flex-col gap-2 shrink-0 mb-2">
            {/* Top Row: Title + Mode Tabs + Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <div className="text-xs sm:text-sm font-black">
                  A4 Preview ({activeBundle.questionPageCount} Paper
                  {activeBundle.answerKeyPageCount > 0 ? ` + ${activeBundle.answerKeyPageCount} Key` : ''} Pages)
                </div>
                <div className="flex items-center gap-1 bg-slate-800 p-0.5 rounded-xl text-[10px] sm:text-[11px] font-bold">
                  {([
                    ['full', 'Paper + Key'],
                    ['questions_only', 'Paper Only'],
                    ['answer_key_only', 'Key Only'],
                  ] as const).map(([m, lbl]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPreviewMode(m)}
                      className={`px-2 py-1 rounded-lg cursor-pointer ${
                        previewMode === m ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={handleDownloadHtml}
                  className="px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white text-[11px] sm:text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <FileCode2 size={13} />
                  <span>HTML</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const via = printQuestionPaperDirect(activeBundle, previewIframeRef.current);
                    if (via === 'direct') {
                      flash('ok', 'Print dialog khul raha hai — agar app block kare to HTML backup use karein.');
                    }
                  }}
                  className="px-3.5 sm:px-4 py-1.5 sm:py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11px] sm:text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer size={14} /> <span>Print / Save PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewOpen(false);
                    setPreviewPaperOverride(null);
                  }}
                  className="p-1.5 sm:p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white cursor-pointer"
                  aria-label="Close preview"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Bottom Row (ALWAYS visible on mobile & desktop): Font Size + Spacing + Live Page Fill % */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800 text-[11px]">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-slate-300 font-bold">Font:</span>
                <button
                  type="button"
                  onClick={() => setFontSizePx((v) => Math.max(6.5, Number((v - 0.25).toFixed(2))))}
                  className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 font-black text-sm leading-none cursor-pointer"
                  aria-label="Decrease font size"
                >
                  −
                </button>
                <input
                  type="range"
                  min={6.5}
                  max={13.5}
                  step={0.25}
                  value={fontSizePx}
                  onChange={(e) => setFontSizePx(Number(e.target.value))}
                  className="w-24 sm:w-32 accent-amber-400"
                />
                <button
                  type="button"
                  onClick={() => setFontSizePx((v) => Math.min(13.5, Number((v + 0.25).toFixed(2))))}
                  className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 font-black text-sm leading-none cursor-pointer"
                  aria-label="Increase font size"
                >
                  +
                </button>
                <span className="font-mono font-black text-amber-300 w-12">
                  {fontSizePx.toFixed(2).replace(/\.00$/, '.0')}px
                </span>
                <select
                  value={density}
                  onChange={(e) => setDensity(e.target.value as 'ultra' | 'compact' | 'standard')}
                  className="bg-slate-800 border border-slate-600 rounded-lg px-2 py-1 text-[11px] font-bold text-white"
                >
                  <option value="ultra">Ultra</option>
                  <option value="compact">Compact</option>
                  <option value="standard">Standard</option>
                </select>
              </div>

              {activeBundle.pageFillPcts.length > 0 && (
                <div className="flex items-center gap-1 flex-wrap">
                  <span className="text-slate-400 font-bold text-[10px]">Fill:</span>
                  {activeBundle.pageFillPcts.map((pct, i) => (
                    <span
                      key={i}
                      className={`px-1.5 py-0.5 rounded font-mono font-black text-[10px] ${
                        pct >= 88
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : pct >= 60
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                          : 'bg-slate-700 text-slate-300 border border-slate-600'
                      }`}
                    >
                      P{i + 1}: {pct}%
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div
            ref={qpStageRef}
            className="flex-1 overflow-y-auto overflow-x-hidden bg-slate-700 rounded-2xl p-2 flex justify-center shadow-inner"
          >
            {(() => {
              const totalPages = Math.max(1, activeBundle.pagesHtml.length);
              const rawHeight = totalPages * (1119 + 16) + 110;
              return (
                <div
                  style={{
                    width: Math.round(794 * qpFitScale),
                    height: Math.round(rawHeight * qpFitScale),
                    position: 'relative',
                    flexShrink: 0,
                  }}
                >
                  <iframe
                    ref={previewIframeRef}
                    title="Question Paper A4 Preview"
                    srcDoc={buildStandalonePrintableHtml(activeBundle)}
                    scrolling="no"
                    style={{
                      width: '794px',
                      height: `${rawHeight}px`,
                      transform: `scale(${qpFitScale})`,
                      transformOrigin: 'top left',
                      border: 0,
                      background: '#cbd5e1',
                      borderRadius: '6px',
                    }}
                  />
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
};
