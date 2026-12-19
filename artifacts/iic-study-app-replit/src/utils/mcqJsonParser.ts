import { MCQItem, MCQQuestionType, MatchColumnData, MatchColumnRow } from '../types';
import { extractStatements } from './mcqParser';
import {
  detectQuestionType,
  buildMatchStatements,
  cleanMatchQuestionStem,
  extractCaseStudy,
} from './questionTypeDetector';

export interface ParsedCompetitionJsonResult {
  questions: (MCQItem & { sectionId?: 'gk' | 'gs' | 'math' | 'reasoning' })[];
  meta?: {
    title?: string;
    subtitle?: string;
    description?: string;
    type?: 'BASIC' | 'ULTRA';
    targetExam?: string;
    durationMinutes?: number;
    negativeMarking?: boolean;
    negativePenalty?: number;
    subject?: string;
    setName?: string;
  };
  pools?: {
    subject: string;
    setName: string;
    targetExam?: string;
    questions: MCQItem[];
  }[];
  typeCounts: Record<MCQQuestionType, number>;
  warnings: string[];
}

const VALID_TYPES: Record<string, MCQQuestionType> = {
  DIRECT: 'DIRECT_MCQ',
  DIRECT_MCQ: 'DIRECT_MCQ',
  SINGLE: 'DIRECT_MCQ',
  STATEMENT: 'MULTI_STATEMENT',
  STATEMENTS: 'MULTI_STATEMENT',
  MULTI_STATEMENT: 'MULTI_STATEMENT',
  MULTISTATEMENT: 'MULTI_STATEMENT',
  ASSERTION_REASON: 'ASSERTION_REASON',
  ASSERTIONREASON: 'ASSERTION_REASON',
  'ASSERTION-REASON': 'ASSERTION_REASON',
  AR: 'ASSERTION_REASON',
  'A&R': 'ASSERTION_REASON',
  MATCH: 'MATCH_COLUMN',
  MATCH_COLUMN: 'MATCH_COLUMN',
  MATCHCOLUMN: 'MATCH_COLUMN',
  'MATCH-COLUMN': 'MATCH_COLUMN',
  CHRONOLOGICAL: 'CHRONOLOGICAL',
  CHRONOLOGY: 'CHRONOLOGICAL',
  SEQUENCE: 'CHRONOLOGICAL',
  SEQUENCING: 'CHRONOLOGICAL',
  DATA_SUFFICIENCY: 'DATA_SUFFICIENCY',
  DATAT_SUFFICIENCY: 'DATA_SUFFICIENCY',
  DATATSUFFICIENCY: 'DATA_SUFFICIENCY',
  DATATSUFF: 'DATA_SUFFICIENCY',
  DS: 'DATA_SUFFICIENCY',
  CASE_STUDY: 'CASE_STUDY',
  CASESTUDY: 'CASE_STUDY',
  'CASE-STUDY': 'CASE_STUDY',
  PASSAGE: 'CASE_STUDY',
  COMPREHENSION: 'CASE_STUDY',
  RC: 'CASE_STUDY',
  NEGATIVE: 'NEGATIVE_NOT',
  NEGATIVE_NOT: 'NEGATIVE_NOT',
  NOT: 'NEGATIVE_NOT',
};

function normalizeQuestionTypeValue(raw: unknown): MCQQuestionType | undefined {
  if (typeof raw !== 'string') return undefined;
  const key = raw.trim().toUpperCase().replace(/\s+/g, '_');
  if (key === 'DATA_SUFFICIENCY') return 'DATA_SUFFICIENCY';
  return VALID_TYPES[key];
}

