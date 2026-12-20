import React, { useEffect, useRef, useState } from 'react';
import {
  Room,
  RoomEvent,
  Track,
  RemoteParticipant,
  RemoteTrack,
  LocalVideoTrack,
  RemoteVideoTrack,
  RemoteAudioTrack,
  Participant,
} from 'livekit-client';
import {
  Phone,
  PhoneOff,
  Video,
  VideoOff,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  RefreshCw,
  Minimize2,
  Maximize2,
  Users,
  ShieldCheck,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { isNativeAndroid, registerNativeBackHandler } from '../utils/nativeAndroid';
import type { User } from '../types';
import {
  createWebRtcRoomChannel,
  P2P_ICE_SERVERS,
  type CallSignalPayload,
  type CallTransportMode,
  type WebRtcSignalMessage,
} from '../services/callSignalingService';

export type ActiveCallPhase = 'IDLE' | 'OUTGOING' | 'INCOMING' | 'CONNECTING' | 'ACTIVE';

interface RemoteMediaParticipant {
  identity: string;
  name: string;
  isSpeaking: boolean;
  isMicMuted: boolean;
  hasVideo: boolean;
  videoTrack?: RemoteVideoTrack;
  audioTrack?: RemoteAudioTrack;
  mediaStream?: MediaStream;
  streamRev?: number;
}

interface Props {
  user: User;
  phase: ActiveCallPhase;
  call: CallSignalPayload | null;
  liveKitSession: { token: string; url: string; roomName: string } | null;
  transportMode?: CallTransportMode | null;
  callError: string | null;
  isMinimized: boolean;
  onToggleMinimize: () => void;
  onAcceptIncoming: () => void;
  onRejectIncoming: () => void;
  onEndCall: (durationSec: number) => void;
  onRemoteEnded?: () => void;
}

async function setNativeSpeakerMode(inCall: boolean, speakerOn: boolean): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    const plugin = (Capacitor as any)?.Plugins?.NstaCallAudio;
    if (plugin && typeof plugin.setAudioMode === 'function') {
      await plugin.setAudioMode({ inCall, speakerOn });
    }
  } catch {
    // Fallback cleanly when running older APK build without NstaCallAudio
  }
}

function formatCallDuration(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

const RemoteVideoElement: React.FC<{
  track?: RemoteVideoTrack;
  mediaStream?: MediaStream;
  streamRev?: number;
  className?: string;
}> = ({ track, mediaStream, streamRev, className = '' }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;

    if (track) {
      track.attach(el);
      return () => {
        try {
          track.detach(el);
        } catch {}
      };
    }

    if (mediaStream) {
      el.srcObject = mediaStream;
      void el.play().catch(() => {});
      return () => {
        if (el.srcObject === mediaStream) el.srcObject = null;
      };
    }
    return undefined;
  }, [track, mediaStream, streamRev]);

  return (
    <video
      ref={videoRef}
      autoPlay
      playsInline
      className={`w-full h-full object-cover ${className}`}
    />
  );
};

const RemoteAudioElement: React.FC<{
  track?: RemoteAudioTrack;
  mediaStream?: MediaStream;
  streamRev?: number;
  muted: boolean;
}> = ({ track, mediaStream, streamRev, muted }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;

    if (track) {
      track.attach(el);
      el.muted = muted;
      void el.play().catch(() => {});
      return () => {
        try {
          track.detach(el);
        } catch {}
      };
    }

    if (mediaStream) {
      el.srcObject = mediaStream;
      el.muted = muted;
      void el.play().catch(() => {});
      return () => {
        if (el.srcObject === mediaStream) el.srcObject = null;
      };
    }
    return undefined;
  }, [track, mediaStream, streamRev, muted]);

  return <audio ref={audioRef} autoPlay playsInline className="hidden" />;
};

