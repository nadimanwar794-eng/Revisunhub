import { renderMathInText } from './mathUtils';

export interface SelfStudyMcq {
  id: string;
  question: string;
  options: [string, string, string, string];
  correctAnswer: number; // 0..3
  explanation: string;
}

export interface SelfStudyTopic {
  id: string;
  title: string;
  noteHtml?: string;
  mcqs: SelfStudyMcq[];
}

export interface SelfStudyLesson {
  id: string;
  subjectId: string;
  subjectName: string;
  title: string;
  topics: SelfStudyTopic[];
  totalMcqs: number;
  hasNotes: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ParsedSelfStudyResult {
  format: 'RAW_TOPIC' | 'JSON' | 'EMPTY';
  topics: SelfStudyTopic[];
  totalMcqs: number;
  notesCount: number;
  warnings: string[];
}

function makeSlugId(prefix: string, seed: string, index: number): string {
  let hash = 2166136261;
  const s = `${seed}::${index}`;
  for (let i = 0; i < s.length; i++) {
    hash ^= s.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${prefix}_${(hash >>> 0).toString(36)}_${index + 1}`;
}

function normalizeAnswerIndex(raw: unknown, options: string[]): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (raw >= 0 && raw <= 3) return Math.floor(raw);
    if (raw >= 1 && raw <= 4) return Math.floor(raw) - 1;
  }
  const str = String(raw ?? '').trim();
  if (!str) return -1;

  // Match leading letter A/B/C/D (e.g. "C", "C)", "(C)", "C. ...")
  const letterMatch = str.match(/^\(?([A-Da-d])\)?(?:\s|[).:,-]|$)/);
  if (letterMatch) {
    const idx = letterMatch[1].toUpperCase().charCodeAt(0) - 65;
    if (idx >= 0 && idx <= 3) return idx;
  }

  // Match numeric string "0"-"3" or "1"-"4"
  if (/^[0-3]$/.test(str)) return Number(str);
  if (/^[1-4]$/.test(str)) return Number(str) - 1;

  // Match exact option text
  const lower = str.toLowerCase();
  const exactIdx = options.findIndex((o) => o.trim().toLowerCase() === lower);
  if (exactIdx !== -1) return exactIdx;

  // Match Hindi letters अ/ब/स/द
  const hiMap: Record<string, number> = { अ: 0, ब: 1, स: 2, द: 3 };
  if (str[0] in hiMap) return hiMap[str[0]];

  return -1;
}

function extractMcqOptions(mainPart: string): { question: string; options: [string, string, string, string] } | null {
  // Helper: extract A/B/C/D sequentially given strict regex patterns for each option marker.
  // Skips "(A):" style Assertion/Reason labels by requiring no immediate ":" and avoiding "(".
  const tryPatterns = (patterns: [RegExp, RegExp, RegExp, RegExp]): { question: string; options: [string, string, string, string] } | null => {
    const findAll = (re: RegExp): { index: number; end: number }[] => {
      const copy = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
      const list: { index: number; end: number }[] = [];
      let m: RegExpExecArray | null;
      while ((m = copy.exec(mainPart)) !== null) {
        list.push({ index: m.index, end: m.index + m[0].length });
      }
      return list;
    };

    const aHits = findAll(patterns[0]);
    const bHits = findAll(patterns[1]);
    const cHits = findAll(patterns[2]);
    const dHits = findAll(patterns[3]);
    if (!aHits.length || !bHits.length || !cHits.length || !dHits.length) return null;

    // Pick the LAST valid strictly increasing A -> B -> C -> D quadruple so labels earlier
    // in the question (e.g. "अभिकथन (A):", "सूची-I", "a.") never corrupt Option A.
    for (let ai = aHits.length - 1; ai >= 0; ai--) {
      const a = aHits[ai];
      const b = bHits.find((h) => h.index > a.end);
      if (!b) continue;
      const c = cHits.find((h) => h.index > b.end);
      if (!c) continue;
      const d = dHits.find((h) => h.index > c.end);
      if (!d) continue;

      const question = mainPart.slice(0, a.index).trim();
      const options: [string, string, string, string] = [
        mainPart.slice(a.end, b.index).trim(),
        mainPart.slice(b.end, c.index).trim(),
        mainPart.slice(c.end, d.index).trim(),
        mainPart.slice(d.end).trim(),
      ];
      if (question && options.every(Boolean)) {
        return { question, options };
      }
    }
    return null;
  };

  // 1. Standard un-parenthesized A) ... B) ... C) ... D) ... (handles glued single-line text & Q3 "(A):")
  const r1 = tryPatterns([
    /(?<!\()(?<![A-Za-z])A\)(?!\s*:)\s*/,
    /(?<!\()(?<![A-Za-z])B\)(?!\s*:)\s*/,
    /(?<!\()(?<![A-Za-z])C\)(?!\s*:)\s*/,
    /(?<!\()(?<![A-Za-z])D\)(?!\s*:)\s*/,
  ]);
  if (r1) return r1;

  // 1b. Glued LaTeX/variable endings immediately followed by uppercase A)/B)/C)/D) (e.g. "dsD)", "r^2}B)", "dsC)")
  const r1b = tryPatterns([
    /(?<!\()(?<![A-Z])A\)(?!\s*:)\s*/,
    /(?<!\()(?<![A-Z])B\)(?!\s*:)\s*/,
    /(?<!\()(?<![A-Z])C\)(?!\s*:)\s*/,
    /(?<!\()(?<![A-Z])D\)(?!\s*:)\s*/,
  ]);
  if (r1b) return r1b;

  // 1c. Glued Roman numerals right before uppercase options (e.g. "केवल IB) केवल IIC) दोनोंD) कोई नहीं")
  const r1c = tryPatterns([
    /(?<!\()(?<![A-HJ-Z])A\)(?!\s*:)\s*/,
    /(?<!\()(?<![A-HJ-Z])B\)(?!\s*:)\s*/,
    /(?<!\()(?<![A-HJ-Z])C\)(?!\s*:)\s*/,
    /(?<!\()(?<![A-HJ-Z])D\)(?!\s*:)\s*/,
  ]);
  if (r1c) return r1c;

  // 2. Parenthesized (A) ... (B) ... (C) ... (D) ... (skipping Assertion (A): / Reason (R): colons)
  const r2 = tryPatterns([
    /\(A\)(?!\s*:)\s*/,
    /\(B\)(?!\s*:)\s*/,
    /\(C\)(?!\s*:)\s*/,
    /\(D\)(?!\s*:)\s*/,
  ]);
  if (r2) return r2;

  // 3. Dotted A. ... B. ... C. ... D. ...
  const r3 = tryPatterns([
    /(?<![A-Za-z0-9])A\.\s+/,
    /(?<![A-Za-z0-9])B\.\s+/,
    /(?<![A-Za-z0-9])C\.\s+/,
    /(?<![A-Za-z0-9])D\.\s+/,
  ]);
  if (r3) return r3;

  // 4. Lowercase a) ... b) ... c) ... d) ...
  const r4 = tryPatterns([
    /(?<!\()(?<![A-Za-z])a\)(?!\s*:)\s*/,
    /(?<!\()(?<![A-Za-z])b\)(?!\s*:)\s*/,
    /(?<!\()(?<![A-Za-z])c\)(?!\s*:)\s*/,
    /(?<!\()(?<![A-Za-z])d\)(?!\s*:)\s*/,
  ]);
  if (r4) return r4;

  // 5. Hindi options अ) ... ब) ... स) ... द) ...
  const r5 = tryPatterns([
    /अ\)\s*/,
    /ब\)\s*/,
    /स\)\s*/,
    /द\)\s*/,
  ]);
  if (r5) return r5;

  return null;
}

/**
 * Parses raw single-line OR multi-line text using the user's exact format:
 *   <TOPIC: Title>
 *   Q1. Question...A) ...B) ...C) ...D) ...Answer: C) ...Explanation: ...
 *   <NOTE: Title><h3>...</h3>...</NOTE>
 * Supports all exam question types: Multi-statement, Assertion-Reason, Match List-I/II,
 * Chronological Order, Data Sufficiency, <PASSAGE>...</PASSAGE>, and plain Q1..Qn pastes.
 */
function parseRawTopicText(raw: string): ParsedSelfStudyResult {
  const warnings: string[] = [];
  const text = raw.replace(/\r\n/g, '\n').trim();
  if (!text) {
    return { format: 'EMPTY', topics: [], totalMcqs: 0, notesCount: 0, warnings };
  }

  // Split by <TOPIC: ...> headers while keeping titles
  const topicHeaderRe = /<TOPIC\s*:\s*([^>]+)>/gi;
  const matches: { title: string; start: number; bodyStart: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = topicHeaderRe.exec(text)) !== null) {
    matches.push({
      title: m[1].trim(),
      start: m.index,
      bodyStart: m.index + m[0].length,
    });
  }

  const sections: { title: string; body: string }[] = [];
  if (matches.length > 0) {
    for (let i = 0; i < matches.length; i++) {
      const end = i + 1 < matches.length ? matches[i + 1].start : text.length;
      sections.push({
        title: matches[i].title || `Topic ${i + 1}`,
        body: text.slice(matches[i].bodyStart, end).trim(),
      });
    }
  } else {
    // Allow pasting plain Q1...A)...B)...C)...D)...Answer:...Explanation:... without <TOPIC:> tag
    sections.push({ title: 'General Practice', body: text });
  }

  const topics: SelfStudyTopic[] = [];
  let totalMcqs = 0;
  let notesCount = 0;

  sections.forEach((sec, tIdx) => {
    let body = sec.body;
    let noteHtml = '';

    // Extract optional <NOTE: ...>...</NOTE> or <NOTE>...</NOTE>
    const noteMatch = body.match(/<NOTE(?:\s*:\s*[^>]+)?>([\s\S]*?)<\/NOTE>/i);
    if (noteMatch) {
      noteHtml = sanitizeSelfStudyHtml(noteMatch[1].trim());
      body = (body.slice(0, noteMatch.index) + ' ' + body.slice((noteMatch.index || 0) + noteMatch[0].length)).trim();
    }

    // Track <PASSAGE>...</PASSAGE> spans so Q-like text inside passages never splits a question
    const passageSpans: [number, number][] = [];
    const passRe = /<PASSAGE>([\s\S]*?)<\/PASSAGE>/gi;
    let pm: RegExpExecArray | null;
    while ((pm = passRe.exec(body)) !== null) {
      passageSpans.push([pm.index, pm.index + pm[0].length]);
    }
    const isInPassage = (pos: number) => passageSpans.some(([s, e]) => pos > s && pos < e);

    // Parse MCQs inside body (handles glued "।Q2.", ".Q2.", "4Explanation:...।Q2.", "प्र.1", "प्रश्न 1:")
    const qStartRe = /(^|[\s।.!?;:>\]\)*])((?:Q|प्र\.?|प्रश्न)\s*(\d+)\s*[.):\-]\s*)/gi;
    const qHits: { num: string; qStart: number; matchStart: number }[] = [];
    let qm: RegExpExecArray | null;
    while ((qm = qStartRe.exec(body)) !== null) {
      const boundaryLen = qm[1].length;
      const matchStart = qm.index + boundaryLen;
      if (isInPassage(matchStart)) continue;
      qHits.push({
        num: qm[3],
        matchStart,
        qStart: qm.index + qm[0].length,
      });
    }

    const mcqs: SelfStudyMcq[] = [];
    for (let i = 0; i < qHits.length; i++) {
      const chunkEnd = i + 1 < qHits.length ? qHits[i + 1].matchStart : body.length;
      const chunk = body.slice(qHits[i].qStart, chunkEnd).trim();
      if (!chunk) continue;

      // Split Explanation first (supports "Explanation:" / "व्याख्या:" even directly after digits/letters like "AExplanation:")
      let mainPart = chunk;
      let explanation = '';
      const expMatch = chunk.match(/(?:Explanation|व्याख्या)\s*[:\-]\s*([\s\S]*)$/i);
      if (expMatch && expMatch.index !== undefined) {
        explanation = expMatch[1].trim();
        mainPart = chunk.slice(0, expMatch.index).trim();
      }

      // Split Answer (supports "Answer:" / "Ans:" / "उत्तर:" even directly after digits/letters like "4Answer:")
      let answerRaw = '';
      const ansMatch = mainPart.match(/(?:Answer|Ans|उत्तर)\s*[:\-]\s*([\s\S]*)$/i);
      if (ansMatch && ansMatch.index !== undefined) {
        answerRaw = ansMatch[1].trim();
        mainPart = mainPart.slice(0, ansMatch.index).trim();
      }

      const parsedOpts = extractMcqOptions(mainPart);
      if (!parsedOpts) {
        warnings.push(`${sec.title}: Q${qHits[i].num} ke A/B/C/D options parse nahi hue.`);
        continue;
      }

      const { question, options } = parsedOpts;
      const correctAnswer = normalizeAnswerIndex(answerRaw, options);
      if (correctAnswer < 0 || correctAnswer > 3) {
        warnings.push(`${sec.title}: Q${qHits[i].num} ka Answer samajh nahi aaya ("${answerRaw.slice(0, 24)}").`);
        continue;
      }

      mcqs.push({
        id: makeSlugId('q', `${sec.title}_${question}`, mcqs.length),
        question,
        options,
        correctAnswer,
        explanation,
      });
    }

    if (mcqs.length > 0 || noteHtml) {
      if (noteHtml) notesCount++;
      totalMcqs += mcqs.length;
      topics.push({
        id: makeSlugId('t', sec.title, tIdx),
        title: sec.title,
        ...(noteHtml ? { noteHtml } : {}),
        mcqs,
      });
    }
  });

  return {
    format: 'RAW_TOPIC',
    topics,
    totalMcqs,
    notesCount,
    warnings,
  };
}

function parseJsonInput(raw: string): ParsedSelfStudyResult {
  const warnings: string[] = [];
  let data: any;
  try {
    data = JSON.parse(raw);
  } catch (e: any) {
    return {
      format: 'JSON',
      topics: [],
      totalMcqs: 0,
      notesCount: 0,
      warnings: [`JSON syntax error: ${e?.message || 'Invalid JSON'}`],
    };
  }

  const convertMcq = (item: any, idx: number, topicSeed: string): SelfStudyMcq | null => {
    const rawQuestion = String(item?.question ?? item?.q ?? '').trim();
    const rawPassage = String(item?.passage ?? item?.caseStudy ?? '').trim();
    const rawStmts: string[] = Array.isArray(item?.statements)
      ? item.statements.map((s: any) => String(s ?? '').trim()).filter(Boolean)
      : [];

    // Rebuild structured question string cleanly if JSON uses separate passage / statements / matchColumns fields
    const qParts: string[] = [];
    if (rawPassage && !/<PASSAGE>/i.test(rawQuestion)) {
      qParts.push(`<PASSAGE>${rawPassage}</PASSAGE>`);
    }
    if (rawQuestion) qParts.push(rawQuestion);
    if (rawStmts.length > 0 && !rawQuestion.includes(rawStmts[0])) {
      qParts.push(rawStmts.map((s, si) => (/^(?:\d+\.|कथन|Statement|अभिकथन|कारण|Assertion|Reason)/i.test(s) ? s : `${si + 1}. ${s}`)).join('\n'));
    }
    const mc = item?.matchColumns;
    if (mc && Array.isArray(mc?.rows) && mc.rows.length > 0 && !/सूची-I|List-I/i.test(rawQuestion)) {
      const h1 = String(mc.list1Title || 'सूची-I').trim();
      const h2 = String(mc.list2Title || 'सूची-II').trim();
      const rowLines = mc.rows.map((r: any, ri: number) => {
        const lk = String(r?.leftKey || String.fromCharCode(97 + ri)).trim();
        const rk = String(r?.rightKey || String(ri + 1)).trim();
        return `${lk}. ${String(r?.leftText ?? r?.left ?? '').trim()} | ${rk}. ${String(r?.rightText ?? r?.right ?? '').trim()}`;
      });
      qParts.push(`${h1} | ${h2}\n${rowLines.join('\n')}`);
    }
    const question = qParts.join('\n').trim();

    let rawOpts: any[] = [];
    if (Array.isArray(item?.options)) {
      rawOpts = item.options;
    } else if (item?.options && typeof item.options === 'object') {
      rawOpts = [
        item.options.a ?? item.options.A ?? item.options['0'] ?? item.options['1'],
        item.options.b ?? item.options.B ?? item.options['1'] ?? item.options['2'],
        item.options.c ?? item.options.C ?? item.options['2'] ?? item.options['3'],
        item.options.d ?? item.options.D ?? item.options['3'] ?? item.options['4'],
      ];
    } else {
      rawOpts = [
        item?.a ?? item?.A ?? item?.optionA ?? item?.option_a,
        item?.b ?? item?.B ?? item?.optionB ?? item?.option_b,
        item?.c ?? item?.C ?? item?.optionC ?? item?.option_c,
        item?.d ?? item?.D ?? item?.optionD ?? item?.option_d,
      ];
    }
    const options = rawOpts.slice(0, 4).map((o: any) => String(o ?? '').trim());
    if (!question || options.length < 4 || options.some((o: string) => !o)) {
      warnings.push(`JSON item #${idx + 1} skipped (question or 4 options missing).`);
      return null;
    }
    const rawAns = item?.correctAnswer ?? item?.answer ?? item?.ans ?? item?.correct;
    const correctAnswer = normalizeAnswerIndex(rawAns, options);
    if (correctAnswer < 0 || correctAnswer > 3) {
      warnings.push(`JSON item #${idx + 1} skipped (invalid answer: ${String(rawAns)}).`);
      return null;
    }
    return repairLegacySelfStudyMcq({
      id: typeof item?.id === 'string' && item.id.trim() ? item.id.trim() : makeSlugId('q', `${topicSeed}_${question}`, idx),
      question,
      options: options as [string, string, string, string],
      correctAnswer,
      explanation: String(item?.explanation ?? item?.exp ?? '').trim(),
    });
  };

