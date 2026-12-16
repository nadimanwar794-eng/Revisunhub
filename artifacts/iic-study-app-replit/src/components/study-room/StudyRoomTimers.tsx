import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Clock, FastForward, SlidersHorizontal, Smartphone, Timer } from 'lucide-react';
import { formatDayHourMinSec, GroupStudyRoom } from '../../services/groupStudyService';

export function getRemainingTestSeconds(liveMcq?: GroupStudyRoom['liveMcq'] | null, now: number = Date.now()): number {
  if (!liveMcq) return 0;
  const totalEnd =
    liveMcq.testEndTime ||
    (liveMcq.testStartTime
      ? liveMcq.testStartTime + (liveMcq.totalTestDurationMinutes || 15) * 60000
      : now + 600000);
  return Math.max(0, Math.floor((totalEnd - now) / 1000));
}

export const RoomExpiryWatcher: React.FC<{
  roomId?: string;
  createdAt?: number | string;
  expiresAt?: number | string;
  durationMinutes?: number;
  isExpired?: boolean;
  onExpire: () => void;
}> = React.memo(({ roomId, createdAt, expiresAt, durationMinutes, isExpired, onExpire }) => {
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;
  const firedForRoomRef = useRef<string>('');

  useEffect(() => {
    if (!roomId || isExpired) return;
    const createdTime =
      typeof createdAt === 'number' ? createdAt : createdAt ? new Date(createdAt).getTime() : Date.now();
    const expiresTime =
      typeof expiresAt === 'number' ? expiresAt : expiresAt ? new Date(expiresAt).getTime() : 0;
    const expiry = expiresTime > 0 ? expiresTime : createdTime + (durationMinutes || 30) * 60 * 1000;
    if (!expiry || Number.isNaN(expiry)) return;

    const sessionKey = `${roomId}:${expiry}`;
    if (firedForRoomRef.current === sessionKey) return;

    let timerId: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      const diffMs = expiry - Date.now();
      if (diffMs <= 0) {
        if (firedForRoomRef.current !== sessionKey) {
          firedForRoomRef.current = sessionKey;
          onExpireRef.current();
        }
        return;
      }
      // Cap single setTimeout chunk to 30s to handle background tab sleep accurately without 1s ticks
      timerId = setTimeout(schedule, Math.min(diffMs + 50, 30000));
    };

    schedule();
    return () => {
      if (timerId) clearTimeout(timerId);
    };
  }, [roomId, createdAt, expiresAt, durationMinutes, isExpired]);

  return null;
});

export const ScheduledAutoStartWatcher: React.FC<{
  roomId?: string;
  scheduledStartTime?: number;
  enabled: boolean;
  isElectedRunner: boolean;
  onTriggerStart: () => void;
}> = React.memo(({ roomId, scheduledStartTime, enabled, isElectedRunner, onTriggerStart }) => {
  const cbRef = useRef(onTriggerStart);
  cbRef.current = onTriggerStart;
  const triggeredRef = useRef<string>('');

  useEffect(() => {
    if (!roomId || !enabled || !scheduledStartTime || !isElectedRunner) return;
    const key = `${roomId}:${scheduledStartTime}`;
    if (triggeredRef.current === key) return;

    let timerId: ReturnType<typeof setTimeout> | null = null;
    const check = () => {
      const diffMs = scheduledStartTime - Date.now();
      if (diffMs <= 0) {
        if (triggeredRef.current !== key) {
          triggeredRef.current = key;
          cbRef.current();
        }
        return;
      }
      timerId = setTimeout(check, Math.min(diffMs + 50, 15000));
    };

    check();
    return () => {
      if (timerId) clearTimeout(timerId);
    };
  }, [roomId, scheduledStartTime, enabled, isElectedRunner]);

  return null;
});

