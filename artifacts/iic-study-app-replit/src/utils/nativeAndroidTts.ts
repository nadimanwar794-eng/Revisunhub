import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

interface NativeVoiceInfo {
  name: string;
  lang: string;
  voiceURI: string;
  localService: boolean;
  default: boolean;
}

interface NativeTtsEvent {
  type: 'start' | 'boundary' | 'end' | 'cancel' | 'error';
  id: string;
  charIndex?: number;
  charLength?: number;
  interrupted?: boolean;
  errorCode?: number;
}

interface NstaTtsPluginInterface {
  getVoices(): Promise<{ ready: boolean; voices: NativeVoiceInfo[] }>;
  speak(options: {
    id: string;
    text: string;
    lang?: string;
    rate?: number;
    pitch?: number;
    volume?: number;
    voiceURI?: string;
    flush?: boolean;
  }): Promise<{ started: boolean; queued?: boolean }>;
  stop(): Promise<void>;
  addListener(
    eventName: 'ttsEvent',
    listenerFunc: (event: NativeTtsEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'ttsReady',
    listenerFunc: (event: { ready: boolean; voices: NativeVoiceInfo[] }) => void
  ): Promise<PluginListenerHandle>;
}

const NstaTts = registerPlugin<NstaTtsPluginInterface>('NstaTts');

interface TextSlice {
  text: string;
  offset: number;
}

const MAX_NATIVE_CHUNK_CHARS = 2800;

/**
 * Splits long text into natural sentence slices <= 2800 chars (safely below Android
 * TextToSpeech.getMaxSpeechInputLength() of 4000 chars) while preserving exact
 * character offsets for word-boundary highlighting.
 */
function splitTextWithOffsets(source: string, baseOffset = 0): TextSlice[] {
  const slices: TextSlice[] = [];
  const totalLen = source.length;
  let pos = 0;

  while (pos < totalLen) {
    // Skip leading whitespace while preserving accurate offset
    while (pos < totalLen && /\s/.test(source[pos])) {
      pos++;
    }
    if (pos >= totalLen) break;

    const remaining = totalLen - pos;
    if (remaining <= MAX_NATIVE_CHUNK_CHARS) {
      const piece = source.slice(pos).trimEnd();
      if (piece) {
        slices.push({ text: piece, offset: baseOffset + pos });
      }
      break;
    }

    const windowStr = source.slice(pos, pos + MAX_NATIVE_CHUNK_CHARS);
    let splitLen = MAX_NATIVE_CHUNK_CHARS;

    // 1. Prefer Hindi danda or sentence-ending punctuation
    const sentenceMatch = windowStr.match(/[।.!?][^।.!?]*$/);
    if (sentenceMatch && sentenceMatch.index !== undefined && sentenceMatch.index + 1 >= 80) {
      splitLen = sentenceMatch.index + 1;
    } else {
      // 2. Fallback to newline or clause punctuation
      const midPunct = Math.max(
        windowStr.lastIndexOf('\n'),
        windowStr.lastIndexOf(';'),
        windowStr.lastIndexOf(','),
        windowStr.lastIndexOf(':')
      );
      if (midPunct >= 80) {
        splitLen = midPunct + 1;
      } else {
        // 3. Fallback to word boundary
        const space = windowStr.lastIndexOf(' ');
        if (space >= 80) {
          splitLen = space + 1;
        }
      }
    }

    const piece = source.slice(pos, pos + splitLen).trimEnd();
    if (piece) {
      slices.push({ text: piece, offset: baseOffset + pos });
    }
    pos += splitLen;
  }

  return slices;
}

type ListenerEntry = (ev: any) => void;

class SimpleEventTarget {
  private _listeners = new Map<string, Set<ListenerEntry>>();

  addEventListener(type: string, listener: EventListenerOrEventListenerObject | null): void {
    if (!listener) return;
    const fn: ListenerEntry =
      typeof listener === 'function'
        ? listener
        : (ev) => listener.handleEvent(ev);
    let set = this._listeners.get(type);
    if (!set) {
      set = new Set();
      this._listeners.set(type, set);
    }
    set.add(fn);
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null): void {
    if (!listener) return;
    const set = this._listeners.get(type);
    if (!set) return;
    if (typeof listener === 'function') {
      set.delete(listener);
    }
  }

  dispatchEvent(event: Event): boolean {
    const type = event.type;
    const directHandler = (this as any)[`on${type}`];
    if (typeof directHandler === 'function') {
      try {
        directHandler.call(this, event);
      } catch (err) {
        console.warn('[NstaNativeTTS] handler error:', err);
      }
    }
    const set = this._listeners.get(type);
    if (set) {
      for (const fn of Array.from(set)) {
        try {
          fn.call(this, event);
        } catch (err) {
          console.warn('[NstaNativeTTS] listener error:', err);
        }
      }
    }
    return true;
  }
}

class NativeSpeechSynthesisUtterance extends SimpleEventTarget {
  text: string;
  lang: string = '';
  voice: SpeechSynthesisVoice | null = null;
  volume: number = 1;
  rate: number = 1;
  pitch: number = 1;

