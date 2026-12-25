import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Columns2, Download, FileCode2, Loader2, Printer, X } from 'lucide-react';
import {
  buildStandalonePrintableHtml,
  printQuestionPaperDirect,
  type QuestionPaperBundle,
} from '../utils/questionPaperPrint';
import {
  downloadBrandedHtml,
  downloadBundleAsPdf,
  measureAndPaginateBrandedCards,
  type BrandedCardItem,
  type BrandedDocMeta,
} from '../utils/brandedPdfGenerator';

interface A4DocumentPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  /** Pass either a pre-built bundle OR items + meta for live Font/Density/Column re-packing */
  bundle?: QuestionPaperBundle | null;
  items?: BrandedCardItem[];
  meta?: Omit<BrandedDocMeta, 'fontSizePx' | 'density' | 'twoColumn'>;
  initialFontSizePx?: number;
  initialDensity?: 'ultra' | 'compact' | 'standard';
  initialTwoColumn?: boolean;
}

const A4_PX_WIDTH = 794; // 210mm @ 96dpi
const A4_PX_HEIGHT = 1119; // 296mm @ 96dpi

/**
 * Full-screen Fit-to-Width A4 HTML Preview modal.
 * Automatically scales the entire 210mm A4 sheet cleanly inside mobile/desktop screen
 * width (ZERO horizontal scroll / ZERO awkward zoom) while printing at exact 100% A4!
 */