  const topics: SelfStudyTopic[] = [];
  const rawTopics = Array.isArray(data?.topics)
    ? data.topics
    : Array.isArray(data) && data.some((x) => Array.isArray(x?.mcqs) || Array.isArray(x?.questions))
      ? data
      : null;

  if (rawTopics) {
    rawTopics.forEach((t: any, tIdx: number) => {
      const title = String(t?.title ?? t?.topic ?? t?.name ?? `Topic ${tIdx + 1}`).trim();
      const rawNote = typeof (t?.noteHtml ?? t?.note ?? t?.notes) === 'string' ? String(t.noteHtml ?? t.note ?? t.notes).trim() : '';
      const noteHtml = rawNote ? sanitizeSelfStudyHtml(rawNote) : '';
      const list = Array.isArray(t?.mcqs) ? t.mcqs : Array.isArray(t?.questions) ? t.questions : [];
      const mcqs = list.map((q: any, i: number) => convertMcq(q, i, title)).filter(Boolean) as SelfStudyMcq[];
      if (mcqs.length > 0 || noteHtml) {
        topics.push({
          id: typeof t?.id === 'string' && t.id.trim() ? t.id.trim() : makeSlugId('t', title, tIdx),
          title,
          ...(noteHtml ? { noteHtml } : {}),
          mcqs,
        });
      }
    });
  } else {
    // Flat MCQ array or { topic, questions: [...], note: "..." } / { mcqs: [...] }
    const rootTopic =
      typeof data === 'object' && data && !Array.isArray(data)
        ? String(data.topic ?? data.title ?? data.chapter ?? data.name ?? '').trim()
        : '';
    const rootRawNote =
      typeof data === 'object' && data && !Array.isArray(data)
        ? (typeof (data.noteHtml ?? data.note ?? data.notes) === 'string'
          ? String(data.noteHtml ?? data.note ?? data.notes).trim()
          : '')
        : '';
    const rootNoteHtml = rootRawNote ? sanitizeSelfStudyHtml(rootRawNote) : '';
    const fallbackTopic = rootTopic || 'General Practice';

    const flatList = Array.isArray(data)
      ? data
      : Array.isArray(data?.mcqs)
        ? data.mcqs
        : Array.isArray(data?.questions)
          ? data.questions
          : [];
    const grouped = new Map<string, { mcqs: SelfStudyMcq[]; noteHtml?: string }>();
    flatList.forEach((item: any, idx: number) => {
      const topicTitle = String(item?.topic ?? item?.category ?? fallbackTopic).trim() || fallbackTopic;
      const mcq = convertMcq(item, idx, topicTitle);
      if (!mcq) return;
      const bucket = grouped.get(topicTitle) || { mcqs: [] };
      bucket.mcqs.push(mcq);
      const itemRawNote = typeof (item?.noteHtml ?? item?.note ?? item?.notes) === 'string'
        ? String(item.noteHtml ?? item.note ?? item.notes).trim()
        : '';
      if (!bucket.noteHtml && itemRawNote) {
        bucket.noteHtml = sanitizeSelfStudyHtml(itemRawNote);
      }
      grouped.set(topicTitle, bucket);
    });

    if (rootNoteHtml) {
      if (grouped.has(fallbackTopic)) {
        const b = grouped.get(fallbackTopic)!;
        if (!b.noteHtml) b.noteHtml = rootNoteHtml;
      } else if (grouped.size === 1) {
        const only = grouped.values().next().value;
        if (only && !only.noteHtml) only.noteHtml = rootNoteHtml;
      } else {
        grouped.set(fallbackTopic, { mcqs: [], noteHtml: rootNoteHtml });
      }
    }

    let tIdx = 0;
    grouped.forEach((val, title) => {
      topics.push({
        id: makeSlugId('t', title, tIdx++),
        title,
        ...(val.noteHtml ? { noteHtml: val.noteHtml } : {}),
        mcqs: val.mcqs,
      });
    });
  }

