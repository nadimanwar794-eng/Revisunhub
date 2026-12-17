// @ts-nocheck
import React, { useEffect, useMemo, useState } from "react";
import { ref, onValue, off } from "firebase/database";
import { rtdb } from "../../firebase";
import { subscribeToCoaching, syncStudentToCoachingRtdb } from "../../coaching-firebase";
import type { CoachingCentre } from "../../coaching-types";
import type {
  CoachingBatch,
  CoachingFeeRecord,
  CoachingStudent,
  CoachingTest,
} from "../CoachingManager";
import { CoachingDetailView } from "../CoachingHomeworkView";
import {
  ArrowLeft,
  Award,
  BookOpen,
  Calendar,
  CheckCircle,
  ChevronRight,
  ClipboardList,
  Clock,
  ExternalLink,
  Globe,
  IndianRupee,
  Loader2,
  MapPin,
  Phone,
  RefreshCw,
  User,
  Users,
} from "lucide-react";

interface Props {
  coachingId: string;
  coachingName?: string;
  externalAppUrl?: string | null;
  studentUid: string;
  studentName: string;
  studentEmail?: string;
  studentPhone?: string;
  studentDisplayId?: string;
  onBack?: () => void;
}

type StudentTab = "OVERVIEW" | "HOMEWORK" | "FEES" | "TESTS";