function normalizeSectionId(rawSection: unknown, rawSubject?: unknown, rawTopic?: unknown): 'gk' | 'gs' | 'math' | 'reasoning' | undefined {
  const sec = String(rawSection || '').trim().toLowerCase();
  if (sec === 'gk' || sec === 'gs' || sec === 'math' || sec === 'reasoning') return sec;
  if (sec === 'science' || sec === 'general science' || sec === 'physics' || sec === 'chemistry' || sec === 'biology') return 'gs';
  if (sec === 'maths' || sec === 'mathematics' || sec === 'quant') return 'math';
  if (sec === 'mental ability' || sec === 'logic') return 'reasoning';

  const combined = `${rawSubject || ''} ${rawTopic || ''}`.toLowerCase();
  if (/(?:reason|तर्कशक्ति|mental ability|analogy|coding|blood relation)/i.test(combined)) return 'reasoning';
  if (/(?:math|गणित|algebra|geometry|percentage|profit|average|mensuration)/i.test(combined)) return 'math';
  if (/(?:science|विज्ञान|physics|chemistry|biology|भौतिक|रसायन|जीव)/i.test(combined)) return 'gs';
  if (combined.trim()) return 'gk';
  return undefined;
}

function normalizeOptions(rawOptions: any): string[] {
  if (Array.isArray(rawOptions)) {
    return rawOptions
      .slice(0, 4)
      .map((o: any) => String(o ?? '').trim())
      .filter(Boolean);
  }
  if (rawOptions && typeof rawOptions === 'object') {
    const keys = ['A', 'B', 'C', 'D', 'a', 'b', 'c', 'd', '1', '2', '3', '4'];
    const out: string[] = [];
    for (const group of [['A', 'a', '1'], ['B', 'b', '2'], ['C', 'c', '3'], ['D', 'd', '4']]) {
      const k = group.find((cand) => rawOptions[cand] !== undefined);
      if (k && String(rawOptions[k] ?? '').trim()) {
        out.push(String(rawOptions[k]).trim());
      }
    }
    if (out.length >= 2) return out;
    for (const k of keys) {
      if (rawOptions[k] !== undefined && out.length < 4) {
        out.push(String(rawOptions[k]).trim());
      }
    }
    return out.filter(Boolean);
  }
  return [];
}

function normalizeAnswerIndex(raw: any, options: string[]): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const idx = Math.trunc(raw);
    if (idx >= 0 && idx < 4) return idx;
    if (idx >= 1 && idx <= 4) return idx - 1;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^[0-3]$/.test(trimmed)) return parseInt(trimmed, 10);
    if (/^[1-4]$/.test(trimmed)) return parseInt(trimmed, 10) - 1;
    const hindiMap: Record<string, number> = { 'क': 0, 'ख': 1, 'ग': 2, 'घ': 3 };
    if (hindiMap[trimmed] !== undefined) return hindiMap[trimmed];
    const letterMatch = trimmed.match(/^(?:Option\s*|विकल्प\s*)?[\(\[]?([A-Da-d])[\)\].:\s]*$/i);
    if (letterMatch) {
      return letterMatch[1].toUpperCase().charCodeAt(0) - 65;
    }
    const textIdx = options.findIndex(
      (o) => o.toLowerCase() === trimmed.toLowerCase() || o.toLowerCase().includes(trimmed.toLowerCase()) || trimmed.toLowerCase().includes(o.toLowerCase())
    );
    if (textIdx >= 0) return textIdx;
  }
  return 0;
}