export const NstaCallOverlay: React.FC<Props> = ({
  user,
  phase,
  call,
  liveKitSession,
  transportMode,
  callError,
  isMinimized,
  onToggleMinimize,
  onAcceptIncoming,
  onRejectIncoming,
  onEndCall,
}) => {
  const roomRef = useRef<Room | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const connectedAtRef = useRef<number | null>(null);

  // Zero-Config P2P WebRTC refs
  const p2pPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const p2pStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const p2pPeerNamesRef = useRef<Map<string, string>>(new Map());
  const p2pPeerMediaStateRef = useRef<Map<string, { micMuted: boolean; camOn: boolean }>>(new Map());
  const p2pChannelRef = useRef<ReturnType<typeof createWebRtcRoomChannel> | null>(null);
  const p2pLocalStreamRef = useRef<MediaStream | null>(null);

  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [isSpeakerOn, setIsSpeakerOn] = useState(true);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [roomStateText, setRoomStateText] = useState('Connecting...');
  const [localError, setLocalError] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [localVideoTrack, setLocalVideoTrack] = useState<LocalVideoTrack | null>(null);
  const [localP2pStream, setLocalP2pStream] = useState<MediaStream | null>(null);
  const [remoteParticipants, setRemoteParticipants] = useState<RemoteMediaParticipant[]>([]);

  const isVideoCall = call?.callType === 'video';
  const elapsedRef = useRef(0);
  elapsedRef.current = elapsedSec;
  const isMicMutedRef = useRef(isMicMuted);
  isMicMutedRef.current = isMicMuted;
  const isCameraOnRef = useRef(isCameraOn);
  isCameraOnRef.current = isCameraOn;

  const myIdentity = String(user?.id || (user as any)?.uid || 'student').trim();
  const myDisplayName = String(user?.name || 'Student').trim() || 'Student';

  const resolvedTransport: CallTransportMode | null = liveKitSession?.token
    ? 'livekit'
    : transportMode === 'p2p' || (!liveKitSession && call?.transportMode === 'p2p')
    ? 'p2p'
    : !liveKitSession && (phase === 'CONNECTING' || phase === 'ACTIVE')
    ? 'p2p'
    : transportMode || null;

  // Register Android hardware Back button handling while Call UI is expanded
  useEffect(() => {
    if (phase === 'IDLE' || !call || isMinimized) return;
    return registerNativeBackHandler(() => {
      if (phase === 'INCOMING') {
        onRejectIncoming();
        return true;
      }
      if (phase === 'ACTIVE' || phase === 'CONNECTING') {
        onToggleMinimize();
        return true;
      }
      onEndCall(elapsedRef.current);
      return true;
    }, 900);
  }, [phase, call, isMinimized, onRejectIncoming, onToggleMinimize, onEndCall]);

  // Call duration timer while ACTIVE
  useEffect(() => {
    if (phase !== 'ACTIVE') {
      if (phase === 'IDLE') {
        connectedAtRef.current = null;
        setElapsedSec(0);
      }
      return;
    }
    if (!connectedAtRef.current) connectedAtRef.current = Date.now();
    const timer = window.setInterval(() => {
      if (connectedAtRef.current) {
        setElapsedSec(Math.max(0, Math.floor((Date.now() - connectedAtRef.current) / 1000)));
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  const shouldJoinLiveKit = Boolean(
    resolvedTransport === 'livekit' &&
      liveKitSession?.token &&
      liveKitSession?.url &&
      (phase === 'CONNECTING' || phase === 'ACTIVE')
  );

  const shouldJoinP2p = Boolean(
    resolvedTransport === 'p2p' &&
      call?.roomName &&
      (phase === 'CONNECTING' || phase === 'ACTIVE')
  );

  // ── Mode A: LiveKit Cloud Room Engine ───────────────────────────────────────
  useEffect(() => {
    if (!shouldJoinLiveKit || !liveKitSession?.token || !liveKitSession?.url) {
      return;
    }

    let cancelled = false;
    setLocalError(null);
    setRoomStateText('Connecting HD audio/video...');
    const initialVideo = call?.callType === 'video';
    setIsCameraOn(initialVideo);
    setIsMicMuted(false);
    setIsSpeakerOn(initialVideo || !isNativeAndroid());

    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
      audioCaptureDefaults: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      videoCaptureDefaults: {
        facingMode: 'user',
        resolution: { width: 720, height: 720, frameRate: 24 },
      },
    });
    roomRef.current = room;

    const syncRemoteState = () => {
      if (cancelled) return;
      const list: RemoteMediaParticipant[] = [];
      room.remoteParticipants.forEach((p: RemoteParticipant) => {
        let vTrack: RemoteVideoTrack | undefined;
        let aTrack: RemoteAudioTrack | undefined;
        let micMuted = true;
        let camActive = false;

        p.trackPublications.forEach((pub) => {
          if (pub.kind === Track.Kind.Video) {
            if (pub.track && !pub.isMuted) {
              vTrack = pub.track as RemoteVideoTrack;
              camActive = true;
            }
          } else if (pub.kind === Track.Kind.Audio) {
            micMuted = pub.isMuted;
            if (pub.track) aTrack = pub.track as RemoteAudioTrack;
          }
        });

        list.push({
          identity: p.identity,
          name: p.name || 'Friend',
          isSpeaking: p.isSpeaking,
          isMicMuted: micMuted,
          hasVideo: camActive && Boolean(vTrack),
          videoTrack: vTrack,
          audioTrack: aTrack,
        });
      });
      setRemoteParticipants(list);
    };

    room
      .on(RoomEvent.ParticipantConnected, syncRemoteState)
      .on(RoomEvent.ParticipantDisconnected, syncRemoteState)
      .on(RoomEvent.TrackSubscribed, (_track: RemoteTrack) => syncRemoteState())
      .on(RoomEvent.TrackUnsubscribed, syncRemoteState)
      .on(RoomEvent.TrackMuted, syncRemoteState)
      .on(RoomEvent.TrackUnmuted, syncRemoteState)
      .on(RoomEvent.ActiveSpeakersChanged, (_speakers: Participant[]) => syncRemoteState())
      .on(RoomEvent.LocalTrackPublished, (pub) => {
        if (pub.kind === Track.Kind.Video && pub.track) {
          setLocalVideoTrack(pub.track as LocalVideoTrack);
        }
      })
      .on(RoomEvent.LocalTrackUnpublished, (pub) => {
        if (pub.kind === Track.Kind.Video) {
          setLocalVideoTrack(null);
        }
      })
      .on(RoomEvent.Disconnected, () => {
        if (!cancelled) {
          setRemoteParticipants([]);
          setLocalVideoTrack(null);
        }
      });

    (async () => {
      try {
        void setNativeSpeakerMode(true, initialVideo || !isNativeAndroid());
        await room.connect(liveKitSession.url, liveKitSession.token);
        if (cancelled) {
          await room.disconnect(true);
          return;
        }
        setRoomStateText('Connected');

        try {
          await room.localParticipant.setMicrophoneEnabled(true);
        } catch (micErr: any) {
          setLocalError('Microphone permission nahi mili — Settings se Mic allow karein.');
          console.warn('[NstaCall] Mic enable error:', micErr);
        }

        if (initialVideo) {
          try {
            await room.localParticipant.setCameraEnabled(true);
            const camPub = Array.from(room.localParticipant.videoTrackPublications.values())[0];
            if (camPub?.track) {
              setLocalVideoTrack(camPub.track as LocalVideoTrack);
            }
          } catch (camErr: any) {
            setIsCameraOn(false);
            setLocalError('Camera permission nahi mili — Audio call mode active hai.');
            console.warn('[NstaCall] Camera enable error:', camErr);
          }
        }

        syncRemoteState();
      } catch (err: any) {
        if (!cancelled) {
          setLocalError(err?.message || 'LiveKit call room se connect nahi ho saka.');
        }
      }
    })();

    return () => {
      cancelled = true;
      setLocalVideoTrack(null);
      setRemoteParticipants([]);
      void setNativeSpeakerMode(false, false);
      try {
        void room.disconnect(true);
      } catch {}
      if (roomRef.current === room) {
        roomRef.current = null;
      }
    };
  }, [shouldJoinLiveKit, liveKitSession?.token, liveKitSession?.url, liveKitSession?.roomName]);

  // ── Mode B: Zero-Config Direct WebRTC P2P Engine ─────────────────────────────
  useEffect(() => {
    if (!shouldJoinP2p || !call?.roomName) return;

    let cancelled = false;
    const roomName = call.roomName;
    const initialVideo = call.callType === 'video';
    setLocalError(null);
    setRoomStateText('Connecting P2P call...');
    setIsCameraOn(initialVideo);
    setIsMicMuted(false);
    setIsSpeakerOn(initialVideo || !isNativeAndroid());

    const peersMap = p2pPeersRef.current;
    const streamsMap = p2pStreamsRef.current;
    const namesMap = p2pPeerNamesRef.current;
    const mediaStateMap = p2pPeerMediaStateRef.current;
    const pendingIceMap = new Map<string, RTCIceCandidateInit[]>();
    let revCounter = 1;

    const syncP2pRemoteState = () => {
      if (cancelled) return;
      revCounter += 1;
      const list: RemoteMediaParticipant[] = [];
      peersMap.forEach((_pc, peerId) => {
        const stream = streamsMap.get(peerId);
        const mState = mediaStateMap.get(peerId);
        const liveVideoTracks = stream
          ? stream.getVideoTracks().filter((t) => t.readyState === 'live' && !t.muted)
          : [];
        const hasVideo = mState ? mState.camOn && liveVideoTracks.length > 0 : liveVideoTracks.length > 0;
        list.push({
          identity: peerId,
          name: namesMap.get(peerId) || call.calleeName || call.callerName || 'Friend',
          isSpeaking: false,
          isMicMuted: mState ? mState.micMuted : false,
          hasVideo,
          mediaStream: stream ? new MediaStream(stream.getTracks()) : undefined,
          streamRev: revCounter,
        });
      });
      setRemoteParticipants(list);
    };

    const removePeer = (peerId: string) => {
      const pc = peersMap.get(peerId);
      if (pc) {
        try {
          pc.close();
        } catch {}
        peersMap.delete(peerId);
      }
      streamsMap.delete(peerId);
      pendingIceMap.delete(peerId);
      syncP2pRemoteState();
    };

    const attachLocalTracksToPc = (pc: RTCPeerConnection, localStream: MediaStream | null) => {
      if (!localStream) return;
      const existingSenders = pc.getSenders();
      for (const track of localStream.getTracks()) {
        const already = existingSenders.some((s) => s.track && s.track.id === track.id);
        if (!already) {
          pc.addTrack(track, localStream);
        }
      }
    };

    const ensurePeerConnection = (peerId: string, peerName?: string): RTCPeerConnection => {
      if (peerName) namesMap.set(peerId, peerName);
      const existing = peersMap.get(peerId);
      if (existing && existing.connectionState !== 'closed') {
        attachLocalTracksToPc(existing, p2pLocalStreamRef.current);
        return existing;
      }

      const pc = new RTCPeerConnection({ iceServers: P2P_ICE_SERVERS });
      peersMap.set(peerId, pc);
      const remoteStream = new MediaStream();
      streamsMap.set(peerId, remoteStream);
      attachLocalTracksToPc(pc, p2pLocalStreamRef.current);

      pc.onicecandidate = (ev) => {
        if (cancelled || !ev.candidate || !p2pChannelRef.current) return;
        void p2pChannelRef.current.send({
          type: 'ice',
          fromId: myIdentity,
          fromName: myDisplayName,
          targetId: peerId,
          candidate: ev.candidate.toJSON(),
        });
      };

      pc.ontrack = (ev) => {
        if (cancelled) return;
        const targetStream = streamsMap.get(peerId) || new MediaStream();
        const incomingTrack = ev.track;
        const already = targetStream.getTracks().some((t) => t.id === incomingTrack.id);
        if (!already) {
          targetStream.addTrack(incomingTrack);
        }
        streamsMap.set(peerId, targetStream);
        incomingTrack.onunmute = () => syncP2pRemoteState();
        incomingTrack.onmute = () => syncP2pRemoteState();
        incomingTrack.onended = () => syncP2pRemoteState();
        setRoomStateText('Connected');
        syncP2pRemoteState();
      };

      pc.onconnectionstatechange = () => {
        if (cancelled) return;
        if (pc.connectionState === 'connected') {
          setRoomStateText('Connected');
          syncP2pRemoteState();
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          removePeer(peerId);
        }
      };

      syncP2pRemoteState();
      return pc;
    };

    const flushPendingIce = async (peerId: string, pc: RTCPeerConnection) => {
      const queued = pendingIceMap.get(peerId);
      if (!queued || queued.length === 0 || !pc.remoteDescription) return;
      pendingIceMap.delete(peerId);
      for (const cand of queued) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(cand));
        } catch {}
      }
    };

    const createAndSendOffer = async (peerId: string, pc: RTCPeerConnection) => {
      if (cancelled || !p2pChannelRef.current) return;
      if (pc.signalingState !== 'stable') return;
      try {
        attachLocalTracksToPc(pc, p2pLocalStreamRef.current);
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: true,
        });
        await pc.setLocalDescription(offer);
        await p2pChannelRef.current.send({
          type: 'offer',
          fromId: myIdentity,
          fromName: myDisplayName,
          targetId: peerId,
          sdp: pc.localDescription ? pc.localDescription.toJSON() : offer,
        });
      } catch {}
    };

    const handleSignal = async (msg: WebRtcSignalMessage) => {
      if (cancelled) return;
      if (msg.fromName) namesMap.set(msg.fromId, msg.fromName);

      if (msg.type === 'presence') {
        const pc = ensurePeerConnection(msg.fromId, msg.fromName);
        if (myIdentity < msg.fromId) {
          await createAndSendOffer(msg.fromId, pc);
        } else if (p2pChannelRef.current && !msg.targetId) {
          // Ping back targeted presence so deterministic offerer (<) fires immediately
          void p2pChannelRef.current.send({
            type: 'presence',
            fromId: myIdentity,
            fromName: myDisplayName,
            targetId: msg.fromId,
            micMuted: isMicMutedRef.current,
            camOn: isCameraOnRef.current,
          });
        }
        return;
      }

      if (msg.type === 'offer' && msg.sdp) {
        const pc = ensurePeerConnection(msg.fromId, msg.fromName);
        try {
          if (pc.signalingState !== 'stable') {
            await pc.setLocalDescription({ type: 'rollback' });
          }
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          attachLocalTracksToPc(pc, p2pLocalStreamRef.current);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await flushPendingIce(msg.fromId, pc);
          if (p2pChannelRef.current) {
            await p2pChannelRef.current.send({
              type: 'answer',
              fromId: myIdentity,
              fromName: myDisplayName,
              targetId: msg.fromId,
              sdp: pc.localDescription ? pc.localDescription.toJSON() : answer,
            });
          }
        } catch {}
        return;
      }

      if (msg.type === 'answer' && msg.sdp) {
        const pc = peersMap.get(msg.fromId);
        if (!pc) return;
        try {
          if (pc.signalingState === 'have-local-offer') {
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            await flushPendingIce(msg.fromId, pc);
          }
        } catch {}
        return;
      }

      if (msg.type === 'ice' && msg.candidate) {
        const pc = ensurePeerConnection(msg.fromId, msg.fromName);
        if (pc.remoteDescription) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
          } catch {}
        } else {
          const list = pendingIceMap.get(msg.fromId) || [];
          list.push(msg.candidate);
          pendingIceMap.set(msg.fromId, list);
        }
        return;
      }

      if (msg.type === 'media_state') {
        mediaStateMap.set(msg.fromId, {
          micMuted: Boolean(msg.micMuted),
          camOn: Boolean(msg.camOn),
        });
        syncP2pRemoteState();
        return;
      }

      if (msg.type === 'bye') {
        removePeer(msg.fromId);
      }
    };

    const channel = createWebRtcRoomChannel(roomName, myIdentity, (m) => {
      void handleSignal(m);
    });
    p2pChannelRef.current = channel;

    let presenceTimer: number | null = null;

    (async () => {
      void setNativeSpeakerMode(true, initialVideo || !isNativeAndroid());

      let stream: MediaStream | null = null;
      if (navigator.mediaDevices?.getUserMedia) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            video: initialVideo
              ? { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 720 } }
              : false,
          });
        } catch {
          if (initialVideo) {
            try {
              stream = await navigator.mediaDevices.getUserMedia({
                audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
                video: false,
              });
              if (!cancelled) {
                setIsCameraOn(false);
                setLocalError('Camera permission nahi mili — Audio call mode active hai.');
              }
            } catch {
              if (!cancelled) {
                setLocalError('Microphone permission nahi mili — Settings se Mic allow karein.');
              }
            }
          } else if (!cancelled) {
            setLocalError('Microphone permission nahi mili — Settings se Mic allow karein.');
          }
        }
      } else if (!cancelled) {
        setLocalError('Is browser/device me Audio/Video WebRTC supported nahi hai.');
      }

      if (cancelled) {
        stream?.getTracks().forEach((t) => t.stop());
        return;
      }

      p2pLocalStreamRef.current = stream;
      setLocalP2pStream(stream ? new MediaStream(stream.getVideoTracks()) : null);
      peersMap.forEach((pc) => attachLocalTracksToPc(pc, stream));

      const broadcastPresence = () => {
        if (cancelled) return;
        void channel.send({
          type: 'presence',
          fromId: myIdentity,
          fromName: myDisplayName,
          micMuted: isMicMutedRef.current,
          camOn: isCameraOnRef.current,
        });
      };

      broadcastPresence();
      let pulseCount = 0;
      presenceTimer = window.setInterval(() => {
        pulseCount += 1;
        if (cancelled || pulseCount > 10) {
          if (presenceTimer !== null) window.clearInterval(presenceTimer);
          return;
        }
        if (peersMap.size === 0 || call.groupId) {
          broadcastPresence();
        }
      }, 2500);
    })();

    return () => {
      cancelled = true;
      if (presenceTimer !== null) window.clearInterval(presenceTimer);
      try {
        void channel.send({ type: 'bye', fromId: myIdentity, fromName: myDisplayName });
      } catch {}
      channel.close();
      if (p2pChannelRef.current === channel) p2pChannelRef.current = null;

      peersMap.forEach((pc) => {
        try {
          pc.close();
        } catch {}
      });
      peersMap.clear();
      streamsMap.clear();
      namesMap.clear();
      mediaStateMap.clear();

      if (p2pLocalStreamRef.current) {
        p2pLocalStreamRef.current.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {}
        });
        p2pLocalStreamRef.current = null;
      }
      setLocalP2pStream(null);
      setRemoteParticipants([]);
      void setNativeSpeakerMode(false, false);
    };
  }, [shouldJoinP2p, call?.roomName, call?.callType, call?.groupId, myIdentity, myDisplayName]);

  // Attach local camera track (LiveKit OR P2P) to self-preview <video>
  useEffect(() => {
    const el = localVideoRef.current;
    if (!el || !isCameraOn) return;

    if (localVideoTrack) {
      localVideoTrack.attach(el);
      return () => {
        try {
          localVideoTrack.detach(el);
        } catch {}
      };
    }

    if (localP2pStream) {
      el.srcObject = localP2pStream;
      void el.play().catch(() => {});
      return () => {
        if (el.srcObject === localP2pStream) el.srcObject = null;
      };
    }
    return undefined;
  }, [localVideoTrack, localP2pStream, isCameraOn, isMinimized]);

  if (phase === 'IDLE' || !call) return null;

  const isGroup = Boolean(call.groupId);
  const peerDisplayName = isGroup
    ? call.groupName || 'Study Group Call'
    : call.callerId === user.id || call.callerId === (user as any).uid
    ? call.calleeName || 'Friend'
    : call.callerName || 'Friend';
  const peerPhoto = isGroup
    ? undefined
    : call.callerId === user.id || call.callerId === (user as any).uid
    ? call.calleePhoto
    : call.callerPhoto;

  const toggleMic = async () => {
    const nextMuted = !isMicMuted;
    if (resolvedTransport === 'livekit') {
      const room = roomRef.current;
      if (!room) return;
      try {
        await room.localParticipant.setMicrophoneEnabled(!nextMuted);
        setIsMicMuted(nextMuted);
      } catch {}
      return;
    }

    const stream = p2pLocalStreamRef.current;
    if (stream) {
      stream.getAudioTracks().forEach((t) => {
        t.enabled = !nextMuted;
      });
    }
    setIsMicMuted(nextMuted);
    void p2pChannelRef.current?.send({
      type: 'media_state',
      fromId: myIdentity,
      fromName: myDisplayName,
      micMuted: nextMuted,
      camOn: isCameraOn,
    });
  };

  const toggleCamera = async () => {
    const nextCam = !isCameraOn;
    if (resolvedTransport === 'livekit') {
      const room = roomRef.current;
      if (!room) return;
      try {
        await room.localParticipant.setCameraEnabled(nextCam);
        setIsCameraOn(nextCam);
        if (nextCam) {
          const camPub = Array.from(room.localParticipant.videoTrackPublications.values())[0];
          if (camPub?.track) setLocalVideoTrack(camPub.track as LocalVideoTrack);
        } else {
          setLocalVideoTrack(null);
        }
      } catch {
        setLocalError('Camera on nahi ho saka — permission check karein.');
      }
      return;
    }

    // Zero-Config P2P camera toggle / video upgrade
    try {
      const baseStream = p2pLocalStreamRef.current || new MediaStream();
      p2pLocalStreamRef.current = baseStream;

      if (nextCam) {
        const camStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode, width: { ideal: 720 }, height: { ideal: 720 } },
        });
        const newVideoTrack = camStream.getVideoTracks()[0];
        if (!newVideoTrack) throw new Error('No camera track');

        baseStream.getVideoTracks().forEach((old) => {
          baseStream.removeTrack(old);
          try {
            old.stop();
          } catch {}
        });
        baseStream.addTrack(newVideoTrack);
        setLocalP2pStream(new MediaStream([newVideoTrack]));
        setIsCameraOn(true);

        // Attach or replace on every active PeerConnection
        for (const [peerId, pc] of p2pPeersRef.current.entries()) {
          const videoSender = pc
            .getSenders()
            .find((s) => s.track?.kind === 'video' || (s.track === null && pc.getTransceivers().some((t) => t.sender === s && t.receiver.track?.kind === 'video')));
          if (videoSender) {
            await videoSender.replaceTrack(newVideoTrack);
          } else {
            pc.addTrack(newVideoTrack, baseStream);
            if (pc.signalingState === 'stable' && p2pChannelRef.current) {
              const offer = await pc.createOffer();
              await pc.setLocalDescription(offer);
              await p2pChannelRef.current.send({
                type: 'offer',
                fromId: myIdentity,
                fromName: myDisplayName,
                targetId: peerId,
                sdp: pc.localDescription ? pc.localDescription.toJSON() : offer,
              });
            }
          }
        }
      } else {
        baseStream.getVideoTracks().forEach((old) => {
          baseStream.removeTrack(old);
          try {
            old.stop();
          } catch {}
        });
        for (const pc of p2pPeersRef.current.values()) {
          const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
          if (videoSender) {
            await videoSender.replaceTrack(null);
          }
        }
        setLocalP2pStream(null);
        setIsCameraOn(false);
      }

      void p2pChannelRef.current?.send({
        type: 'media_state',
        fromId: myIdentity,
        fromName: myDisplayName,
        micMuted: isMicMuted,
        camOn: nextCam,
      });
    } catch {
      setLocalError('Camera on nahi ho saka — permission check karein.');
    }
  };

  const flipCamera = async () => {
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextFacing);

    if (resolvedTransport === 'livekit') {
      if (localVideoTrack) {
        try {
          await localVideoTrack.restartTrack({ facingMode: nextFacing });
        } catch {}
      }
      return;
    }

    if (!isCameraOn) return;
    try {
      const camStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing, width: { ideal: 720 }, height: { ideal: 720 } },
      });
      const newTrack = camStream.getVideoTracks()[0];
      if (!newTrack) return;
      const baseStream = p2pLocalStreamRef.current || new MediaStream();
      baseStream.getVideoTracks().forEach((old) => {
        baseStream.removeTrack(old);
        try {
          old.stop();
        } catch {}
      });
      baseStream.addTrack(newTrack);
      p2pLocalStreamRef.current = baseStream;
      setLocalP2pStream(new MediaStream([newTrack]));
      for (const pc of p2pPeersRef.current.values()) {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) await sender.replaceTrack(newTrack);
      }
    } catch {}
  };

  const toggleSpeaker = async () => {
    const next = !isSpeakerOn;
    setIsSpeakerOn(next);
    await setNativeSpeakerMode(true, next);
  };

  const remoteVideos = remoteParticipants.filter(
    (p) => p.hasVideo && (p.videoTrack || p.mediaStream)
  );
  const hasLocalVideoPreview = Boolean(isCameraOn && (localVideoTrack || localP2pStream));

  // Floating Minimized PIP Pill
  if (isMinimized) {
    return (
      <>
        {remoteParticipants.map(
          (p) =>
            (p.audioTrack || p.mediaStream) && (
              <RemoteAudioElement
                key={p.identity}
                track={p.audioTrack}
                mediaStream={p.mediaStream}
                streamRev={p.streamRev}
                muted={false}
              />
            )
        )}
        <div className="fixed bottom-20 right-3 sm:right-5 z-[680] flex items-center gap-2.5 pl-3 pr-2 py-2 rounded-2xl bg-slate-900/95 backdrop-blur-xl text-white border border-emerald-400/50 shadow-2xl shadow-black/50 animate-in fade-in slide-in-from-bottom-3">
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center shrink-0">
            {isVideoCall ? <Video size={15} /> : <Phone size={15} className="animate-pulse" />}
          </div>
          <div className="min-w-0 max-w-[140px]">
            <p className="text-xs font-bold truncate">{peerDisplayName}</p>
            <p className="text-[10px] font-mono tabular-nums text-emerald-300">
              {phase === 'ACTIVE' ? formatCallDuration(elapsedSec) : 'Ringing...'}
            </p>
          </div>
          <button
            type="button"
            onClick={toggleMic}
            className={`w-8 h-8 rounded-xl flex items-center justify-center cursor-pointer transition-colors ${
              isMicMuted ? 'bg-rose-600 text-white' : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
            title={isMicMuted ? 'Unmute Mic' : 'Mute Mic'}
          >
            {isMicMuted ? <MicOff size={14} /> : <Mic size={14} />}
          </button>
          <button
            type="button"
            onClick={onToggleMinimize}
            className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
            title="Full Call Screen"
          >
            <Maximize2 size={14} />
          </button>
          <button
            type="button"
            onClick={() => onEndCall(elapsedSec)}
            className="w-8 h-8 rounded-xl bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center cursor-pointer"
            title="End Call"
          >
            <PhoneOff size={14} />
          </button>
        </div>
      </>
    );
  }

  return (
    <div className="fixed inset-0 z-[700] bg-slate-950 text-white flex flex-col justify-between overflow-hidden select-none">
      {/* Hidden Remote Audio Players */}
      {remoteParticipants.map(
        (p) =>
          (p.audioTrack || p.mediaStream) && (
            <RemoteAudioElement
              key={p.identity}
              track={p.audioTrack}
              mediaStream={p.mediaStream}
              streamRev={p.streamRev}
              muted={false}
            />
          )
      )}

      {/* Subtle Ambient Background */}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,_rgba(99,102,241,0.28),_transparent_55%),_radial-gradient(circle_at_bottom,_rgba(16,185,129,0.20),_transparent_55%)] pointer-events-none" />

      {/* Top Call Bar */}
      <header className="relative z-20 flex items-center justify-between px-4 sm:px-6 pt-[max(14px,env(safe-area-inset-top,0px))] pb-3">
        <div className="flex items-center gap-2 text-xs text-slate-300 font-semibold">
          <ShieldCheck size={14} className="text-emerald-400 shrink-0" />
          <span>NSTA {isVideoCall ? 'Video Call' : 'Voice Call'}</span>
          {resolvedTransport && (
            <span className="px-1.5 py-0.5 rounded bg-white/10 text-[10px] text-slate-300 font-medium">
              {resolvedTransport === 'livekit' ? 'HD Cloud' : 'Direct P2P'}
            </span>
          )}
          <span className="text-slate-500">·</span>
          <span className="text-emerald-300 font-mono tabular-nums">
            {phase === 'INCOMING'
              ? 'Incoming...'
              : phase === 'OUTGOING'
              ? 'Ringing...'
              : phase === 'CONNECTING'
              ? roomStateText
              : remoteParticipants.length > 0
              ? formatCallDuration(elapsedSec)
              : 'Connecting...'}
          </span>
        </div>

        {(phase === 'ACTIVE' || phase === 'CONNECTING') && (
          <button
            type="button"
            onClick={onToggleMinimize}
            className="min-h-[38px] min-w-[38px] px-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
            title="Minimize Call"
          >
            <Minimize2 size={14} />
            <span className="hidden sm:inline">Chat</span>
          </button>
        )}
      </header>

      {/* Main Call Stage */}
      <main className="relative z-10 flex-1 flex items-center justify-center p-4 overflow-hidden">
        {/* Error Notice Banner (if mic/camera denied) */}
        {(callError || localError) && (
          <div className="absolute top-2 left-1/2 -translate-x-1/2 z-30 max-w-md w-[92%] px-3.5 py-2.5 rounded-xl bg-rose-950/90 border border-rose-400/50 text-rose-100 text-xs flex items-start gap-2 shadow-xl">
            <AlertCircle size={16} className="text-rose-400 shrink-0 mt-0.5" />
            <span className="leading-snug">{callError || localError}</span>
          </div>
        )}

        {remoteVideos.length > 0 && (phase === 'ACTIVE' || phase === 'CONNECTING') ? (
          /* Remote Video Grid */
          <div
            className={`w-full h-full max-w-5xl grid gap-2 ${
              remoteVideos.length === 1
                ? 'grid-cols-1'
                : remoteVideos.length <= 4
                ? 'grid-cols-1 sm:grid-cols-2'
                : 'grid-cols-2 sm:grid-cols-3'
            }`}
          >
            {remoteVideos.map((rp) => (
              <div
                key={rp.identity}
                className={`relative w-full h-full min-h-[200px] rounded-2xl overflow-hidden bg-slate-900 border ${
                  rp.isSpeaking ? 'border-emerald-400 ring-2 ring-emerald-400/40' : 'border-white/10'
                }`}
              >
                {(rp.videoTrack || rp.mediaStream) && (
                  <RemoteVideoElement
                    track={rp.videoTrack}
                    mediaStream={rp.mediaStream}
                    streamRev={rp.streamRev}
                  />
                )}
                <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded-lg bg-slate-950/75 backdrop-blur text-xs font-semibold flex items-center gap-1.5">
                  <span>{rp.name}</span>
                  {rp.isMicMuted && <MicOff size={12} className="text-rose-400" />}
                </div>
              </div>
            ))}
          </div>
        ) : (
          /* Voice Call / Ringing Avatar View */
          <div className="flex flex-col items-center text-center max-w-sm w-full">
            <div className="relative mb-6">
              <div className="absolute -inset-4 rounded-full bg-emerald-500/20 animate-ping" />
              <div className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-gradient-to-br from-indigo-600 via-purple-600 to-pink-600 p-1 shadow-2xl">
                <div className="w-full h-full rounded-full bg-slate-900 flex items-center justify-center overflow-hidden text-4xl font-black text-white">
                  {isGroup ? (
                    <Users size={46} className="text-indigo-300" />
                  ) : peerPhoto ? (
                    <img src={peerPhoto} alt={peerDisplayName} className="w-full h-full object-cover" />
                  ) : (
                    peerDisplayName.charAt(0).toUpperCase()
                  )}
                </div>
              </div>
            </div>

            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white mb-1.5">
              {peerDisplayName}
            </h2>
            <p className="text-sm text-slate-300 font-medium flex items-center gap-2">
              {phase === 'CONNECTING' && <Loader2 size={15} className="animate-spin text-emerald-400" />}
              <span>
                {phase === 'INCOMING'
                  ? `Incoming NSTA ${isVideoCall ? 'Video' : 'Voice'} Call`
                  : phase === 'OUTGOING'
                  ? 'Ringing friend...'
                  : phase === 'CONNECTING'
                  ? roomStateText
                  : remoteParticipants.length > 0
                  ? `${remoteParticipants.map((r) => r.name).join(', ')} connected · ${formatCallDuration(elapsedSec)}`
                  : `Calling · ${formatCallDuration(elapsedSec)}`}
              </span>
            </p>
          </div>
        )}

        {/* Local Self Camera PIP Preview */}
        {hasLocalVideoPreview && (phase === 'ACTIVE' || phase === 'CONNECTING') && (
          <div className="absolute bottom-4 right-4 z-30 w-28 h-40 sm:w-36 sm:h-48 rounded-2xl overflow-hidden bg-slate-900 border-2 border-white/25 shadow-2xl">
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-cover ${facingMode === 'user' ? '-scale-x-100' : ''}`}
            />
            <span className="absolute bottom-1.5 left-1.5 text-[10px] font-bold bg-black/60 px-1.5 py-0.5 rounded">
              You
            </span>
          </div>
        )}
      </main>

      {/* Bottom Controls */}
      <footer className="relative z-20 px-6 pb-[max(26px,env(safe-area-inset-bottom,0px))] pt-4">
        {phase === 'INCOMING' ? (
          <div className="max-w-xs mx-auto flex items-center justify-around">
            <button
              type="button"
              onClick={onRejectIncoming}
              className="flex flex-col items-center gap-2 cursor-pointer group"
            >
              <span className="w-16 h-16 rounded-full bg-rose-600 group-hover:bg-rose-500 active:scale-95 transition-all flex items-center justify-center shadow-lg shadow-rose-900/50">
                <PhoneOff size={26} />
              </span>
              <span className="text-xs font-semibold text-rose-200">Decline</span>
            </button>

            <button
              type="button"
              onClick={onAcceptIncoming}
              className="flex flex-col items-center gap-2 cursor-pointer group"
            >
              <span className="w-16 h-16 rounded-full bg-emerald-500 group-hover:bg-emerald-400 active:scale-95 transition-all flex items-center justify-center shadow-lg shadow-emerald-900/50 animate-bounce">
                {isVideoCall ? <Video size={26} /> : <Phone size={26} />}
              </span>
              <span className="text-xs font-semibold text-emerald-200">Accept</span>
            </button>
          </div>
        ) : (
          <div className="max-w-md mx-auto flex items-center justify-center gap-3 sm:gap-5">
            {(phase === 'ACTIVE' || phase === 'CONNECTING') && (
              <>
                <button
                  type="button"
                  onClick={toggleMic}
                  className={`w-13 h-13 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                    isMicMuted ? 'bg-white text-slate-950' : 'bg-white/15 hover:bg-white/25 text-white'
                  }`}
                  title={isMicMuted ? 'Unmute Microphone' : 'Mute Microphone'}
                >
                  {isMicMuted ? <MicOff size={22} /> : <Mic size={22} />}
                </button>

                <button
                  type="button"
                  onClick={toggleCamera}
                  className={`w-13 h-13 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                    isCameraOn ? 'bg-white text-slate-950' : 'bg-white/15 hover:bg-white/25 text-white'
                  }`}
                  title={isCameraOn ? 'Turn Camera Off' : 'Turn Camera On'}
                >
                  {isCameraOn ? <Video size={22} /> : <VideoOff size={22} />}
                </button>

                {isCameraOn && (
                  <button
                    type="button"
                    onClick={flipCamera}
                    className="w-13 h-13 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-all cursor-pointer"
                    title="Flip Camera"
                  >
                    <RefreshCw size={20} />
                  </button>
                )}

                <button
                  type="button"
                  onClick={toggleSpeaker}
                  className={`w-13 h-13 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                    isSpeakerOn ? 'bg-white/25 text-emerald-300' : 'bg-white/10 text-slate-300'
                  }`}
                  title={isSpeakerOn ? 'Speaker On' : 'Earpiece / Normal Audio'}
                >
                  {isSpeakerOn ? <Volume2 size={22} /> : <VolumeX size={22} />}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => onEndCall(elapsedSec)}
              className="w-16 h-14 rounded-full bg-rose-600 hover:bg-rose-500 active:scale-95 text-white flex items-center justify-center shadow-xl shadow-rose-950/60 transition-all cursor-pointer"
              title="End Call"
            >
              <PhoneOff size={24} />
            </button>
          </div>
        )}
      </footer>
    </div>
  );
};

export default NstaCallOverlay;
