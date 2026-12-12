import { supabase, sbSaveCallLog, sbSaveCallSession, sbGetCallLogsForUser } from '../supabase';
import { auth, rtdb } from '../firebase';
import { ref, set, remove, onValue } from 'firebase/database';
import { getApiUrl } from '../utils/nativeAndroid';

export type CallType = 'audio' | 'video';
export type CallStatus = 'ringing' | 'accepted' | 'rejected' | 'missed' | 'ended' | 'busy' | 'cancelled';
export type CallTransportMode = 'livekit' | 'p2p';

export interface CallSignalPayload {
  callId: string;
  roomName: string;
  callerId: string;
  callerName: string;
  callerPhoto?: string;
  calleeId?: string;
  calleeName?: string;
  calleePhoto?: string;
  groupId?: string;
  groupName?: string;
  callType: CallType;
  status: CallStatus;
  transportMode?: CallTransportMode;
  timestamp: number;
  durationSec?: number;
}

export interface CallHistoryEntry {
  id: string;
  roomName: string;
  callerId: string;
  callerName: string;
  callerPhoto?: string;
  calleeId?: string;
  calleeName?: string;
  calleePhoto?: string;
  groupId?: string;
  groupName?: string;
  callType: CallType;
  status: CallStatus;
  durationSec: number;
  createdAt: number;
}

const MAX_CALL_AGE_MS = 60 * 1000;
const CALL_HISTORY_KEY_PREFIX = 'nsta_call_history_';

export function sanitizeSignalKey(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 64);
}

export function buildDirectRoomName(userIdA: string, userIdB: string, callId: string): string {
  const pair = [sanitizeSignalKey(userIdA), sanitizeSignalKey(userIdB)].sort();
  const shortSuffix = sanitizeSignalKey(callId).slice(-12);
  return `nsta_dm_${pair[0].slice(0, 22)}_${pair[1].slice(0, 22)}_${shortSuffix}`;
}

export function buildGroupRoomName(groupId: string): string {
  return `nsta_grp_${sanitizeSignalKey(groupId).slice(0, 60)}`;
}

export function createCallId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `c_${Date.now().toString(36)}_${rand}`;
}