  const totalMcqs = topics.reduce((sum, t) => sum + t.mcqs.length, 0);
  const notesCount = topics.filter((t) => Boolean(t.noteHtml)).length;
  return { format: 'JSON', topics, totalMcqs, notesCount, warnings };
}

export function parseSelfStudyInput(raw: string): ParsedSelfStudyResult {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { format: 'EMPTY', topics: [], totalMcqs: 0, notesCount: 0, warnings: [] };
  }
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return parseJsonInput(trimmed);
  }
  return parseRawTopicText(trimmed);
}

const ALLOWED_HTML_TAGS = new Set([
  'H1', 'H2', 'H3', 'H4', 'P', 'UL', 'OL', 'LI', 'B', 'STRONG', 'I', 'EM',
  'U', 'BR', 'DIV', 'SPAN', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD',
  'CODE', 'PRE', 'SUP', 'SUB', 'BLOCKQUOTE', 'HR',
]);

/**
 * Strict allowlist sanitizer for <NOTE> HTML rendered in Self Study.
 * Strips all scripts, iframes, styles, event handlers, and attributes.
 */
export function sanitizeSelfStudyHtml(rawHtml: string): string {
  const input = (rawHtml || '').trim();
  if (!input) return '';

  // Plain text without HTML tags -> escape and wrap paragraphs cleanly
  if (!/<[a-z][\s\S]*>/i.test(input)) {
    const escaped = input
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    return escaped
      .split(/\n{2,}/)
      .map((p) => `<p>${p.replace(/\n/g, '<br />')}</p>`)
      .join('');
  }

  if (typeof DOMParser === 'undefined') {
    return input
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
      .replace(/\s+on\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  }

  const doc = new DOMParser().parseFromString(input, 'text/html');
  const cleanNode = (node: Node): Node | null => {
    if (node.nodeType === Node.TEXT_NODE) {
      return document.createTextNode(node.textContent || '');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return null;
    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'IFRAME' || tag === 'OBJECT' || tag === 'EMBED') {
      return null;
    }
    if (!ALLOWED_HTML_TAGS.has(tag)) {
      const frag = document.createDocumentFragment();
      el.childNodes.forEach((child) => {
        const cleaned = cleanNode(child);
        if (cleaned) frag.appendChild(cleaned);
      });
      return frag;
    }
    const safeEl = document.createElement(tag.toLowerCase());
    el.childNodes.forEach((child) => {
      const cleaned = cleanNode(child);
      if (cleaned) safeEl.appendChild(cleaned);
    });
    return safeEl;
  };

  const out = document.createElement('div');
  doc.body.childNodes.forEach((child) => {
    const cleaned = cleanNode(child);
    if (cleaned) out.appendChild(cleaned);
  });
  return out.innerHTML;
}

/**
 * Auto-heals already-saved MCQs whose Option A accidentally swallowed part of
 * the question due to earlier parsing of "(A):" (Assertion/Reason) or "(A)"
 * inside table units like "ऐम्पियर (A)".
 */
export function repairLegacySelfStudyMcq(mcq: SelfStudyMcq): SelfStudyMcq {
  if (!mcq || !mcq.options || mcq.options.length < 4) return mcq;
  const opt0 = String(mcq.options[0] || '').trim();
  const qText = String(mcq.question || '').trim();

  // Case 1: Assertion/Reason split at "(A):" -> question ends with "अभिकथन" / "Assertion" and opt0 starts with ":"
  const isAssertionBreak =
    /(?:अभिकथन|कारण|Assertion|Reason)\s*$/i.test(qText) &&
    /^:\s*/.test(opt0) &&
    /(?<!\()A\)\s+/.test(opt0);

  // Case 2: Match-the-Following split at "(A)" inside "ऐम्पियर (A)" -> opt0 has "| ... A) ..."
  const isMatchTableBreak =
    /(?:सूची|List)\s*[-–]?\s*(?:I|1)/i.test(qText) &&
    opt0.includes('|') &&
    /(?<!\()A\)\s+/.test(opt0);

  if (isAssertionBreak || isMatchTableBreak) {
    const markerIdx = opt0.search(/(?<!\()A\)\s+/);
    if (markerIdx !== -1) {
      const movedPart = opt0.slice(0, markerIdx).trim();
      const realOptA = opt0.slice(markerIdx).replace(/^A\)\s*/, '').trim();
      if (realOptA) {
        return {
          ...mcq,
          question: `${qText} (A)${movedPart.startsWith(':') ? '' : ' '}${movedPart}`.trim(),
          options: [realOptA, mcq.options[1], mcq.options[2], mcq.options[3]],
        };
      }
    }
  }

  // Case 3: Generic fallback if opt0 has an embedded "A) ..." AND question clearly leaked before it
  if (/^:\s*[\s\S]+A\)\s+\S/.test(opt0)) {
    const idx = opt0.search(/A\)\s+/);
    const moved = opt0.slice(0, idx).trim();
    const realOptA = opt0.slice(idx).replace(/^A\)\s*/, '').trim();
    if (moved && realOptA) {
      return {
        ...mcq,
        question: `${qText} (A)${moved}`.trim(),
        options: [realOptA, mcq.options[1], mcq.options[2], mcq.options[3]],
      };
    }
  }

  return mcq;
}

