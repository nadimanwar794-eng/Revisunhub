// @ts-nocheck
import React, { useEffect, useMemo, useState } from "react";
import { ref, onValue, off } from "firebase/database";
import { rtdb } from "../../firebase";
import { subscribeToCoaching } from "../../coaching-firebase";
import type { CoachingCentre } from "../../coaching-types";
import type {
  CoachingBatch,
  CoachingFeeRecord,
  CoachingStudent,
  CoachingTest,
} from "../CoachingManager";
import {
  BookOpen,
  Calendar,
  ChevronRight,
  ClipboardList,
  Globe,
  IndianRupee,
  MapPin,
  RefreshCw,
  Shield,
  Users,
} from "lucide-react";

interface Props {
  coachingId?: string | null;
  coachingName?: string | null;
  externalAppUrl?: string | null;
  studentUid?: string;
  studentEmail?: string;
  studentPhone?: string;
  isCoachingAdmin?: boolean;
  onOpen: () => void;
  onChangeCoaching?: () => void;
  cardStyle?: React.CSSProperties;
  themePrimary?: string;
  themeBtnGrad?: string;
  themeChipBg?: string;
  themeChipBorder?: string;
  themeChipText?: string;
  isDarkMode?: boolean;
}

const currentMonthStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

export const CoachingHomeCard: React.FC<Props> = ({
  coachingId,
  coachingName,
  externalAppUrl,
  studentUid,
  studentEmail,
  studentPhone,
  isCoachingAdmin = false,
  onOpen,
  onChangeCoaching,
  cardStyle,
  themePrimary = "#6366f1",
  themeBtnGrad,
  themeChipBg,
  themeChipBorder,
  themeChipText,
  isDarkMode = false,
}) => {
  const [coaching, setCoaching] = useState<CoachingCentre | null>(null);
  const [batches, setBatches] = useState<CoachingBatch[]>([]);
  const [students, setStudents] = useState<CoachingStudent[]>([]);
  const [fees, setFees] = useState<CoachingFeeRecord[]>([]);
  const [tests, setTests] = useState<CoachingTest[]>([]);
  const [hwCount, setHwCount] = useState<number>(0);
  const [rtdbName, setRtdbName] = useState<string>("");
  const [rtdbEmoji, setRtdbEmoji] = useState<string>("");

  useEffect(() => {
    if (!coachingId) return;
    const unsub = subscribeToCoaching(coachingId, (c) => setCoaching(c));
    return () => unsub();
  }, [coachingId]);

  useEffect(() => {
    if (!coachingId) return;
    const fb = `coaching_manager/${coachingId}`;
    const listeners: Array<() => void> = [];

    const watch = (path: string, setter: (list: any[]) => void) => {
      const r = ref(rtdb, `${fb}/${path}`);
      const cb = onValue(r, (snap) => {
        setter(snap.exists() ? Object.values(snap.val() || {}) : []);
      });
      listeners.push(() => off(r, "value", cb));
    };

    watch("batches", setBatches);
    watch("students", setStudents);
    watch("fees", setFees);
    watch("tests", setTests);

    const rHw = ref(rtdb, `coaching_homework/${coachingId}`);
    const cbHw = onValue(rHw, (snap) => {
      if (!snap.exists()) {
        setHwCount(0);
        return;
      }
      const val = snap.val() || {};
      if (val.name) setRtdbName(val.name);
      if (val.emoji) setRtdbEmoji(val.emoji);
      setHwCount(Object.keys(val.entries || {}).length);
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

  const thisMonthFee = useMemo(() => {
    if (!matchedStudent) return null;
    const month = currentMonthStr();
    return fees.find((f) => f.studentId === matchedStudent.id && f.month === month) || null;
  }, [fees, matchedStudent]);

  const studentTestsCount = useMemo(() => {
    if (!matchedStudent) return tests.length;
    return tests.filter(
      (t) =>
        (!matchedStudent.batchId || t.batchId === matchedStudent.batchId) ||
        t.results?.some((r) => r.studentId === matchedStudent.id)
    ).length;
  }, [tests, matchedStudent]);

  const resolvedExternalUrl = externalAppUrl || coaching?.externalAppUrl || "";
  const isExternalCoaching = Boolean(
    resolvedExternalUrl || coaching?.coachingMode === "EXTERNAL_APP"
  );
  const externalHost = useMemo(() => {
    if (!resolvedExternalUrl) return "";
    try {
      return new URL(resolvedExternalUrl).hostname.replace(/^www\./, "");
    } catch {
      return resolvedExternalUrl;
    }
  }, [resolvedExternalUrl]);

  const displayName = coaching?.name || coachingName || rtdbName || "My Coaching";
  const displayEmoji = coaching?.emoji || rtdbEmoji || (isExternalCoaching ? "🌐" : "🏫");
  const accent = coaching?.bannerColor || themePrimary || "#6366f1";
  const btnBg = themeBtnGrad || `linear-gradient(135deg, ${accent}, ${themePrimary})`;
  const chipBg = themeChipBg || (isDarkMode ? "rgba(255,255,255,0.08)" : `${accent}12`);
  const chipBdr = themeChipBorder || (isDarkMode ? "rgba(255,255,255,0.14)" : `${accent}25`);
  const chipTxt = themeChipText || (isDarkMode ? "#e2e8f0" : "#1e293b");

  if (!coachingId && !resolvedExternalUrl && !isCoachingAdmin) return null;

  return (
    <div id="home-coaching-card" className="space-y-2">
      <div className="flex items-center gap-2 mb-1">
        <span
          className="flex-1 h-px"
          style={{ background: isDarkMode ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)" }}
        />
        <span
          className="text-[10px] font-black uppercase tracking-widest"
          style={{ color: isDarkMode ? "#94a3b8" : "#64748b" }}
        >
          My Coaching Institute
        </span>
        <span
          className="flex-1 h-px"
          style={{ background: isDarkMode ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)" }}
        />
      </div>

      <div
        className="nst-card-animated w-full relative overflow-hidden rounded-2xl p-4 text-left transition-all"
        style={
          cardStyle || {
            background: isDarkMode ? "#0f172a" : "#ffffff",
            border: `2px solid ${accent}`,
          }
        }
      >
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 shadow-xs text-2xl"
                style={{ background: `${accent}18`, border: `1px solid ${accent}35` }}
              >
                {displayEmoji}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider"
                    style={{
                      background: `${accent}18`,
                      color: accent,
                      border: `1px solid ${accent}35`,
                    }}
                  >
                    {isCoachingAdmin ? "Coaching Admin" : "My Coaching"}
                  </span>
                  {matchedStudent?.rollNo && (
                    <span
                      className="px-2 py-0.5 rounded-full text-[9px] font-black"
                      style={{ background: chipBg, color: chipTxt, border: `1px solid ${chipBdr}` }}
                    >
                      Roll #{matchedStudent.rollNo}
                    </span>
                  )}
                </div>
                <h4
                  className="text-base font-black leading-tight truncate mt-1"
                  style={{ color: isDarkMode ? "#f8fafc" : "#1e293b" }}
                >
                  {displayName}
                </h4>
                <p
                  className="text-[11px] mt-0.5 font-medium truncate flex items-center gap-1"
                  style={{ color: isDarkMode ? "#94a3b8" : "#64748b" }}
                >
                  {coaching?.tagline ||
                    (isExternalCoaching ? (
                      <>
                        <Globe size={10} className="shrink-0" />
                        <span>App ke andar direct khulega{externalHost ? ` · ${externalHost}` : ""}</span>
                      </>
                    ) : coaching?.address ? (
                      <>
                        <MapPin size={10} className="shrink-0" />
                        <span>{coaching.address}</span>
                      </>
                    ) : isCoachingAdmin ? (
                      "Manage batches, students, fees, tests & homework"
                    ) : (
                      "Homework, batch details, fees & test results"
                    ))}
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
            {isCoachingAdmin ? (
              <>
                <span className="px-2 py-0.5 rounded-lg flex items-center gap-1" style={{ background: chipBg, border: `1px solid ${chipBdr}`, color: chipTxt }}>
                  <Users size={10} /> {students.length} Students
                </span>
                <span className="px-2 py-0.5 rounded-lg flex items-center gap-1" style={{ background: chipBg, border: `1px solid ${chipBdr}`, color: chipTxt }}>
                  <BookOpen size={10} /> {hwCount} Homework
                </span>
                <span className="px-2 py-0.5 rounded-lg flex items-center gap-1" style={{ background: chipBg, border: `1px solid ${chipBdr}`, color: chipTxt }}>
                  <ClipboardList size={10} /> {tests.length} Tests
                </span>
              </>
            ) : isExternalCoaching ? (
              <>
                <span className="px-2 py-0.5 rounded-lg flex items-center gap-1" style={{ background: chipBg, border: `1px solid ${chipBdr}`, color: chipTxt }}>
                  <Globe size={10} /> External Coaching App
                </span>
                {externalHost && (
                  <span className="px-2 py-0.5 rounded-lg flex items-center gap-1 max-w-[200px] truncate" style={{ background: chipBg, border: `1px solid ${chipBdr}`, color: chipTxt }}>
                    {externalHost}
                  </span>
                )}
              </>
            ) : (
              <>
                <span className="px-2 py-0.5 rounded-lg flex items-center gap-1" style={{ background: chipBg, border: `1px solid ${chipBdr}`, color: chipTxt }}>
                  <Shield size={10} /> {studentBatch ? studentBatch.name : "Enrolled"}
                </span>
                <span className="px-2 py-0.5 rounded-lg flex items-center gap-1" style={{ background: chipBg, border: `1px solid ${chipBdr}`, color: chipTxt }}>
                  <BookOpen size={10} /> {hwCount} Homework
                </span>
                <span className="px-2 py-0.5 rounded-lg flex items-center gap-1" style={{ background: chipBg, border: `1px solid ${chipBdr}`, color: chipTxt }}>
                  <ClipboardList size={10} /> {studentTestsCount} Tests
                </span>
                {thisMonthFee && (
                  <span
                    className="px-2 py-0.5 rounded-lg flex items-center gap-1"
                    style={{
                      background: thisMonthFee.paid ? "rgba(16,185,129,0.14)" : "rgba(245,158,11,0.15)",
                      border: `1px solid ${thisMonthFee.paid ? "rgba(16,185,129,0.35)" : "rgba(245,158,11,0.35)"}`,
                      color: thisMonthFee.paid ? "#10b981" : "#f59e0b",
                    }}
                  >
                    <IndianRupee size={10} /> {thisMonthFee.paid ? "Fee Paid" : "Fee Pending"}
                  </span>
                )}
                {!thisMonthFee && matchedStudent && (
                  <span className="px-2 py-0.5 rounded-lg flex items-center gap-1" style={{ background: chipBg, border: `1px solid ${chipBdr}`, color: chipTxt }}>
                    <Calendar size={10} /> Profile Active
                  </span>
                )}
              </>
            )}
          </div>
        </div>

        <div
          className="mt-3.5 pt-2.5 border-t flex items-center gap-2"
          style={{ borderColor: isDarkMode ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)" }}
        >
          <button
            type="button"
            onClick={onOpen}
            className="flex-1 py-2.5 px-4 rounded-xl text-xs font-black shadow-md flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-98"
            style={{
              background: btnBg,
              color: "#ffffff",
              boxShadow: `0 4px 14px ${accent}35`,
            }}
          >
            <span>
              {isCoachingAdmin
                ? "Manage Coaching"
                : isExternalCoaching
                ? "Open Coaching App"
                : "Open Coaching & My Data"}
            </span>
            <ChevronRight size={14} />
          </button>
          {!isCoachingAdmin && onChangeCoaching && (
            <button
              type="button"
              onClick={onChangeCoaching}
              className="px-3.5 py-2.5 rounded-xl text-xs font-bold border flex items-center gap-1 cursor-pointer active:scale-95 transition-all"
              style={{
                background: isDarkMode ? "rgba(255,255,255,0.06)" : "#f8fafc",
                borderColor: isDarkMode ? "rgba(255,255,255,0.12)" : "#e2e8f0",
                color: isDarkMode ? "#cbd5e1" : "#475569",
              }}
            >
              <RefreshCw size={12} />
              <span>Change</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
