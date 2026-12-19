import React, { useState, useEffect, useRef } from 'react';
import {
  FileArchive,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Database,
  Sparkles,
  Cloud,
  RefreshCw,
  Globe,
} from 'lucide-react';
import {
  importQuestionBankFromFile,
  clearCustomZipBank,
  getCustomZipMeta,
  loadBankManifest,
  getCachedManifest,
  probeBuiltInBankAvailability,
  clearDefaultBankMemoryCache,
  DEFAULT_BANK_UPDATED_EVENT,
  type ZipImportSummary,
} from '../../services/defaultQuestionBank';
import type { SystemSettings } from '../../types';
import { ClassBankAuditPanel } from './ClassBankAuditPanel';

export type CustomQuestionBankBundleMeta = NonNullable<
  SystemSettings['customQuestionBankBundles']
>[number];

interface Props {
  settings?: SystemSettings | null;
  onBundleUploaded?: (bundle: CustomQuestionBankBundleMeta) => void;
  onClearBundles?: () => void;
  onSaveMcqBankBaseUrl?: (url: string) => void;
}

export const AdminQuestionBankZipImporter: React.FC<Props> = ({
  settings,
  onBundleUploaded,
  onClearBundles,
  onSaveMcqBankBaseUrl,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importMode, setImportMode] = useState<'MERGE' | 'REPLACE_CUSTOM'>('MERGE');
  const [isDragging, setIsDragging] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressStatus, setProgressStatus] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [lastSummary, setLastSummary] = useState<ZipImportSummary | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [builtInAvailable, setBuiltInAvailable] = useState<boolean | null>(null);
  const [remoteUrlInput, setRemoteUrlInput] = useState<string>(settings?.mcqBankBaseUrl || '');
  const [urlSavedMsg, setUrlSavedMsg] = useState('');

  useEffect(() => {
    setRemoteUrlInput(settings?.mcqBankBaseUrl || '');
  }, [settings?.mcqBankBaseUrl]);

  const [builtInStats, setBuiltInStats] = useState<{
    files: number;
    questions: number;
  }>(() => {
    const m = getCachedManifest();
    if (!m) return { files: 112, questions: 52626 };
    const qSum = Object.values(m.counts || {}).reduce((acc, v) => acc + Number(v || 0), 0);
    return { files: m.files.length || 112, questions: qSum || 52626 };
  });

  const [customMeta, setCustomMeta] = useState(() => getCustomZipMeta());

  useEffect(() => {
    loadBankManifest().then((m) => {
      if (m) {
        const qSum = Object.values(m.counts || {}).reduce((acc, v) => acc + Number(v || 0), 0);
        setBuiltInStats({ files: m.files.length, questions: qSum });
      }
    });
    probeBuiltInBankAvailability(settings).then((ok) => setBuiltInAvailable(ok)).catch(() => setBuiltInAvailable(false));
    const refreshMeta = () => setCustomMeta(getCustomZipMeta());
    window.addEventListener(DEFAULT_BANK_UPDATED_EVENT, refreshMeta);
    return () => window.removeEventListener(DEFAULT_BANK_UPDATED_EVENT, refreshMeta);
  }, [settings?.mcqBankBaseUrl]);

  const handleFileSelected = async (file: File | null | undefined) => {
    if (!file || isImporting) return;
    setErrorMsg('');
    setLastSummary(null);
    setConfirmClear(false);
    setIsImporting(true);
    setProgressPct(5);
    setProgressStatus('File load ho raha hai...');

    const bundleId = `zip_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    try {
      const summary = await importQuestionBankFromFile(file, importMode, {
        bundleId,
        onProgress: (pct, status) => {
          setProgressPct(pct);
          setProgressStatus(status);
        },
      });
      setLastSummary(summary);
      setCustomMeta(getCustomZipMeta());

      if (onBundleUploaded) {
        onBundleUploaded({
          id: bundleId,
          fileName: file.name,
          url: summary.cloudUrl,
          uploadedAt: new Date().toISOString(),
          totalQuestions: summary.totalQuestionsAdded || summary.totalQuestionsImported,
          totalFiles: summary.totalFilesMatched,
          boards: summary.boards,
          classes: summary.classes,
          mode: importMode,
        });
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'ZIP / JSON import karne mein samasya aayi.');
    } finally {
      setIsImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleClearCustom = async () => {
    if (!confirmClear) {
      setConfirmClear(true);
      setTimeout(() => setConfirmClear(false), 5000);
      return;
    }
    setConfirmClear(false);
    await clearCustomZipBank();
    setCustomMeta(getCustomZipMeta());
    setLastSummary(null);
    onClearBundles?.();
  };

  const remoteBundles = settings?.customQuestionBankBundles || [];

  return (
    <div className="rounded-2xl border-2 border-indigo-200 bg-gradient-to-br from-indigo-50/90 via-white to-emerald-50/70 p-4 space-y-3.5 shadow-sm">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="flex items-start gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm">
            <FileArchive size={20} />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="font-black text-slate-900 text-sm">
                Default Question Bank — Bulk JSON / ZIP Upload
              </h4>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200">
                CBSE + BSEB · Class 6–12
              </span>
            </div>
            <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
              Ek baar mein sabhi JSON files ka <strong>.zip</strong> ya single <strong>.json</strong> daalein —
              Daily 100 MCQs, Study Room aur Class 6–12 practice mein turant Default Bank ke saath add ho jayega.
            </p>
          </div>
        </div>
      </div>

      {/* Bank Status Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className={`flex items-center gap-2.5 px-3 py-2 rounded-xl bg-white border ${
          builtInAvailable === false ? 'border-amber-300 bg-amber-50/40' : 'border-indigo-100'
        }`}>
          <Database size={16} className={builtInAvailable === false ? 'text-amber-600 shrink-0' : 'text-indigo-600 shrink-0'} />
          <div className="min-w-0">
            <p className="text-[10px] font-bold text-slate-500 uppercase">Built-in Default Bank</p>
            {builtInAvailable === false ? (
              <p className="text-xs font-black text-amber-700">
                0 JSON Found Locally (Manifest: {builtInStats.questions.toLocaleString()})
              </p>
            ) : (
              <p className="text-xs font-black text-slate-800">
                {builtInStats.questions.toLocaleString()} MCQs · {builtInStats.files} JSON Files {builtInAvailable === true ? '✅' : ''}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border border-emerald-100">
          <div className="flex items-center gap-2.5 min-w-0">
            <Sparkles size={16} className="text-emerald-600 shrink-0" />
            <div className="min-w-0">
              <p className="text-[10px] font-bold text-slate-500 uppercase">ZIP Add-on Questions</p>
              <p className="text-xs font-black text-slate-800 truncate">
                {customMeta && customMeta.totalQuestions > 0
                  ? `+${customMeta.totalQuestions.toLocaleString()} MCQs (${customMeta.totalFiles} files)`
                  : remoteBundles.length > 0
                  ? `${remoteBundles.length} cloud bundle(s) synced`
                  : 'Abhi koi extra ZIP nahi joda'}
              </p>
            </div>
          </div>

          {((customMeta && customMeta.totalQuestions > 0) || remoteBundles.length > 0) && (
            <button
              type="button"
              onClick={handleClearCustom}
              className={`px-2 py-1 rounded-lg text-[10px] font-black flex items-center gap-1 transition cursor-pointer shrink-0 ${
                confirmClear
                  ? 'bg-rose-600 text-white shadow'
                  : 'bg-rose-50 text-rose-600 border border-rose-200 hover:bg-rose-100'
              }`}
              title="Built-in 52k bank safe rahega, sirf extra ZIP clear hoga"
            >
              <Trash2 size={11} />
              <span>{confirmClear ? 'Confirm Clear?' : 'Clear ZIP'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Live Class 6-12 Bank Audit (Built-in + ZIP Combined) & Prompt Copy */}
      <ClassBankAuditPanel settings={settings} />

      {/* Warning when built-in JSONs are absent locally */}
      {builtInAvailable === false && (
        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 leading-snug">
          <strong>⚠️ Local JSONs Missing:</strong> App size halka rakhne ke liye <code className="font-mono">public/data/mcq-bank/*.json</code> files project mein bundle nahi hain. Aap neeche se <strong>.ZIP upload</strong> karein, <strong>Remote Folder URL</strong> set karein, ya 100% offline APK ke liye apna JSON backup folder wapas rakhein.
        </div>
      )}

      {/* Remote MCQ Bank Base URL */}
      {onSaveMcqBankBaseUrl && (
        <div className="p-3 rounded-xl bg-white border border-indigo-100 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="text-[11px] font-black text-slate-800 flex items-center gap-1.5">
              <Globe size={14} className="text-indigo-600" />
              <span>Remote MCQ Bank Folder URL (Optional — App Size ~15 MB rahega)</span>
            </label>
            {urlSavedMsg && <span className="text-[10px] font-black text-emerald-700">{urlSavedMsg}</span>}
          </div>
          <div className="flex gap-2">
            <input
              type="url"
              value={remoteUrlInput}
              onChange={(e) => setRemoteUrlInput(e.target.value)}
              placeholder="https://cdn.example.com/mcq-bank (folder containing cbse_c10_physics.json etc.)"
              className="flex-1 px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg outline-none focus:border-indigo-500"
            />
            <button
              type="button"
              onClick={async () => {
                const clean = remoteUrlInput.trim().replace(/\/+$/, '');
                onSaveMcqBankBaseUrl(clean);
                clearDefaultBankMemoryCache();
                const ok = await probeBuiltInBankAvailability({ ...(settings || ({} as SystemSettings)), mcqBankBaseUrl: clean });
                setBuiltInAvailable(ok);
                setUrlSavedMsg(clean ? (ok ? '✅ Connected & Verified!' : '✅ Saved (Check URL CORS/files)') : '🗑️ Cleared');
                setTimeout(() => setUrlSavedMsg(''), 4000);
              }}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black shrink-0"
            >
              Save URL
            </button>
          </div>
        </div>
      )}

      {/* Mode Selector */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setImportMode('MERGE')}
          disabled={isImporting}
          className={`flex-1 min-w-[180px] px-3 py-2 rounded-xl border text-left transition cursor-pointer ${
            importMode === 'MERGE'
              ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
              : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300'
          }`}
        >
          <p className="text-xs font-black">➕ Merge & Add (Default + New)</p>
          <p className={`text-[10px] mt-0.5 ${importMode === 'MERGE' ? 'text-indigo-100' : 'text-slate-500'}`}>
            Purane questions safe rahenge, sirf naye MCQs add honge
          </p>
        </button>

        <button
          type="button"
          onClick={() => setImportMode('REPLACE_CUSTOM')}
          disabled={isImporting}
          className={`flex-1 min-w-[180px] px-3 py-2 rounded-xl border text-left transition cursor-pointer ${
            importMode === 'REPLACE_CUSTOM'
              ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
              : 'bg-white text-slate-700 border-slate-200 hover:border-amber-300'
          }`}
        >
          <p className="text-xs font-black">🔄 Replace Extra ZIP Only</p>
          <p className={`text-[10px] mt-0.5 ${importMode === 'REPLACE_CUSTOM' ? 'text-amber-100' : 'text-slate-500'}`}>
            Built-in 52k safe rahega, sirf purana custom ZIP badlega
          </p>
        </button>
      </div>

      {/* Drop Zone / Upload Button */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".zip,.json,application/zip,application/json"
        className="hidden"
        onChange={(e) => handleFileSelected(e.target.files?.[0])}
      />
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          const f = e.dataTransfer.files?.[0];
          if (f) void handleFileSelected(f);
        }}
        onClick={() => !isImporting && fileInputRef.current?.click()}
        className={`rounded-xl border-2 border-dashed p-4 text-center cursor-pointer transition ${
          isDragging
            ? 'border-indigo-500 bg-indigo-50'
            : isImporting
            ? 'border-indigo-300 bg-indigo-50/40 cursor-wait'
            : 'border-indigo-300 bg-white hover:bg-indigo-50/40'
        }`}
      >
        {isImporting ? (
          <div className="space-y-2">
            <div className="flex items-center justify-center gap-2 text-indigo-700 font-black text-xs">
              <RefreshCw size={15} className="animate-spin" />
              <span>{progressStatus || 'Processing...'}</span>
              <span className="ml-1">({progressPct}%)</span>
            </div>
            <div className="w-full max-w-md mx-auto h-2 bg-indigo-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-indigo-600 transition-all duration-200 rounded-full"
                style={{ width: `${Math.max(5, progressPct)}%` }}
              />
            </div>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
              <Upload size={18} />
            </div>
            <div className="text-center sm:text-left">
              <p className="text-xs font-black text-slate-800">
                📦 .ZIP ya .JSON Question Bank File Upload Karein
              </p>
              <p className="text-[10px] text-slate-500 mt-0.5">
                Supports <code className="font-mono text-indigo-600">cbse_c10_physics.json</code>,{' '}
                <code className="font-mono text-indigo-600">bseb_c12_biology.json</code> ya custom JSON arrays
              </p>
            </div>
            <span className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-black shadow-sm shrink-0">
              File Chunein
            </span>
          </div>
        )}
      </div>

      {/* Error Message */}
      {errorMsg && (
        <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold">
          <AlertTriangle size={15} className="shrink-0 mt-0.5 text-rose-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Import Summary */}
      {lastSummary && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 text-emerald-800 font-black text-xs">
              <CheckCircle2 size={16} className="text-emerald-600" />
              <span>ZIP Question Bank Successfully Added!</span>
            </div>
            {lastSummary.cloudUrl && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-emerald-200 text-[10px] font-bold text-emerald-700">
                <Cloud size={11} /> Cloud Synced for All Students
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
            <div className="bg-white rounded-lg p-2 border border-emerald-100">
              <p className="text-[9px] font-bold text-slate-500 uppercase">Matched Files</p>
              <p className="text-sm font-black text-slate-900">
                {lastSummary.totalFilesMatched}/{lastSummary.totalFilesProcessed}
              </p>
            </div>
            <div className="bg-white rounded-lg p-2 border border-emerald-100">
              <p className="text-[9px] font-bold text-slate-500 uppercase">Chapters</p>
              <p className="text-sm font-black text-slate-900">{lastSummary.totalLessonsImported}</p>
            </div>
            <div className="bg-white rounded-lg p-2 border border-emerald-100">
              <p className="text-[9px] font-bold text-slate-500 uppercase">Naye Questions Add</p>
              <p className="text-sm font-black text-emerald-700">
                +{lastSummary.totalQuestionsAdded.toLocaleString()}
              </p>
            </div>
            <div className="bg-white rounded-lg p-2 border border-emerald-100">
              <p className="text-[9px] font-bold text-slate-500 uppercase">Boards & Classes</p>
              <p className="text-[11px] font-black text-indigo-700 truncate">
                {lastSummary.boards.join('/')} · {lastSummary.classes.join(',')}
              </p>
            </div>
          </div>

          {lastSummary.skippedFiles.length > 0 && (
            <p className="text-[10px] text-amber-700 font-semibold">
              ⚠️ {lastSummary.skippedFiles.length} non-question/invalid file(s) skipped:{' '}
              {lastSummary.skippedFiles.slice(0, 3).join(', ')}
              {lastSummary.skippedFiles.length > 3 ? '...' : ''}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