/**
 * Converts bulleted statement lists ("* ...", "• ...") into numbered statements
 * ("1. ...", "2. ...") whenever 2+ bullets appear in a question so they align
 * cleanly with options like "केवल 1", "1 और 2 दोनों", or "4 → 3 → 2 → 1".
 */
function normalizeBulletStatements(text: string): string {
  // Split glued "।* " or ":* " or "\n* " bullets (never touches math like "3 * 4")
  let normalized = text
    .replace(/([:।!?])\s*([*•◦▪])\s+/g, '$1\n* ')
    .replace(/\n\s*([*•◦▪])\s+/g, '\n* ');

  // Also split inline " * " bullets that follow a closing paren/Hindi danda/period/unit
  normalized = normalized.replace(/([)।.!?])\s+([*•◦▪])\s+(?=[\u0900-\u097FA-Za-z0-9])/g, '$1\n* ');

  const lines = normalized.split('\n');
  const bulletLineCount = lines.filter((l) => /^\*\s+/.test(l.trim())).length;
  if (bulletLineCount < 2) return text;

  let seq = 1;
  return lines
    .map((line) => {
      const trimmed = line.trim();
      if (/^\*\s+/.test(trimmed)) {
        const body = trimmed.replace(/^\*\s+/, '').trim();
        // Keep trailing closing prompt on its own line if glued at the end of the last bullet
        return `${seq++}. ${body}`;
      }
      return trimmed;
    })
    .join('\n');
}