  onstart: ((this: SpeechSynthesisUtterance, ev: SpeechSynthesisEvent) => any) | null = null;
  onend: ((this: SpeechSynthesisUtterance, ev: SpeechSynthesisEvent) => any) | null = null;
  onerror: ((this: SpeechSynthesisUtterance, ev: SpeechSynthesisErrorEvent) => any) | null = null;
  onpause: ((this: SpeechSynthesisUtterance, ev: SpeechSynthesisEvent) => any) | null = null;
  onresume: ((this: SpeechSynthesisUtterance, ev: SpeechSynthesisEvent) => any) | null = null;
  onmark: ((this: SpeechSynthesisUtterance, ev: SpeechSynthesisEvent) => any) | null = null;
  onboundary: ((this: SpeechSynthesisUtterance, ev: SpeechSynthesisEvent) => any) | null = null;

  constructor(text?: string) {
    super();
    this.text = text !== undefined && text !== null ? String(text) : '';
  }
}

interface ActiveUtteranceState {
  utterance: NativeSpeechSynthesisUtterance;
  slices: TextSlice[];
  sliceIndex: number;
  currentChunkId: string;
  started: boolean;
  startedAt: number;
  lastCharIndex: number;
}

function createSynthEvent(
  type: string,
  utterance: NativeSpeechSynthesisUtterance,
  extra: Record<string, any> = {}
): any {
  const base = typeof Event !== 'undefined' ? new Event(type) : ({ type } as any);
  Object.defineProperties(base, {
    utterance: { value: utterance, enumerable: true },
    charIndex: { value: extra.charIndex ?? 0, enumerable: true },
    charLength: { value: extra.charLength ?? 0, enumerable: true },
    elapsedTime: { value: extra.elapsedTime ?? 0, enumerable: true },
    name: { value: extra.name ?? '', enumerable: true },
    ...(extra.error !== undefined ? { error: { value: extra.error, enumerable: true } } : {}),
  });
  return base;
}

let _polyfillInstalled = false;

/**
 * Installs a spec-compliant window.speechSynthesis & window.SpeechSynthesisUtterance
 * backed by Android's native TextToSpeech engine (via the NstaTts Capacitor plugin).
 * Safe no-op on web browsers and iOS.
 */
export function installNativeAndroidTtsPolyfill(): void {
  if (_polyfillInstalled) return;
  if (typeof window === 'undefined') return;
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
  if (!Capacitor.isPluginAvailable('NstaTts')) return;

  _polyfillInstalled = true;

  let cachedVoices: SpeechSynthesisVoice[] = [];
  const queue: NativeSpeechSynthesisUtterance[] = [];
  let active: ActiveUtteranceState | null = null;
  let paused = false;
  let seq = 0;

  const updateVoices = (rawVoices: NativeVoiceInfo[] | undefined) => {
    if (!Array.isArray(rawVoices) || rawVoices.length === 0) return;
    cachedVoices = rawVoices.map((v) => ({
      default: Boolean(v.default),
      lang: v.lang || 'hi-IN',
      localService: v.localService !== false,
      name: v.name || v.lang || 'Android TTS',
      voiceURI: v.voiceURI || v.name || v.lang || 'default',
    }));
    const ev = typeof Event !== 'undefined' ? new Event('voiceschanged') : ({ type: 'voiceschanged' } as Event);
    synth.dispatchEvent(ev);
  };

  const speakCurrentSlice = (state: ActiveUtteranceState) => {
    if (active !== state || paused) return;
    if (state.sliceIndex >= state.slices.length) {
      const finished = state.utterance;
      const elapsed = Date.now() - state.startedAt;
      active = null;
      finished.dispatchEvent(createSynthEvent('end', finished, { elapsedTime: elapsed }));
      pumpQueue();
      return;
    }

    const slice = state.slices[state.sliceIndex];
    const chunkId = `nsta_utt_${++seq}`;
    state.currentChunkId = chunkId;

    const u = state.utterance;
    const voiceURI = u.voice?.voiceURI || '';
    const lang = u.lang || u.voice?.lang || '';

    void NstaTts.speak({
      id: chunkId,
      text: slice.text,
      lang,
      rate: Number.isFinite(u.rate) && u.rate > 0 ? u.rate : 1.0,
      pitch: Number.isFinite(u.pitch) && u.pitch > 0 ? u.pitch : 1.0,
      volume: Number.isFinite(u.volume) ? u.volume : 1.0,
      voiceURI,
      flush: true,
    }).catch(() => {
      if (active === state && state.currentChunkId === chunkId) {
        const failed = state.utterance;
        active = null;
        failed.dispatchEvent(createSynthEvent('error', failed, { error: 'synthesis-failed' }));
        pumpQueue();
      }
    });
  };

  const pumpQueue = () => {
    if (active || paused) return;
    while (queue.length > 0) {
      const next = queue.shift()!;
      const slices = splitTextWithOffsets(next.text || '', 0);
      if (slices.length === 0) {
        next.dispatchEvent(createSynthEvent('end', next));
        continue;
      }
      active = {
        utterance: next,
        slices,
        sliceIndex: 0,
        currentChunkId: '',
        started: false,
        startedAt: Date.now(),
        lastCharIndex: 0,
      };
      speakCurrentSlice(active);
      return;
    }
  };

  class NativeSpeechSynthesis extends SimpleEventTarget {
    onvoiceschanged: ((this: SpeechSynthesis, ev: Event) => any) | null = null;

    get pending(): boolean {
      return queue.length > 0;
    }

    get speaking(): boolean {
      return active !== null && !paused;
    }

    get paused(): boolean {
      return paused;
    }

    getVoices(): SpeechSynthesisVoice[] {
      return cachedVoices.slice();
    }

    speak(utterance: SpeechSynthesisUtterance): void {
      if (!utterance) return;
      const nativeUtt =
        utterance instanceof NativeSpeechSynthesisUtterance
          ? utterance
          : Object.assign(new NativeSpeechSynthesisUtterance(utterance.text), utterance);
      queue.push(nativeUtt);
      if (!active && !paused) {
        pumpQueue();
      }
    }

    cancel(): void {
      queue.length = 0;
      active = null;
      paused = false;
      void NstaTts.stop().catch(() => {});
    }

    pause(): void {
      if (!active || paused) return;
      paused = true;
      active.currentChunkId = '';
      void NstaTts.stop().catch(() => {});
      active.utterance.dispatchEvent(
        createSynthEvent('pause', active.utterance, {
          charIndex: active.lastCharIndex,
          elapsedTime: Date.now() - active.startedAt,
        })
      );
    }

    resume(): void {
      // CRITICAL: Only resume if genuinely paused. Keepalive calls from Notes Reader
      // or pre-speak resume() calls while already speaking MUST be no-ops.
      if (!paused) return;
      paused = false;
      if (!active) {
        pumpQueue();
        return;
      }

      const resumeOffset = Math.max(0, Math.min(active.lastCharIndex, active.utterance.text.length));
      const remainingText = active.utterance.text.slice(resumeOffset);
      const nextSlices = splitTextWithOffsets(remainingText, resumeOffset);

      active.utterance.dispatchEvent(
        createSynthEvent('resume', active.utterance, {
          charIndex: resumeOffset,
          elapsedTime: Date.now() - active.startedAt,
        })
      );

      if (nextSlices.length === 0) {
        const finished = active.utterance;
        active = null;
        finished.dispatchEvent(createSynthEvent('end', finished));
        pumpQueue();
        return;
      }

      active.slices = nextSlices;
      active.sliceIndex = 0;
      speakCurrentSlice(active);
    }
  }

  const synth = new NativeSpeechSynthesis();

  // Subscribe to native Android TTS lifecycle & word-boundary callbacks
  void NstaTts.addListener('ttsEvent', (ev) => {
    if (!active || !ev?.id || ev.id !== active.currentChunkId) return;

    const currentSlice = active.slices[active.sliceIndex];
    const elapsed = Date.now() - active.startedAt;

    if (ev.type === 'start') {
      if (!active.started) {
        active.started = true;
        active.utterance.dispatchEvent(createSynthEvent('start', active.utterance, { elapsedTime: elapsed }));
      }
      return;
    }

    if (ev.type === 'boundary') {
      const globalCharIndex = (currentSlice?.offset ?? 0) + (ev.charIndex ?? 0);
      active.lastCharIndex = globalCharIndex;
      active.utterance.dispatchEvent(
        createSynthEvent('boundary', active.utterance, {
          name: 'word',
          charIndex: globalCharIndex,
          charLength: ev.charLength ?? 0,
          elapsedTime: elapsed,
        })
      );
      return;
    }

    if (ev.type === 'end') {
      if (!active.started) {
        active.started = true;
        active.utterance.dispatchEvent(createSynthEvent('start', active.utterance, { elapsedTime: elapsed }));
      }
      active.sliceIndex += 1;
      speakCurrentSlice(active);
      return;
    }

    if (ev.type === 'error') {
      const failed = active.utterance;
      active = null;
      failed.dispatchEvent(
        createSynthEvent('error', failed, {
          error: 'synthesis-failed',
          elapsedTime: elapsed,
        })
      );
      pumpQueue();
    }
  });

  void NstaTts.addListener('ttsReady', (payload) => {
    if (payload?.voices) {
      updateVoices(payload.voices);
    }
  });

  // Fetch initial voice list immediately (in case native TTS already initialized)
  void NstaTts.getVoices()
    .then((res) => {
      if (res?.voices) {
        updateVoices(res.voices);
      }
    })
    .catch(() => {});

  // Override WebView's missing/stubbed Web Speech API globals
  try {
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: NativeSpeechSynthesisUtterance,
      configurable: true,
      writable: true,
    });
  } catch {
    (window as any).SpeechSynthesisUtterance = NativeSpeechSynthesisUtterance;
  }

  try {
    Object.defineProperty(window, 'speechSynthesis', {
      value: synth,
      configurable: true,
      writable: true,
    });
  } catch {
    (window as any).speechSynthesis = synth;
  }
}