export const A4DocumentPreviewModal: React.FC<A4DocumentPreviewModalProps> = ({
  isOpen,
  onClose,
  title = 'A4 Print Preview',
  bundle: externalBundle,
  items,
  meta,
  initialFontSizePx = 9.0,
  initialDensity = 'compact',
  initialTwoColumn = false,
}) => {
  const [fontSizePx, setFontSizePx] = useState(initialFontSizePx);
  const [density, setDensity] = useState<'ultra' | 'compact' | 'standard'>(initialDensity);
  const [twoColumn, setTwoColumn] = useState(initialTwoColumn);
  const [toast, setToast] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [fitScale, setFitScale] = useState(1);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const availW = Math.max(260, el.clientWidth - 16);
      setFitScale(Math.min(1, availW / A4_PX_WIDTH));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [isOpen]);

  const activeBundle = useMemo<QuestionPaperBundle | null>(() => {
    if (!isOpen) return null;
    if (externalBundle) return externalBundle;
    if (!items || items.length === 0) return null;
    return measureAndPaginateBrandedCards(items, {
      ...(meta || {}),
      fontSizePx,
      density,
      twoColumn,
    });
  }, [isOpen, externalBundle, items, meta, fontSizePx, density, twoColumn]);

  const srcDoc = useMemo(() => {
    if (!activeBundle) return '';
    return buildStandalonePrintableHtml(activeBundle);
  }, [activeBundle]);

  if (!isOpen || !activeBundle) return null;

  const totalPages = Math.max(1, activeBundle.pagesHtml.length);
  const rawTotalHeight = totalPages * (A4_PX_HEIGHT + 16) + 110;
  const isLiveConfigurable = !externalBundle && Boolean(items?.length);

  const handlePrint = () => {
    const via = printQuestionPaperDirect(activeBundle, iframeRef.current);
    setToast(
      via === 'iframe'
        ? 'Print dialog khul raha hai — Save as PDF choose karein.'
        : 'Direct print trigger hua — agar app block kare to HTML backup use karein.',
    );
    window.setTimeout(() => setToast(null), 3500);
  };

  const handleHtmlBackup = async () => {
    const res = await downloadBrandedHtml(activeBundle);
    if (res.method === 'cancelled') return;
    if (res.ok) {
      setToast(
        res.method === 'share'
          ? `${res.filename} ready — Files/Save select karein.`
          : `${res.filename} download ho gayi.`,
      );
    } else {
      setToast('HTML download nahi ho paya — dubara try karein.');
    }
    window.setTimeout(() => setToast(null), 4000);
  };

  const handleDownloadPdf = async () => {
    if (pdfBusy) return;
    setPdfBusy(true);
    setToast(`PDF ban raha hai (${totalPages} ${totalPages === 1 ? 'page' : 'pages'})...`);
    try {
      const res = await downloadBundleAsPdf(activeBundle, iframeRef.current, (cur, tot) => {
        setToast(`PDF page ${cur}/${tot} render ho raha hai...`);
      });
      if (res.method === 'cancelled') {
        setToast(null);
      } else if (res.ok) {
        setToast(
          res.method === 'share'
            ? `${res.filename} ready — Save to Files / Drive select karein.`
            : `${res.filename} download ho gaya!`,
        );
      } else {
        setToast('Direct PDF fail hua — HTML button ya Print try karein.');
      }
    } finally {
      setPdfBusy(false);
      window.setTimeout(() => setToast(null), 4500);
    }
  };

  return (
    <div className="fixed inset-0 z-[920] bg-slate-950/92 backdrop-blur-sm flex flex-col p-1.5 sm:p-3">
      {/* Top Toolbar */}
      <div className="bg-slate-900 border border-slate-700 rounded-2xl px-3 sm:px-4 py-2.5 text-white flex flex-col gap-2 shrink-0 mb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-xs sm:text-sm font-black truncate">
              {title} · {totalPages} {totalPages === 1 ? 'Page' : 'Pages'} (A4 Fit)
            </h3>
            {toast && <p className="text-[10px] font-bold text-amber-300 mt-0.5">{toast}</p>}
          </div>

          <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={() => void handleHtmlBackup()}
              className="px-2.5 py-1.5 sm:py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
              title="Download HTML file"
            >
              <FileCode2 size={13} />
              <span>HTML</span>
            </button>
            <button
              type="button"
              disabled={pdfBusy}
              onClick={() => void handleDownloadPdf()}
              className="px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 text-[11px] sm:text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-sm whitespace-nowrap"
              title="Download real PDF file"
            >
              {pdfBusy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
              <span>{pdfBusy ? 'Building...' : 'Download PDF'}</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11px] sm:text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-sm whitespace-nowrap"
            >
              <Printer size={14} />
              <span className="hidden sm:inline">Print</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 sm:p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white cursor-pointer"
              aria-label="Close A4 preview"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Font Size + Spacing + Columns + Fill % (ALWAYS visible on mobile & desktop) */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800 text-[11px]">
          {isLiveConfigurable && (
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
                className="w-20 sm:w-28 accent-amber-400"
              />
              <button
                type="button"
                onClick={() => setFontSizePx((v) => Math.min(13.5, Number((v + 0.25).toFixed(2))))}
                className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 font-black text-sm leading-none cursor-pointer"
                aria-label="Increase font size"
              >
                +
              </button>
              <span className="font-mono font-black text-amber-300 w-11">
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
              <button
                type="button"
                onClick={() => setTwoColumn((v) => !v)}
                className={`px-2 py-1 rounded-lg border text-[10px] font-black flex items-center gap-1 cursor-pointer ${
                  twoColumn
                    ? 'bg-amber-400 text-slate-950 border-amber-400'
                    : 'bg-slate-800 text-slate-200 border-slate-600'
                }`}
              >
                <Columns2 size={12} />
                <span>{twoColumn ? '2-Col' : '1-Col'}</span>
              </button>
            </div>
          )}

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

      {/* Fit-to-Width A4 Scrollable Stage (ZERO zoom / ZERO horizontal overflow on mobile!) */}
      <div
        ref={stageRef}
        className="flex-1 overflow-y-auto overflow-x-hidden bg-slate-700 rounded-2xl p-2 flex justify-center"
      >
        <div
          style={{
            width: Math.round(A4_PX_WIDTH * fitScale),
            height: Math.round(rawTotalHeight * fitScale),
            position: 'relative',
            flexShrink: 0,
          }}
        >
          <iframe
            ref={iframeRef}
            title={title}
            srcDoc={srcDoc}
            scrolling="no"
            style={{
              width: `${A4_PX_WIDTH}px`,
              height: `${rawTotalHeight}px`,
              transform: `scale(${fitScale})`,
              transformOrigin: 'top left',
              border: 0,
              background: '#cbd5e1',
              borderRadius: '6px',
            }}
          />
        </div>
      </div>
    </div>
  );
};

export default A4DocumentPreviewModal;