const fmtMonth = (m: string) => {
  if (!m) return "";
  const [y, mo] = m.split("-");
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[parseInt(mo, 10) - 1] || mo} ${y}`;
};

const getGrade = (marks: number | null, max: number) => {
  if (marks == null || !max) return "—";
  const p = (marks / max) * 100;
  if (p >= 90) return "A+";
  if (p >= 80) return "A";
  if (p >= 70) return "B+";
  if (p >= 60) return "B";
  if (p >= 50) return "C";
  if (p >= 33) return "D";
  return "F";
};

export const StudentCoachingPanel: React.FC<Props> = ({
  coachingId,
  coachingName,
  externalAppUrl,
  studentUid,
  studentName,
  studentEmail,
  studentPhone,
  studentDisplayId,
  onBack,
}) => {
  const [coaching, setCoaching] = useState<CoachingCentre | null>(null);
  const [rtdbMeta, setRtdbMeta] = useState<{ name?: string; emoji?: string; entries?: Record<string, any> } | null>(null);
  const [batches, setBatches] = useState<CoachingBatch[]>([]);
  const [students, setStudents] = useState<CoachingStudent[]>([]);
  const [fees, setFees] = useState<CoachingFeeRecord[]>([]);
  const [tests, setTests] = useState<CoachingTest[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<StudentTab>("OVERVIEW");
  const [openHomework, setOpenHomework] = useState(false);
  const [iframeKey, setIframeKey] = useState(0);
  const [iframeLoaded, setIframeLoaded] = useState(false);

  const resolvedExternalUrl = useMemo(() => {
    const candidate = coaching?.externalAppUrl || externalAppUrl || "";
    if (!candidate) return "";
    try {
      const parsed = new URL(/^https?:\/\//i.test(candidate.trim()) ? candidate.trim() : `https://${candidate.trim()}`);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.toString();
      }
      return "";
    } catch {
      return "";
    }
  }, [coaching?.externalAppUrl, externalAppUrl]);

  // Ensure student is synced into RTDB student roster on visit (skip for pure external link coachings)
  useEffect(() => {
    if (!coachingId || !studentUid || resolvedExternalUrl || coachingId.startsWith("ext_")) return;
    void syncStudentToCoachingRtdb(coachingId, {
      uid: studentUid,
      name: studentName,
      email: studentEmail,
      phone: studentPhone,
      rollNo: studentDisplayId,
    });
  }, [coachingId, studentUid, studentName, studentEmail, studentPhone, studentDisplayId, resolvedExternalUrl]);

  useEffect(() => {
    if (!coachingId) return;
    const unsub = subscribeToCoaching(coachingId, (c) => {
      setCoaching(c);
      setLoading(false);
    });
    return () => unsub();
  }, [coachingId]);

  useEffect(() => {
    if (!coachingId) return;
    const fb = `coaching_manager/${coachingId}`;
    const listeners: Array<() => void> = [];

    const sub = (path: string, setter: (v: any[]) => void) => {
      const r = ref(rtdb, `${fb}/${path}`);
      const cb = onValue(r, (snap) => {
        setter(snap.exists() ? Object.values(snap.val() || {}) : []);
      });
      listeners.push(() => off(r, "value", cb));
    };

    sub("batches", setBatches);
    sub("students", setStudents);
    sub("fees", setFees);
    sub("tests", setTests);

    const rHw = ref(rtdb, `coaching_homework/${coachingId}`);
    const cbHw = onValue(rHw, (snap) => {
      setRtdbMeta(snap.exists() ? snap.val() : null);
      setLoading(false);
    });
    listeners.push(() => off(rHw, "value", cbHw));

    return () => listeners.forEach((fn) => fn());
  }, [coachingId]);

  const matchedStudent = useMemo(() => {
    if (!students.length) return null;
    const normEmail = (studentEmail || "").trim().toLowerCase();
    const normPhone = (studentPhone || "").replace(/\D/g, "").slice(-10);
    return (
      students.find((s: any) => s && (s.uid === studentUid || s.id === studentUid)) ||
      students.find((s: any) => s && normEmail && (s.email || "").trim().toLowerCase() === normEmail) ||
      students.find((s: any) => {
        if (!s || !normPhone) return false;
        const p = (s.phone || "").replace(/\D/g, "").slice(-10);
        return Boolean(p && p === normPhone);
      }) ||
      null
    );
  }, [students, studentUid, studentEmail, studentPhone]);

  const studentBatch = useMemo(() => {
    if (!matchedStudent?.batchId) return null;
    return batches.find((b) => b.id === matchedStudent.batchId) || null;
  }, [batches, matchedStudent]);

  const myFees = useMemo(() => {
    if (!matchedStudent) return [];
    return fees
      .filter((f) => f.studentId === matchedStudent.id)
      .sort((a, b) => (b.month || "").localeCompare(a.month || ""));
  }, [fees, matchedStudent]);

  const myTests = useMemo(() => {
    const list = tests.filter((t) => {
      if (!matchedStudent) return true;
      const inBatch = !matchedStudent.batchId || t.batchId === matchedStudent.batchId;
      const hasResult = t.results?.some((r) => r.studentId === matchedStudent.id);
      return inBatch || hasResult;
    });
    return [...list].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  }, [tests, matchedStudent]);

  const hwEntries = useMemo(() => {
    const map = rtdbMeta?.entries || {};
    return Object.values(map).sort((a: any, b: any) => (b.date || "").localeCompare(a.date || ""));
  }, [rtdbMeta]);

  const testSummary = useMemo(() => {
    if (!matchedStudent) return { attempted: 0, totalObt: 0, totalMax: 0, pct: 0 };
    let attempted = 0;
    let totalObt = 0;
    let totalMax = 0;
    myTests.forEach((t) => {
      const r = t.results?.find((x) => x.studentId === matchedStudent.id);
      if (r && !r.absent && r.marks !== null && r.marks !== undefined) {
        attempted++;
        totalObt += r.marks;
        totalMax += t.maxMarks || 0;
      }
    });
    return {
      attempted,
      totalObt,
      totalMax,
      pct: totalMax > 0 ? Math.round((totalObt / totalMax) * 100) : 0,
    };
  }, [myTests, matchedStudent]);

  const paidFeesCount = myFees.filter((f) => f.paid).length;
  const pendingFeesCount = myFees.filter((f) => !f.paid).length;

  const accent = coaching?.bannerColor || "#6366f1";
  const displayName = coaching?.name || coachingName || rtdbMeta?.name || "My Coaching";
  const displayEmoji = coaching?.emoji || rtdbMeta?.emoji || (resolvedExternalUrl ? "🌐" : "🏫");

  if (loading && !coaching && !rtdbMeta && !resolvedExternalUrl) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <Loader2 className="w-8 h-8 animate-spin text-indigo-500" />
      </div>
    );
  }

  if (coaching?.locked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
        <div className="bg-white rounded-3xl shadow-lg p-8 max-w-sm w-full text-center space-y-4">
          <div className="text-5xl">🔐</div>
          <h2 className="text-xl font-black text-slate-800">Coaching Abhi Locked Hai</h2>
          <p className="text-sm text-slate-500">
            Is coaching ko temporarily lock kiya gaya hai. Apne coaching teacher/admin se contact karein.
          </p>
          {onBack && (
            <button onClick={onBack} className="w-full py-3 bg-slate-100 text-slate-700 font-bold rounded-2xl">
              Wapas Jao
            </button>
          )}
        </div>
      </div>
    );
  }

  if (resolvedExternalUrl) {
    let externalHost = resolvedExternalUrl;
    try {
      externalHost = new URL(resolvedExternalUrl).hostname.replace(/^www\./, "");
    } catch {}

    return (
      <div className="fixed inset-0 z-40 flex flex-col bg-slate-950">
        {/* Top Bar */}
        <div className="bg-slate-900 border-b border-slate-800 px-3 py-2.5 flex items-center gap-2.5 text-white shrink-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 transition shrink-0"
            >
              <ArrowLeft size={18} />
            </button>
          )}
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center text-lg shrink-0"
            style={{ background: `${accent}28` }}
          >
            {displayEmoji}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="font-black text-sm text-white truncate">{displayName}</h1>
              <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-400/30 text-[9px] font-black shrink-0 inline-flex items-center gap-0.5">
                <Globe size={9} /> App
              </span>
            </div>
            <p className="text-[11px] text-slate-400 truncate">{externalHost}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setIframeLoaded(false);
              setIframeKey((k) => k + 1);
            }}
            title="Reload Coaching Page"
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 active:scale-95 transition shrink-0"
          >
            <RefreshCw size={15} />
          </button>
          <a
            href={resolvedExternalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="px-2.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-black flex items-center gap-1 shrink-0 active:scale-95 transition"
          >
            <ExternalLink size={13} />
            <span>Full Open</span>
          </a>
        </div>

        {/* Embedded App Surface */}
        <div className="relative flex-1 bg-white">
          {!iframeLoaded && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 text-white z-10 pointer-events-none gap-2.5 px-6 text-center">
              <Loader2 className="w-8 h-8 animate-spin text-sky-400" />
              <p className="text-xs font-bold text-slate-200">
                {displayName} load ho raha hai...
              </p>
              <p className="text-[11px] text-slate-400">
                Agar site screen ke andar block kare, upar &quot;Full Open&quot; button dabaye
              </p>
            </div>
          )}
          <iframe
            key={iframeKey}
            src={resolvedExternalUrl}
            title={displayName}
            onLoad={() => setIframeLoaded(true)}
            className="w-full h-full border-0 bg-white"
            allow="camera; microphone; fullscreen; clipboard-read; clipboard-write"
          />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      {/* Header */}
      <div className="bg-white border-b border-slate-100 shadow-sm sticky top-0 z-10">
        <div className="max-w-3xl mx-auto px-4 pt-3 pb-2 flex items-center gap-3">
          {onBack && (
            <button onClick={onBack} className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 active:scale-95 transition">
              <ArrowLeft size={18} className="text-slate-600" />
            </button>
          )}
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center text-2xl shrink-0"
            style={{ background: `${accent}20` }}
          >
            {displayEmoji}
          </div>
          <div className="flex-1 min-w-0">
            <h1 className="font-black text-slate-800 text-base leading-tight truncate">{displayName}</h1>
            <p className="text-[11px] text-slate-400 truncate">
              {studentBatch ? `${studentBatch.name} • ` : ""}
              {matchedStudent?.rollNo ? `Roll #${matchedStudent.rollNo}` : "Student Portal"}
            </p>
          </div>
        </div>

        {/* Tabs */}
        <div className="max-w-3xl mx-auto px-4 pb-2.5 flex gap-2 overflow-x-auto scrollbar-hide">
          {[
            { id: "OVERVIEW", label: "My Data", icon: User },
            { id: "HOMEWORK", label: `Homework (${hwEntries.length})`, icon: BookOpen },
            { id: "FEES", label: `Fees (${myFees.length})`, icon: IndianRupee },
            { id: "TESTS", label: `Tests (${myTests.length})`, icon: ClipboardList },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as StudentTab)}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all shrink-0 ${
                tab === t.id ? "text-white shadow-sm" : "bg-slate-100 text-slate-500"
              }`}
              style={tab === t.id ? { background: accent } : {}}
            >
              <t.icon size={13} />
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 py-4 space-y-4">
        {/* Student Identity Card */}
        <div
          className="bg-white rounded-2xl p-4 shadow-sm border border-slate-100"
          style={{ borderTop: `3px solid ${accent}` }}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="w-11 h-11 rounded-2xl flex items-center justify-center font-black text-base shrink-0"
                style={{ background: `${accent}15`, color: accent }}
              >
                {(matchedStudent?.name || studentName || "S").slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0">
                <h2 className="font-black text-slate-800 text-sm truncate">
                  {matchedStudent?.name || studentName}
                </h2>
                <p className="text-[11px] text-slate-500 truncate">
                  {studentBatch ? `Batch: ${studentBatch.name}` : "Batch assign hona baaki hai"}
                  {matchedStudent?.rollNo ? ` • Roll No: ${matchedStudent.rollNo}` : ""}
                </p>
                {matchedStudent?.fatherName && (
                  <p className="text-[10px] text-slate-400">Father: {matchedStudent.fatherName}</p>
                )}
              </div>
            </div>
            <span
              className="text-[10px] font-black px-2.5 py-1 rounded-full shrink-0"
              style={{ background: `${accent}15`, color: accent }}
            >
              Enrolled
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-slate-100 text-center">
            <div>
              <p className="text-[10px] text-slate-400 font-bold">Monthly Fee</p>
              <p className="text-xs font-black text-slate-700">
                ₹{(matchedStudent?.monthlyFee || studentBatch?.monthlyFee || 0).toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-[10px] text-slate-400 font-bold">Fee Status</p>
              <p className={`text-xs font-black ${pendingFeesCount > 0 ? "text-amber-600" : "text-emerald-600"}`}>
                {myFees.length === 0
                  ? "—"
                  : pendingFeesCount > 0
                  ? `${pendingFeesCount} Pending`
                  : "All Paid ✓"}
              </p>
            </div>
            <div>
              <p className="text-[10px] text-slate-400 font-bold">Test Avg</p>
              <p className="text-xs font-black text-indigo-600">
                {testSummary.attempted > 0 ? `${testSummary.pct}%` : "—"}
              </p>
            </div>
          </div>
        </div>

        {/* OVERVIEW TAB */}
        {tab === "OVERVIEW" && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              {[
                { label: "Homework Entries", value: hwEntries.length, icon: "📚", action: () => setTab("HOMEWORK") },
                { label: "Tests Given", value: `${testSummary.attempted}/${myTests.length}`, icon: "📝", action: () => setTab("TESTS") },
                { label: "Fees Paid", value: paidFeesCount, icon: "✅", action: () => setTab("FEES") },
                { label: "Fees Pending", value: pendingFeesCount, icon: "⏳", action: () => setTab("FEES") },
              ].map((stat) => (
                <button
                  key={stat.label}
                  type="button"
                  onClick={stat.action}
                  className="bg-white rounded-2xl p-4 shadow-sm border border-slate-100 flex items-center gap-3 text-left active:scale-98 transition cursor-pointer"
                >
                  <span className="text-2xl">{stat.icon}</span>
                  <div>
                    <p className="font-black text-slate-800 text-lg leading-tight">{stat.value}</p>
                    <p className="text-[11px] text-slate-400 font-semibold">{stat.label}</p>
                  </div>
                </button>
              ))}
            </div>

            {/* Coaching Info */}
            {(coaching?.address || coaching?.phone || coaching?.tagline || batches.length > 0) && (
              <div className="bg-white rounded-2xl p-4 shadow-sm border border-slate-100 space-y-2.5">
                <h3 className="font-black text-slate-700 text-sm flex items-center gap-1.5">
                  <Users size={14} style={{ color: accent }} /> Coaching Details
                </h3>
                {coaching?.tagline && <p className="text-xs text-slate-600">{coaching.tagline}</p>}
                {coaching?.address && (
                  <p className="text-xs text-slate-500 flex items-center gap-1.5">
                    <MapPin size={12} className="text-slate-400 shrink-0" />
                    <span>{coaching.address}</span>
                  </p>
                )}
                {coaching?.phone && (
                  <p className="text-xs text-slate-500 flex items-center gap-1.5">
                    <Phone size={12} className="text-slate-400 shrink-0" />
                    <span>{coaching.phone}</span>
                  </p>
                )}
                {batches.length > 0 && (
                  <div className="pt-2 border-t border-slate-100">
                    <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1.5">
                      Available Batches
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {batches.map((b) => (
                        <span
                          key={b.id}
                          className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700"
                        >
                          {b.name} {b.section ? `(${b.section})` : ""}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Quick Homework CTA */}
            <button
              type="button"
              onClick={() => setOpenHomework(true)}
              className="w-full py-3.5 px-4 rounded-2xl text-white font-black text-sm shadow-md flex items-center justify-center gap-2 active:scale-98 transition cursor-pointer"
              style={{ background: accent }}
            >
              <BookOpen size={16} />
              <span>Daily Coaching Homework Kholein ({hwEntries.length})</span>
              <ChevronRight size={16} />
            </button>
          </div>
        )}

        {/* HOMEWORK TAB */}
        {tab === "HOMEWORK" && (
          <div className="space-y-3">
            {hwEntries.length === 0 ? (
              <div className="bg-white rounded-2xl p-8 text-center border border-slate-100">
                <p className="text-4xl mb-2">📭</p>
                <p className="text-sm font-bold text-slate-600">Abhi koi coaching homework nahi aaya</p>
                <p className="text-xs text-slate-400 mt-1">Teacher jab homework add karenge to yahan dikhega.</p>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setOpenHomework(true)}
                  className="w-full py-3 px-4 rounded-2xl text-white font-black text-xs shadow-sm flex items-center justify-center gap-2 cursor-pointer"
                  style={{ background: accent }}
                >
                  <BookOpen size={14} />
                  <span>Full Homework & Notes Reader Kholein</span>
                  <ChevronRight size={14} />
                </button>
                {hwEntries.map((entry: any) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => setOpenHomework(true)}
                    className="w-full bg-white rounded-2xl p-4 shadow-sm border border-slate-100 flex items-center gap-3 text-left cursor-pointer active:scale-99 transition"
                  >
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                      style={{ background: `${accent}15`, color: accent }}
                    >
                      <Calendar size={16} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-black text-sm text-slate-800">{entry.date}</p>
                      <p className="text-[11px] text-slate-400 truncate">
                        Tap to view notes, PDFs & MCQs
                      </p>
                    </div>
                    <ChevronRight size={16} style={{ color: accent }} />
                  </button>
                ))}
              </>
            )}
          </div>
        )}

        {/* FEES TAB */}
        {tab === "FEES" && (
          <div className="space-y-2.5">
            {myFees.length === 0 ? (
              <div className="bg-white rounded-2xl p-8 text-center border border-slate-100">
                <p className="text-4xl mb-2">💰</p>
                <p className="text-sm font-bold text-slate-600">Abhi koi fee record nahi hai</p>
                <p className="text-xs text-slate-400 mt-1">
                  Coaching admin jab aapki monthly fee generate karega, to yahan paid/pending status dikhega.
                </p>
              </div>
            ) : (
              myFees.map((f) => (
                <div
                  key={f.id}
                  className="bg-white rounded-2xl p-4 shadow-sm border border-slate-100 flex items-center gap-3"
                >
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      f.paid ? "bg-emerald-50 text-emerald-600" : "bg-amber-50 text-amber-600"
                    }`}
                  >
                    {f.paid ? <CheckCircle size={18} /> : <Clock size={18} />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-black text-sm text-slate-800">{fmtMonth(f.month)}</p>
                    <p className="text-[11px] text-slate-400">
                      ₹{(f.amount || 0).toLocaleString()}
                      {f.paidDate ? ` • Paid on ${f.paidDate}` : ""}
                      {f.receiptNo ? ` • Receipt #${f.receiptNo}` : ""}
                    </p>
                  </div>
                  <span
                    className={`text-[10px] font-black px-2.5 py-1 rounded-full ${
                      f.paid ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"
                    }`}
                  >
                    {f.paid ? "PAID" : "PENDING"}
                  </span>
                </div>
              ))
            )}
          </div>
        )}

        {/* TESTS TAB */}
        {tab === "TESTS" && (
          <div className="space-y-2.5">
            {myTests.length === 0 ? (
              <div className="bg-white rounded-2xl p-8 text-center border border-slate-100">
                <p className="text-4xl mb-2">📝</p>
                <p className="text-sm font-bold text-slate-600">Abhi koi coaching test nahi hai</p>
                <p className="text-xs text-slate-400 mt-1">
                  Coaching tests aur unke marks yahan show honge.
                </p>
              </div>
            ) : (
              myTests.map((t) => {
                const res = matchedStudent
                  ? t.results?.find((r) => r.studentId === matchedStudent.id)
                  : null;
                const ranked = [...(t.results || [])]
                  .filter((r) => !r.absent && r.marks !== null && r.marks !== undefined)
                  .sort((a, b) => (b.marks || 0) - (a.marks || 0));
                const rankIdx = res && !res.absent ? ranked.findIndex((r) => r.studentId === res.studentId) : -1;
                const pct =
                  res && !res.absent && res.marks !== null && t.maxMarks
                    ? Math.round((res.marks / t.maxMarks) * 100)
                    : null;

                return (
                  <div
                    key={t.id}
                    className="bg-white rounded-2xl p-4 shadow-sm border border-slate-100 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-indigo-50 text-indigo-600">
                          {t.testNo || "Test"}
                        </span>
                        <h4 className="font-black text-sm text-slate-800 mt-1">{t.title}</h4>
                        <p className="text-[11px] text-slate-400">
                          {t.date}
                          {t.subject ? ` • ${t.subject}` : ""} • Max Marks: {t.maxMarks}
                        </p>
                      </div>
                      {res ? (
                        res.absent ? (
                          <span className="text-[10px] font-black px-2.5 py-1 rounded-full bg-red-50 text-red-600">
                            ABSENT
                          </span>
                        ) : (
                          <div className="text-right">
                            <p className="text-base font-black text-indigo-600">
                              {res.marks ?? "—"}/{t.maxMarks}
                            </p>
                            <p className="text-[10px] font-bold text-slate-400">
                              {pct !== null ? `${pct}% • Grade ${getGrade(res.marks, t.maxMarks)}` : "Pending"}
                            </p>
                          </div>
                        )
                      ) : (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">
                          Marks Pending
                        </span>
                      )}
                    </div>
                    {rankIdx >= 0 && (
                      <div className="pt-2 border-t border-slate-100 flex items-center gap-1.5 text-[11px] font-bold text-amber-600">
                        <Award size={13} />
                        <span>
                          Batch Rank #{rankIdx + 1} out of {ranked.length} students
                        </span>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Homework Detail Modal */}
      {openHomework && (
        <CoachingDetailView
          coaching={{
            id: coachingId,
            name: displayName,
            emoji: displayEmoji,
            entries: rtdbMeta?.entries || {},
          }}
          onClose={() => setOpenHomework(false)}
          tierTheme={{ primary: accent }}
          user={{ id: studentUid, name: studentName, coachingId }}
        />
      )}
    </div>
  );
};