export function getLocalCallHistory(userId: string): CallHistoryEntry[] {
  if (!userId) return [];
  try {
    const raw = localStorage.getItem(`${CALL_HISTORY_KEY_PREFIX}${sanitizeSignalKey(userId)}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalCallHistoryEntry(userId: string, entry: CallHistoryEntry): CallHistoryEntry[] {
  if (!userId || !entry?.id) return getLocalCallHistory(userId);
  try {
    const current = getLocalCallHistory(userId);
    const map = new Map<string, CallHistoryEntry>();
    map.set(entry.id, entry);
    for (const item of current) {
      if (item?.id && !map.has(item.id)) map.set(item.id, item);
    }
    const sorted = Array.from(map.values())
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      .slice(0, 50);
    localStorage.setItem(`${CALL_HISTORY_KEY_PREFIX}${sanitizeSignalKey(userId)}`, JSON.stringify(sorted));
    return sorted;
  } catch {
    return [];
  }
}

export function clearLocalCallHistory(userId: string): void {
  if (!userId) return;
  try {
    localStorage.removeItem(`${CALL_HISTORY_KEY_PREFIX}${sanitizeSignalKey(userId)}`);
  } catch {}
}

export async function fetchCallHistory(userIds: string[]): Promise<CallHistoryEntry[]> {
  const cleanIds = Array.from(new Set(userIds.map((id) => String(id || '').trim()).filter(Boolean)));
  const primaryId = cleanIds[0] || '';
  const local = primaryId ? getLocalCallHistory(primaryId) : [];

  try {
    const remote = await sbGetCallLogsForUser(cleanIds, 40);
    if (!remote || remote.length === 0) return local;

    const merged = new Map<string, CallHistoryEntry>();
    for (const r of remote) {
      merged.set(r.id, {
        id: r.id,
        roomName: r.room_name,
        callerId: r.caller_id,
        callerName: r.caller_name || 'Student',
        callerPhoto: r.caller_photo || undefined,
        calleeId: r.callee_id || undefined,
        calleeName: r.callee_name || undefined,
        groupId: r.group_id || undefined,
        groupName: r.group_name || undefined,
        callType: r.call_type === 'video' ? 'video' : 'audio',
        status: (r.status as CallStatus) || 'ended',
        durationSec: Number(r.duration_sec || 0),
        createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now(),
      });
    }
    for (const l of local) {
      if (l?.id && !merged.has(l.id)) merged.set(l.id, l);
    }
    return Array.from(merged.values())
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      .slice(0, 50);
  } catch {
    return local;
  }
}

export async function persistCallLog(userId: string, payload: CallSignalPayload): Promise<CallHistoryEntry[]> {
  const entry: CallHistoryEntry = {
    id: payload.callId,
    roomName: payload.roomName,
    callerId: payload.callerId,
    callerName: payload.callerName,
    callerPhoto: payload.callerPhoto,
    calleeId: payload.calleeId,
    calleeName: payload.calleeName,
    calleePhoto: payload.calleePhoto,
    groupId: payload.groupId,
    groupName: payload.groupName,
    callType: payload.callType,
    status: payload.status,
    durationSec: Math.max(0, Math.floor(Number(payload.durationSec || 0))),
    createdAt: payload.timestamp || Date.now(),
  };

  const nextList = saveLocalCallHistoryEntry(userId, entry);

  void sbSaveCallSession({
    id: payload.callId,
    room_name: payload.roomName,
    caller_id: payload.callerId,
    caller_name: payload.callerName,
    caller_photo: payload.callerPhoto || null,
    callee_id: payload.calleeId || null,
    callee_name: payload.calleeName || null,
    group_id: payload.groupId || null,
    group_name: payload.groupName || null,
    call_type: payload.callType,
    status: payload.status,
  }).catch(() => {});

  if (payload.status !== 'ringing') {
    void sbSaveCallLog({
      id: payload.callId,
      room_name: payload.roomName,
      caller_id: payload.callerId,
      caller_name: payload.callerName,
      callee_id: payload.calleeId || null,
      callee_name: payload.calleeName || null,
      group_id: payload.groupId || null,
      group_name: payload.groupName || null,
      call_type: payload.callType,
      status: payload.status,
      duration_sec: entry.durationSec,
      created_at: new Date(entry.createdAt).toISOString(),
      ended_at: new Date().toISOString(),
    }).catch(() => {});
  }

  return nextList;
}

/**
 * Sends a real-time call signal over Supabase Realtime Broadcast (sub-200ms)
 * and mirrors transient ringing notifications to RTDB call_signals/{targetId}.
 */
export async function sendCallSignalToTargets(
  targetUserIds: string[],
  payload: CallSignalPayload
): Promise<void> {
  const cleanTargets = Array.from(
    new Set(targetUserIds.map((id) => sanitizeSignalKey(id)).filter((id) => id.length > 0))
  );

  // Persist initial session row in Supabase if ringing
  if (payload.status === 'ringing') {
    void sbSaveCallSession({
      id: payload.callId,
      room_name: payload.roomName,
      caller_id: payload.callerId,
      caller_name: payload.callerName,
      caller_photo: payload.callerPhoto || null,
      callee_id: payload.calleeId || null,
      callee_name: payload.calleeName || null,
      group_id: payload.groupId || null,
      group_name: payload.groupName || null,
      call_type: payload.callType,
      status: payload.status,
    }).catch(() => {});
  }

  // 1. Supabase Realtime Broadcast on target user channels + shared call room channel
  if (supabase) {
    const channelNames = new Set<string>();
    for (const tid of cleanTargets) {
      channelNames.add(`nsta-call-user:${tid}`);
    }
    if (payload.callId) {
      channelNames.add(`nsta-call-room:${sanitizeSignalKey(payload.callId)}`);
    }

    await Promise.all(
      Array.from(channelNames).map(async (chName) => {
        const ch = supabase!.channel(chName, {
          config: { broadcast: { self: false, ack: false } },
        });
        try {
          await new Promise<void>((resolve) => {
            const timeout = window.setTimeout(resolve, 1400);
            ch.subscribe((status) => {
              if (status === 'SUBSCRIBED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
                window.clearTimeout(timeout);
                resolve();
              }
            });
          });
          await ch.send({
            type: 'broadcast',
            event: 'call_signal',
            payload,
          });
        } catch {
          // Best-effort broadcast
        } finally {
          try {
            await supabase!.removeChannel(ch);
          } catch {}
        }
      })
    );
  }

  // 2. Firebase RTDB transient fallback (ensures delivery even across slow mobile switches)
  if (rtdb) {
    await Promise.all(
      cleanTargets.map(async (tid) => {
        try {
          const signalRef = ref(rtdb, `call_signals/${tid}`);
          if (payload.status === 'ringing') {
            await set(signalRef, payload);
          } else {
            await set(signalRef, payload);
            window.setTimeout(() => {
              remove(signalRef).catch(() => {});
            }, 3500);
          }
        } catch {
          // Ignore RTDB rule denial cleanly
        }
      })
    );
  }
}

export async function clearRtdbCallSignalForUser(userIds: string[]): Promise<void> {
  if (!rtdb) return;
  const cleanIds = Array.from(new Set(userIds.map((id) => sanitizeSignalKey(id)).filter(Boolean)));
  await Promise.all(
    cleanIds.map((id) => remove(ref(rtdb, `call_signals/${id}`)).catch(() => {}))
  );
}

/**
 * Subscribes to incoming/updated call signals on all of the current user's ID aliases
 * using Supabase Realtime Broadcast + RTDB mirror fallback.
 */
export function subscribeToIncomingCalls(
  userIds: string[],
  onSignal: (signal: CallSignalPayload) => void
): () => void {
  const cleanIds = Array.from(
    new Set(userIds.map((id) => sanitizeSignalKey(id)).filter((id) => id.length > 0))
  );
  if (cleanIds.length === 0) return () => {};

  const seenKeyTimestamps = new Map<string, number>();
  const dispatch = (raw: any) => {
    if (!raw || typeof raw !== 'object' || !raw.callId || !raw.roomName) return;
    const age = Date.now() - Number(raw.timestamp || 0);
    if (raw.status === 'ringing' && age > MAX_CALL_AGE_MS) return;

    const dedupeKey = `${raw.callId}_${raw.status}_${raw.timestamp || 0}`;
    if (seenKeyTimestamps.has(dedupeKey)) return;
    seenKeyTimestamps.set(dedupeKey, Date.now());
    if (seenKeyTimestamps.size > 100) {
      const oldest = seenKeyTimestamps.keys().next().value;
      if (oldest) seenKeyTimestamps.delete(oldest);
    }
    onSignal(raw as CallSignalPayload);
  };

  const unsubscribers: Array<() => void> = [];

  if (supabase) {
    for (const id of cleanIds) {
      const ch = supabase.channel(`nsta-call-user:${id}`, {
        config: { broadcast: { self: false } },
      });
      ch.on('broadcast', { event: 'call_signal' }, ({ payload }) => {
        dispatch(payload);
      }).subscribe();
      unsubscribers.push(() => {
        try {
          void supabase!.removeChannel(ch);
        } catch {}
      });
    }
  }

  if (rtdb) {
    for (const id of cleanIds) {
      try {
        const sigRef = ref(rtdb, `call_signals/${id}`);
        const unsub = onValue(
          sigRef,
          (snap) => {
            if (snap.exists()) dispatch(snap.val());
          },
          () => {}
        );
        unsubscribers.push(unsub);
      } catch {}
    }
  }

  return () => {
    for (const unsub of unsubscribers) {
      try {
        unsub();
      } catch {}
    }
  };
}

/**
 * Subscribes directly to a specific callId's Supabase Realtime room channel
 * so caller & callee immediately see accept / reject / cancel / end events.
 */
export function subscribeToCallRoomEvents(
  callId: string,
  onSignal: (signal: CallSignalPayload) => void
): () => void {
  if (!supabase || !callId) return () => {};
  const ch = supabase.channel(`nsta-call-room:${sanitizeSignalKey(callId)}`, {
    config: { broadcast: { self: false } },
  });
  ch.on('broadcast', { event: 'call_signal' }, ({ payload }) => {
    if (payload && payload.callId === callId) {
      onSignal(payload as CallSignalPayload);
    }
  }).subscribe();

  return () => {
    try {
      void supabase!.removeChannel(ch);
    } catch {}
  };
}

export async function requestLiveKitJoinToken(params: {
  roomName: string;
  participantId: string;
  participantName: string;
  callType: CallType;
}): Promise<{ ok: boolean; token?: string; url?: string; code?: string; message?: string }> {
  let idToken = '';
  try {
    if (auth?.currentUser) {
      idToken = await auth.currentUser.getIdToken();
    }
  } catch {}

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (idToken) headers.Authorization = `Bearer ${idToken}`;

  let resp: Response;
  try {
    resp = await fetch(getApiUrl('/api/call/token'), {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
  } catch {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      message: 'Call server se connection nahi ban pa raha. Internet check karein.',
    };
  }

  const data = await resp.json().catch(() => ({ ok: false, message: 'Server response error.' }));
  if (!resp.ok || !data?.ok || !data?.token || !data?.url) {
    return {
      ok: false,
      code: data?.code,
      message: data?.message || 'LiveKit call token nahi mil saka.',
    };
  }

  return {
    ok: true,
    token: String(data.token),
    url: String(data.url),
  };
}

let _cachedLiveKitConfigured: boolean | null = null;
let _cachedLiveKitCheckedAt = 0;

export async function checkLiveKitConfigured(forceRefresh = false): Promise<boolean> {
  const now = Date.now();
  if (!forceRefresh && _cachedLiveKitConfigured !== null && now - _cachedLiveKitCheckedAt < 120_000) {
    return _cachedLiveKitConfigured;
  }
  try {
    const resp = await fetch(getApiUrl('/api/call/status'), { method: 'GET' });
    const data = await resp.json().catch(() => null);
    _cachedLiveKitConfigured = Boolean(resp.ok && data?.configured);
    _cachedLiveKitCheckedAt = now;
    return _cachedLiveKitConfigured;
  } catch {
    _cachedLiveKitConfigured = false;
    _cachedLiveKitCheckedAt = now;
    return false;
  }
}

// ── Zero-Config WebRTC P2P Signaling (Works without LiveKit keys or SQL) ───
export const P2P_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export interface WebRtcSignalMessage {
  type: 'presence' | 'offer' | 'answer' | 'ice' | 'media_state' | 'bye';
  roomName: string;
  fromId: string;
  fromName: string;
  targetId?: string;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  micMuted?: boolean;
  camOn?: boolean;
  timestamp: number;
}

export function createWebRtcRoomChannel(
  roomName: string,
  myId: string,
  onMessage: (msg: WebRtcSignalMessage) => void
): {
  send: (msg: Omit<WebRtcSignalMessage, 'roomName' | 'timestamp'>) => Promise<void>;
  close: () => void;
} {
  const cleanRoom = sanitizeSignalKey(roomName);
  const cleanSelf = sanitizeSignalKey(myId);
  const dedupe = new Set<string>();
  let closed = false;
  let subscribed = false;
  const pendingSendQueue: WebRtcSignalMessage[] = [];

  const handleIncoming = (raw: any) => {
    if (closed || !raw || typeof raw !== 'object') return;
    if (!raw.fromId || raw.fromId === myId || sanitizeSignalKey(raw.fromId) === cleanSelf) return;
    if (raw.targetId && raw.targetId !== myId && sanitizeSignalKey(raw.targetId) !== cleanSelf) {
      return;
    }
    const sigKey = `${raw.type}_${raw.fromId}_${raw.timestamp || 0}_${
      raw.candidate?.candidate?.slice(0, 24) || raw.sdp?.type || ''
    }`;
    if (dedupe.has(sigKey)) return;
    dedupe.add(sigKey);
    if (dedupe.size > 250) {
      const first = dedupe.values().next().value;
      if (first) dedupe.delete(first);
    }
    onMessage(raw as WebRtcSignalMessage);
  };

  let sbChannel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
  if (supabase && cleanRoom) {
    sbChannel = supabase.channel(`nsta-webrtc:${cleanRoom}`, {
      config: { broadcast: { self: false, ack: false } },
    });
    sbChannel
      .on('broadcast', { event: 'webrtc_signal' }, ({ payload }) => {
        handleIncoming(payload);
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          subscribed = true;
          while (pendingSendQueue.length > 0 && sbChannel && !closed) {
            const queued = pendingSendQueue.shift();
            if (queued) {
              void sbChannel.send({ type: 'broadcast', event: 'webrtc_signal', payload: queued });
            }
          }
        }
      });
  }

  // Firebase RTDB lightweight fallback if Supabase client isn't available
  let rtdbRoomUnsub: (() => void) | null = null;
  let rtdbSelfUnsub: (() => void) | null = null;
  if (!supabase && rtdb && cleanRoom && cleanSelf) {
    try {
      const handleSnap = (snap: any) => {
        if (!snap.exists()) return;
        const val = snap.val();
        if (val && typeof val === 'object') {
          Object.values(val).forEach((entry) => handleIncoming(entry));
        }
      };
      rtdbSelfUnsub = onValue(ref(rtdb, `call_webrtc/${cleanRoom}/${cleanSelf}`), handleSnap, () => {});
      rtdbRoomUnsub = onValue(ref(rtdb, `call_webrtc/${cleanRoom}/_room`), handleSnap, () => {});
    } catch {}
  }

  const send = async (partial: Omit<WebRtcSignalMessage, 'roomName' | 'timestamp'>) => {
    if (closed) return;
    const msg: WebRtcSignalMessage = {
      ...partial,
      roomName,
      timestamp: Date.now() + Math.random(),
    };

    if (sbChannel) {
      if (!subscribed) {
        pendingSendQueue.push(msg);
      } else {
        try {
          await sbChannel.send({
            type: 'broadcast',
            event: 'webrtc_signal',
            payload: msg,
          });
        } catch {}
      }
      return;
    }

    if (rtdb && cleanRoom) {
      try {
        const cleanTarget = partial.targetId ? sanitizeSignalKey(partial.targetId) : '_room';
        const msgKey = `${Math.floor(Date.now())}_${Math.random().toString(36).slice(2, 7)}`;
        const msgRef = ref(rtdb, `call_webrtc/${cleanRoom}/${cleanTarget}/${msgKey}`);
        await set(msgRef, msg);
        window.setTimeout(() => {
          remove(msgRef).catch(() => {});
        }, 12_000);
      } catch {}
    }
  };

  const close = () => {
    closed = true;
    pendingSendQueue.length = 0;
    if (sbChannel && supabase) {
      try {
        void supabase.removeChannel(sbChannel);
      } catch {}
      sbChannel = null;
    }
    if (rtdbSelfUnsub) {
      try {
        rtdbSelfUnsub();
      } catch {}
      rtdbSelfUnsub = null;
    }
    if (rtdbRoomUnsub) {
      try {
        rtdbRoomUnsub();
      } catch {}
      rtdbRoomUnsub = null;
    }
    if (!supabase && rtdb && cleanRoom && cleanSelf) {
      remove(ref(rtdb, `call_webrtc/${cleanRoom}/${cleanSelf}`)).catch(() => {});
    }
  };

  return { send, close };
}

// ── Synthesized Ringtone / Ringback Audio (Zero external file dependency) ────
let _toneTimer: number | null = null;
let _toneCtx: AudioContext | null = null;

export function stopCallTones(): void {
  if (_toneTimer !== null) {
    window.clearInterval(_toneTimer);
    _toneTimer = null;
  }
  if (_toneCtx) {
    try {
      void _toneCtx.close();
    } catch {}
    _toneCtx = null;
  }
}

function playBeepBurst(frequencies: number[], durationSec: number, gainValue: number): void {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    if (!_toneCtx || _toneCtx.state === 'closed') {
      _toneCtx = new AudioCtx();
    }
    if (_toneCtx.state === 'suspended') {
      void _toneCtx.resume().catch(() => {});
    }
    const ctx = _toneCtx;
    const now = ctx.currentTime;
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.exponentialRampToValueAtTime(gainValue, now + 0.03);
    masterGain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    masterGain.connect(ctx.destination);

    for (const freq of frequencies) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.connect(masterGain);
      osc.start(now);
      osc.stop(now + durationSec + 0.02);
    }
  } catch {
    // Ignore autoplay restriction silently
  }
}

export function startIncomingRingtone(): void {
  stopCallTones();
  const playPulse = () => {
    playBeepBurst([523.25, 659.25], 0.35, 0.08);
    window.setTimeout(() => {
      if (_toneTimer !== null) playBeepBurst([659.25, 783.99], 0.4, 0.08);
    }, 380);
  };
  playPulse();
  _toneTimer = window.setInterval(playPulse, 2400);
}

export function startOutgoingRingback(): void {
  stopCallTones();
  const playPulse = () => {
    playBeepBurst([440, 480], 0.75, 0.045);
  };
  playPulse();
  _toneTimer = window.setInterval(playPulse, 3000);
}