/**
 * Formats any Self Study MCQ question into structured, safe HTML with rendered
 * math/science formulas (KaTeX + superscripts/subscripts):
 * - <PASSAGE>...</PASSAGE> → distinct reading passage card
 * - Match List-I | List-II (सूची-I | सूची-II) → clean 2-column table
 * - Assertion (A): / Reason (R): / कथन I: / कथन II: → separate labeled lines
 * - Bullet lists (* / •) & numbered statements (1. / 2. / 3.) → crisp numbered layout
 */
export function formatSelfStudyQuestionHtml(raw: string): string {
  if (!raw) return '';
  let text = raw.replace(/\r\n/g, '\n').trim();

  // 1. Extract <PASSAGE>...</PASSAGE> block if present
  let passageHtml = '';
  const passageMatch = text.match(/<PASSAGE>([\s\S]*?)<\/PASSAGE>/i);
  if (passageMatch) {
    const passageBody = renderMathInText(passageMatch[1].trim()).replace(/\n/g, '<br />');
    passageHtml = `<div class="mb-3 rounded-xl border border-teal-200 bg-teal-50/70 p-3 text-[13px] font-normal leading-relaxed text-slate-800"><div class="mb-1 text-[10px] font-extrabold uppercase tracking-wide text-teal-700">गद्यांश / Passage</div><div>${passageBody}</div></div>`;
    text = (text.slice(0, passageMatch.index) + '\n' + text.slice((passageMatch.index || 0) + passageMatch[0].length)).trim();
  }

  // 2. Detect Match-the-Following table (piped rows OR stacked/inline Column A & Column B blocks)
  let tableHtml = '';
  const buildMatchTableHtml = (rawH1: string, rawH2: string, pairs: [string, string][]): string => {
    const h1 = renderMathInText(rawH1.trim() || 'Column A');
    const h2 = renderMathInText(rawH2.trim() || 'Column B');
    const bodyRows = pairs
      .map(
        ([l, r]) =>
          `<tr class="border-t border-slate-200"><td class="w-1/2 px-2 py-1 align-top font-medium text-slate-800">${l ? renderMathInText(l) : ''}</td><td class="w-1/2 border-l border-slate-200 px-2 py-1 align-top font-medium text-slate-800">${r ? renderMathInText(r) : ''}</td></tr>`
      )
      .join('');
    return `<div class="nsta-match-wrap my-1.5 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50"><table class="nsta-match-table w-full table-fixed border-collapse text-xs"><thead><tr class="bg-slate-100 text-slate-900"><th class="w-1/2 px-2 py-1 text-left font-bold">${h1}</th><th class="w-1/2 border-l border-slate-200 px-2 py-1 text-left font-bold">${h2}</th></tr></thead><tbody>${bodyRows}</tbody></table></div>`;
  };

  const splitTailPrompt = (rawText: string): { body: string; tail: string } => {
    const tailMatch = rawText.match(/^(.*?)((?:\n|\s)+(?:उपर्युक्त|उपरोक्त|नीचे|सही कूट|कूट|Select|Choose)[\s\S]*)$/i);
    if (tailMatch && tailMatch[1].trim()) {
      return { body: tailMatch[1].trim(), tail: tailMatch[2].trim() };
    }
    return { body: rawText.trim(), tail: '' };
  };

  const colAPattern = `(?:सूची|List|स्त[ंम]्?भ|कॉलम|Column|खण्ड|Khand|Group|Set)[ \\t]*[-–']?[ \\t]*(?:I(?![I\\w])|1\\b|अ|A\\b)['"’]?(?:[ \\t]*\\([^)]*\\))?`;
  const colBPattern = `(?:सूची|List|स्त[ंम]्?भ|कॉलम|Column|खण्ड|Khand|Group|Set)[ \\t]*[-–']?[ \\t]*(?:II|2\\b|ब|B\\b)['"’]?(?:[ \\t]*\\([^)]*\\))?`;

  // Strategy A: Piped 2-column header ("सूची-I | सूची-II", "Column A | Column B", "स्तंभ A | स्तंभ B")
  const listHeaderRe = new RegExp(`(${colAPattern})\\s*\\|\\s*(${colBPattern})`, 'i');
  const headerMatch = text.match(listHeaderRe);
  if (headerMatch && headerMatch.index !== undefined) {
    const beforeTable = text.slice(0, headerMatch.index).trim();
    const afterHeader = text.slice(headerMatch.index + headerMatch[0].length).trim();

    const newlineRows = afterHeader.split('\n').map((l) => l.trim()).filter(Boolean);
    const rows: [string, string][] = [];
    let afterTable = '';

    // Fast path: clean newline-separated piped rows
    if (newlineRows.length >= 2 && newlineRows.filter((l) => l.includes('|')).length >= 2) {
      for (let i = 0; i < newlineRows.length; i++) {
        const line = newlineRows[i];
        const pipeIdx = line.indexOf('|');
        if (pipeIdx === -1) {
          if (rows.length >= 2) {
            afterTable = newlineRows.slice(i).join('\n').trim();
            break;
          }
          continue;
        }
        const left = line.slice(0, pipeIdx).trim();
        let right = line.slice(pipeIdx + 1).trim();
        if (i === newlineRows.length - 1 || !newlineRows.slice(i + 1).some((l) => l.includes('|'))) {
          const sp = splitTailPrompt(right);
          right = sp.body;
          if (sp.tail) afterTable = [sp.tail, ...newlineRows.slice(i + 1)].join('\n').trim();
        }
        rows.push([left, right]);
      }
    } else {
      // Fallback: glued single-line rows like "a. विद्युत धारा | 1. केल्विन b. ताप | 2. ऐम्पियर"
      const rowMarkerRe = /(?:^|[\s\n\u0900-\u097F0-9)])(\(?[a-eA-E]\)?\.|\(?[ivx]{1,4}\)?\.|\(?[क-ङ]\)?\.)\s+/gi;
      const markers: { label: string; start: number; bodyStart: number }[] = [];
      let rm: RegExpExecArray | null;
      while ((rm = rowMarkerRe.exec(afterHeader)) !== null) {
        const token = rm[1];
        const labelStart = rm.index + rm[0].indexOf(token);
        if (!/^(?:\(?[a-eA-E]\)?|\(?i\)?|\(?ii\)?|\(?iii\)?|\(?iv\)?|\(?v\)?|\(?[क-ङ]\)?)\.$/i.test(token)) continue;
        markers.push({
          label: token,
          start: labelStart,
          bodyStart: labelStart + token.length + 1,
        });
      }

      for (let i = 0; i < markers.length; i++) {
        const segEnd = i + 1 < markers.length ? markers[i + 1].start : afterHeader.length;
        const seg = `${markers[i].label} ${afterHeader.slice(markers[i].bodyStart, segEnd).trim()}`;
        const pipeIdx = seg.indexOf('|');
        if (pipeIdx === -1) continue;
        const left = seg.slice(0, pipeIdx).trim();
        let right = seg.slice(pipeIdx + 1).trim();
        if (i === markers.length - 1) {
          const sp = splitTailPrompt(right);
          right = sp.body;
          afterTable = sp.tail;
        }
        rows.push([left, right]);
      }
    }

    if (rows.length >= 2) {
      tableHtml = buildMatchTableHtml(headerMatch[1], headerMatch[2], rows);
      text = [beforeTable, afterTable].filter(Boolean).join('\n');
    }
  }

  // Strategy B: Stacked or inline Column A & Column B blocks without "|" pipes
  if (!tableHtml) {
    const parseSideItems = (rawSide: string): string[] => {
      const cleaned = rawSide.replace(/^[:：\-–—]\s*/, '').trim();
      if (!cleaned) return [];
      const lineItems = cleaned
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      if (lineItems.length >= 2) return lineItems;

      // Single-line list like "(a) हड़प्पा (b) मोहनजोदड़ो (c) लोथल" or "1. सिन्धु, 2. रावी, 3. भोगवा"
      const parts = cleaned
        .split(/(?:,\s*|\s+)(?=(?:\(?[a-eA-E1-5]\)?[.):\-]|[ivx]{1,4}[.)]|[क-ङ][.)])\s+)/i)
        .map((p) => p.replace(/,\s*$/, '').trim())
        .filter(Boolean);
      return parts.length >= 2 ? parts : lineItems;
    };

    const colARe = new RegExp(`^\\s*(${colAPattern})[ \\t]*[:：]?[ \\t]*(.*)$`, 'i');
    const colBRe = new RegExp(`^\\s*(${colBPattern})[ \\t]*[:：]?[ \\t]*(.*)$`, 'i');
    const anyColARe = new RegExp(colAPattern, 'i');
    const anyColBRe = new RegExp(colBPattern, 'i');
    const isIntroLine = (l: string): boolean =>
      /(?:सुमेलित|सुमेल\s+करें|सही\s+जोड़ी|मिलान|मिलाइए|Match\s+the|कूट\s+से|नीचे\s+दिए)/i.test(l) ||
      (anyColARe.test(l) && anyColBRe.test(l));
    const isBareHeaderA = (l: string): boolean => {
      const m = l.match(colARe);
      return Boolean(m && !m[2].trim());
    };
    const isBareHeaderB = (l: string): boolean => {
      const m = l.match(colBRe);
      return Boolean(m && !m[2].trim());
    };

    const allLines = text.split('\n');
    let headerAIdx = -1;
    let headerAMatch: RegExpMatchArray | null = null;
    for (let i = 0; i < allLines.length; i++) {
      const line = allLines[i].trim();
      if (!line || isIntroLine(line)) continue;
      const m = line.match(colARe);
      if (m) {
        headerAIdx = i;
        headerAMatch = m;
        break;
      }
    }

    let headerBIdx = -1;
    let headerBMatch: RegExpMatchArray | null = null;
    if (headerAIdx !== -1) {
      for (let i = headerAIdx + 1; i < allLines.length; i++) {
        const line = allLines[i].trim();
        if (!line || isIntroLine(line)) continue;
        const m = line.match(colBRe);
        if (m) {
          headerBIdx = i;
          headerBMatch = m;
          break;
        }
      }
    }

    if (headerAIdx !== -1 && headerBIdx !== -1 && headerAMatch && headerBMatch) {
      const beforeBlock = allLines.slice(0, headerAIdx).join('\n').trim();
      const rawH1 = headerAMatch[1].trim();
      const rawH2 = headerBMatch[1].trim();

      const rawLeftLines = [
        headerAMatch[2]?.trim() || '',
        ...allLines.slice(headerAIdx + 1, headerBIdx).map((l) => l.trim()),
      ].filter((l) => l && !isIntroLine(l) && !isBareHeaderA(l));

      const rawRightAll = [
        headerBMatch[2]?.trim() || '',
        ...allLines.slice(headerBIdx + 1).map((l) => l.trim()),
      ].filter((l) => l && !isBareHeaderB(l));

      const rightBodyLines: string[] = [];
      const tailLines: string[] = [];
      let hitTail = false;
      for (const trimmed of rawRightAll) {
        if (!hitTail && rightBodyLines.length >= 2 && /^(?:उपर्युक्त|उपरोक्त|नीचे|सही कूट|कूट|Select|Choose|Codes?)/i.test(trimmed)) {
          hitTail = true;
        }
        if (hitTail) tailLines.push(trimmed);
        else rightBodyLines.push(trimmed);
      }
      const sp = splitTailPrompt(rightBodyLines.join('\n'));
      const leftItems = parseSideItems(rawLeftLines.join('\n'));
      const rightItems = parseSideItems(sp.body);
      const afterBlock = [sp.tail, ...tailLines].filter(Boolean).join('\n').trim();

      if (leftItems.length >= 2 && rightItems.length >= 2) {
        const maxLen = Math.max(leftItems.length, rightItems.length);
        const pairs: [string, string][] = [];
        for (let i = 0; i < maxLen; i++) {
          pairs.push([leftItems[i] || '', rightItems[i] || '']);
        }
        tableHtml = buildMatchTableHtml(rawH1, rawH2, pairs);
        text = [beforeBlock, afterBlock].filter(Boolean).join('\n');
      }
    }
  }

  // 2.5 Convert bulleted "* " / "• " statement lists into numbered 1. 2. 3. 4. statements
  text = normalizeBulletStatements(text);

  // 3. Insert crisp line breaks for multi-statement, assertion/reason, chronological, and data-sufficiency formats
  let formatted = text
    // Assertion / Reason & Statements labels (even glued directly after ":" or "।")
    .replace(/\s*(अभिकथन\s*\([A-Z]\)\s*:)/g, '\n$1')
    .replace(/\s*(कारण\s*\([A-Z]\)\s*:)/g, '\n$1')
    .replace(/\s*(Assertion\s*\([A-Z]\)\s*:)/gi, '\n$1')
    .replace(/\s*(Reason\s*\([A-Z]\)\s*:)/gi, '\n$1')
    .replace(/\s*(कथन\s*(?:I{1,3}|IV|\d+)\s*:)/g, '\n$1')
    .replace(/\s*(Statement\s*(?:I{1,3}|IV|\d+)\s*:)/gi, '\n$1')
    // Numbered statement items glued after ":" or "।" or "." (never splits decimals like PM2.5 or 7.87)
    .replace(/([:।!?])\s*(\d+\.\s+(?!\d))/g, '$1\n$2')
    .replace(/([^\d.\s])(\s+)([1-5]\.\s+(?!\d))/g, '$1\n$3')
    // Closing question prompt after statements (even with zero space after "।" or ")")
    .replace(/([।.!?])\s*((?:उपर्युक्त|उपरोक्त)\s+(?:कथनों|कथन|घटनाओं|युग्मों|में))/g, '$1\n$2')
    .replace(/([।.!?])\s*(Which of the above)/gi, '$1\n$2')
    .trim();

  // Render each line safely with KaTeX math/science support & subtle bolding for labels
  const linesHtml = formatted
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const rendered = renderMathInText(line)
        .replace(
          /^((?:अभिकथन|कारण|Assertion|Reason)\s*\([A-Z]\)\s*:)/i,
          '<span class="font-extrabold text-teal-800">$1</span>'
        )
        .replace(
          /^((?:कथन|Statement)\s*(?:I{1,3}|IV|\d+)\s*:)/i,
          '<span class="font-extrabold text-indigo-800">$1</span>'
        )
        .replace(
          /^([1-6]\.)\s+/,
          '<span class="inline-flex min-w-[1.25rem] font-extrabold text-teal-700">$1</span> '
        );
      return `<div class="leading-relaxed">${rendered}</div>`;
    })
    .join('<div class="h-1.5"></div>');

  // If there's a table, place intro line -> table -> remaining question lines cleanly
  if (tableHtml && linesHtml) {
    const firstSplit = formatted.split(/\n+/);
    if (firstSplit.length > 1) {
      const head = `<div class="leading-relaxed">${renderMathInText(firstSplit[0].trim())}</div>`;
      const tail = firstSplit
        .slice(1)
        .map((l) => `<div class="leading-relaxed">${renderMathInText(l.trim())}</div>`)
        .join('');
      return `${passageHtml}${head}${tableHtml}${tail}`;
    }
    return `${passageHtml}${linesHtml}${tableHtml}`;
  }

  return `${passageHtml}${linesHtml}${tableHtml}`;
}