function normalizeMatchColumns(raw: any): MatchColumnData | undefined {
  if (!raw || typeof raw !== 'object') return undefined;

  if (Array.isArray(raw.rows) && raw.rows.length > 0) {
    const rows: MatchColumnRow[] = raw.rows
      .map((r: any, idx: number) => ({
        leftKey: String(r.leftKey || r.aKey || String.fromCharCode(97 + idx)).trim(),
        leftText: String(r.leftText || r.left || r.a || '').trim(),
        rightKey: String(r.rightKey || r.bKey || String(idx + 1)).trim(),
        rightText: String(r.rightText || r.right || r.b || '').trim(),
      }))
      .filter((r: MatchColumnRow) => r.leftText || r.rightText);

    if (rows.length > 0) {
      return {
        list1Title: raw.list1Title || raw.leftTitle || 'सूची-I',
        list2Title: raw.list2Title || raw.rightTitle || 'सूची-II',
        rows,
      };
    }
  }

  const leftArr = Array.isArray(raw.left) ? raw.left : Array.isArray(raw.list1) ? raw.list1 : null;
  const rightArr = Array.isArray(raw.right) ? raw.right : Array.isArray(raw.list2) ? raw.list2 : null;
  if (leftArr && rightArr) {
    const count = Math.min(leftArr.length, rightArr.length);
    const rows: MatchColumnRow[] = [];
    for (let i = 0; i < count; i++) {
      const lVal = leftArr[i];
      const rVal = rightArr[i];
      rows.push({
        leftKey: typeof lVal === 'object' ? String(lVal.key || String.fromCharCode(97 + i)) : String.fromCharCode(97 + i),
        leftText: typeof lVal === 'object' ? String(lVal.text || lVal.label || '').trim() : String(lVal || '').trim(),
        rightKey: typeof rVal === 'object' ? String(rVal.key || String(i + 1)) : String(i + 1),
        rightText: typeof rVal === 'object' ? String(rVal.text || rVal.label || '').trim() : String(rVal || '').trim(),
      });
    }
    if (rows.length > 0) {
      return {
        list1Title: raw.list1Title || raw.leftTitle || 'सूची-I',
        list2Title: raw.list2Title || raw.rightTitle || 'सूची-II',
        rows,
      };
    }
  }

  return undefined;
}

