import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import {
  buildStandalonePrintableHtml,
  type QuestionPaperBundle,
} from './questionPaperPrint';
import { formatSelfStudyQuestionHtml } from './selfStudyParser';
import { renderMathInText } from './mathUtils';
import {
  sanitizeDownloadFilename,
  saveBlobUniversal,
  saveTextUniversal,
  type SaveFileResult,
} from './universalDownload';

export interface BrandedCardItem {
  question: string;
  options: string[];
  correctIndex: number;
  chosenIndex?: number; // present on Quiz Result Summary sheets
  explanation?: string;
  subject?: string;
  chapter?: string;
  sourceLabel?: string;
}

export interface BrandedDocMeta {
  title?: string;
  subtitle?: string;
  summaryLine?: string;
  appFullForm?: string;
  shortBrand?: string;
  logoUrl?: string;
  showWatermark?: boolean;
  watermarkText?: string;
  fontSizePx?: number;
  density?: 'ultra' | 'compact' | 'standard';
  twoColumn?: boolean;
  showOptions?: boolean;
}

const PAGE_FILL_TARGET = 0.96; // Pack each A4 page ~95-96% full before spilling to next page

function esc(value: string | undefined | null): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeFilename(name: string): string {
  const clean = String(name || 'NSTA_Document')
    .replace(/[^a-zA-Z0-9_\- ]+/g, '')
    .trim()
    .replace(/\s+/g, '_');
  return clean || 'NSTA_Document';
}