export const ScheduledRoomCountdown: React.FC<{
  scheduledStartTime: number;
  variant: 'card' | 'host_banner' | 'student_banner';
}> = React.memo(({ scheduledStartTime, variant }) => {
  const [now, setNow] = useState<number>(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [scheduledStartTime]);

  if (variant === 'student_banner' && scheduledStartTime <= now) {
    return null;
  }

  const cd = formatDayHourMinSec(scheduledStartTime, now);

  if (variant === 'card') {
    return (
      <div className="mb-3 p-2.5 rounded-xl bg-amber-950/40 border border-amber-500/40 text-amber-300 shadow-inner">
        <div className="flex items-center justify-between gap-1.5 mb-1.5">
          <span className="text-[10px] font-black uppercase tracking-wider text-amber-400 flex items-center gap-1">
            <Clock size={11} className="text-amber-400 shrink-0" />
            <span>{cd.isStarted ? 'Test Time Active:' : '⏳ Room Cooldown (Starts In):'}</span>
          </span>
          {cd.isStarted && <span className="text-[10px] font-black text-emerald-400 animate-pulse">🟢 Active Now!</span>}
        </div>
        <div className="flex items-center justify-center gap-1 font-mono text-center">
          <div className="flex-1 py-1 px-1 rounded-lg bg-slate-950/90 border border-amber-500/30">
            <span className="block text-xs font-black text-amber-300">{cd.days}</span>
            <span className="block text-[8px] font-bold uppercase tracking-wider text-slate-400">Day</span>
          </div>
          <span className="text-amber-400 font-bold text-xs">:</span>
          <div className="flex-1 py-1 px-1 rounded-lg bg-slate-950/90 border border-amber-500/30">
            <span className="block text-xs font-black text-amber-300">{String(cd.hours).padStart(2, '0')}</span>
            <span className="block text-[8px] font-bold uppercase tracking-wider text-slate-400">Hour</span>
          </div>
          <span className="text-amber-400 font-bold text-xs">:</span>
          <div className="flex-1 py-1 px-1 rounded-lg bg-slate-950/90 border border-amber-500/30">
            <span className="block text-xs font-black text-amber-300">{String(cd.minutes).padStart(2, '0')}</span>
            <span className="block text-[8px] font-bold uppercase tracking-wider text-slate-400">Min</span>
          </div>
          <span className="text-amber-400 font-bold text-xs">:</span>
          <div className="flex-1 py-1 px-1 rounded-lg bg-slate-950/90 border border-amber-500/30">
            <span className="block text-xs font-black text-amber-300">{String(cd.seconds).padStart(2, '0')}</span>
            <span className="block text-[8px] font-bold uppercase tracking-wider text-slate-400">Sec</span>
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'host_banner') {
    return (
      <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-500/20 via-orange-500/20 to-purple-500/20 border border-amber-500/40 text-center space-y-3 max-w-md mx-auto shadow-xl">
        <div className="flex items-center justify-center gap-2 text-amber-300 font-black text-sm">
          <Clock size={16} className="text-amber-400" />
          <span>⏰ Scheduled MCQ Test Room</span>
        </div>
        <p className="text-xs text-slate-200">
          Test Start Samay:{' '}
          <b className="text-white">
            {new Date(scheduledStartTime).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
          </b>
        </p>
        <div className="flex items-center justify-center gap-2 py-1">
          <div className="flex items-center gap-1.5 font-mono">
            <div className="px-3 py-2 rounded-xl bg-slate-950/90 border border-amber-500/40 text-center min-w-[50px] shadow-inner">
              <span className="block text-base font-black text-amber-300">{cd.days}</span>
              <span className="block text-[8px] font-bold uppercase tracking-wider text-slate-400">Day</span>
            </div>
            <span className="font-bold text-amber-400 text-sm">:</span>
            <div className="px-3 py-2 rounded-xl bg-slate-950/90 border border-amber-500/40 text-center min-w-[50px] shadow-inner">
              <span className="block text-base font-black text-amber-300">{String(cd.hours).padStart(2, '0')}</span>
              <span className="block text-[8px] font-bold uppercase tracking-wider text-slate-400">Hour</span>
            </div>
            <span className="font-bold text-amber-400 text-sm">:</span>
            <div className="px-3 py-2 rounded-xl bg-slate-950/90 border border-amber-500/40 text-center min-w-[50px] shadow-inner">
              <span className="block text-base font-black text-amber-300">{String(cd.minutes).padStart(2, '0')}</span>
              <span className="block text-[8px] font-bold uppercase tracking-wider text-slate-400">Min</span>
            </div>
            <span className="font-bold text-amber-400 text-sm">:</span>
            <div className="px-3 py-2 rounded-xl bg-slate-950/90 border border-amber-500/40 text-center min-w-[50px] shadow-inner">
              <span className="block text-base font-black text-amber-300">{String(cd.seconds).padStart(2, '0')}</span>
              <span className="block text-[8px] font-bold uppercase tracking-wider text-slate-400">Sec</span>
            </div>
          </div>
        </div>
        <p className="text-[11px] text-slate-300">
          ⚡ <b>Host ke bina bhi chalega:</b> Time aane par test <b>automatically start</b> ho jayega aur questions auto-advance honge!
        </p>
      </div>
    );
  }

  return (
    <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-center space-y-2.5">
      <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-amber-500/20 text-amber-300 text-xs font-black animate-pulse">
        <Clock size={15} /> ⏰ Scheduled Test Cooldown
      </div>
      <p className="text-xs text-slate-300 font-medium leading-relaxed">
        Yeh room schedule kiya gaya hai. Niche diye gaye countdown ke mutabiq test auto-start hoga:
      </p>
      <div className="flex items-center justify-center gap-1 font-mono text-center py-1">
        <div className="flex-1 max-w-[60px] py-1.5 px-1 rounded-xl bg-slate-950 border border-amber-500/30">
          <span className="block text-sm font-black text-amber-300">{cd.days}</span>
          <span className="block text-[8px] font-bold uppercase tracking-wider text-slate-400">Day</span>
        </div>
        <span className="text-amber-400 font-bold text-sm">:</span>
        <div className="flex-1 max-w-[60px] py-1.5 px-1 rounded-xl bg-slate-950 border border-amber-500/30">
          <span className="block text-sm font-black text-amber-300">{String(cd.hours).padStart(2, '0')}</span>
          <span className="block text-[8px] font-bold uppercase tracking-wider text-slate-400">Hour</span>
        </div>
        <span className="text-amber-400 font-bold text-sm">:</span>
        <div className="flex-1 max-w-[60px] py-1.5 px-1 rounded-xl bg-slate-950 border border-amber-500/30">
          <span className="block text-sm font-black text-amber-300">{String(cd.minutes).padStart(2, '0')}</span>
          <span className="block text-[8px] font-bold uppercase tracking-wider text-slate-400">Min</span>
        </div>
        <span className="text-amber-400 font-bold text-sm">:</span>
        <div className="flex-1 max-w-[60px] py-1.5 px-1 rounded-xl bg-slate-950 border border-amber-500/30">
          <span className="block text-sm font-black text-amber-300">{String(cd.seconds).padStart(2, '0')}</span>
          <span className="block text-[8px] font-bold uppercase tracking-wider text-slate-400">Sec</span>
        </div>
      </div>
      <p className="text-[11px] text-slate-400">
        ⚡ <b>Auto-Run ON:</b> Host online na ho tab bhi time hote hi test shuru ho jayega.
      </p>
    </div>
  );
});

export const SelfPacedTimeWatcher: React.FC<{
  active: boolean;
  liveMcq?: GroupStudyRoom['liveMcq'] | null;
  onTimeUp: () => void;
}> = React.memo(({ active, liveMcq, onTimeUp }) => {
  const cbRef = useRef(onTimeUp);
  cbRef.current = onTimeUp;
  const firedRef = useRef<string>('');

  useEffect(() => {
    if (!active || !liveMcq) return;
    const key = `${liveMcq.testStartTime || 0}:${liveMcq.testEndTime || 0}:${liveMcq.totalTestDurationMinutes || 15}`;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    const check = () => {
      const rem = getRemainingTestSeconds(liveMcq);
      if (rem <= 0) {
        if (firedRef.current !== key) {
          firedRef.current = key;
          cbRef.current();
        }
        return;
      }
      timerId = setTimeout(check, Math.min(rem * 1000, 10000));
    };
    check();
    return () => {
      if (timerId) clearTimeout(timerId);
    };
  }, [active, liveMcq?.testStartTime, liveMcq?.testEndTime, liveMcq?.totalTestDurationMinutes]);

  return null;
});

export const SelfPacedExamTimerBadge: React.FC<{
  liveMcq?: GroupStudyRoom['liveMcq'] | null;
}> = React.memo(({ liveMcq }) => {
  const [secsLeft, setSecsLeft] = useState<number>(() => getRemainingTestSeconds(liveMcq));

  useEffect(() => {
    const update = () => setSecsLeft(getRemainingTestSeconds(liveMcq));
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [liveMcq?.testEndTime, liveMcq?.testStartTime, liveMcq?.totalTestDurationMinutes]);

  const mins = Math.floor(secsLeft / 60);
  const secs = secsLeft % 60;
  const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  return (
    <span
      className={`font-mono font-black px-2.5 py-1 rounded-xl border flex items-center gap-1.5 text-xs shadow-sm ${
        secsLeft <= 120
          ? 'bg-rose-500/20 text-rose-300 border-rose-500/50 animate-pulse'
          : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
      }`}
    >
      <Timer size={14} className={secsLeft <= 120 ? 'text-rose-400' : 'text-emerald-400'} />
      <span>Exam: {formatted}</span>
    </span>
  );
});

export const EarlySubmitRemainingBox: React.FC<{
  liveMcq?: GroupStudyRoom['liveMcq'] | null;
}> = React.memo(({ liveMcq }) => {
  const [secsLeft, setSecsLeft] = useState<number>(() => getRemainingTestSeconds(liveMcq));

  useEffect(() => {
    const update = () => setSecsLeft(getRemainingTestSeconds(liveMcq));
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [liveMcq?.testEndTime, liveMcq?.testStartTime, liveMcq?.totalTestDurationMinutes]);

  return (
    <div className="p-3 rounded-2xl bg-slate-950/80 border border-slate-800 text-center col-span-2 sm:col-span-3">
      <span className="block text-[10px] font-bold text-slate-400">Bacha Samay</span>
      <span className="text-lg font-black text-cyan-300 font-mono">
        {Math.floor(secsLeft / 60)}:{String(secsLeft % 60).padStart(2, '0')}
      </span>
    </div>
  );
});

export const SubmitConfirmRemainingText: React.FC<{
  liveMcq?: GroupStudyRoom['liveMcq'] | null;
}> = React.memo(({ liveMcq }) => {
  const [secsLeft, setSecsLeft] = useState<number>(() => getRemainingTestSeconds(liveMcq));

  useEffect(() => {
    const update = () => setSecsLeft(getRemainingTestSeconds(liveMcq));
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [liveMcq?.testEndTime, liveMcq?.testStartTime, liveMcq?.totalTestDurationMinutes]);

  return (
    <span className="font-black text-cyan-300">
      {Math.floor(secsLeft / 60)}m {secsLeft % 60}s
    </span>
  );
});

export const PaceTimerButton: React.FC<{
  paceSeconds: number;
  resetToken: string | number;
  vibrateEnabled: boolean;
  isMixMode: boolean;
  onPaceAlert: () => void;
  onClick: () => void;
}> = React.memo(({ paceSeconds, resetToken, vibrateEnabled, isMixMode, onPaceAlert, onClick }) => {
  const [left, setLeft] = useState<number>(paceSeconds || 20);
  const firedRef = useRef<boolean>(false);
  const onAlertRef = useRef(onPaceAlert);
  onAlertRef.current = onPaceAlert;
  const vibrateRef = useRef(vibrateEnabled);
  vibrateRef.current = vibrateEnabled;

  useEffect(() => {
    setLeft(paceSeconds || 20);
    firedRef.current = false;
    if (!isMixMode) return;

    const id = setInterval(() => {
      setLeft((prev) => {
        const next = Math.max(0, prev - 1);
        if (next === 0 && !firedRef.current) {
          firedRef.current = true;
          if (vibrateRef.current && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
            try {
              navigator.vibrate([150, 70, 150]);
            } catch {}
          }
          onAlertRef.current();
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [paceSeconds, resetToken, isMixMode]);

  return (
    <button
      type="button"
      onClick={onClick}
      className={`font-mono font-black px-2 py-1 rounded-xl border text-[11px] flex items-center gap-1 transition cursor-pointer select-none active:scale-95 ${
        left === 0
          ? 'bg-purple-600 text-white border-purple-400 animate-bounce shadow-md shadow-purple-500/30'
          : 'bg-slate-800/90 hover:bg-slate-700 text-purple-300 border-purple-500/40 hover:border-purple-300'
      }`}
      title="Ideal Question Pace: Click to change time & vibration alert"
    >
      <Smartphone size={12} className={left === 0 ? 'text-white' : 'text-purple-400'} />
      <span>{left === 0 ? '📳 Pace Alert!' : `${left}s Pace`}</span>
      <SlidersHorizontal size={11} className="text-purple-300 opacity-70 ml-0.5" />
    </button>
  );
});

function usePerQuestionRemaining(startedAt: number, duration: number): number {
  const calc = () => {
    const base = startedAt > 0 ? startedAt : Date.now();
    const elapsed = Math.floor((Date.now() - base) / 1000);
    return Math.max(0, duration - elapsed);
  };
  const [rem, setRem] = useState<number>(calc);

  useEffect(() => {
    setRem(calc());
    const id = setInterval(() => setRem(calc()), 1000);
    return () => clearInterval(id);
  }, [startedAt, duration]);

  return rem;
}

export const PerQuestionTimeoutWatcher: React.FC<{
  active: boolean;
  questionKey: string;
  startedAt: number;
  duration: number;
  isElectedRunner: boolean;
  onTimeout: () => void;
}> = React.memo(({ active, questionKey, startedAt, duration, isElectedRunner, onTimeout }) => {
  const cbRef = useRef(onTimeout);
  cbRef.current = onTimeout;
  const firedKeyRef = useRef<string>('');

  useEffect(() => {
    if (!active || !isElectedRunner) return;
    const base = startedAt > 0 ? startedAt : Date.now();
    const endAt = base + duration * 1000;
    const diffMs = endAt - Date.now();
    if (diffMs <= 0) {
      if (firedKeyRef.current !== questionKey) {
        firedKeyRef.current = questionKey;
        cbRef.current();
      }
      return;
    }
    const id = setTimeout(() => {
      if (firedKeyRef.current !== questionKey) {
        firedKeyRef.current = questionKey;
        cbRef.current();
      }
    }, diffMs + 50);
    return () => clearTimeout(id);
  }, [active, questionKey, startedAt, duration, isElectedRunner]);

  return null;
});

export const PerQuestionTimerBadge: React.FC<{
  startedAt: number;
  duration: number;
  isProjector: boolean;
}> = React.memo(({ startedAt, duration, isProjector }) => {
  const rem = usePerQuestionRemaining(startedAt, duration);
  return (
    <span
      className={`font-mono font-black flex items-center gap-1 ${
        isProjector
          ? 'text-xl sm:text-2xl text-cyan-300'
          : rem <= 5
          ? 'text-rose-400 animate-pulse text-base'
          : 'text-amber-400 text-sm'
      }`}
    >
      <Timer size={14} /> {rem}s
    </span>
  );
});

export const PerQuestionProgressBar: React.FC<{
  startedAt: number;
  duration: number;
  isProjector: boolean;
  isRevision: boolean;
}> = React.memo(({ startedAt, duration, isProjector, isRevision }) => {
  const rem = usePerQuestionRemaining(startedAt, duration);
  return (
    <div
      className={`h-full transition-all duration-1000 ${
        isProjector
          ? 'bg-cyan-400'
          : isRevision
          ? 'bg-purple-500'
          : rem <= 5
          ? 'bg-rose-500 animate-pulse'
          : 'bg-amber-400'
      }`}
      style={{
        width: `${Math.max(0, Math.min(100, (rem / Math.max(1, duration)) * 100))}%`,
      }}
    />
  );
});

export const AnsweredQuestionTimerNotice: React.FC<{
  startedAt: number;
  duration: number;
  selectedOption: number | null;
}> = React.memo(({ startedAt, duration, selectedOption }) => {
  const rem = usePerQuestionRemaining(startedAt, duration);
  return (
    <div className="text-center text-xs font-medium text-slate-400">
      <span className="text-indigo-300 font-black flex items-center justify-center gap-1.5">
        <CheckCircle2 size={15} /> Aapka Uttar Darj Ho Gaya! (Option{' '}
        {selectedOption !== null ? String.fromCharCode(65 + selectedOption) : ''} Chuna) • Timer khatam hote hi agla sawal aayega ({rem}s)...
      </span>
    </div>
  );
});

function useRevealCountdown(questionKey: string, autoAdvance: boolean): number {
  const [sec, setSec] = useState<number>(2);

  useEffect(() => {
    setSec(2);
    if (!autoAdvance) return;
    const id = setInterval(() => {
      setSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [questionKey, autoAdvance]);

  return sec;
}

export const RevealAutoAdvanceWatcher: React.FC<{
  active: boolean;
  questionKey: string;
  shouldAutoAdvance: boolean;
  isElectedRunner: boolean;
  onAdvance: () => void;
}> = React.memo(({ active, questionKey, shouldAutoAdvance, isElectedRunner, onAdvance }) => {
  const cbRef = useRef(onAdvance);
  cbRef.current = onAdvance;
  const firedRef = useRef<string>('');

  useEffect(() => {
    if (!active || !shouldAutoAdvance || !isElectedRunner) return;
    const id = setTimeout(() => {
      if (firedRef.current !== questionKey) {
        firedRef.current = questionKey;
        cbRef.current();
      }
    }, 2000);
    return () => clearTimeout(id);
  }, [active, questionKey, shouldAutoAdvance, isElectedRunner]);

  return null;
});

export const RevealCountdownBadge: React.FC<{
  questionKey: string;
  autoAdvance: boolean;
}> = React.memo(({ questionKey, autoAdvance }) => {
  const sec = useRevealCountdown(questionKey, autoAdvance);
  return (
    <span className="font-mono font-black px-2.5 py-0.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 flex items-center gap-1 text-xs animate-pulse">
      <FastForward size={14} /> Agla Sawal: {sec}s
    </span>
  );
});

export const RevealProgressBar: React.FC<{
  questionKey: string;
  autoAdvance: boolean;
}> = React.memo(({ questionKey, autoAdvance }) => {
  const sec = useRevealCountdown(questionKey, autoAdvance);
  return (
    <div
      className="h-full bg-emerald-400 transition-all duration-1000"
      style={{
        width: `${Math.max(10, ((2 - sec) / 2) * 100)}%`,
      }}
    />
  );
});

export const RevealInlineBadge: React.FC<{
  questionKey: string;
  autoAdvance: boolean;
}> = React.memo(({ questionKey, autoAdvance }) => {
  const sec = useRevealCountdown(questionKey, autoAdvance);
  return (
    <span className="text-[11px] font-black text-emerald-400 bg-emerald-900/50 px-2 py-0.5 rounded">
      Agla Sawal {sec}s me 🚀
    </span>
  );
});

export const RevealSyncNextLabel: React.FC<{
  questionKey: string;
  autoAdvance: boolean;
}> = React.memo(({ questionKey, autoAdvance }) => {
  const sec = useRevealCountdown(questionKey, autoAdvance);
  return <>Sync Next ➡️ ({sec}s)</>;
});