export function normalizeJsonQuestionItem(
  raw: any,
  index = 0,
  defaultSection?: 'gk' | 'gs' | 'math' | 'reasoning'
): (MCQItem & { id?: string; sectionId?: 'gk' | 'gs' | 'math' | 'reasoning' }) | null {
  if (!raw) return null;

  // Compact tuple format support: [id, question, options, correctAnswer, explanation?, tag?, topicEn?, topicHi?, meta?]
  if (Array.isArray(raw)) {
    const qText = String(raw[1] || '').trim();
    const opts = Array.isArray(raw[2]) ? raw[2].map((o: any) => String(o ?? '').trim()).filter(Boolean) : [];
    if (!qText || opts.length < 2) return null;
    const extraMeta = raw[8] && typeof raw[8] === 'object' ? raw[8] : {};
    return normalizeJsonQuestionItem(
      {
        id: raw[0],
        question: qText,
        options: opts,
        correctAnswer: raw[3] ?? 0,
        explanation: raw[4] || '',
        topic: raw[7] || raw[6] || '',
        ...extraMeta,
      },
      index,
      defaultSection
    );
  }

  if (typeof raw !== 'object') return null;

  let question = String(raw.question ?? raw.q ?? raw.questionText ?? raw.stem ?? '').trim();
  const assertion = String(raw.assertion ?? raw.assertionText ?? '').trim() || undefined;
  const reason = String(raw.reason ?? raw.reasonText ?? '').trim() || undefined;
  let passage = String(raw.passage ?? raw.context ?? raw.comprehension ?? raw.caseStudy ?? '').trim() || undefined;

  if (!question && assertion && reason) {
    question = 'नीचे दिए गए अभिकथन और कारण पर विचार कीजिए तथा सही विकल्प चुनिए:';
  }
  if (!question) return null;

  const options = normalizeOptions(raw.options ?? raw.opts ?? raw.choices);
  if (options.length < 2) return null;
  while (options.length < 4) {
    options.push(`विकल्प ${String.fromCharCode(65 + options.length)}`);
  }

  const correctAnswer = normalizeAnswerIndex(
    raw.correctAnswer ?? raw.answer ?? raw.ans ?? raw.correctIndex ?? raw.correctOption,
    options
  );

  const explicitType = normalizeQuestionTypeValue(raw.questionType ?? raw.type ?? raw.format);
  const matchColumns = normalizeMatchColumns(raw.matchColumns ?? raw.match ?? raw.columns);

  const rawStatementsInput =
    raw.statements ?? raw.statement ?? raw.statementsList ?? raw.dataSufficiencyStatements ?? raw.sequenceItems;
  let statements: string[] | undefined = Array.isArray(rawStatementsInput)
    ? rawStatementsInput.map((s: any) => String(s ?? '').trim()).filter(Boolean)
    : typeof rawStatementsInput === 'string' && rawStatementsInput.trim()
    ? rawStatementsInput.split('\n').map((s: string) => s.trim()).filter(Boolean)
    : undefined;

  if (!statements || statements.length === 0) {
    const extracted = extractStatements(question);
    if (extracted.statements.length > 0) {
      statements = extracted.statements;
      question = extracted.cleanedQuestion;
    }
  }

  if (!passage) {
    const inlineCase = extractCaseStudy(question, explicitType === 'CASE_STUDY');
    if (inlineCase?.passage) {
      passage = inlineCase.passage;
      if (inlineCase.cleanedQuestion) {
        question = inlineCase.cleanedQuestion;
      }
    }
  }

  const item: MCQItem & { id?: string; sectionId?: 'gk' | 'gs' | 'math' | 'reasoning' } = {
    id: String(raw.id || `json_q_${Date.now()}_${index}`),
    question,
    options: options.slice(0, 4),
    correctAnswer,
    explanation: String(raw.explanation ?? raw.exp ?? raw.solution ?? raw.rationale ?? '').trim(),
    topic: String(raw.topic ?? raw.topicHi ?? raw.topicEn ?? raw.subject ?? 'General').trim(),
    subject: raw.subject ? String(raw.subject).trim() : undefined,
    questionNumber: raw.questionNumber ?? raw.number,
    questionType: explicitType,
    statements: statements && statements.length > 0 ? statements : undefined,
    assertion,
    reason,
    matchColumns,
    passage,
    sequenceItems: Array.isArray(raw.sequenceItems) ? raw.sequenceItems.map((s: any) => String(s).trim()).filter(Boolean) : undefined,
    dataSufficiencyStatements: Array.isArray(raw.dataSufficiencyStatements)
      ? raw.dataSufficiencyStatements.map((s: any) => String(s).trim()).filter(Boolean)
      : undefined,
    negativeHighlight: raw.negativeHighlight ? String(raw.negativeHighlight).trim() : undefined,
    examYear: raw.examYear ? String(raw.examYear).trim() : undefined,
    year: raw.year,
    pyqInspired: raw.pyqInspired ? String(raw.pyqInspired).trim() : undefined,
    difficulty: raw.difficulty,
    difficultyLevel: raw.difficultyLevel,
    concept: raw.concept,
    examTip: raw.examTip,
    commonMistake: raw.commonMistake,
    mnemonic: raw.mnemonic,
    imageUrl: raw.imageUrl,
    sectionId: normalizeSectionId(raw.sectionId ?? raw.section, raw.subject, raw.topic) || defaultSection,
  };

  // Run 8-type detector to enrich any missing fields (e.g. if JSON put text in `question` only)
  const detected = detectQuestionType(item);
  if (!item.questionType) {
    item.questionType = item.passage ? 'CASE_STUDY' : detected.type;
  }
  if (detected.assertionReason && (!item.assertion || !item.reason)) {
    item.assertion = detected.assertionReason.assertion;
    item.reason = detected.assertionReason.reason;
    if (detected.assertionReason.cleanedQuestion) {
      item.question = detected.assertionReason.cleanedQuestion;
    }
  }
  if (detected.matchColumns && !item.matchColumns) {
    item.matchColumns = detected.matchColumns;
    item.questionType = 'MATCH_COLUMN';
    item.statements = buildMatchStatements(detected.matchColumns);
    const cleanStem = cleanMatchQuestionStem(item.question);
    if (cleanStem) item.question = cleanStem;
  } else if (item.matchColumns && (!item.statements || item.statements.length === 0)) {
    item.statements = buildMatchStatements(item.matchColumns);
  }
  if (detected.isNegative && !item.negativeHighlight) {
    item.negativeHighlight = 'NOT';
  }

  return item;
}

