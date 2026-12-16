// IIC Coaching Ecosystem — Firebase CRUD Helpers
import {
  collection, doc, setDoc, getDoc, getDocs, updateDoc, deleteDoc,
  onSnapshot, query, where
} from "firebase/firestore";
import { ref, get as rtdbGet, set as rtdbSet, update as rtdbUpdate } from "firebase/database";
import { db, rtdb } from "./firebase";
import type { CoachingCentre, CoachingUserProfile } from "./coaching-types";

const sanitize = (obj: any): any => {
  if (obj === null || obj === undefined) return null;
  if (typeof obj !== "object") return obj;
  if (Array.isArray(obj)) return obj.map(sanitize);
  const out: any = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = sanitize(v);
  }
  return out;
};

const col = (path: string) => collection(db, path);
const d = (path: string) => doc(db, path);

export const generateCoachingId = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// ── COACHING CENTRES ─────────────────────────────────────────────────────────

export const saveCoaching = async (c: CoachingCentre) => {
  await setDoc(d(`coachings/${c.id}`), sanitize(c));
};

export const getCoaching = async (id: string): Promise<CoachingCentre | null> => {
  const snap = await getDoc(d(`coachings/${id}`));
  return snap.exists() ? (snap.data() as CoachingCentre) : null;
};

export const updateCoaching = async (id: string, data: Partial<CoachingCentre>) => {
  await updateDoc(d(`coachings/${id}`), sanitize(data));
};

export const deleteCoaching = async (id: string) => {
  await deleteDoc(d(`coachings/${id}`));
};

// Active coachings list for student picker (Firestore + RTDB coaching_homework fallback)
export const getActiveCoachings = async (): Promise<{ id: string; name: string; emoji?: string }[]> => {
  const byId = new Map<string, { id: string; name: string; emoji?: string }>();
  try {
    const snap = await getDocs(col('coachings'));
    snap.docs
      .map(d => d.data() as CoachingCentre)
      .filter(c => c && !c.locked && c.active !== false && c.subscription?.status !== 'suspended')
      .forEach(c => {
        if (c.id && c.name) {
          byId.set(c.id, { id: c.id, name: c.name, emoji: c.emoji });
        }
      });
  } catch (err) {
    console.warn("[coaching-firebase] Firestore getActiveCoachings failed:", err);
  }

  try {
    const hwSnap = await rtdbGet(ref(rtdb, 'coaching_homework'));
    if (hwSnap.exists()) {
      const val = hwSnap.val() || {};
      Object.entries(val).forEach(([key, raw]: [string, any]) => {
        const id = raw?.id || key;
        const name = raw?.name;
        if (id && name && !byId.has(id)) {
          byId.set(id, { id, name, emoji: raw?.emoji || '🏫' });
        }
      });
    }
  } catch (err) {
    console.warn("[coaching-firebase] RTDB coaching_homework read failed:", err);
  }

  return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
};

// Build shareable coaching join link carrying coaching id + name
export const buildCoachingJoinLink = (coachingId: string, coachingName?: string): string => {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://nsta.study';
  const params = new URLSearchParams();
  params.set('coaching', coachingId);
  if (coachingName && coachingName.trim()) {
    params.set('name', coachingName.trim());
  }
  return `${origin}/?${params.toString()}`;
};

