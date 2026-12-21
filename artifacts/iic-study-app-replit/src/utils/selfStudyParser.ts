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

/**
 * Parses raw single-line OR multi-line text using the user's exact format:
 *   <TOPIC: Title>
 *   Q1. Question...A) ...B) ...C) ...D) ...Answer: C) ...Explanation: ...
 *   <NOTE: Title><h3>...</h3>...</NOTE>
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

    // Parse MCQs inside body (handles zero newlines between Q, A), B), C), D), Answer:, Explanation:, Q2.)
    const qStartRe = /(?:^|[\s।.!?)])(?:Q|प्र\.?|प्रश्न)\s*(\d+)\s*[.):\-]\s*/gi;
    const qHits: { num: string; qStart: number; matchStart: number }[] = [];
    let qm: RegExpExecArray | null;
    while ((qm = qStartRe.exec(body)) !== null) {
      // Avoid matching "Q1" inside the previous explanation accidentally when preceded by letter/digit without boundary
      const prefix = body.slice(Math.max(0, qm.index - 1), qm.index + 1);
      if (/[A-Za-z0-9]/.test(prefix[0]) && qm.index > 0) continue;
      qHits.push({
        num: qm[1],
        matchStart: qm.index + (qm[0].startsWith('Q') || qm[0].startsWith('q') || qm[0].startsWith('प्र') ? 0 : 1),
        qStart: qm.index + qm[0].length,
      });
    }

    const mcqs: SelfStudyMcq[] = [];
    for (let i = 0; i < qHits.length; i++) {
      const chunkEnd = i + 1 < qHits.length ? qHits[i + 1].matchStart : body.length;
      const chunk = body.slice(qHits[i].qStart, chunkEnd).trim();
      if (!chunk) continue;

      // Split Explanation first (supports "Explanation:" / "व्याख्या:" even directly after digits/letters like "4Explanation:")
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

      // Extract A) ... B) ... C) ... D) ... even when smashed on one line without spaces!
      const optMatch = mainPart.match(
        /([\s\S]*?)\(?A\)\s*([\s\S]*?)\(?B\)\s*([\s\S]*?)\(?C\)\s*([\s\S]*?)\(?D\)\s*([\s\S]*)$/
      );
      if (!optMatch) {
        const optDotMatch = mainPart.match(
          /([\s\S]*?)\(?A\.\s+([\s\S]*?)\(?B\.\s+([\s\S]*?)\(?C\.\s+([\s\S]*?)\(?D\.\s+([\s\S]*)$/
        );
        if (!optDotMatch) {
          warnings.push(`${sec.title}: Q${qHits[i].num} ke A/B/C/D options parse nahi hue.`);
          continue;
        }
        const question = optDotMatch[1].trim();
        const options: [string, string, string, string] = [
          optDotMatch[2].trim(),
          optDotMatch[3].trim(),
          optDotMatch[4].trim(),
          optDotMatch[5].trim(),
        ];
        if (!question || options.some((o) => !o)) {
          warnings.push(`${sec.title}: Q${qHits[i].num} adhura hai (question ya option khali).`);
          continue;
        }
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
        continue;
      }

      const question = optMatch[1].trim();
      const options: [string, string, string, string] = [
        optMatch[2].trim(),
        optMatch[3].trim(),
        optMatch[4].trim(),
        optMatch[5].trim(),
      ];

      if (!question || options.some((o) => !o)) {
        warnings.push(`${sec.title}: Q${qHits[i].num} adhura hai (question ya option khali).`);
        continue;
      }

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
    const question = String(item?.question ?? item?.q ?? '').trim();
    const rawOpts = Array.isArray(item?.options)
      ? item.options
      : [item?.a ?? item?.A, item?.b ?? item?.B, item?.c ?? item?.C, item?.d ?? item?.D];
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
    return {
      id: typeof item?.id === 'string' && item.id.trim() ? item.id.trim() : makeSlugId('q', `${topicSeed}_${question}`, idx),
      question,
      options: options as [string, string, string, string],
      correctAnswer,
      explanation: String(item?.explanation ?? item?.exp ?? '').trim(),
    };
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
    // Flat MCQ array or { mcqs: [...] } / { questions: [...] }
    const flatList = Array.isArray(data)
      ? data
      : Array.isArray(data?.mcqs)
        ? data.mcqs
        : Array.isArray(data?.questions)
          ? data.questions
          : [];
    const grouped = new Map<string, { mcqs: SelfStudyMcq[]; noteHtml?: string }>();
    flatList.forEach((item: any, idx: number) => {
      const topicTitle = String(item?.topic ?? item?.category ?? 'General Practice').trim() || 'General Practice';
      const mcq = convertMcq(item, idx, topicTitle);
      if (!mcq) return;
      const bucket = grouped.get(topicTitle) || { mcqs: [] };
      bucket.mcqs.push(mcq);
      if (!bucket.noteHtml && typeof item?.noteHtml === 'string' && item.noteHtml.trim()) {
        bucket.noteHtml = sanitizeSelfStudyHtml(item.noteHtml.trim());
      }
      grouped.set(topicTitle, bucket);
    });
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
