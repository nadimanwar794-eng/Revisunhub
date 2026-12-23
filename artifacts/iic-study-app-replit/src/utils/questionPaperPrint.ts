import { formatSelfStudyQuestionHtml } from './selfStudyParser';
import { renderMathInText } from './mathUtils';
import type { PaperSection, QuestionPaperHeaderConfig, QuestionPaperItem } from './questionPaperStore';

export type PaperOutputMode = 'full' | 'questions_only' | 'answer_key_only';

export interface QuestionPaperRenderInput {
  paperTitle: string;
  sessionLabel: string;
  classLabel: string;
  subjectLabel: string;
  examDate?: string;
  durationMinutes: number;
  fullMarks: number;
  setCode: string;
  header: QuestionPaperHeaderConfig;
  instructions: string[];
  generalInstructionLine: string;
  twoColumnObjective: boolean;
  fontSizePx: number;
  density: 'ultra' | 'compact' | 'standard';
  questions: QuestionPaperItem[];
  mode: PaperOutputMode;
}

export interface QuestionPaperBundle {
  pagesHtml: string[];
  fullCss: string;
  docTitle: string;
  questionPageCount: number;
  answerKeyPageCount: number;
  pageFillPcts: number[];
}

const SECTION_LABELS: Record<PaperSection, string> = {
  A: 'SECTION – A : OBJECTIVE TYPE QUESTIONS',
  B: 'SECTION – B : VERY SHORT ANSWER QUESTIONS',
  C: 'SECTION – C : SHORT ANSWER QUESTIONS',
  D: 'SECTION – D : LONG ANSWER QUESTIONS',
  E: 'SECTION – E : CASE-BASED / SOURCE-BASED QUESTIONS',
};

const PAGE_FILL_TARGET = 0.96; // Pack until ~95–96% full before spilling to next page

function esc(value: string | undefined | null): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDurationLabel(mins: number): string {
  const m = Math.max(15, Number(mins || 60));
  if (m >= 60 && m % 60 === 0) {
    const h = m / 60;
    return `${h} ${h === 1 ? 'Hour' : 'Hours'}`;
  }
  if (m > 60) {
    return `${Math.floor(m / 60)}h ${m % 60}m`;
  }
  return `${m} Mins`;
}

function renderRichQuestionText(raw: string): string {
  const text = String(raw || '').trim();
  if (!text) return '';
  return formatSelfStudyQuestionHtml(text);
}

function renderOptionText(raw: string): string {
  const text = String(raw || '').trim();
  if (!text) return '';
  return renderMathInText(text);
}

function buildQuestionCardHtml(q: QuestionPaperItem, twoCol: boolean): string {
  const hasOptions = Array.isArray(q.options) && q.options.length > 0;
  let optionsHtml = '';
  if (hasOptions) {
    const maxOptLen = Math.max(...(q.options || []).map((o) => (o || '').length));
    const singleCol = twoCol ? maxOptLen > 24 : maxOptLen > 48;
    const opts = (q.options || [])
      .map(
        (opt, i) =>
          `<div class="qp-opt"><span class="qp-opt-lbl">(${String.fromCharCode(97 + i)})</span><span>${renderOptionText(opt)}</span></div>`,
      )
      .join('');
    optionsHtml = `<div class="qp-opts ${singleCol ? 'qp-opts-1' : 'qp-opts-2'}">${opts}</div>`;
  }

  const orHtml = q.orQuestion
    ? `<div class="qp-or"><span class="qp-or-badge">अथवा / OR</span><div>${renderRichQuestionText(q.orQuestion)}</div></div>`
    : '';

  return `<div class="qp-q" data-qid="${esc(q.id)}">
      <div class="qp-q-top">
        <div class="qp-q-num">${q.qNo}.</div>
        <div class="qp-q-body">
          <div class="qp-q-text">${renderRichQuestionText(q.question)}</div>
          ${optionsHtml}
          ${orHtml}
        </div>
        <div class="qp-q-marks">[${q.marks}]</div>
      </div>
    </div>`;
}

