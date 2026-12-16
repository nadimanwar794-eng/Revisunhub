import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from '../types';
import type { ActiveCallPhase } from '../components/NstaCallOverlay';
import {
  buildDirectRoomName,
  buildGroupRoomName,
  checkLiveKitConfigured,
  clearLocalCallHistory,
  clearRtdbCallSignalForUser,
  createCallId,
  fetchCallHistory,
  persistCallLog,
  requestLiveKitJoinToken,
  sendCallSignalToTargets,
  startIncomingRingtone,
  startOutgoingRingback,
  stopCallTones,
  subscribeToCallRoomEvents,
  subscribeToIncomingCalls,
  type CallHistoryEntry,
  type CallSignalPayload,
  type CallTransportMode,
  type CallType,
} from '../services/callSignalingService';

export interface DirectCallTarget {
  id: string;
  uid?: string;
  displayId?: string;
  mobile?: string;
  name: string;
  photoURL?: string;
}

export interface GroupCallTarget {
  id: string;
  name: string;
  members?: string[];
}

export function useNstaCallManager(user: User | null | undefined) {
  const isGuest = Boolean(!user || user.isGuest || user.isAnonymous);
  const effectiveUserId = String(user?.id || (user as any)?.uid || '').trim();

  const myUserIds = useMemo(
    () =>
      Array.from(
        new Set(
          [user?.id, (user as any)?.uid, user?.displayId, user?.mobile]
            .map((v) => String(v || '').trim())
            .filter(Boolean)
        )
      ),
    [user?.id, (user as any)?.uid, user?.displayId, user?.mobile]
  );

  const [phase, setPhase] = useState<ActiveCallPhase>('IDLE');
  const [activeCall, setActiveCall] = useState<CallSignalPayload | null>(null);
  const [liveKitSession, setLiveKitSession] = useState<{
    token: string;
    url: string;
    roomName: string;
  } | null>(null);
  const [transportMode, setTransportMode] = useState<CallTransportMode | null>(null);
  const [callError, setCallError] = useState<string | null>(null);
  const [isMinimized, setIsMinimized] = useState(false);
  const [callHistory, setCallHistory] = useState<CallHistoryEntry[]>([]);

  const phaseRef = useRef<ActiveCallPhase>('IDLE');
  const activeCallRef = useRef<CallSignalPayload | null>(null);
  const ringTimeoutRef = useRef<number | null>(null);
  const targetIdsRef = useRef<string[]>([]);

  phaseRef.current = phase;
  activeCallRef.current = activeCall;

  useEffect(() => {
    if (!isGuest) {
      void checkLiveKitConfigured();
    }
  }, [isGuest]);

  const clearRingTimer = () => {
    if (ringTimeoutRef.current !== null) {
      window.clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }
  };

  const resetCallState = useCallback(() => {
    clearRingTimer();
    stopCallTones();
    setPhase('IDLE');
    setActiveCall(null);
    setLiveKitSession(null);
    setTransportMode(null);
    setCallError(null);
    setIsMinimized(false);
    targetIdsRef.current = [];
  }, []);

  const refreshCallHistory = useCallback(async () => {
    if (isGuest || myUserIds.length === 0) {
      setCallHistory([]);
      return;
    }
    const items = await fetchCallHistory(myUserIds);
    setCallHistory(items);
  }, [isGuest, myUserIds]);

  useEffect(() => {
    void refreshCallHistory();
  }, [refreshCallHistory]);

  const clearHistory = useCallback(() => {
    for (const id of myUserIds) clearLocalCallHistory(id);
    setCallHistory([]);
  }, [myUserIds]);

  const finalizeCallRecord = useCallback(
    async (payload: CallSignalPayload, nextStatus: CallSignalPayload['status'], durationSec = 0) => {
      if (!effectiveUserId) return;
      const finalPayload: CallSignalPayload = {
        ...payload,
        status: nextStatus,
        durationSec,
        timestamp: payload.timestamp || Date.now(),
      };
      const updated = await persistCallLog(effectiveUserId, finalPayload);
      setCallHistory(updated);
    },
    [effectiveUserId]
  );

  // Subscribe to global incoming call signals (works anywhere in StudentDashboard)
  useEffect(() => {
    if (isGuest || myUserIds.length === 0) return;

    const unsub = subscribeToIncomingCalls(myUserIds, (signal) => {
      const isFromSelf = myUserIds.some((id) => id === signal.callerId);
      if (isFromSelf && signal.status === 'ringing') return;

      const curPhase = phaseRef.current;
      const curCall = activeCallRef.current;

      if (signal.status === 'ringing') {
        if (curPhase !== 'IDLE') {
          if (curCall?.callId === signal.callId) return;
          // Busy on another call
          void sendCallSignalToTargets([signal.callerId], {
            ...signal,
            status: 'busy',
            timestamp: Date.now(),
          });
          return;
        }

        setCallError(null);
        setIsMinimized(false);
        setActiveCall(signal);
        setPhase('INCOMING');
        startIncomingRingtone();

        clearRingTimer();
        ringTimeoutRef.current = window.setTimeout(() => {
          if (phaseRef.current === 'INCOMING' && activeCallRef.current?.callId === signal.callId) {
            void clearRtdbCallSignalForUser(myUserIds);
            void finalizeCallRecord(signal, 'missed', 0);
            resetCallState();
          }
        }, 45_000);
        return;
      }

      // Events for the currently ringing / active call
      if (curCall && signal.callId === curCall.callId) {
        if (signal.status === 'cancelled' || signal.status === 'missed') {
          void clearRtdbCallSignalForUser(myUserIds);
          void finalizeCallRecord(curCall, curPhase === 'INCOMING' ? 'missed' : 'cancelled', 0);
          resetCallState();
        } else if (signal.status === 'rejected' || signal.status === 'busy') {
          if (curCall.groupId) return;
          stopCallTones();
          setCallError(
            signal.status === 'busy'
              ? `${signal.calleeName || 'Friend'} abhi kisi aur call par busy hai.`
              : `${signal.calleeName || 'Friend'} ne call decline kar di.`
          );
          void finalizeCallRecord(curCall, signal.status, 0);
          window.setTimeout(() => {
            if (activeCallRef.current?.callId === signal.callId) {
              resetCallState();
            }
          }, 1800);
        } else if (signal.status === 'ended') {
          if (curCall.groupId) return;
          void clearRtdbCallSignalForUser(myUserIds);
          void finalizeCallRecord(curCall, 'ended', Number(signal.durationSec || 0));
          resetCallState();
        } else if (signal.status === 'accepted' && curPhase === 'OUTGOING') {
          clearRingTimer();
          stopCallTones();
          setPhase('ACTIVE');
        }
      }
    });

    return unsub;
  }, [isGuest, myUserIds, finalizeCallRecord, resetCallState]);

  // Subscribe to the active call room broadcast channel for fast peer events
  useEffect(() => {
    if (!activeCall?.callId) return;
    const callId = activeCall.callId;
    const unsub = subscribeToCallRoomEvents(callId, (signal) => {
      const curPhase = phaseRef.current;
      const curCall = activeCallRef.current;
      if (!curCall || curCall.callId !== callId) return;

      if (signal.status === 'accepted' && curPhase === 'OUTGOING') {
        clearRingTimer();
        stopCallTones();
        setPhase('ACTIVE');
      } else if (signal.status === 'rejected' || signal.status === 'busy') {
        if (curCall.groupId) return;
        clearRingTimer();
        stopCallTones();
        setCallError(
          signal.status === 'busy'
            ? `${curCall.calleeName || 'Friend'} busy hai.`
            : `${curCall.calleeName || 'Friend'} ne call decline kar di.`
        );
        void finalizeCallRecord(curCall, signal.status, 0);
        window.setTimeout(() => {
          if (activeCallRef.current?.callId === callId) resetCallState();
        }, 1600);
      } else if (signal.status === 'cancelled') {
        if (curCall.groupId && curPhase === 'ACTIVE') return;
        void clearRtdbCallSignalForUser(myUserIds);
        void finalizeCallRecord(curCall, 'missed', 0);
        resetCallState();
      } else if (signal.status === 'ended') {
        if (curCall.groupId) return;
        void clearRtdbCallSignalForUser(myUserIds);
        void finalizeCallRecord(curCall, 'ended', Number(signal.durationSec || 0));
        resetCallState();
      }
    });
    return unsub;
  }, [activeCall?.callId, finalizeCallRecord, myUserIds, resetCallState]);

  const startDirectCall = useCallback(
    async (target: DirectCallTarget, callType: CallType): Promise<{ ok: boolean; error?: string }> => {
      if (isGuest || !effectiveUserId || !user) {
        return { ok: false, error: 'Call karne ke liye account se login karein.' };
      }
      if (phaseRef.current !== 'IDLE') {
        return { ok: false, error: 'Ek call pehle se chal rahi hai.' };
      }

      const targetIds = Array.from(
        new Set(
          [target.id, target.uid, target.displayId, target.mobile]
            .map((v) => String(v || '').trim())
            .filter(Boolean)
        )
      );
      if (targetIds.length === 0) {
        return { ok: false, error: 'Friend ID valid nahi hai.' };
      }

      const callId = createCallId();
      const roomName = buildDirectRoomName(effectiveUserId, target.id, callId);

      // Decide transport (LiveKit if configured on server, otherwise zero-config P2P WebRTC)
      const hasLiveKit = await checkLiveKitConfigured();
      let resolvedMode: CallTransportMode = 'p2p';
      let resolvedSession: { token: string; url: string; roomName: string } | null = null;

      if (hasLiveKit) {
        const tokenRes = await requestLiveKitJoinToken({
          roomName,
          participantId: effectiveUserId,
          participantName: user.name || 'Student',
          callType,
        });
        if (tokenRes.ok && tokenRes.token && tokenRes.url) {
          resolvedMode = 'livekit';
          resolvedSession = { token: tokenRes.token, url: tokenRes.url, roomName };
        }
      }

      const signalPayload: CallSignalPayload = {
        callId,
        roomName,
        callerId: effectiveUserId,
        callerName: user.name || 'Student',
        callerPhoto: (user as any).photoURL || undefined,
        calleeId: target.id,
        calleeName: target.name || 'Friend',
        calleePhoto: target.photoURL,
        callType,
        status: 'ringing',
        transportMode: resolvedMode,
        timestamp: Date.now(),
      };

      targetIdsRef.current = targetIds;
      setCallError(null);
      setIsMinimized(false);
      setTransportMode(resolvedMode);
      setLiveKitSession(resolvedSession);
      setActiveCall(signalPayload);
      setPhase('OUTGOING');
      startOutgoingRingback();

      void sendCallSignalToTargets(targetIds, signalPayload);

      clearRingTimer();
      ringTimeoutRef.current = window.setTimeout(() => {
        if (phaseRef.current === 'OUTGOING' && activeCallRef.current?.callId === callId) {
          stopCallTones();
          void sendCallSignalToTargets(targetIds, {
            ...signalPayload,
            status: 'missed',
            timestamp: Date.now(),
          });
          void finalizeCallRecord(signalPayload, 'missed', 0);
          setCallError(`${target.name || 'Friend'} ne answer nahi kiya.`);
          window.setTimeout(() => {
            if (activeCallRef.current?.callId === callId) resetCallState();
          }, 1600);
        }
      }, 45_000);

      return { ok: true };
    },
    [isGuest, effectiveUserId, user, finalizeCallRecord, resetCallState]
  );

  const startGroupCall = useCallback(
    async (group: GroupCallTarget, callType: CallType): Promise<{ ok: boolean; error?: string }> => {
      if (isGuest || !effectiveUserId || !user) {
        return { ok: false, error: 'Group call ke liye account se login karein.' };
      }
      if (phaseRef.current !== 'IDLE') {
        return { ok: false, error: 'Ek call pehle se chal rahi hai.' };
      }

      const callId = createCallId();
      const roomName = buildGroupRoomName(group.id);
      const memberTargets = (group.members || []).filter(
        (mId) => mId && !myUserIds.includes(String(mId))
      );

      const hasLiveKit = await checkLiveKitConfigured();
      let resolvedMode: CallTransportMode = 'p2p';
      let resolvedSession: { token: string; url: string; roomName: string } | null = null;

      if (hasLiveKit) {
        const tokenRes = await requestLiveKitJoinToken({
          roomName,
          participantId: effectiveUserId,
          participantName: user.name || 'Student',
          callType,
        });
        if (tokenRes.ok && tokenRes.token && tokenRes.url) {
          resolvedMode = 'livekit';
          resolvedSession = { token: tokenRes.token, url: tokenRes.url, roomName };
        }
      }

      const signalPayload: CallSignalPayload = {
        callId,
        roomName,
        callerId: effectiveUserId,
        callerName: user.name || 'Student',
        callerPhoto: (user as any).photoURL || undefined,
        groupId: group.id,
        groupName: group.name || 'Study Group',
        callType,
        status: 'ringing',
        transportMode: resolvedMode,
        timestamp: Date.now(),
      };

      targetIdsRef.current = memberTargets;
      setCallError(null);
      setIsMinimized(false);
      setTransportMode(resolvedMode);
      setLiveKitSession(resolvedSession);
      setActiveCall(signalPayload);
      setPhase('ACTIVE');

      if (memberTargets.length > 0) {
        void sendCallSignalToTargets(memberTargets, signalPayload);
      }

      void finalizeCallRecord(signalPayload, 'accepted', 0);

      return { ok: true };
    },
    [isGuest, effectiveUserId, user, myUserIds, finalizeCallRecord]
  );

  const acceptIncomingCall = useCallback(async () => {
    const incoming = activeCallRef.current;
    if (!incoming || !effectiveUserId || !user) return;

    clearRingTimer();
    stopCallTones();
    setCallError(null);
    setPhase('CONNECTING');
    void clearRtdbCallSignalForUser(myUserIds);

    const preferP2p = incoming.transportMode === 'p2p' || !(await checkLiveKitConfigured());
    let resolvedMode: CallTransportMode = 'p2p';
    let resolvedSession: { token: string; url: string; roomName: string } | null = null;

    if (!preferP2p) {
      const tokenRes = await requestLiveKitJoinToken({
        roomName: incoming.roomName,
        participantId: effectiveUserId,
        participantName: user.name || 'Student',
        callType: incoming.callType,
      });
      if (tokenRes.ok && tokenRes.token && tokenRes.url) {
        resolvedMode = 'livekit';
        resolvedSession = { token: tokenRes.token, url: tokenRes.url, roomName: incoming.roomName };
      }
    }

    const acceptedPayload: CallSignalPayload = {
      ...incoming,
      status: 'accepted',
      transportMode: resolvedMode,
      timestamp: Date.now(),
    };

    if (activeCallRef.current?.callId === incoming.callId) {
      setTransportMode(resolvedMode);
      setLiveKitSession(resolvedSession);
      setActiveCall(acceptedPayload);
      targetIdsRef.current = [incoming.callerId];
      void sendCallSignalToTargets([incoming.callerId], acceptedPayload);
      setPhase('ACTIVE');
    }
  }, [effectiveUserId, user, myUserIds]);

  const rejectIncomingCall = useCallback(() => {
    const incoming = activeCallRef.current;
    if (!incoming) {
      resetCallState();
      return;
    }
    clearRingTimer();
    stopCallTones();
    void clearRtdbCallSignalForUser(myUserIds);

    const rejectedPayload: CallSignalPayload = {
      ...incoming,
      status: 'rejected',
      timestamp: Date.now(),
    };
    void sendCallSignalToTargets([incoming.callerId], rejectedPayload);
    void finalizeCallRecord(incoming, 'rejected', 0);
    resetCallState();
  }, [myUserIds, finalizeCallRecord, resetCallState]);

  const endCurrentCall = useCallback(
    (durationSec = 0) => {
      const cur = activeCallRef.current;
      const curPhase = phaseRef.current;
      clearRingTimer();
      stopCallTones();
      void clearRtdbCallSignalForUser(myUserIds);

      if (cur) {
        const nextStatus: CallSignalPayload['status'] =
          curPhase === 'OUTGOING' ? 'cancelled' : 'ended';
        const notifyTargets =
          targetIdsRef.current.length > 0
            ? targetIdsRef.current
            : cur.calleeId
            ? [cur.calleeId]
            : cur.callerId && !myUserIds.includes(cur.callerId)
            ? [cur.callerId]
            : [];

        if (!cur.groupId && notifyTargets.length > 0) {
          void sendCallSignalToTargets(notifyTargets, {
            ...cur,
            status: nextStatus,
            durationSec,
            timestamp: Date.now(),
          });
        }
        void finalizeCallRecord(cur, nextStatus, durationSec);
      }

      resetCallState();
    },
    [myUserIds, finalizeCallRecord, resetCallState]
  );

  return {
    phase,
    activeCall,
    liveKitSession,
    transportMode,
    callError,
    isMinimized,
    callHistory,
    setIsMinimized,
    toggleMinimize: () => setIsMinimized((v) => !v),
    startDirectCall,
    startGroupCall,
    acceptIncomingCall,
    rejectIncomingCall,
    endCurrentCall,
    refreshCallHistory,
    clearHistory,
  };
}
