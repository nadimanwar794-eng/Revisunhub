/**
 * mcqRender.ts
 * Shared utilities for rendering MCQ questions with:
 *  - Inline markdown  (**bold**, *italic*, `code`)
 *  - Math/formula rendering (via renderMathInHtml)
 *  - Auto-extraction of numbered statements from question text
 *    when q.statements[] is not populated in the database
 */

import { MCQItem } from '../types';
import { renderMathInHtml } from './mathUtils';

// ─────────────────────────────────────────────────────────────────────────────
// Inline Markdown → HTML
// Protects math expressions from being mangled.
// Handles: ***bold+italic***, **bold**, *italic*, `code`
// ─────────────────────────────────────────────────────────────────────────────
export const inlineMd = (s: string): string => {
  if (!s) return '';
  const saved: string[] = [];
  // Protect math blocks first
  let r = s.replace(
    /\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$[^$\n]+?\$/g,
    m => { saved.push(m); return `\x00M${saved.length - 1}\x00`; }
  );
  r = r
    .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(?<![*])\*(?![*\s])([^*\n]+?)(?<!\s)\*(?![*])/g, '<em>$1</em>')
    .replace(/`([^`\n]+)`/g, '<code>$1</code>');
  // Restore math
  return r.replace(/\x00M(\d+)\x00/g, (_, i) => saved[+i]);
};

// ─────────────────────────────────────────────────────────────────────────────
// Statement detection helpers
// ─────────────────────────────────────────────────────────────────────────────

// Strict Roman numerals I..X and i..ix (deliberately excludes lowercase lone 'x' so p(x)/g(x) never match)
const ROMAN_NUMERAL_SRC = '(?:I{1,3}|IV|VI{0,3}|IX|X|i{1,3}|iv|vi{0,3}|ix)';

/** Explicit labeled statement / assertion / reason / bullet lines */
export const EXPLICIT_STMT_LINE_RE = new RegExp(
  `^(?:` +
    `(?:\\*|•|▪|◦)\\s+\\S|` +
    `-\\s+(?![\\d.])\\S|` +
    `(?:Statement|कथन)\\s*(?:\\(?\\s*(?:[1-9]\\d?|${ROMAN_NUMERAL_SRC}|[ABab])\\s*\\)?)\\s*[:：.\\-–—]\\s*\\S|` +
    `(?:Assertion|Reason|अभिकथन|कारण)\\s*(?:\\(\\s*[ARar]\\s*\\)|-[ARar])?\\s*[:：\\-–—]\\s*\\S` +
  `)`,
  'i'
);

/** Numbered or Roman-numeral statement lines: requires balanced parens or trailing dot/paren + whitespace + non-space */
const NUMBERED_STMT_LINE_RE = new RegExp(
  `^(?:` +
    `\\(\\s*[1-9]\\d?\\s*\\)\\s+\\S|` +
    `[1-9]\\d?\\s*[.)]\\s+\\S|` +
    `\\(\\s*${ROMAN_NUMERAL_SRC}\\s*\\)\\s+\\S|` +
    `${ROMAN_NUMERAL_SRC}[.)]\\s+\\S` +
  `)`
);

/** Lettered statement lines like "(a) ..." or "a. ..." — only valid when >= 2 items exist */
const LETTERED_STMT_LINE_RE = /^(?:\(\s*[a-dA-D]\s*\)|[a-dA-D][.)])\s+\S/;

/**
 * Matches a line that starts a statement block.
 * Note: requires whitespace after punctuation (never matches "3.14", "1992 में", "p(x)", "(1, 2)").
 */
export const isStatementLine = (line: string): boolean => {
  const trimmed = (line || '').trim();
  if (!trimmed) return false;
  return (
    EXPLICIT_STMT_LINE_RE.test(trimmed) ||
    NUMBERED_STMT_LINE_RE.test(trimmed) ||
    LETTERED_STMT_LINE_RE.test(trimmed)
  );
};

// Only references to content that has already been shown signal a closing line.
// "निम्नलिखित..." introduces the statements and must stay BEFORE them.
const SUFFIX_TRIGGER_RE = /(?:which\s+(?:of\s+the\s+(?:above|following|statements?)|(?:of\s+)?(?:the\s+)?above\s+statement\(?s?\)?|statement\(?s?\)?\s+(?:is|are))|above\s+(?:statements?|are)|(?:उपर्युक्त|उपरोक्त)(?:\s+कथनों?)?|कूट\b|कूट\s+का|सही\s+विकल्प|select\s+the\s+correct|choose\s+the\s+correct)/i;

// "निम्नलिखित..." / "following statements" = intro line → must stay BEFORE statements.
const INTRO_TRIGGER_RE = /निम्नलिखित|following\s+(?:statement|कथन)/i;

const markerOrdinalValue = (token: string): number => {
  const clean = token.replace(/[().\s]/g, '');
  if (/^\d+$/.test(clean)) return parseInt(clean, 10);
  const romanMap: Record<string, number> = {
    i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10,
  };
  return romanMap[clean.toLowerCase()] || 0;
};

/**
 * Safely splits single-line horizontal statements onto separate lines ONLY when:
 *  - Explicit labels like "कथन 1:", "Statement I -", "अभिकथन (A):", "कारण (R):" appear after whitespace/punctuation
 *  - OR >= 2 sequential balanced numbered/Roman markers ("1. ... 2. ...", "I. ... II. ...", "(1) ... (2) ...") appear at paren-depth 0
 * Never splits inside parentheses like (1992), (1, 2), (-2, 5), p(x), g(x), (HNO3), ratios like "7 : 1.", or decimals like 3.14.
 */
export const normalizeHorizontalStatements = (text: string): string => {
  if (!text || text.includes('\n')) return text;

  let normalized = text;
  let didSplit = false;

  // 1. Explicit numbered/labeled statement or assertion/reason labels preceded by start or whitespace/colon/semicolon
  const explicitInlineRe = new RegExp(
    `(?:^|(?<=[\\s:：;]))(?=(?:` +
      `(?:Statement|कथन)\\s*(?:\\(?\\s*(?:[1-9]\\d?|${ROMAN_NUMERAL_SRC}|[ABab])\\s*\\)?)\\s*[:：.\\-–—]\\s*\\S|` +
      `(?:Assertion|Reason|अभिकथन|कारण)\\s*(?:\\(\\s*[ARar]\\s*\\)|-[ARar])?\\s*[:：\\-–—]\\s*\\S` +
    `))`,
    'gi'
  );
  const afterExplicit = normalized.replace(explicitInlineRe, '\n');
  if (afterExplicit !== normalized) {
    normalized = afterExplicit;
    didSplit = true;
  }

  // 2. Numbered / Roman markers (only when not already split into explicit multi-line and >= 2 sequential markers 1 -> 2 exist at paren depth 0)
  if (!normalized.includes('\n')) {
    const markerRe = new RegExp(
      `(?:^|(?<=[\\s:：;]))(` +
        `\\(\\s*(?:[1-9]\\d?|${ROMAN_NUMERAL_SRC})\\s*\\)|` +
        `(?:[1-9]\\d?|${ROMAN_NUMERAL_SRC})[.)]` +
      `)(?=\\s+\\S)`,
      'g'
    );

    const candidates: { index: number; end: number; token: string }[] = [];
    let m: RegExpExecArray | null;
    while ((m = markerRe.exec(normalized)) !== null) {
      const idx = m.index;
      // Compute paren depth before idx so anything inside (...) like "(1, 2)" or "(-2, 5)" is ignored
      let depth = 0;
      for (let i = 0; i < idx; i++) {
        if (normalized[i] === '(') depth++;
        else if (normalized[i] === ')' && depth > 0) depth--;
      }
      if (depth === 0) {
        candidates.push({ index: idx, end: idx + m[1].length, token: m[1].trim() });
      }
    }

    // Filter out ultra-short equation references like "समीकरण (1) से (2) घटाने पर"
    const validMarkers = candidates.filter((c, i) => {
      const nextIdx = i + 1 < candidates.length ? candidates[i + 1].index : normalized.length;
      return nextIdx - c.end >= 6;
    });

    const firstOrd = validMarkers[0] ? markerOrdinalValue(validMarkers[0].token) : 0;
    const secondOrd = validMarkers[1] ? markerOrdinalValue(validMarkers[1].token) : 0;
    const isSequentialStart = firstOrd === 1 && secondOrd === 2;

    if (validMarkers.length >= 2 && isSequentialStart) {
      let out = '';
      let cursor = 0;
      for (const c of validMarkers) {
        out += normalized.slice(cursor, c.index);
        if (c.index > 0) out += '\n';
        cursor = c.index;
      }
      out += normalized.slice(cursor);
      normalized = out;
      didSplit = true;
    }
  }

  // 3. Only split closing suffix onto its own line if statement lines were actually found
  if (didSplit) {
    normalized = normalized.replace(
      /(?<=[^\n])\s+(?=(?:उपर्युक्त|उपरोक्त|कूट\b|which\s+(?:of\s+the\s+(?:above|statements?)|(?:of\s+)?(?:the\s+)?above\s+statement\(?s?\)?|statement\(?s?\)?\s+(?:is|are))|above\s+statements))/gi,
      '\n'
    );
  }

  return normalized;
};

/**
 * Extracts pre-statement stem, statement list, and post-statement suffix lines cleanly.
 * Guarantees single false-positive numeric/parenthesis fragments are never turned into statement cards.
 */
export const extractStatementsStructure = (
  questionText: string
): {
  rawNormalized: string;
  preLines: string[];
  stmtLines: string[];
  suffixLines: string[];
} => {
  const rawBase = (questionText || '').replace(/<br\s*\/?>/gi, '\n');
  const rawNormalized = normalizeHorizontalStatements(rawBase);
  const lines = rawNormalized.split('\n').map(l => l.trim()).filter(Boolean);

  const preLines: string[] = [];
  const stmtLines: string[] = [];
  const suffixLines: string[] = [];

  let phase: 'pre' | 'stmts' | 'suffix' = 'pre';
  let bulletCounter = 0;

  for (const line of lines) {
    const isBullet = /^(?:\*|•|▪|◦|-)\s+\S/.test(line);
    if (phase === 'pre') {
      if (isStatementLine(line)) {
        phase = 'stmts';
        if (isBullet) {
          bulletCounter += 1;
          stmtLines.push(`${bulletCounter}. ${line.replace(/^(?:\*|•|▪|◦|-)\s+/, '').trim()}`);
        } else {
          stmtLines.push(line);
        }
      } else {
        preLines.push(line);
      }
    } else if (phase === 'stmts') {
      if (isStatementLine(line)) {
        if (isBullet) {
          bulletCounter += 1;
          stmtLines.push(`${bulletCounter}. ${line.replace(/^(?:\*|•|▪|◦|-)\s+/, '').trim()}`);
        } else {
          stmtLines.push(line);
        }
      } else if (
        SUFFIX_TRIGGER_RE.test(line) ||
        /^(?:कूट\b|कूट\s+का|सही\s+विकल्प|सही\s+कूट|दिए\s*गए\s*कूट|select|choose|find|\?)/i.test(line) ||
        /^(?:उपर्युक्त|उपरोक्त|इनमें\s+से)\s+.*(?:सही|गलत|सत्य|असत्य)/i.test(line)
      ) {
        phase = 'suffix';
        suffixLines.push(line);
      } else if (stmtLines.length > 0) {
        stmtLines[stmtLines.length - 1] += ' ' + line;
      } else {
        preLines.push(line);
      }
    } else {
      suffixLines.push(line);
    }
  }

  // Guard against false-positive single non-explicit statement splits
  const isValidBlock =
    stmtLines.length >= 2 ||
    (stmtLines.length === 1 && EXPLICIT_STMT_LINE_RE.test(stmtLines[0]));

  if (!isValidBlock) {
    return {
      rawNormalized: rawBase,
      preLines: rawBase.split('\n').map(l => l.trim()).filter(Boolean),
      stmtLines: [],
      suffixLines: [],
    };
  }

  return { rawNormalized, preLines, stmtLines, suffixLines };
};

// ─────────────────────────────────────────────────────────────────────────────
// Parsed MCQ result
// ─────────────────────────────────────────────────────────────────────────────
export interface ParsedMcq {
  /** Rendered HTML for the question stem (before statements) */
  questionHtml: string;
  /** Rendered HTML strings for each statement */
  statements: string[];
  /** Rendered HTML for closing line after statements ("Which of above…") */
  suffixHtml: string;
}

/**
 * Helper to get explicit statements array from an MCQItem whether stored
 * as statements (array or multiline string) or statement (singular string/array).
 */
export const getRawStatementsArray = (q: any): string[] | null => {
  if (!q) return null;
  const rawStmts = q.statements ?? q.statement ?? q.statementsList ?? q.dataSufficiencyStatements ?? q.sequenceItems;
  if (Array.isArray(rawStmts) && rawStmts.length > 0) {
    return rawStmts.map((s: any) => String(s || '').trim()).filter(Boolean);
  }
  if (typeof rawStmts === 'string' && rawStmts.trim()) {
    const lines = rawStmts.replace(/<br\s*\/?>/gi, '\n').split('\n').map((l: string) => l.trim()).filter(Boolean);
    if (lines.length > 0) return lines;
  }
  return null;
};

/**
 * Q&A/Flashcard display rule:
 * options are useful only for "निम्नलिखित/following" questions and
 * statement-based questions. Normal MCQs keep their options hidden in
 * these study/reveal modes.
 */
export const shouldShowMcqOptions = (q: MCQItem): boolean => {
  const parsed = parseMcqQuestion(q);
  const rawQuestion = (q.question || '').replace(/<[^>]+>/g, ' ');
  return parsed.statements.length > 0 || /निम्नलिखित|following/i.test(rawQuestion);
};

const renderLine = (text: string) => renderMathInHtml(inlineMd(text));

/**
 * If a single line contains BOTH an intro trigger ("निम्नलिखित") AND a suffix
 * trigger ("उपरोक्त / which of the above"), split it so the intro part goes
 * before the statement block and the suffix part goes after.
 * Returns null when no split is needed.
 */
const splitIntroAndSuffix = (line: string): { intro: string; suffix: string } | null => {
  if (!INTRO_TRIGGER_RE.test(line)) return null;
  const m = SUFFIX_TRIGGER_RE.exec(line);
  if (!m || m.index === 0) return null;
  return { intro: line.slice(0, m.index).trim(), suffix: line.slice(m.index).trim() };
};

export const parseMcqQuestion = (q: MCQItem): ParsedMcq => {
  const explicitStmts = getRawStatementsArray(q);
  // ── Case 1: statements already in data ──────────────────────────────────
  if (explicitStmts && explicitStmts.length > 0) {
    const rawQ  = (q.question || '').replace(/<br\s*\/?>/gi, '\n');
    const qLines = rawQ.split('\n').map(l => l.trim()).filter(Boolean);

    const introLines: string[] = [];
    const suffLines:  string[] = [];
    let inSuffix = false;

    for (const line of qLines) {
      if (!inSuffix) {
        // Check if this single line contains both "निम्नलिखित" (intro) and "उपरोक्त" (suffix)
        const split = splitIntroAndSuffix(line);
        if (split) {
          // Split: intro part → before statements, suffix part → after statements
          if (split.intro) introLines.push(split.intro);
          if (split.suffix) suffLines.push(split.suffix);
          inSuffix = true;
        } else if (SUFFIX_TRIGGER_RE.test(line)) {
          inSuffix = true;
          suffLines.push(line);
        } else {
          introLines.push(line);
        }
      } else {
        suffLines.push(line);
      }
    }

    return {
      questionHtml: introLines.length ? renderLine(introLines.join('<br/>')) : '',
      statements:   explicitStmts.map(renderLine),
      suffixHtml:   suffLines.length  ? renderLine(suffLines.join('<br/>'))  : '',
    };
  }

  // ── Case 2: auto-extract from question text ──────────────────────────────
  const { rawNormalized, preLines, stmtLines, suffixLines } = extractStatementsStructure(q.question || '');

  // If nothing was extracted as statements, treat whole text as question
  if (stmtLines.length === 0) {
    return {
      questionHtml: renderLine(rawNormalized.replace(/\n/g, '<br/>')),
      statements:   [],
      suffixHtml:   '',
    };
  }

  const joinRender = (ls: string[]) => renderLine(ls.join('<br/>'));

  return {
    questionHtml: joinRender(preLines),
    statements:   stmtLines.map(renderLine),
    suffixHtml:   joinRender(suffixLines),
  };
};