export function parseCompetitionMcqJson(input: string | unknown): ParsedCompetitionJsonResult {
  const typeCounts: Record<MCQQuestionType, number> = {
    DIRECT_MCQ: 0,
    MULTI_STATEMENT: 0,
    ASSERTION_REASON: 0,
    MATCH_COLUMN: 0,
    CHRONOLOGICAL: 0,
    DATA_SUFFICIENCY: 0,
    CASE_STUDY: 0,
    NEGATIVE_NOT: 0,
  };
  const warnings: string[] = [];

  let parsed: any = input;
  if (typeof input === 'string') {
    const cleaned = input.trim().replace(/^\uFEFF/, '');
    parsed = JSON.parse(cleaned);
  }

  const outQuestions: (MCQItem & { sectionId?: 'gk' | 'gs' | 'math' | 'reasoning' })[] = [];
  const pools: ParsedCompetitionJsonResult['pools'] = [];
  let meta: ParsedCompetitionJsonResult['meta'];

  const ingestArray = (arr: any[], defaultSection?: 'gk' | 'gs' | 'math' | 'reasoning') => {
    arr.forEach((rawItem, idx) => {
      const normalized = normalizeJsonQuestionItem(rawItem, outQuestions.length + idx, defaultSection);
      if (normalized) {
        const finalType = normalized.questionType || 'DIRECT_MCQ';
        typeCounts[finalType] = (typeCounts[finalType] || 0) + 1;
        outQuestions.push(normalized);
      } else {
        warnings.push(`Question #${idx + 1} skip hua (question text ya kam se kam 2 options missing hain).`);
      }
    });
  };

  if (Array.isArray(parsed)) {
    ingestArray(parsed);
  } else if (parsed && typeof parsed === 'object') {
    if (parsed.title || parsed.targetExam || parsed.type || parsed.durationMinutes || parsed.subject || parsed.setName) {
      meta = {
        title: parsed.title,
        subtitle: parsed.subtitle,
        description: parsed.description,
        type: parsed.type === 'ULTRA' ? 'ULTRA' : parsed.type === 'BASIC' ? 'BASIC' : undefined,
        targetExam: parsed.targetExam,
        durationMinutes: parsed.durationMinutes ? Number(parsed.durationMinutes) : undefined,
        negativeMarking: parsed.negativeMarking !== undefined ? Boolean(parsed.negativeMarking) : undefined,
        negativePenalty: parsed.negativePenalty !== undefined ? Number(parsed.negativePenalty) : undefined,
        subject: parsed.subject,
        setName: parsed.setName,
      };
    }

    if (Array.isArray(parsed.pools)) {
      parsed.pools.forEach((p: any) => {
        if (Array.isArray(p?.questions)) {
          const sec = normalizeSectionId(p.sectionId, p.subject);
          const poolQs: MCQItem[] = [];
          p.questions.forEach((qRaw: any, idx: number) => {
            const norm = normalizeJsonQuestionItem(qRaw, idx, sec);
            if (norm) {
              const t = norm.questionType || 'DIRECT_MCQ';
              typeCounts[t] = (typeCounts[t] || 0) + 1;
              poolQs.push(norm);
              outQuestions.push(norm);
            }
          });
          if (poolQs.length > 0) {
            pools.push({
              subject: p.subject || 'GK_CA',
              setName: p.setName || p.title || 'Imported Set',
              targetExam: p.targetExam,
              questions: poolQs,
            });
          }
        }
      });
    } else if (parsed.sections && typeof parsed.sections === 'object') {
      (['gk', 'gs', 'math', 'reasoning'] as const).forEach((secKey) => {
        const arr = parsed.sections[secKey];
        if (Array.isArray(arr)) ingestArray(arr, secKey);
      });
    } else if (parsed.lessons && typeof parsed.lessons === 'object') {
      Object.values(parsed.lessons).forEach((arr: any) => {
        if (Array.isArray(arr)) ingestArray(arr);
      });
    } else {
      const list = parsed.questions || parsed.mcqs || parsed.items || parsed.data;
      if (Array.isArray(list)) {
        ingestArray(list, normalizeSectionId(parsed.sectionId, parsed.subject));
      } else if (parsed.question || (parsed.assertion && parsed.reason)) {
        ingestArray([parsed]);
      }
    }
  }

  return {
    questions: outQuestions,
    meta,
    pools: pools.length > 0 ? pools : undefined,
    typeCounts,
    warnings,
  };
}