/**
 * Formats MCQ explanations cleanly across Explanation Bank, Result Summary,
 * Admin preview, and Question Paper Builder so headings (Key Points,
 * Additional Information, Exam Trap) and bullets render on separate lines
 * instead of collapsing into a single wall of text.
 */
export function formatSelfStudyExplanationHtml(raw: string): string {
  const normalized = String(raw || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
  if (!normalized) return '';

  // Restore line breaks if an explanation was previously flattened onto one line
  const sectionLabelRe =
    /(Key Points|Additional Information|Exam Trap|Concept|Formula|Shortcut|Trick|Note|Important|मुख्य बिंदु|अतिरिक्त जानकारी|व्याख्या|नोट|ट्रिक|सूत्र)\s*:/gi;
  let structured = normalized
    .replace(/[ \t]+(?=(?:Key Points|Additional Information|Exam Trap|Concept|Formula|Shortcut|Trick|Note|Important|मुख्य बिंदु|अतिरिक्त जानकारी|व्याख्या|नोट|ट्रिक|सूत्र)\s*:)/gi, '\n\n')
    .replace(/[ \t]+(?=•\s*)/g, '\n')
    .replace(/:\s+-\s+/g, ':\n- ');

  const lines = structured.split('\n');
  const htmlParts: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      if (htmlParts.length > 0 && htmlParts[htmlParts.length - 1] !== '<div class="h-1.5"></div>') {
        htmlParts.push('<div class="h-1.5"></div>');
      }
      continue;
    }

    const isSectionHeader =
      /^(?:Key Points|Additional Information|Exam Trap|Concept|Formula|Shortcut|Trick|Note|Important|मुख्य बिंदु|अतिरिक्त जानकारी|व्याख्या|नोट|ट्रिक|सूत्र)\s*:$/i.test(trimmed);
    const rendered = renderMathInText(trimmed);

    if (isSectionHeader) {
      htmlParts.push(
        `<div class="mt-2 first:mt-0 text-[11px] font-bold tracking-wide text-slate-900">${rendered}</div>`
      );
    } else if (/^•\s*/.test(trimmed)) {
      htmlParts.push(`<div class="leading-relaxed pl-1">${rendered}</div>`);
    } else if (/^-\s+/.test(trimmed)) {
      htmlParts.push(`<div class="leading-relaxed pl-3 text-slate-700">${rendered}</div>`);
    } else {
      // Bold inline section heading prefix if text continues on same line
      const withInlineHeading = rendered.replace(
        sectionLabelRe,
        (match) => `<strong class="font-bold text-slate-900">${match}</strong>`
      );
      htmlParts.push(`<div class="leading-relaxed">${withInlineHeading}</div>`);
    }
  }

  return htmlParts.join('');
}