// Extract coaching id/code and optional name hint from full URL, query, hash, or raw code/id
export const parseCoachingJoinInput = (
  rawInput: string
): { idOrCode: string; nameHint?: string; isExplicitLink: boolean } | null => {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) return null;

  try {
    let urlObj: URL | null = null;
    if (/^https?:\/\//i.test(trimmed)) {
      urlObj = new URL(trimmed);
    } else if (trimmed.includes('coaching=') || trimmed.includes('joinCoaching=') || trimmed.includes('coachingId=')) {
      const normalized = trimmed.startsWith('?') || trimmed.startsWith('/') ? trimmed : `?${trimmed}`;
      urlObj = new URL(normalized, 'https://nsta.local');
    } else if (trimmed.includes('/coaching/') || trimmed.includes('/join-coaching/')) {
      const normalized = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
      urlObj = new URL(normalized, 'https://nsta.local');
    }

    if (urlObj) {
      const hashQuery = urlObj.hash && urlObj.hash.includes('=')
        ? new URLSearchParams(urlObj.hash.replace(/^#/, '').replace(/^\?/, ''))
        : null;
      const idFromParam =
        urlObj.searchParams.get('coaching') ||
        urlObj.searchParams.get('joinCoaching') ||
        urlObj.searchParams.get('coachingId') ||
        urlObj.searchParams.get('code') ||
        urlObj.searchParams.get('c') ||
        hashQuery?.get('coaching') ||
        hashQuery?.get('joinCoaching') ||
        hashQuery?.get('coachingId') ||
        '';
      const nameHint =
        urlObj.searchParams.get('name') ||
        urlObj.searchParams.get('coachingName') ||
        hashQuery?.get('name') ||
        undefined;

      if (idFromParam.trim()) {
        return {
          idOrCode: idFromParam.trim(),
          nameHint: nameHint?.trim() || undefined,
          isExplicitLink: true,
        };
      }

      const pathMatch = urlObj.pathname.match(/\/(?:coaching|join-coaching)\/([^/?#]+)/i);
      if (pathMatch?.[1]) {
        return {
          idOrCode: decodeURIComponent(pathMatch[1]).trim(),
          nameHint: nameHint?.trim() || undefined,
          isExplicitLink: true,
        };
      }
    }
  } catch {
    // Fall through to raw id/code handling
  }

  return { idOrCode: trimmed, isExplicitLink: false };
};

// Resolve a coaching by link, id, short code, or exact name from Firestore + RTDB
export const resolveCoachingByLink = async (
  rawInput: string
): Promise<{ id: string; name: string; emoji?: string }> => {
  const parsed = parseCoachingJoinInput(rawInput);
  if (!parsed || !parsed.idOrCode) {
    throw new Error('Valid coaching link dalein.');
  }

  const key = parsed.idOrCode.trim();
  const keyUpper = key.toUpperCase();
  const keyLower = key.toLowerCase();

  // 1. Try direct Firestore document by ID
  try {
    const directSnap = await getDoc(d(`coachings/${key}`));
    if (directSnap.exists()) {
      const c = directSnap.data() as CoachingCentre;
      if (c.locked) throw new Error('Yeh coaching abhi locked hai. Coaching admin se contact karein.');
      if (c.active === false || c.subscription?.status === 'suspended') {
        throw new Error('Yeh coaching abhi active nahi hai.');
      }
      return {
        id: c.id || directSnap.id,
        name: c.name || parsed.nameHint || 'My Coaching',
        emoji: c.emoji || '🏫',
      };
    }
  } catch (err: any) {
    if (err?.message?.includes('locked') || err?.message?.includes('active nahi')) throw err;
  }

  // 2. Scan Firestore coachings by id, short code, or exact coaching name
  try {
    const snap = await getDocs(col('coachings'));
    const docs = snap.docs.map(docSnap => ({ docId: docSnap.id, ...(docSnap.data() as CoachingCentre) }));
    const match = docs.find(
      c =>
        c.id === key ||
        c.docId === key ||
        (c.code || '').trim().toUpperCase() === keyUpper ||
        (c.name || '').trim().toLowerCase() === keyLower
    );
    if (match) {
      if (match.locked) throw new Error('Yeh coaching abhi locked hai. Coaching admin se contact karein.');
      if (match.active === false || match.subscription?.status === 'suspended') {
        throw new Error('Yeh coaching abhi active nahi hai.');
      }
      return {
        id: match.id || match.docId,
        name: match.name || parsed.nameHint || 'My Coaching',
        emoji: match.emoji || '🏫',
      };
    }
  } catch (err: any) {
    if (err?.message?.includes('locked') || err?.message?.includes('active nahi')) throw err;
  }

  // 3. Fallback: RTDB coaching_homework/{id} or scan by id/name
  try {
    const directRtdb = await rtdbGet(ref(rtdb, `coaching_homework/${key}`));
    if (directRtdb.exists()) {
      const val = directRtdb.val() || {};
      return {
        id: val.id || key,
        name: val.name || parsed.nameHint || 'My Coaching',
        emoji: val.emoji || '🏫',
      };
    }

    const allRtdb = await rtdbGet(ref(rtdb, 'coaching_homework'));
    if (allRtdb.exists()) {
      const val = allRtdb.val() || {};
      const entry = Object.entries(val).find(([k, raw]: [string, any]) => {
        if (!raw) return false;
        return (
          k === key ||
          raw.id === key ||
          (raw.code || '').trim().toUpperCase() === keyUpper ||
          (raw.name || '').trim().toLowerCase() === keyLower
        );
      });
      if (entry) {
        const [k, raw]: [string, any] = entry;
        return {
          id: raw?.id || k,
          name: raw?.name || parsed.nameHint || 'My Coaching',
          emoji: raw?.emoji || '🏫',
        };
      }
    }
  } catch {
    // Ignore RTDB fallback errors
  }

  throw new Error('Is link se koi coaching nahi mili. Sahi coaching link paste karein.');
};

// Sync / auto-add app student into coaching_manager/${coachingId}/students
export const syncStudentToCoachingRtdb = async (
  coachingId: string,
  student: {
    uid: string;
    name: string;
    email?: string;
    phone?: string;
    rollNo?: string;
  }
): Promise<void> => {
  if (!coachingId || !student.uid) return;
  try {
    const studentsRef = ref(rtdb, `coaching_manager/${coachingId}/students`);
    const snap = await rtdbGet(studentsRef);
    const existingMap: Record<string, any> = snap.exists() ? (snap.val() || {}) : {};
    const normEmail = (student.email || '').trim().toLowerCase();
    const normPhone = (student.phone || '').replace(/\D/g, '').slice(-10);

    const matchedEntry = Object.entries(existingMap).find(([, s]: [string, any]) => {
      if (!s) return false;
      if (s.uid === student.uid || s.id === student.uid) return true;
      if (normEmail && (s.email || '').trim().toLowerCase() === normEmail) return true;
      const sPhone = (s.phone || '').replace(/\D/g, '').slice(-10);
      if (normPhone && sPhone && sPhone === normPhone) return true;
      return false;
    });

    if (matchedEntry) {
      const [existingKey, existingStudent] = matchedEntry;
      const patch: Record<string, any> = {};
      if (!existingStudent.uid) patch.uid = student.uid;
      if (!existingStudent.email && normEmail) patch.email = normEmail;
      if (!existingStudent.phone && student.phone) patch.phone = student.phone;
      if (Object.keys(patch).length > 0) {
        await rtdbUpdate(ref(rtdb, `coaching_manager/${coachingId}/students/${existingKey}`), patch);
      }
      return;
    }

    await rtdbSet(ref(rtdb, `coaching_manager/${coachingId}/students/${student.uid}`), {
      id: student.uid,
      uid: student.uid,
      name: (student.name || 'Student').trim(),
      rollNo: (student.rollNo || '').trim(),
      batchId: '',
      monthlyFee: 0,
      fatherName: '',
      phone: (student.phone || '').trim(),
      email: normEmail,
      sessionId: '',
      admissionDate: new Date().toISOString().slice(0, 10),
      joinedViaApp: true,
    });
  } catch (err) {
    console.warn("[coaching-firebase] syncStudentToCoachingRtdb failed:", err);
  }
};

export const subscribeToAllCoachings = (
  cb: (list: CoachingCentre[]) => void,
  onError?: (err: Error) => void
) =>
  onSnapshot(
    col("coachings"),
    snap => cb(snap.docs.map(d => d.data() as CoachingCentre)),
    err => {
      console.error("[coaching-firebase] subscribeToAllCoachings error:", err);
      cb([]); // unblock loading state
      onError?.(err);
    }
  );

export const subscribeToCoaching = (id: string, cb: (c: CoachingCentre | null) => void) =>
  onSnapshot(
    d(`coachings/${id}`),
    snap => cb(snap.exists() ? (snap.data() as CoachingCentre) : null),
    err => { console.error("[coaching-firebase] subscribeToCoaching error:", err); cb(null); }
  );

// ── USER PROFILES ─────────────────────────────────────────────────────────────

export const saveCoachingUserProfile = async (profile: CoachingUserProfile) => {
  await setDoc(d(`coaching_users/${profile.uid}`), sanitize(profile));
};

export const getCoachingUserProfile = async (uid: string): Promise<CoachingUserProfile | null> => {
  const snap = await getDoc(d(`coaching_users/${uid}`));
  return snap.exists() ? (snap.data() as CoachingUserProfile) : null;
};

export const deleteCoachingUserProfile = async (uid: string) => {
  await deleteDoc(d(`coaching_users/${uid}`));
};

export const subscribeToCoachingUserProfile = (uid: string, cb: (p: CoachingUserProfile | null) => void) =>
  onSnapshot(
    d(`coaching_users/${uid}`),
    snap => cb(snap.exists() ? (snap.data() as CoachingUserProfile) : null),
    err => { console.error("[coaching-firebase] subscribeToCoachingUserProfile error:", err); cb(null); }
  );

// Assign admin to coaching by email lookup is done manually by super admin
// The admin profile is created when super admin assigns them
export const assignCoachingAdmin = async (
  coachingId: string,
  adminUid: string,
  adminName: string,
  adminEmail: string,
  role: 'COACHING_ADMIN' | 'COACHING_SUB_ADMIN' = 'COACHING_ADMIN'
) => {
  const profile: CoachingUserProfile = {
    uid: adminUid,
    coachingId,
    role,
    name: adminName,
    email: adminEmail,
    createdAt: new Date().toISOString(),
  };
  await saveCoachingUserProfile(profile);
  await updateCoaching(coachingId, { adminUid, adminEmail });
};

// Email se user dhundo (jaise school mein hota hai) — UID manually nahi dena
export const assignCoachingAdminByEmail = async (
  coachingId: string,
  email: string,
  role: 'COACHING_ADMIN' | 'COACHING_SUB_ADMIN' = 'COACHING_ADMIN'
): Promise<CoachingUserProfile> => {
  const q = query(col('users'), where('email', '==', email.trim().toLowerCase()));
  const snap = await getDocs(q);
  if (snap.empty) {
    throw new Error(`Koi user nahi mila email "${email}" se. Pehle woh IIC app mein register kare.`);
  }
  const userData = snap.docs[0].data();
  const uid: string = userData.id || snap.docs[0].id;
  if (!uid) throw new Error('User ka UID nahi mila.');

  const profile: CoachingUserProfile = {
    uid,
    coachingId,
    role,
    name: userData.name || userData.displayName || email,
    email: email.trim().toLowerCase(),
    createdAt: new Date().toISOString(),
  };
  await saveCoachingUserProfile(profile);
  await updateCoaching(coachingId, { adminUid: uid, adminEmail: email.trim().toLowerCase() });
  return profile;
};

export const removeCoachingUser = async (uid: string) => {
  await deleteCoachingUserProfile(uid);
};

// Get all members of a coaching
export const subscribeToCoachingMembers = (
  coachingId: string,
  cb: (members: CoachingUserProfile[]) => void
) =>
  onSnapshot(
    query(col("coaching_users"), where("coachingId", "==", coachingId)),
    snap => cb(snap.docs.map(d => d.data() as CoachingUserProfile)),
    err => { console.error("[coaching-firebase] subscribeToCoachingMembers error:", err); cb([]); }
  );