function buildBrandedDocCss(
  fontSizePx: number,
  density: 'ultra' | 'compact' | 'standard',
): string {
  const clampedFont = Math.max(6.5, Math.min(13.5, Number(fontSizePx) || 9.0));
  const gap = density === 'ultra' ? 3.5 : density === 'compact' ? 5.5 : 8.5;
  const padY = density === 'ultra' ? 3.5 : density === 'compact' ? 5 : 7;
  const padX = density === 'ultra' ? 5.5 : density === 'compact' ? 7 : 9;
  const lineHeight = density === 'ultra' ? 1.24 : density === 'compact' ? 1.32 : 1.42;

  return `
    * { box-sizing: border-box; }
    @page { size: A4 portrait; margin: 0; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: "Noto Sans Devanagari", "Segoe UI", Arial, sans-serif;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .qp-page {
      position: relative;
      width: 210mm;
      height: 296mm;
      background: #ffffff;
      color: #0f172a;
      padding: 6.5mm 7.5mm 5.5mm;
      margin: 0 auto 14px;
      overflow: hidden;
      page-break-after: always;
      break-after: page;
      font-size: ${clampedFont}px;
      line-height: ${lineHeight};
    }
    .qp-page:last-child { page-break-after: auto; break-after: auto; margin-bottom: 0; }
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
    .qp-page-inner { position: relative; z-index: 2; display: flex; flex-direction: column; height: 100%; }
    .eb-masthead {
      display: flex;
      align-items: center;
      gap: 10px;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 6px;
      margin-bottom: 6px;
      flex-shrink: 0;
    }
    .eb-logo {
      width: 48px;
      height: 48px;
      border-radius: 50%;
      border: 1.5px solid #0f172a;
      object-fit: contain;
      background: #ffffff;
      padding: 2px;
      flex-shrink: 0;
    }
    .eb-brand-wrap { flex: 1; text-align: center; min-width: 0; }
    .eb-brand {
      font-family: Georgia, "Times New Roman", serif;
      font-size: 16px;
      font-weight: 900;
      letter-spacing: 0.4px;
      color: #000000;
      text-transform: uppercase;
      line-height: 1.12;
    }
    .eb-title {
      display: inline-block;
      margin-top: 2px;
      padding: 1.5px 11px;
      background: #0f172a;
      color: #fbbf24;
      font-size: 9px;
      font-weight: 900;
      letter-spacing: 0.6px;
      border-radius: 3px;
      text-transform: uppercase;
    }
    .eb-sub { margin-top: 2px; font-size: 8.5px; color: #1e293b; font-weight: 700; }
    .eb-summary {
      margin-top: 3px;
      padding: 2.5px 8px;
      background: #f1f5f9;
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      font-size: 8.2px;
      font-weight: 800;
      color: #0f172a;
      display: inline-block;
    }
    .eb-spacer { width: 48px; flex-shrink: 0; }
    .eb-run-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1.5px solid #0f172a;
      padding-bottom: 2.5px;
      margin-bottom: 5px;
      font-size: 8.2px;
      font-weight: 800;
      color: #0f172a;
      flex-shrink: 0;
    }
    .eb-body { flex: 1; min-height: 0; overflow: hidden; }
    .eb-col-1 { display: flex; flex-direction: column; gap: ${gap}px; }
    .eb-cols-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      align-items: start;
      position: relative;
    }
    .eb-cols-2 .eb-col {
      display: flex;
      flex-direction: column;
      gap: ${gap}px;
      min-width: 0;
    }
    .eb-cols-2 .eb-col:first-child {
      padding-right: 5px;
      border-right: 0.75px solid #cbd5e1;
    }
    .eb-card {
      border: 1px solid #cbd5e1;
      border-radius: 5px;
      padding: ${padY}px ${padX}px;
      background: rgba(255, 255, 255, 0.92);
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .eb-meta {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 6px;
      margin-bottom: 2px;
      font-size: 0.78em;
      color: #475569;
      font-weight: 700;
    }
    .eb-badge {
      background: #e2e8f0;
      color: #0f172a;
      padding: 0.5px 5px;
      border-radius: 8px;
      font-weight: 800;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .eb-q {
      font-size: 1em;
      font-weight: 800;
      color: #0f172a;
      margin-bottom: 2.5px;
      word-break: break-word;
    }
    .eb-q .nsta-match-wrap { margin: 2px 0; }
    .eb-q table { width: 100%; table-layout: fixed; border-collapse: collapse; margin: 1.5px 0; font-size: 0.9em; font-weight: 500; }
    .eb-q table th { background: #f1f5f9; font-weight: 800; text-align: left; color: #0f172a; }
    .eb-q table td, .eb-q table th { width: 50%; border: 1px solid #94a3b8; padding: 2px 4px; vertical-align: top; word-break: break-word; }
    .eb-opts {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 1.5px 7px;
      margin-bottom: 2.5px;
      font-size: 0.92em;
    }
    .eb-opts-1 { grid-template-columns: 1fr; }
    .eb-opt { color: #334155; padding: 1px 3.5px; border-radius: 3px; word-break: break-word; }
    .eb-opt-correct { background: #dcfce7; color: #065f46; font-weight: 800; border: 0.75px solid #86efac; }
    .eb-opt-wrong { background: #ffe4e6; color: #9f1239; font-weight: 800; border: 0.75px solid #fda4af; }
    .eb-ans-strip {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 10px;
      margin-bottom: 2px;
      font-size: 0.88em;
      font-weight: 800;
    }
    .eb-ans-wrong { color: #be123c; }
    .eb-ans-skip { color: #b45309; }
    .eb-ans-correct { color: #047857; }
    .eb-exp {
      background: #fffbeb;
      border: 0.75px solid #fcd34d;
      border-radius: 3.5px;
      padding: 2.5px 5.5px;
      font-size: 0.88em;
      color: #1e293b;
      word-break: break-word;
    }
    .eb-exp-lbl { font-weight: 900; color: #92400e; margin-right: 4px; }
    .eb-footer {
      border-top: 1px solid #94a3b8;
      padding-top: 2.5px;
      margin-top: 4px;
      display: flex;
      justify-content: space-between;
      font-size: 7.5px;
      color: #475569;
      font-weight: 700;
      flex-shrink: 0;
    }
  `;
}