function buildFirstPageMastheadHtml(
  input: QuestionPaperRenderInput,
  totalQuestionPages: number,
): string {
  const { header } = input;
  const effectiveLogoUrl = (header.logoUrl || '').trim() || '/branding/nsta-logo.png';
  const logoImg = effectiveLogoUrl
    ? `<img src="${esc(effectiveLogoUrl)}" alt="${esc(header.shortBrand)} Logo" class="qp-logo ${header.grayscaleLogo ? 'qp-logo-bw' : ''}" />`
    : `<div class="qp-logo-fallback">${esc((header.shortBrand || 'NSTA').slice(0, 4))}</div>`;

  const setBox = header.setCode
    ? `<div class="qp-code-box"><div class="qp-code-lbl">CODE</div><div class="qp-code-val">${esc(header.setCode)}</div></div>`
    : '<div class="qp-code-spacer"></div>';

  const headerLayout =
    header.logoPosition === 'center'
      ? `<div class="qp-masthead qp-masthead-center">
           <div class="qp-masthead-center-top">${logoImg}<div class="qp-code-abs">${setBox}</div></div>
           <div class="qp-school-name">${esc(header.fullFormTitle)}</div>
           ${header.tagline ? `<div class="qp-tagline">${esc(header.tagline)}</div>` : ''}
           ${header.addressLine ? `<div class="qp-address">${esc(header.addressLine)}</div>` : ''}
           ${header.contactLine ? `<div class="qp-contact">${esc(header.contactLine)}</div>` : ''}
         </div>`
      : `<div class="qp-masthead">
           <div class="qp-logo-wrap">${logoImg}</div>
           <div class="qp-masthead-text">
             <div class="qp-school-name">${esc(header.fullFormTitle)}</div>
             ${header.tagline ? `<div class="qp-tagline">${esc(header.tagline)}</div>` : ''}
             ${header.addressLine ? `<div class="qp-address">${esc(header.addressLine)}</div>` : ''}
             ${header.contactLine ? `<div class="qp-contact">${esc(header.contactLine)}</div>` : ''}
           </div>
           ${setBox}
         </div>`;

  const examBanner = `
    <div class="qp-exam-banner">
      <span>${esc(input.paperTitle)}${input.sessionLabel ? ` • SESSION ${esc(input.sessionLabel)}` : ''}</span>
    </div>`;

  const metaBar = `
    <div class="qp-meta-bar">
      <div><strong>Class:</strong> ${esc(input.classLabel)}</div>
      <div><strong>Subject:</strong> ${esc(input.subjectLabel)}</div>
      <div><strong>Time:</strong> ${esc(formatDurationLabel(input.durationMinutes))}</div>
      <div class="qp-meta-right"><strong>F.M.:</strong> ${input.fullMarks}</div>
    </div>`;

  const studentStrip = header.showStudentStrip
    ? `<div class="qp-student-box">
         <div class="qp-fill qp-fill-name"><strong>Name:</strong> <span class="qp-line"></span></div>
         <div class="qp-fill qp-fill-sm"><strong>Roll No.:</strong> <span class="qp-line"></span></div>
         <div class="qp-fill qp-fill-xs"><strong>Sec:</strong> <span class="qp-line"></span></div>
         ${header.showInvigilatorSign ? `<div class="qp-invig">Invigilator Sign: <span class="qp-line"></span></div>` : ''}
       </div>`
    : '';

  const renderedInst = input.instructions
    .map((line) =>
      line
        .replace(/\{PAGES\}/g, String(totalQuestionPages))
        .replace(/\{QUESTIONS\}/g, String(input.questions.length))
        .replace(/\{MARKS\}/g, String(input.fullMarks)),
    )
    .filter((l) => l.trim().length > 0);

  const instBox =
    renderedInst.length > 0 || input.generalInstructionLine.trim()
      ? `<div class="qp-inst-box">
           ${renderedInst.length > 0 ? `<ul class="qp-inst-list">${renderedInst.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : ''}
           ${input.generalInstructionLine.trim() ? `<div class="qp-inst-general"><strong>General Instructions:</strong> ${esc(input.generalInstructionLine)}</div>` : ''}
         </div>`
      : '';

  return `${headerLayout}${examBanner}${metaBar}${studentStrip}${instBox}`;
}

function buildKeyRowHtml(q: QuestionPaperItem, fallbackSubject: string): string {
  const isMcq = Array.isArray(q.options) && q.options.length > 0;
  const ansLetter =
    isMcq && typeof q.correctIndex === 'number' && q.correctIndex >= 0 && q.correctIndex <= 3
      ? `(${String.fromCharCode(97 + q.correctIndex)})`
      : `${q.marks}M`;
  const optVal =
    isMcq && typeof q.correctIndex === 'number' && q.options?.[q.correctIndex]
      ? renderOptionText(q.options[q.correctIndex])
      : esc('Subjective');
  const expVal = q.explanation || q.modelAnswer || 'सही अवधारणा / सूत्र के आधार पर अंक आवंटित करें।';
  return `<tr>
    <td class="c-q">Q.${q.qNo}</td>
    <td class="c-sub">${esc(q.subject || fallbackSubject)}</td>
    <td class="c-ans">${esc(ansLetter)}</td>
    <td class="c-opt">${optVal}</td>
    <td class="c-exp">${renderOptionText(expVal).replace(/\n/g, '<br />')}</td>
  </tr>`;
}

function buildPaperCss(fontSizePx: number, density: 'ultra' | 'compact' | 'standard'): string {
  const densityGap = density === 'ultra' ? 2 : density === 'compact' ? 3.5 : 6;
  const lineHeight = density === 'ultra' ? 1.24 : density === 'compact' ? 1.3 : 1.4;
  return `
    * { box-sizing: border-box; }
    @page { size: A4 portrait; margin: 0; }
    html, body { margin: 0; padding: 0; background: #fff; color: #0f172a; font-family: "Noto Sans Devanagari", "Segoe UI", Arial, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .qp-page {
      position: relative;
      width: 210mm;
      height: 296mm;
      background: #fff;
      color: #0f172a;
      padding: 6mm 7mm 5mm;
      margin: 0 auto 14px;
      page-break-after: always;
      break-after: page;
      overflow: hidden;
      font-size: ${fontSizePx}px;
      line-height: ${lineHeight};
    }
    .qp-page:last-child { page-break-after: auto; break-after: auto; margin-bottom: 0; }
    .qp-page-inner { position: relative; z-index: 2; display: flex; flex-direction: column; height: 100%; }
    .qp-page-body { flex: 1; min-height: 0; overflow: hidden; }
    .qp-watermark {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      pointer-events: none;
      z-index: 20;
      user-select: none;
      mix-blend-mode: multiply;
    }
    .qp-watermark-inner {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      transform: rotate(-28deg);
      opacity: 0.3;
    }
    .qp-wm-logo { width: 190px; height: 190px; object-fit: contain; margin-bottom: 6px; }
    .qp-wm-text { font-size: 64px; font-weight: 900; letter-spacing: 12px; color: #0f172a; line-height: 1; }
    /* First Page Masthead */
    .qp-masthead { display: flex; align-items: center; justify-content: space-between; gap: 10px; border-bottom: 2px solid #0f172a; padding-bottom: 5px; }
    .qp-masthead-center { flex-direction: column; text-align: center; position: relative; }
    .qp-masthead-center-top { width: 100%; display: flex; justify-content: center; align-items: center; position: relative; }
    .qp-code-abs { position: absolute; right: 0; top: 0; }
    .qp-logo-wrap { width: 58px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; }
    .qp-logo { width: 54px; height: 54px; object-fit: contain; border-radius: 50%; border: 1.5px solid #0f172a; padding: 2px; background: #fff; }
    .qp-logo-bw { filter: grayscale(100%) contrast(1.25); }
    .qp-logo-fallback { width: 52px; height: 52px; border-radius: 50%; border: 2px solid #0f172a; display: flex; align-items: center; justify-content: center; font-weight: 900; font-size: 12px; }
    .qp-masthead-text { flex: 1; text-align: center; min-width: 0; }
    .qp-school-name { font-family: Georgia, "Times New Roman", serif; font-size: 18px; font-weight: 900; letter-spacing: 0.5px; text-transform: uppercase; line-height: 1.12; color: #000; }
    .qp-tagline { font-style: italic; font-weight: 700; font-size: 10px; color: #1e293b; margin-top: 1px; }
    .qp-address { font-size: 9px; color: #1e293b; margin-top: 1px; font-weight: 500; }
    .qp-contact { font-size: 9px; color: #000; font-weight: 700; margin-top: 1px; }
    .qp-code-box { width: 54px; border: 1.5px solid #0f172a; border-radius: 4px; text-align: center; padding: 2.5px 4px; background: #f8fafc; flex-shrink: 0; }
    .qp-code-lbl { font-size: 6.5px; font-weight: 800; color: #475569; letter-spacing: 0.5px; }
    .qp-code-val { font-size: 9.5px; font-weight: 900; color: #000; }
    .qp-code-spacer { width: 54px; flex-shrink: 0; }
    .qp-exam-banner { text-align: center; margin: 4px 0 3px; }
    .qp-exam-banner span { display: inline-block; padding: 2px 13px; border: 1.5px solid #0f172a; border-radius: 3px; background: #f1f5f9; font-weight: 900; font-size: 10px; letter-spacing: 0.5px; text-transform: uppercase; }
    .qp-meta-bar { display: grid; grid-template-columns: 1fr 1.25fr 0.95fr 0.65fr; gap: 6px; border-top: 1px solid #0f172a; border-bottom: 1.5px solid #0f172a; padding: 3px 6px; font-size: 9.2px; align-items: center; }
    .qp-meta-right { text-align: right; }
    .qp-student-box { display: flex; align-items: center; gap: 9px; border: 1px solid #334155; border-radius: 3px; padding: 4px 7px; margin-top: 4px; font-size: 8.8px; }
    .qp-fill { display: flex; align-items: flex-end; gap: 4px; white-space: nowrap; }
    .qp-fill-name { flex: 1.6; }
    .qp-fill-sm { flex: 0.9; }
    .qp-fill-xs { flex: 0.55; }
    .qp-line { flex: 1; border-bottom: 1px solid #0f172a; min-width: 24px; height: 10px; display: inline-block; }
    .qp-invig { border: 1px solid #64748b; padding: 1.5px 5px; font-size: 8px; font-weight: 700; display: flex; align-items: flex-end; gap: 4px; min-width: 112px; }
    .qp-inst-box { border: 1px solid #475569; background: #f8fafc; padding: 3.5px 7px; margin-top: 4px; font-size: 7.9px; line-height: 1.28; }
    .qp-inst-list { margin: 0 0 2px; padding-left: 14px; }
    .qp-inst-list li { margin-bottom: 0.5px; }
    .qp-inst-general { border-top: 1px dashed #94a3b8; padding-top: 2px; font-size: 7.7px; color: #1e293b; }
    /* Running Header (Page 2+) */
    .qp-run-head { display: flex; justify-content: space-between; align-items: center; border-bottom: 1.5px solid #0f172a; padding-bottom: 2.5px; margin-bottom: 4px; font-size: 8.3px; font-weight: 800; flex-shrink: 0; }
    .qp-run-brand { text-transform: uppercase; letter-spacing: 0.4px; }
    .qp-run-mid { font-weight: 700; color: #334155; }
    /* Sections & Independent Two-Column Flow (packs left col to 95%, then right col to 95%) */
    .qp-sec-block { margin-top: 3.5px; }
    .qp-sec-head { display: flex; justify-content: space-between; align-items: center; background: #eef2f6; border-top: 1.2px solid #0f172a; border-bottom: 1.2px solid #0f172a; padding: 2px 6px; font-size: 8.5px; font-weight: 900; letter-spacing: 0.3px; margin-bottom: 3px; }
    .qp-cols-2 { display: grid; grid-template-columns: 1fr 1fr; column-gap: 12px; align-items: start; position: relative; }
    .qp-cols-2 > .qp-col:first-child { border-right: 0.6px solid #cbd5e1; padding-right: 8px; }
    .qp-cols-2 > .qp-col:last-child { padding-left: 2px; }
    .qp-col { display: flex; flex-direction: column; gap: ${densityGap}px; min-width: 0; }
    .qp-grid-1 { display: flex; flex-direction: column; gap: ${densityGap + 1.5}px; }
    .qp-q { break-inside: avoid; page-break-inside: avoid; padding-bottom: 1.5px; }
    .qp-q-top { display: flex; align-items: flex-start; gap: 3.5px; }
    .qp-q-num { font-weight: 900; min-width: 16px; flex-shrink: 0; }
    .qp-q-body { flex: 1; min-width: 0; }
    .qp-q-text { font-weight: 700; color: #000; word-break: break-word; }
    .qp-q-text p { margin: 0 0 1px; }
    .qp-q-text .nsta-match-wrap { margin: 2px 0; }
    .qp-q-text table { width: 100%; table-layout: fixed; border-collapse: collapse; margin: 1.5px 0; font-size: 0.9em; font-weight: 500; }
    .qp-q-text table th { background: #f1f5f9; font-weight: 800; text-align: left; }
    .qp-q-text table td, .qp-q-text table th { width: 50%; border: 1px solid #475569; padding: 1.5px 3.5px; vertical-align: top; word-break: break-word; }
    .qp-q-marks { font-weight: 900; font-size: 0.88em; flex-shrink: 0; margin-left: 2px; color: #000; }
    .qp-opts { margin-top: 1.5px; padding-left: 1px; font-weight: 500; color: #0f172a; }
    .qp-opts-2 { display: grid; grid-template-columns: 1fr 1fr; column-gap: 6px; row-gap: 0.5px; }
    .qp-opts-1 { display: flex; flex-direction: column; gap: 0.5px; }
    .qp-opt { display: flex; gap: 2.5px; align-items: flex-start; line-height: 1.22; }
    .qp-opt-lbl { font-weight: 700; flex-shrink: 0; }
    .qp-or { margin-top: 2px; padding: 1.5px 4px; border-left: 2px solid #0f172a; background: #f8fafc; font-style: italic; }
    .qp-or-badge { display: inline-block; font-style: normal; font-size: 7.2px; font-weight: 900; border: 1px solid #334155; padding: 0 3px; margin-bottom: 1px; }
    /* Footer */
    .qp-footer { display: flex; justify-content: space-between; align-items: center; border-top: 1px solid #0f172a; padding-top: 2.5px; margin-top: auto; font-size: 7.6px; font-weight: 700; color: #334155; flex-shrink: 0; }
    /* Answer Key Table */
    .qp-key-head { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0f172a; padding-bottom: 3.5px; margin-bottom: 5px; flex-shrink: 0; }
    .qp-key-brand { font-size: 12.5px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.4px; }
    .qp-key-sub { font-size: 8px; font-weight: 800; color: #334155; }
    .qp-key-right { text-align: right; }
    .qp-key-title { font-size: 8.8px; font-weight: 800; }
    .qp-key-meta { font-size: 7.8px; color: #475569; font-weight: 700; }
    .qp-key-band { background: #e2e8f0; border: 1px solid #0f172a; padding: 2.5px 7px; font-weight: 900; font-size: 8.2px; letter-spacing: 0.4px; margin-bottom: 4px; flex-shrink: 0; }
    .qp-key-table { width: 100%; border-collapse: collapse; font-size: 8px; }
    .qp-key-table th { background: #f1f5f9; border: 1px solid #0f172a; padding: 3px 4px; text-align: left; font-weight: 900; }
    .qp-key-table td { border: 1px solid #64748b; padding: 2.5px 4px; vertical-align: top; line-height: 1.25; }
    .qp-key-table .c-q { font-weight: 900; white-space: nowrap; }
    .qp-key-table .c-sub { font-weight: 600; color: #334155; }
    .qp-key-table .c-ans { font-weight: 900; text-align: center; }
    .qp-key-table .c-opt { font-weight: 700; color: #0f172a; }
    .qp-key-table .c-exp { color: #1e293b; }
    /* Math fractions (matching mathUtils.ts) */
    .math-frac { display: inline-flex; flex-direction: column; align-items: center; vertical-align: middle; line-height: 1.05; margin: 0 2px; font-size: 0.9em; }
    .math-frac-num { border-bottom: 1px solid currentColor; padding: 0 2px; }
    .math-frac-den { padding: 0 2px; }
    @media print {
      html, body { width: 210mm; background: #fff !important; }
      .qp-page { margin: 0 !important; padding: 1.5mm 1mm !important; width: 198mm !important; height: 286mm !important; box-shadow: none !important; }
      .qp-page-inner { height: 100% !important; }
    }
  `;
}

function getSectionedItems(questions: QuestionPaperItem[]) {
  const sectionOrder: PaperSection[] = ['A', 'B', 'C', 'D', 'E'];
  const sectionedItems: Array<{ section: PaperSection; marks: number; items: QuestionPaperItem[] }> = [];
  let runningQNo = 1;
  for (const sec of sectionOrder) {
    const items = questions
      .filter((q) => (q.section || 'A') === sec)
      .map((q) => ({ ...q, qNo: runningQNo++ }));
    if (items.length > 0) {
      sectionedItems.push({
        section: sec,
        marks: items.reduce((s, x) => s + (Number(x.marks) || 1), 0),
        items,
      });
    }
  }
  return sectionedItems;
}

type PackedSectionBlock = {
  section: PaperSection;
  sectionMarks: number;
  continued: boolean;
  twoCol: boolean;
  leftItems: QuestionPaperItem[];
  rightItems: QuestionPaperItem[];
  fillPct?: number;
};

function assembleBundleFromPackedPages(
  input: QuestionPaperRenderInput,
  fullCss: string,
  sectionedItems: Array<{ section: PaperSection; marks: number; items: QuestionPaperItem[] }>,
  packedPages: PackedSectionBlock[][],
  keyPages: QuestionPaperItem[][],
  pageFillPcts: number[],
): QuestionPaperBundle {
  const totalQPages = packedPages.length;
  const questionPagesHtml: string[] = [];

  if (input.mode === 'full' || input.mode === 'questions_only') {
    packedPages.forEach((chunks, pageIdx) => {
      const pageNum = pageIdx + 1;
      const isFirst = pageIdx === 0;
      const isLast = pageIdx === totalQPages - 1;

      const topHtml = isFirst
        ? buildFirstPageMastheadHtml(input, totalQPages)
        : `<div class="qp-run-head">
             <div class="qp-run-brand">${esc(input.header.fullFormTitle)}</div>
             <div class="qp-run-mid">${esc(input.paperTitle)}${input.sessionLabel ? ` (${esc(input.sessionLabel)})` : ''} · ${esc(input.classLabel)} · ${esc(input.subjectLabel)}</div>
             <div class="qp-run-pg">Page ${pageNum} of ${totalQPages}</div>
           </div>`;

      const bodyHtml = chunks
        .map((chunk) => {
          const title = `${SECTION_LABELS[chunk.section]}${chunk.continued ? ' (Continued)' : ''}`;
          const rightBadge = chunk.continued ? '[Continued]' : `[${chunk.sectionMarks} Marks]`;
          if (chunk.twoCol) {
            return `<div class="qp-sec-block">
              <div class="qp-sec-head">
                <span>${esc(title)}</span>
                <span>${esc(rightBadge)}</span>
              </div>
              <div class="qp-cols-2">
                <div class="qp-col">${chunk.leftItems.map((q) => buildQuestionCardHtml(q, true)).join('')}</div>
                <div class="qp-col">${chunk.rightItems.map((q) => buildQuestionCardHtml(q, true)).join('')}</div>
              </div>
            </div>`;
          }
          return `<div class="qp-sec-block">
            <div class="qp-sec-head">
              <span>${esc(title)}</span>
              <span>${esc(rightBadge)}</span>
            </div>
            <div class="qp-grid-1">${chunk.leftItems.map((q) => buildQuestionCardHtml(q, false)).join('')}</div>
          </div>`;
        })
        .join('');

      const effectiveLogoUrl = (input.header.logoUrl || '').trim() || '/branding/nsta-logo.png';
      const watermark = input.header.showWatermark
        ? `<div class="qp-watermark"><div class="qp-watermark-inner"><img src="${esc(effectiveLogoUrl)}" class="qp-wm-logo" alt="" /><div class="qp-wm-text">${esc(input.header.shortBrand || 'NSTA')}</div></div></div>`
        : '';

      const footer = `<div class="qp-footer">
          <span>${esc(input.header.fullFormTitle)} · ${esc(input.classLabel)} (${esc(input.paperTitle)})</span>
          <span>${isLast ? `*** Best of Luck *** | Page ${pageNum} of ${totalQPages}` : `P.T.O. | Page ${pageNum} of ${totalQPages}`}</span>
        </div>`;

      questionPagesHtml.push(`<section class="qp-page">
          <div class="qp-page-inner">
            ${topHtml}
            <div class="qp-page-body">${bodyHtml}</div>
            ${footer}
          </div>
          ${watermark}
        </section>`);
    });
  }

  const answerKeyPagesHtml: string[] = [];
  if (input.mode === 'full' || input.mode === 'answer_key_only') {
    const keyLogoUrl = (input.header.logoUrl || '').trim() || '/branding/nsta-logo.png';
    const keyWatermark = input.header.showWatermark
      ? `<div class="qp-watermark"><div class="qp-watermark-inner"><img src="${esc(keyLogoUrl)}" class="qp-wm-logo" alt="" /><div class="qp-wm-text">${esc(input.header.shortBrand || 'NSTA')}</div></div></div>`
      : '';
    keyPages.forEach((rows, kIdx) => {
      const kPageNum = kIdx + 1;
      const keyHeader = `<div class="qp-key-head">
          <div>
            <div class="qp-key-brand">${esc(input.header.fullFormTitle)}</div>
            <div class="qp-key-sub">OFFICIAL ANSWER KEY &amp; MARKING SCHEME • ${esc(input.classLabel.toUpperCase())}</div>
          </div>
          <div class="qp-key-right">
            <div class="qp-key-title">${esc(input.paperTitle)}${input.sessionLabel ? ` (${esc(input.sessionLabel)})` : ''}</div>
            <div class="qp-key-meta">F.M.: ${input.fullMarks} Marks · Key Page ${kPageNum} of ${keyPages.length}</div>
          </div>
        </div>
        ${kIdx === 0 ? `<div class="qp-key-band">ANSWER KEY &amp; EXPLANATIONS (${sectionedItems.reduce((s, b) => s + b.items.length, 0)} QUESTIONS · SET ${esc(input.setCode || '01')})</div>` : ''}`;

      const rowsHtml = rows.map((q) => buildKeyRowHtml(q, input.subjectLabel)).join('');
      const keyFooter = `<div class="qp-footer">
          <span>${esc(input.header.fullFormTitle)} · Confidential Examiner Copy</span>
          <span>Key Page ${kPageNum} of ${keyPages.length} · ${esc(input.classLabel)}</span>
        </div>`;

      answerKeyPagesHtml.push(`<section class="qp-page">
          <div class="qp-page-inner">
            ${keyHeader}
            <div class="qp-page-body">
              <table class="qp-key-table">
                <thead>
                  <tr>
                    <th style="width:42px;">Q.No</th>
                    <th style="width:80px;">Subject</th>
                    <th style="width:42px;">Ans</th>
                    <th style="width:165px;">Correct Option</th>
                    <th>Explanation / Key Hint</th>
                  </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
              </table>
            </div>
            ${keyFooter}
          </div>
          ${keyWatermark}
        </section>`);
    });
  }

  const safeName = `${input.header.shortBrand || 'NSTA'}_${input.classLabel}_${input.subjectLabel}_${input.setCode}`
    .replace(/[^a-zA-Z0-9_-]+/g, '_');

  return {
    pagesHtml: [...questionPagesHtml, ...answerKeyPagesHtml],
    fullCss,
    docTitle: safeName,
    questionPageCount: questionPagesHtml.length,
    answerKeyPageCount: answerKeyPagesHtml.length,
    pageFillPcts,
  };
}

/**
 * Rough height estimate used only when DOM measurement is unavailable (e.g. Node/SSR).
 */
function estimateQuestionHeightPx(q: QuestionPaperItem, twoCol: boolean, fontSizePx: number): number {
  const scale = fontSizePx / 9.0;
  const colWidthChars = twoCol ? 42 : 94;
  const qLines = Math.max(
    1,
    Math.ceil(q.question.length / colWidthChars) + (q.question.match(/\n/g)?.length || 0),
  );
  let h = qLines * 12.2 * scale + 4;
  if (Array.isArray(q.options) && q.options.length > 0) {
    const maxOptLen = Math.max(...q.options.map((o) => (o || '').length));
    const singleColOpts = twoCol ? maxOptLen > 24 : maxOptLen > 48;
    if (singleColOpts) {
      h +=
        q.options.reduce(
          (sum, o) => sum + Math.max(1, Math.ceil(((o || '').length + 4) / colWidthChars)),
          0,
        ) *
          11.2 *
          scale +
        2;
    } else {
      h += Math.ceil(q.options.length / 2) * 11.4 * scale + 2;
    }
  }
  if (q.orQuestion) {
    h += (Math.max(1, Math.ceil(q.orQuestion.length / colWidthChars)) * 12.2 + 14) * scale;
  }
  return Math.max(20, h);
}

/**
 * Fallback static builder (SSR / Node tests). Uses independent Left -> Right column 95% fill.
 */
export function buildQuestionPaperBundle(input: QuestionPaperRenderInput): QuestionPaperBundle {
  const fontSizePx = Math.max(6.5, Math.min(13.5, Number(input.fontSizePx) || 9.0));
  const twoCol = Boolean(input.twoColumnObjective);
  const densityGap = input.density === 'ultra' ? 2 : input.density === 'compact' ? 3.5 : 6;
  const fullCss = buildPaperCss(fontSizePx, input.density);
  const sectionedItems = getSectionedItems(input.questions);

  // At 96dpi, 296mm ≈ 1119px; minus 11mm padding (~42px) and footer (~22px) ≈ 1055px inner body
  const firstCap = (input.header.showStudentStrip ? 805 : 850) - (input.instructions.length > 0 ? 78 : 18);
  const nextCap = 1005;

  const packedPages: PackedSectionBlock[][] = [];
  const pageFillPcts: number[] = [];
  let curPage: PackedSectionBlock[] = [];
  let usedH = 0;

  const flushPage = (cap: number) => {
    if (curPage.length > 0) {
      packedPages.push(curPage);
      pageFillPcts.push(Math.min(100, Math.round((usedH / Math.max(1, cap)) * 100)));
      curPage = [];
      usedH = 0;
    }
  };

  for (const secBlock of sectionedItems) {
    const isSecTwoCol = twoCol && secBlock.section === 'A';
    const secHeadH = 22;
    let remaining = [...secBlock.items];
    let continued = false;

    while (remaining.length > 0) {
      const cap = packedPages.length === 0 ? firstCap : nextCap;
      const targetCap = cap * PAGE_FILL_TARGET;
      if (curPage.length > 0 && usedH + secHeadH + 24 > targetCap) {
        flushPage(cap);
      }
      const curCap = packedPages.length === 0 ? firstCap : nextCap;
      const avail = Math.max(30, curCap * PAGE_FILL_TARGET - usedH - secHeadH);

      const leftItems: QuestionPaperItem[] = [];
      const rightItems: QuestionPaperItem[] = [];
      let leftH = 0;
      let rightH = 0;
      let idx = 0;

      if (isSecTwoCol) {
        while (idx < remaining.length) {
          const h = estimateQuestionHeightPx(remaining[idx], true, fontSizePx) + densityGap;
          if (leftItems.length > 0 && leftH + h > avail) break;
          leftItems.push(remaining[idx]);
          leftH += h;
          idx++;
        }
        while (idx < remaining.length) {
          const h = estimateQuestionHeightPx(remaining[idx], true, fontSizePx) + densityGap;
          if (rightItems.length > 0 && rightH + h > avail) break;
          rightItems.push(remaining[idx]);
          rightH += h;
          idx++;
        }
      } else {
        while (idx < remaining.length) {
          const h = estimateQuestionHeightPx(remaining[idx], false, fontSizePx) + densityGap;
          if (leftItems.length > 0 && leftH + h > avail) break;
          leftItems.push(remaining[idx]);
          leftH += h;
          idx++;
        }
      }

      if (idx === 0) {
        leftItems.push(remaining[0]);
        idx = 1;
      }

      curPage.push({
        section: secBlock.section,
        sectionMarks: secBlock.marks,
        continued,
        twoCol: isSecTwoCol,
        leftItems,
        rightItems,
      });
      usedH += secHeadH + Math.max(leftH, rightH) + 5;
      remaining = remaining.slice(idx);
      if (remaining.length > 0) {
        flushPage(curCap);
        continued = true;
      }
    }
  }
  flushPage(packedPages.length === 0 ? firstCap : nextCap);

  // Key pages fallback
  const flat = sectionedItems.flatMap((b) => b.items);
  const keyPages: QuestionPaperItem[][] = [];
  let curKey: QuestionPaperItem[] = [];
  let usedKeyH = 0;
  for (const q of flat) {
    const h = Math.max(20, Math.ceil((q.explanation || '').length / 66) * 11 + 8);
    const kCap = (keyPages.length === 0 ? 920 : 965) * PAGE_FILL_TARGET;
    if (curKey.length > 0 && usedKeyH + h > kCap) {
      keyPages.push(curKey);
      curKey = [];
      usedKeyH = 0;
    }
    curKey.push(q);
    usedKeyH += h;
  }
  if (curKey.length > 0) keyPages.push(curKey);

  return assembleBundleFromPackedPages(input, fullCss, sectionedItems, packedPages, keyPages, pageFillPcts);
}

/**
 * Exact browser DOM-measured pagination: renders masthead, headers, footers, and every
 * question card inside an isolated hidden A4 iframe, then packs Left column -> Right column
 * until ~95–96% of actual printable height is filled before breaking to the next page.
 */
export function measureAndPaginateQuestionPaper(input: QuestionPaperRenderInput): QuestionPaperBundle {
  if (typeof document === 'undefined' || !document.body) {
    return buildQuestionPaperBundle(input);
  }

  const fontSizePx = Math.max(6.5, Math.min(13.5, Number(input.fontSizePx) || 9.0));
  const twoCol = Boolean(input.twoColumnObjective);
  const densityGap = input.density === 'ultra' ? 2 : input.density === 'compact' ? 3.5 : 6;
  const fullCss = buildPaperCss(fontSizePx, input.density);
  const sectionedItems = getSectionedItems(input.questions);

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.left = '-9999px';
  iframe.style.top = '0';
  iframe.style.width = '210mm';
  iframe.style.height = '296mm';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  try {
    const doc = iframe.contentWindow?.document;
    if (!doc) return buildQuestionPaperBundle(input);

    const mastheadHtml = buildFirstPageMastheadHtml(input, 9);
    const runHeadHtml = `<div class="qp-run-head"><div class="qp-run-brand">${esc(input.header.fullFormTitle)}</div><div class="qp-run-mid">X</div><div class="qp-run-pg">Page 2 of 9</div></div>`;
    const footerHtml = `<div class="qp-footer"><span>${esc(input.header.fullFormTitle)}</span><span>P.T.O. | Page 1 of 9</span></div>`;

    const allCards2 = sectionedItems
      .filter((b) => twoCol && b.section === 'A')
      .flatMap((b) => b.items.map((q) => buildQuestionCardHtml(q, true)))
      .join('');
    const allCards1 = sectionedItems
      .filter((b) => !(twoCol && b.section === 'A'))
      .flatMap((b) => b.items.map((q) => buildQuestionCardHtml(q, false)))
      .join('');
    const secHeadSample = `<div class="qp-sec-head"><span>SECTION – A</span><span>[40 Marks]</span></div>`;

    const keyHeadFirst = `<div class="qp-key-head"><div><div class="qp-key-brand">${esc(input.header.fullFormTitle)}</div><div class="qp-key-sub">OFFICIAL ANSWER KEY</div></div><div class="qp-key-right"><div class="qp-key-title">${esc(input.paperTitle)}</div><div class="qp-key-meta">Key Page 1</div></div></div><div class="qp-key-band">ANSWER KEY</div>`;
    const keyHeadNext = `<div class="qp-key-head"><div><div class="qp-key-brand">${esc(input.header.fullFormTitle)}</div><div class="qp-key-sub">OFFICIAL ANSWER KEY</div></div><div class="qp-key-right"><div class="qp-key-title">${esc(input.paperTitle)}</div><div class="qp-key-meta">Key Page 2</div></div></div>`;
    const keyTableHead = `<thead><tr><th style="width:42px;">Q.No</th><th style="width:80px;">Subject</th><th style="width:42px;">Ans</th><th style="width:165px;">Correct Option</th><th>Explanation / Key Hint</th></tr></thead>`;
    const flatQs = sectionedItems.flatMap((b) => b.items);
    const keyRowsHtml = flatQs.map((q) => buildKeyRowHtml(q, input.subjectLabel)).join('');

    doc.open();
    doc.write(`<!doctype html><html><head><meta charset="utf-8"/><style>${fullCss}</style></head><body>
      <section class="qp-page" id="m-page">
        <div class="qp-page-inner" id="m-inner">
          <div id="m-mast">${mastheadHtml}</div>
          <div id="m-run">${runHeadHtml}</div>
          <div id="m-sec">${secHeadSample}</div>
          <div id="m-foot">${footerHtml}</div>
        </div>
      </section>
      <section class="qp-page" id="m-cards-page">
        <div class="qp-page-inner">
          <div class="qp-cols-2"><div class="qp-col" id="m-col-2">${allCards2}</div><div class="qp-col"></div></div>
          <div class="qp-grid-1" id="m-col-1">${allCards1}</div>
        </div>
      </section>
      <section class="qp-page" id="m-key-page">
        <div class="qp-page-inner">
          <div id="m-khead-1">${keyHeadFirst}</div>
          <div id="m-khead-2">${keyHeadNext}</div>
          <table class="qp-key-table" id="m-ktable">${keyTableHead}<tbody>${keyRowsHtml}</tbody></table>
        </div>
      </section>
    </body></html>`);
    doc.close();

    const innerH = doc.getElementById('m-inner')?.getBoundingClientRect().height || 1070;
    const mastH = doc.getElementById('m-mast')?.getBoundingClientRect().height || 180;
    const runH = doc.getElementById('m-run')?.getBoundingClientRect().height || 20;
    const secH = (doc.getElementById('m-sec')?.getBoundingClientRect().height || 20) + 5;
    const footH = (doc.getElementById('m-foot')?.getBoundingClientRect().height || 18) + 4;

    const firstCap = Math.max(200, innerH - mastH - footH - 2);
    const nextCap = Math.max(300, innerH - runH - footH - 2);

    const qHeights = new Map<string, number>();
    doc.querySelectorAll('#m-col-2 .qp-q, #m-col-1 .qp-q').forEach((el) => {
      const qid = el.getAttribute('data-qid');
      if (qid) qHeights.set(qid, el.getBoundingClientRect().height);
    });

    const packedPages: PackedSectionBlock[][] = [];
    const pageFillPcts: number[] = [];
    let curPage: PackedSectionBlock[] = [];
    let usedH = 0;

    const flushPage = (cap: number) => {
      if (curPage.length > 0) {
        packedPages.push(curPage);
        pageFillPcts.push(Math.min(100, Math.round((usedH / Math.max(1, cap)) * 100)));
        curPage = [];
        usedH = 0;
      }
    };

    for (const secBlock of sectionedItems) {
      const isSecTwoCol = twoCol && secBlock.section === 'A';
      const gap = isSecTwoCol ? densityGap : densityGap + 1.5;
      let remaining = [...secBlock.items];
      let continued = false;

      while (remaining.length > 0) {
        const cap = packedPages.length === 0 ? firstCap : nextCap;
        if (curPage.length > 0 && usedH + secH + 26 > cap * PAGE_FILL_TARGET) {
          flushPage(cap);
        }
        const curCap = packedPages.length === 0 ? firstCap : nextCap;
        const availColH = Math.max(36, curCap * PAGE_FILL_TARGET - usedH - secH);

        const leftItems: QuestionPaperItem[] = [];
        const rightItems: QuestionPaperItem[] = [];
        let leftH = 0;
        let rightH = 0;
        let idx = 0;

        if (isSecTwoCol) {
          while (idx < remaining.length) {
            const q = remaining[idx];
            const h = qHeights.get(q.id) ?? estimateQuestionHeightPx(q, true, fontSizePx);
            const nextH = leftItems.length === 0 ? h : leftH + gap + h;
            if (leftItems.length > 0 && nextH > availColH) break;
            leftItems.push(q);
            leftH = nextH;
            idx++;
          }
          while (idx < remaining.length) {
            const q = remaining[idx];
            const h = qHeights.get(q.id) ?? estimateQuestionHeightPx(q, true, fontSizePx);
            const nextH = rightItems.length === 0 ? h : rightH + gap + h;
            if (rightItems.length > 0 && nextH > availColH) break;
            rightItems.push(q);
            rightH = nextH;
            idx++;
          }
        } else {
          while (idx < remaining.length) {
            const q = remaining[idx];
            const h = qHeights.get(q.id) ?? estimateQuestionHeightPx(q, false, fontSizePx);
            const nextH = leftItems.length === 0 ? h : leftH + gap + h;
            if (leftItems.length > 0 && nextH > availColH) break;
            leftItems.push(q);
            leftH = nextH;
            idx++;
          }
        }

        if (idx === 0) {
          leftItems.push(remaining[0]);
          leftH = qHeights.get(remaining[0].id) ?? 30;
          idx = 1;
        }

        curPage.push({
          section: secBlock.section,
          sectionMarks: secBlock.marks,
          continued,
          twoCol: isSecTwoCol,
          leftItems,
          rightItems,
        });
        usedH += secH + Math.max(leftH, rightH) + 3;
        remaining = remaining.slice(idx);
        if (remaining.length > 0) {
          flushPage(curCap);
          continued = true;
        }
      }
    }
    flushPage(packedPages.length === 0 ? firstCap : nextCap);

    // Measure Answer Key table rows at exact pixel heights
    const kHead1H = (doc.getElementById('m-khead-1')?.getBoundingClientRect().height || 56) + 4;
    const kHead2H = (doc.getElementById('m-khead-2')?.getBoundingClientRect().height || 36) + 4;
    const kTheadH = doc.querySelector('#m-ktable thead')?.getBoundingClientRect().height || 22;
    const kFirstCap = Math.max(200, (innerH - kHead1H - kTheadH - footH) * PAGE_FILL_TARGET);
    const kNextCap = Math.max(200, (innerH - kHead2H - kTheadH - footH) * PAGE_FILL_TARGET);

    const kRows = Array.from(doc.querySelectorAll('#m-ktable tbody tr'));
    const keyPages: QuestionPaperItem[][] = [];
    let curKey: QuestionPaperItem[] = [];
    let usedKeyH = 0;

    flatQs.forEach((q, idx) => {
      const h = kRows[idx]?.getBoundingClientRect().height || 22;
      const kCap = keyPages.length === 0 ? kFirstCap : kNextCap;
      if (curKey.length > 0 && usedKeyH + h > kCap) {
        keyPages.push(curKey);
        curKey = [];
        usedKeyH = 0;
      }
      curKey.push(q);
      usedKeyH += h;
    });
    if (curKey.length > 0) keyPages.push(curKey);

    return assembleBundleFromPackedPages(input, fullCss, sectionedItems, packedPages, keyPages, pageFillPcts);
  } catch {
    return buildQuestionPaperBundle(input);
  } finally {
    iframe.remove();
  }
}

export function buildStandalonePrintableHtml(bundle: QuestionPaperBundle): string {
  return `<!doctype html>
<html lang="hi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(bundle.docTitle)}</title>
  <style>
    body { background: #cbd5e1; padding: 12px 0; }
    .qp-page { box-shadow: 0 8px 28px rgba(15, 23, 42, 0.18); }
    @media print {
      body { background: #fff !important; padding: 0 !important; }
      .qp-page { box-shadow: none !important; margin: 0 !important; }
      .no-print { display: none !important; }
    }
    ${bundle.fullCss}
  </style>
</head>
<body>
  <div class="no-print" style="text-align:center;margin-bottom:10px;">
    <button onclick="window.print()" style="padding:9px 20px;background:#0f172a;color:#fff;border:none;border-radius:10px;font-weight:800;cursor:pointer;font-size:13px;">
      Print / Save as PDF (A4)
    </button>
  </div>
  ${bundle.pagesHtml.join('\n')}
</body>
</html>`;
}

function printViaDirectBodyMount(bundle: QuestionPaperBundle): void {
  const oldRoot = document.getElementById('nsta-qp-direct-print-root');
  const oldStyle = document.getElementById('nsta-qp-direct-print-style');
  if (oldRoot) oldRoot.remove();
  if (oldStyle) oldStyle.remove();

  const style = document.createElement('style');
  style.id = 'nsta-qp-direct-print-style';
  style.textContent = `
    #nsta-qp-direct-print-root { display: none; }
    @media print {
      body > *:not(#nsta-qp-direct-print-root) { display: none !important; }
      #nsta-qp-direct-print-root { display: block !important; background: #fff !important; }
      ${bundle.fullCss}
    }
  `;
  const root = document.createElement('div');
  root.id = 'nsta-qp-direct-print-root';
  root.innerHTML = bundle.pagesHtml.join('\n');

  document.head.appendChild(style);
  document.body.appendChild(root);

  const cleanup = () => {
    setTimeout(() => {
      root.remove();
      style.remove();
    }, 800);
  };
  window.addEventListener('afterprint', cleanup, { once: true });
  setTimeout(() => {
    try {
      window.print();
    } finally {
      setTimeout(cleanup, 15000);
    }
  }, 150);
}

/**
 * Reliable 3-tier print engine:
 * 1) Prints directly from the visible loaded preview iframe (best A4 isolation).
 * 2) Falls back to a fresh hidden iframe or direct @media print body mount if blocked.
 */
export function printQuestionPaperDirect(
  bundle: QuestionPaperBundle,
  previewIframe?: HTMLIFrameElement | null,
): 'iframe' | 'direct' {
  if (previewIframe?.contentWindow) {
    try {
      previewIframe.contentWindow.focus();
      previewIframe.contentWindow.print();
      return 'iframe';
    } catch {
      // Fall through to direct body mount
    }
  }
  printViaDirectBodyMount(bundle);
  return 'direct';
}

export function printQuestionPaperInIframe(bundle: QuestionPaperBundle): void {
  printViaDirectBodyMount(bundle);
}