export const SELF_STUDY_SAMPLE_JSON = JSON.stringify(
  {
    topics: [
      {
        title: 'मात्रक और विमाएँ (Units & Dimensions)',
        noteHtml: '<h3>SI मूल मात्रक</h3><ul><li>विद्युत धारा: ऐम्पियर (A)</li><li>ताप: केल्विन (K)</li><li>चाल = \\frac{दूरी}{समय}</li></ul>',
        mcqs: [
          {
            question: 'दस की धनात्मक घातों के संदर्भ में निम्नलिखित कथनों पर विचार कीजिए:\n1. 10^1 को डेका (da) और 10^2 को हेक्टो (h) कहते हैं।\n2. 10^15 को एक्सा (E) और 10^18 को पेटा (P) कहते हैं।\nउपर्युक्त कथनों में से कौन-सा/से सही है/हैं?',
            options: ['केवल 1', 'केवल 2', '1 और 2 दोनों', 'न तो 1 और न ही 2'],
            answer: 'A',
            explanation: '10^15 को पेटा (P) और 10^18 को एक्सा (E) कहते हैं।'
          },
          {
            question: 'नीचे दिए गए अभिकथन और कारण पर विचार कीजिए:\nअभिकथन (A): पारसेक को दूरी मापने की सबसे बड़ी इकाई माना जाता है।\nकारण (R): 1 पारसेक = 3.26 प्रकाशवर्ष (3.08 × 10^16 मीटर)।',
            options: [
              'A और R दोनों सही हैं, और R, A की सही व्याख्या है।',
              'A और R दोनों सही हैं, लेकिन R, A की सही व्याख्या नहीं है।',
              'A सही है, लेकिन R गलत है।',
              'A गलत है, लेकिन R सही है।'
            ],
            answer: 'A',
            explanation: '1 पारसेक ≈ 3.08 × 10^16 m।'
          },
          {
            question: 'सूची-I को सूची-II से सुमेलित कीजिए:',
            matchColumns: {
              list1Title: 'सूची-I (भौतिक राशि)',
              list2Title: 'सूची-II (S.I. मात्रक)',
              rows: [
                { leftKey: 'a', leftText: 'विद्युत धारा', rightKey: '1', rightText: 'केल्विन (K)' },
                { leftKey: 'b', leftText: 'ताप', rightKey: '2', rightText: 'ऐम्पियर (A)' },
                { leftKey: 'c', leftText: 'ज्योति-तीव्रता', rightKey: '3', rightText: 'मोल (mol)' },
                { leftKey: 'd', leftText: 'पदार्थ का परिमाण', rightKey: '4', rightText: 'कैण्डेला (cd)' }
              ]
            },
            options: ['a-2, b-1, c-4, d-3', 'a-1, b-2, c-4, d-3', 'a-2, b-4, c-1, d-3', 'a-3, b-1, c-4, d-2'],
            answer: 'A',
            explanation: 'विद्युत धारा → ऐम्पियर (A), ताप → केल्विन (K)।'
          },
          {
            question: 'किसी भौतिक राशि का विमीय सूत्र क्या है?\nकथन I: उस राशि का सूत्र \\frac{दूरी}{समय} है।\nकथन II: वह एक सदिश राशि है।',
            options: [
              'केवल कथन I उत्तर देने के लिए पर्याप्त है।',
              'केवल कथन II उत्तर देने के लिए पर्याप्त है।',
              'दोनों कथन मिलकर उत्तर देने के लिए पर्याप्त हैं।',
              'दोनों कथन मिलकर भी उत्तर देने के लिए पर्याप्त नहीं हैं।'
            ],
            answer: 'A',
            explanation: 'चाल = दूरी/समय = [L T^-1]।'
          }
        ]
      }
    ]
  },
  null,
  2
);

export function exportSelfStudyLessonJson(lesson: SelfStudyLesson): string {
  return JSON.stringify(
    {
      subject: lesson.subjectName,
      lesson: lesson.title,
      totalMcqs: lesson.totalMcqs,
      topics: lesson.topics.map((t) => ({
        title: t.title,
        ...(t.noteHtml ? { noteHtml: t.noteHtml } : {}),
        mcqs: t.mcqs.map((q) => ({
          question: q.question,
          options: q.options,
          correctAnswer: q.correctAnswer,
          explanation: q.explanation,
        })),
      })),
    },
    null,
    2,
  );
}