function buildCardHtml(item: BrandedCardItem, qNo: number, twoCol: boolean, showOptions: boolean): string {
  const safeCorrect = Math.max(0, Math.min(Math.max(0, item.options.length - 1), Number(item.correctIndex) || 0));
  const ansLetter = String.fromCharCode(65 + safeCorrect);
  const maxOptLen = Math.max(0, ...item.options.map((o) => String(o || '').length));
  const singleOptCol = twoCol ? maxOptLen > 24 : maxOptLen > 46;
  const hasChosen = typeof item.chosenIndex === 'number' && item.chosenIndex >= -1;

  let chosenLineHtml = '';
  if (hasChosen) {
    if (item.chosenIndex! < 0) {
      chosenLineHtml = `<div class="eb-ans-strip"><span class="eb-ans-skip">Not Answered</span><span class="eb-ans-correct">Correct: (${ansLetter}) ${renderMathInText(item.options[safeCorrect] || '')}</span></div>`;
    } else if (item.chosenIndex !== safeCorrect) {
      const cLetter = String.fromCharCode(65 + item.chosenIndex!);
      chosenLineHtml = `<div class="eb-ans-strip"><span class="eb-ans-wrong">Your Ans: (${cLetter}) ${renderMathInText(item.options[item.chosenIndex!] || '')}</span><span class="eb-ans-correct">Correct: (${ansLetter}) ${renderMathInText(item.options[safeCorrect] || '')}</span></div>`;
    } else {
      chosenLineHtml = `<div class="eb-ans-strip"><span class="eb-ans-correct">Your Ans: (${ansLetter}) Correct ✓</span></div>`;
    }
  }

  const optsHtml =
    showOptions && item.options.length > 0
      ? `<div class="eb-opts ${singleOptCol ? 'eb-opts-1' : ''}">${item.options
          .map((opt, oi) => {
            const isC = oi === safeCorrect;
            const isWrongChosen = hasChosen && item.chosenIndex === oi && oi !== safeCorrect;
            const cls = isC ? 'eb-opt-correct' : isWrongChosen ? 'eb-opt-wrong' : '';
            return `<div class="eb-opt ${cls}">(${String.fromCharCode(65 + oi)}) ${renderMathInText(opt)}${isC ? ' ✓' : isWrongChosen ? ' ✗' : ''}</div>`;
          })
          .join('')}</div>`
      : '';

  const expText = String(item.explanation || '').trim();
  const expHtml = expText
    ? `<div class="eb-exp"><span class="eb-exp-lbl">Explanation:</span>${renderMathInText(expText).replace(/\n/g, '<br />')}</div>`
    : '';

  const metaParts = [
    `Q.${qNo}`,
    item.subject ? esc(item.subject) : '',
    item.chapter ? esc(item.chapter) : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return `<div class="eb-card" data-cidx="${qNo - 1}">
    <div class="eb-meta">
      <span>${metaParts}</span>
      <span class="eb-badge">${esc(item.sourceLabel || `Ans: ${ansLetter}`)}</span>
    </div>
    <div class="eb-q">${formatSelfStudyQuestionHtml(item.question)}</div>
    ${chosenLineHtml}
    ${optsHtml}
    ${expHtml}
  </div>`;
}

function buildMastheadHtml(meta: BrandedDocMeta): string {
  const appFullForm = meta.appFullForm || 'NATIONAL STUDY & TRACKING APP';
  const shortBrand = meta.shortBrand || 'NSTA';
  const logoUrl = meta.logoUrl || '/branding/nsta-logo.png';
  const title = meta.title || 'STUDY SHEET';
  const subtitle = meta.subtitle || '';
  const summaryLine = meta.summaryLine || '';
  return `<div class="eb-masthead">
    ${logoUrl ? `<img src="${esc(logoUrl)}" class="eb-logo" alt="${esc(shortBrand)}" />` : `<div class="eb-spacer"></div>`}
    <div class="eb-brand-wrap">
      <div class="eb-brand">${esc(appFullForm)}</div>
      <div class="eb-title">${esc(title)}</div>
      ${subtitle ? `<div class="eb-sub">${esc(subtitle)}</div>` : ''}
      ${summaryLine ? `<div class="eb-summary">${esc(summaryLine)}</div>` : ''}
    </div>
    <div class="eb-spacer"></div>
  </div>`;
}

function assembleBrandedPages(
  cardsHtml: string[],
  pages: Array<{ left: number[]; right: number[] }>,
  pageFillPcts: number[],
  fullCss: string,
  meta: BrandedDocMeta,
  twoCol: boolean,
): QuestionPaperBundle {
  const appFullForm = meta.appFullForm || 'NATIONAL STUDY & TRACKING APP';
  const shortBrand = meta.shortBrand || 'NSTA';
  const logoUrl = meta.logoUrl || '/branding/nsta-logo.png';
  const title = meta.title || 'STUDY SHEET';
  const showWatermark = meta.showWatermark !== false;
  const watermarkText = meta.watermarkText || shortBrand;
  const totalPages = Math.max(1, pages.length);

  const watermarkHtml = showWatermark
    ? `<div class="qp-watermark"><div class="qp-watermark-inner">${
        logoUrl ? `<img src="${esc(logoUrl)}" class="qp-wm-logo" alt="" />` : ''
      }<div class="qp-wm-text">${esc(watermarkText)}</div></div></div>`
    : '';

  const masthead = buildMastheadHtml(meta);

  const pagesHtml = (pages.length > 0 ? pages : [{ left: [], right: [] }]).map((pg, idx) => {
    const headHtml =
      idx === 0
        ? masthead
        : `<div class="eb-run-head"><span>${esc(appFullForm)} • ${esc(title)}</span><span>Page ${idx + 1} of ${totalPages}</span></div>`;

    const bodyInner = twoCol
      ? `<div class="eb-cols-2"><div class="eb-col">${pg.left.map((i) => cardsHtml[i]).join('')}</div><div class="eb-col">${pg.right.map((i) => cardsHtml[i]).join('')}</div></div>`
      : `<div class="eb-col-1">${pg.left.map((i) => cardsHtml[i]).join('')}</div>`;

    const footHtml = `<div class="eb-footer"><span>${esc(appFullForm)} (${esc(shortBrand)})</span><span>Page ${idx + 1} of ${totalPages}</span></div>`;
    return `<section class="qp-page"><div class="qp-page-inner">${headHtml}<div class="eb-body">${bodyInner}</div>${footHtml}</div>${watermarkHtml}</section>`;
  });

  return {
    pagesHtml,
    fullCss,
    docTitle: sanitizeFilename(`${shortBrand}_${title}`),
    questionPageCount: totalPages,
    answerKeyPageCount: 0,
    pageFillPcts,
  };
}

/**
 * Estimates card packing cleanly (used in SSR or if DOM measurement fails).
 */
export function buildBrandedCardsBundle(
  items: BrandedCardItem[],
  meta: BrandedDocMeta = {},
): QuestionPaperBundle {
  const fontSizePx = Math.max(6.5, Math.min(13.5, Number(meta.fontSizePx) || 9.0));
  const density = meta.density || 'compact';
  const twoCol = Boolean(meta.twoColumn);
  const showOptions = meta.showOptions !== false;
  const fullCss = buildBrandedDocCss(fontSizePx, density);
  const cardsHtml = items.map((item, idx) => buildCardHtml(item, idx + 1, twoCol, showOptions));

  const scale = fontSizePx / 9.0;
  const gap = density === 'ultra' ? 3.5 : density === 'compact' ? 5.5 : 8.5;
  const firstCap = (meta.summaryLine ? 930 : 955) * PAGE_FILL_TARGET;
  const nextCap = 1020 * PAGE_FILL_TARGET;

  const estHeight = (item: BrandedCardItem) => {
    const qLen = String(item.question || '').replace(/<[^>]+>/g, '').length;
    const expLen = String(item.explanation || '').replace(/<[^>]+>/g, '').length;
    const charsPerLine = twoCol ? 42 / scale : 88 / scale;
    const qLines = Math.max(1, Math.ceil(qLen / charsPerLine));
    const optRows = showOptions ? (twoCol ? 2 : 2) : 0;
    const expLines = expLen ? Math.max(1, Math.ceil(expLen / (charsPerLine * 1.05))) : 0;
    return (20 + qLines * 12.2 * scale + optRows * 11.5 * scale + expLines * 11.2 * scale + gap);
  };

  const pages: Array<{ left: number[]; right: number[] }> = [];
  const fills: number[] = [];
  let i = 0;
  while (i < items.length) {
    const cap = pages.length === 0 ? firstCap : nextCap;
    const left: number[] = [];
    const right: number[] = [];
    let lh = 0;
    let rh = 0;
    while (i < items.length) {
      const h = estHeight(items[i]);
      if (left.length > 0 && lh + h > cap) break;
      left.push(i++);
      lh += h;
    }
    if (twoCol) {
      while (i < items.length) {
        const h = estHeight(items[i]);
        if (right.length > 0 && rh + h > cap) break;
        right.push(i++);
        rh += h;
      }
    }
    pages.push({ left, right });
    fills.push(Math.min(100, Math.round((Math.max(lh, rh) / cap) * 100)));
  }

  return assembleBrandedPages(cardsHtml, pages, fills, fullCss, meta, twoCol);
}

/**
 * True synchronous DOM-measured pagination inside a hidden same-origin A4 iframe
 * so every page packs ~95-96% full before spilling the next question to the next page!
 */
export function measureAndPaginateBrandedCards(
  items: BrandedCardItem[],
  meta: BrandedDocMeta = {},
): QuestionPaperBundle {
  if (typeof document === 'undefined' || items.length === 0) {
    return buildBrandedCardsBundle(items, meta);
  }

  const fontSizePx = Math.max(6.5, Math.min(13.5, Number(meta.fontSizePx) || 9.0));
  const density = meta.density || 'compact';
  const twoCol = Boolean(meta.twoColumn);
  const showOptions = meta.showOptions !== false;
  const fullCss = buildBrandedDocCss(fontSizePx, density);
  const cardsHtml = items.map((item, idx) => buildCardHtml(item, idx + 1, twoCol, showOptions));
  const gap = density === 'ultra' ? 3.5 : density === 'compact' ? 5.5 : 8.5;

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.left = '-10000px';
  iframe.style.top = '0';
  iframe.style.width = '210mm';
  iframe.style.height = '296mm';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);

  try {
    const doc = iframe.contentWindow?.document;
    if (!doc) return buildBrandedCardsBundle(items, meta);

    const mastHtml = buildMastheadHtml(meta);
    const runHtml = `<div class="eb-run-head"><span>${esc(meta.appFullForm || 'NATIONAL STUDY & TRACKING APP')}</span><span>Page 2 of 9</span></div>`;
    const footHtml = `<div class="eb-footer"><span>${esc(meta.appFullForm || 'NATIONAL STUDY & TRACKING APP')}</span><span>Page 1 of 9</span></div>`;

    const cardsContainer = twoCol
      ? `<div class="eb-cols-2"><div class="eb-col" id="m-cards">${cardsHtml.join('')}</div><div class="eb-col"></div></div>`
      : `<div class="eb-col-1" id="m-cards">${cardsHtml.join('')}</div>`;

    doc.open();
    doc.write(`<!doctype html><html><head><meta charset="utf-8"/><style>${fullCss}</style></head><body>
      <section class="qp-page"><div class="qp-page-inner" id="m-inner">
        <div id="m-mast">${mastHtml}</div>
        <div id="m-run">${runHtml}</div>
        <div id="m-foot">${footHtml}</div>
      </div></section>
      <section class="qp-page"><div class="qp-page-inner">${cardsContainer}</div></section>
    </body></html>`);
    doc.close();

    const innerH = doc.getElementById('m-inner')?.getBoundingClientRect().height || 1070;
    const mastH = doc.getElementById('m-mast')?.getBoundingClientRect().height || 105;
    const runH = doc.getElementById('m-run')?.getBoundingClientRect().height || 24;
    const footH = doc.getElementById('m-foot')?.getBoundingClientRect().height || 20;

    const firstCap = Math.max(250, (innerH - mastH - footH - 8) * PAGE_FILL_TARGET);
    const nextCap = Math.max(300, (innerH - runH - footH - 8) * PAGE_FILL_TARGET);

    const cardEls = Array.from(doc.querySelectorAll('#m-cards .eb-card'));
    const heights = items.map((_, idx) => (cardEls[idx]?.getBoundingClientRect().height || 70) + gap);

    const pages: Array<{ left: number[]; right: number[] }> = [];
    const fills: number[] = [];
    let i = 0;

    while (i < items.length) {
      const cap = pages.length === 0 ? firstCap : nextCap;
      const left: number[] = [];
      const right: number[] = [];
      let lh = 0;
      let rh = 0;

      while (i < items.length) {
        const h = heights[i];
        if (left.length > 0 && lh + h > cap) break;
        left.push(i++);
        lh += h;
      }

      if (twoCol) {
        while (i < items.length) {
          const h = heights[i];
          if (right.length > 0 && rh + h > cap) break;
          right.push(i++);
          rh += h;
        }
      }

      pages.push({ left, right });
      const usedMax = Math.max(lh - (left.length ? gap : 0), rh - (right.length ? gap : 0));
      fills.push(Math.min(100, Math.round((usedMax / Math.max(1, cap / PAGE_FILL_TARGET)) * 100)));
    }

    return assembleBrandedPages(cardsHtml, pages, fills, fullCss, meta, twoCol);
  } catch {
    return buildBrandedCardsBundle(items, meta);
  } finally {
    iframe.remove();
  }
}