/**
 * Generates a ready-to-use 8-Type JSON template for Bihar Police / BSSC exams
 */
export function getSample8TypeJsonTemplate(targetExam = 'Bihar Police / BSSC'): string {
  const sample = {
    title: `${targetExam} - 8-Type Sample Practice Set`,
    type: targetExam.toLowerCase().includes('bssc') ? 'ULTRA' : 'BASIC',
    targetExam,
    durationMinutes: targetExam.toLowerCase().includes('bssc') ? 120 : 60,
    negativeMarking: targetExam.toLowerCase().includes('bssc'),
    negativePenalty: targetExam.toLowerCase().includes('bssc') ? 0.25 : 0,
    questions: [
      {
        id: 'q_direct_1',
        questionType: 'DIRECT_MCQ',
        sectionId: 'gk',
        topic: 'Polity',
        examYear: 'BSSC 2023',
        question: 'भारत के संविधान की प्रारूप समिति (Drafting Committee) के अध्यक्ष कौन थे?',
        options: [
          'डॉ. राजेंद्र प्रसाद',
          'डॉ. बी. आर. अम्बेडकर',
          'जवाहरलाल नेहरू',
          'सरदार वल्लभभाई पटेल',
        ],
        correctAnswer: 'B',
        explanation: 'संविधान सभा की प्रारूप समिति के अध्यक्ष डॉ. भीमराव अम्बेडकर थे। इसका गठन 29 अगस्त 1947 को हुआ था।',
      },
      {
        id: 'q_multi_2',
        questionType: 'MULTI_STATEMENT',
        sectionId: 'gk',
        topic: 'Economy',
        question: 'भारतीय रिजर्व बैंक (RBI) के संदर्भ में निम्नलिखित कथनों पर विचार कीजिए:',
        statements: [
          '1. यह भारत का केंद्रीय बैंक है और मौद्रिक नीति तैयार करता है।',
          '2. यह भारत में एक रुपये के नोट और सिक्के जारी करता है।',
        ],
        options: ['केवल 1', 'केवल 2', '1 और 2 दोनों', 'न तो 1 और न ही 2'],
        correctAnswer: 0,
        explanation: '₹1 का नोट और सभी सिक्के भारत सरकार के वित्त मंत्रालय द्वारा जारी किए जाते हैं।',
      },
      {
        id: 'q_ar_3',
        questionType: 'ASSERTION_REASON',
        sectionId: 'gs',
        topic: 'Physics',
        question: 'नीचे दिए गए अभिकथन और कारण पर विचार कीजिए तथा सही विकल्प चुनिए:',
        assertion: 'लोहे की कील पानी में डूब जाती है, लेकिन पारे (Mercury) पर तैरती है।',
        reason: 'लोहे का घनत्व पानी के घनत्व से अधिक होता है, लेकिन पारे के घनत्व से कम होता है।',
        options: [
          'A और R दोनों सही हैं, और R, A की सही व्याख्या है।',
          'A और R दोनों सही हैं, लेकिन R, A की सही व्याख्या नहीं है।',
          'A सही है, लेकिन R गलत है।',
          'A गलत है, लेकिन R सही है।',
        ],
        correctAnswer: 'A',
        explanation: 'लोहे का घनत्व (7.87 g/cm³) पानी (1 g/cm³) से अधिक और पारे (13.6 g/cm³) से कम होता है।',
      },
      {
        id: 'q_match_4',
        questionType: 'MATCH_COLUMN',
        sectionId: 'gs',
        topic: 'Biology',
        question: 'सूची-I को सूची-II से सुमेलित कीजिए और सही उत्तर चुनिए:',
        matchColumns: {
          list1Title: 'सूची-I (विटामिन)',
          list2Title: 'सूची-II (कमी से रोग)',
          rows: [
            { leftKey: 'a', leftText: 'विटामिन A', rightKey: '1', rightText: 'स्कर्वी' },
            { leftKey: 'b', leftText: 'विटामिन B1', rightKey: '2', rightText: 'रतौंधी' },
            { leftKey: 'c', leftText: 'विटामिन C', rightKey: '3', rightText: 'बेरी-बेरी' },
            { leftKey: 'd', leftText: 'विटामिन D', rightKey: '4', rightText: 'रिकेट्स' },
          ],
        },
        options: [
          'a-2, b-3, c-1, d-4',
          'a-1, b-2, c-3, d-4',
          'a-3, b-1, c-2, d-4',
          'a-2, b-1, c-3, d-4',
        ],
        correctAnswer: 0,
        explanation: 'विटामिन A-रतौंधी, B1-बेरी-बेरी, C-स्कर्वी, D-रिकेट्स।',
      },
      {
        id: 'q_chrono_5',
        questionType: 'CHRONOLOGICAL',
        sectionId: 'gk',
        topic: 'History',
        question: 'भारतीय स्वतंत्रता संग्राम की निम्नलिखित घटनाओं को उनके सही कालानुक्रम में व्यवस्थित कीजिए:',
        statements: [
          '1. भारत छोड़ो आंदोलन (Quit India Movement)',
          '2. असहयोग आंदोलन (Non-Cooperation Movement)',
          '3. सविनय अवज्ञा आंदोलन (Civil Disobedience Movement)',
        ],
        options: ['1 → 2 → 3', '2 → 3 → 1', '3 → 2 → 1', '2 → 1 → 3'],
        correctAnswer: 1,
        explanation: 'असहयोग (1920) → सविनय अवज्ञा (1930) → भारत छोड़ो (1942)।',
      },
      {
        id: 'q_ds_6',
        questionType: 'DATA_SUFFICIENCY',
        sectionId: 'reasoning',
        topic: 'Data Sufficiency',
        question: 'कक्षा में कुल 40 छात्र हैं। कक्षा में रोहन की ऊपर से रैंक क्या है?',
        statements: [
          'कथन I: रोहन नीचे से 15वें स्थान पर है।',
          'कथन II: रोहन और सोहन के बीच 5 छात्र हैं।',
        ],
        options: [
          'केवल कथन I पर्याप्त है',
          'केवल कथन II पर्याप्त है',
          'दोनों कथन I और II मिलकर पर्याप्त हैं',
          'न तो कथन I और न ही II पर्याप्त है',
        ],
        correctAnswer: 'A',
        explanation: 'ऊपर से रैंक = 40 - 15 + 1 = 26वां। अतः केवल कथन I पर्याप्त है।',
      },
      {
        id: 'q_case_7',
        questionType: 'CASE_STUDY',
        sectionId: 'gk',
        topic: 'Environment',
        passage: 'पर्यावरण प्रदूषण आज संपूर्ण विश्व के लिए गंभीर चुनौती है। वाहनों से निकलने वाले धुएं में कार्बन मोनोऑक्साइड और PM2.5 सूक्ष्म कण होते हैं, जो श्वसन रोगों के प्रमुख कारण हैं।',
        question: 'उपर्युक्त गद्यांश के अनुसार श्वसन रोगों का प्रमुख कारण क्या है?',
        options: [
          'वाहनों का धुआं और PM2.5 कण',
          'समुद्री जल का खारापन',
          'सौर ऊर्जा का उपयोग',
          'वनरोपण अभियान',
        ],
        correctAnswer: 0,
        explanation: 'गद्यांश में वाहनों के धुएं और PM2.5 कणों को श्वसन रोगों का प्रमुख कारण बताया गया है।',
      },
      {
        id: 'q_neg_8',
        questionType: 'NEGATIVE_NOT',
        sectionId: 'gk',
        topic: 'Geography',
        negativeHighlight: 'नहीं गिरती है',
        question: 'निम्नलिखित में से कौन-सी नदी अरब सागर में नहीं गिरती है?',
        options: ['नर्मदा', 'ताप्ती', 'गोदावरी', 'साबरमती'],
        correctAnswer: 'C',
        explanation: 'गोदावरी नदी पूर्व की ओर बहकर बंगाल की खाड़ी में गिरती है।',
      },
    ],
  };

  return JSON.stringify(sample, null, 2);
}