export async function downloadBrandedHtml(bundle: QuestionPaperBundle): Promise<SaveFileResult> {
  const html = buildStandalonePrintableHtml(bundle);
  return saveTextUniversal(html, bundle.docTitle, 'html', 'text/html;charset=utf-8');
}

/**
 * Generates a real multi-page A4 PDF Blob from every `.qp-page` in the bundle
 * (preserving Hindi/Devanagari typography, Match-the-Column tables, and 0.3 watermark)
 * and saves/shares it universally across Desktop, Mobile Chrome, and Android APK.
 */
export async function downloadBundleAsPdf(
  bundle: QuestionPaperBundle,
  previewIframe?: HTMLIFrameElement | null,
  onProgress?: (current: number, total: number) => void,
): Promise<SaveFileResult> {
  let tempIframe: HTMLIFrameElement | null = null;
  try {
    let doc: Document | null = null;
    if (previewIframe?.contentDocument?.querySelectorAll('.qp-page').length) {
      doc = previewIframe.contentDocument;
    } else {
      tempIframe = document.createElement('iframe');
      tempIframe.style.position = 'fixed';
      tempIframe.style.left = '-10000px';
      tempIframe.style.top = '0';
      tempIframe.style.width = '794px';
      tempIframe.style.height = '1200px';
      tempIframe.style.border = '0';
      tempIframe.style.opacity = '0';
      tempIframe.style.pointerEvents = 'none';
      document.body.appendChild(tempIframe);
      await new Promise<void>((resolve) => {
        if (!tempIframe) return resolve();
        tempIframe.onload = () => resolve();
        tempIframe.srcdoc = buildStandalonePrintableHtml(bundle);
      });
      doc = tempIframe.contentDocument;
    }

    if (!doc) {
      return {
        ok: false,
        method: 'failed',
        filename: sanitizeDownloadFilename(bundle.docTitle, 'pdf'),
      };
    }

    try {
      await (doc as Document & { fonts?: { ready: Promise<unknown> } }).fonts?.ready;
    } catch {}
    await new Promise<void>((resolve) => window.setTimeout(resolve, 180));

    const pages = Array.from(doc.querySelectorAll('.qp-page')) as HTMLElement[];
    if (pages.length === 0) {
      return {
        ok: false,
        method: 'failed',
        filename: sanitizeDownloadFilename(bundle.docTitle, 'pdf'),
      };
    }

    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();

    for (let i = 0; i < pages.length; i++) {
      onProgress?.(i + 1, pages.length);
      const pageEl = pages[i];
      const canvas = await html2canvas(pageEl, {
        scale: 2,
        useCORS: true,
        allowTaint: false,
        backgroundColor: '#ffffff',
        logging: false,
        windowWidth: Math.max(pageEl.scrollWidth, 794),
        imageTimeout: 12000,
      });

      const imgData = canvas.toDataURL('image/jpeg', 0.92);
      if (i > 0) pdf.addPage('a4', 'portrait');
      const imgAspect = canvas.height / Math.max(1, canvas.width);
      let renderW = pageW;
      let renderH = renderW * imgAspect;
      if (renderH > pageH) {
        renderH = pageH;
        renderW = renderH / imgAspect;
      }
      const xOffset = (pageW - renderW) / 2;
      pdf.addImage(imgData, 'JPEG', xOffset, 0, renderW, renderH, undefined, 'FAST');
    }

    const pdfBlob = pdf.output('blob');
    const filename = sanitizeDownloadFilename(bundle.docTitle, 'pdf');
    return saveBlobUniversal(pdfBlob, filename, { title: bundle.docTitle });
  } catch (err) {
    console.error('[brandedPdf] PDF generation failed:', err);
    return {
      ok: false,
      method: 'failed',
      filename: sanitizeDownloadFilename(bundle.docTitle, 'pdf'),
    };
  } finally {
    if (tempIframe) {
      try {
        tempIframe.remove();
      } catch {}
    }
  }
}

// Legacy alias kept clean if referenced elsewhere
export const buildExplanationBankHtmlBundle = buildBrandedCardsBundle;
