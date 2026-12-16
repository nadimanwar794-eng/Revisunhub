
import { isNativeAndroid, getApiUrl } from './nativeAndroid';

export const getAvailableVoices = (): Promise<SpeechSynthesisVoice[]> => {
    if (!('speechSynthesis' in window)) {
        return Promise.resolve([]);
    }
    
    const voices = window.speechSynthesis.getVoices();
    if (voices.length > 0) {
        return Promise.resolve(voices);
    }

    return new Promise((resolve) => {
        const handler = () => {
            const v = window.speechSynthesis.getVoices();
            if (v.length > 0) {
                window.speechSynthesis.removeEventListener('voiceschanged', handler);
                resolve(v);
            }
        };
        
        window.speechSynthesis.addEventListener('voiceschanged', handler);

        setTimeout(() => {
             window.speechSynthesis.removeEventListener('voiceschanged', handler);
             resolve(window.speechSynthesis.getVoices());
        }, 1000);
    });
};

export const getCategorizedVoices = async () => {
    const voices = await getAvailableVoices();
    return {
        hindi: voices.filter(v => v.lang.includes('hi') || v.name.toLowerCase().includes('hindi')),
        indianEnglish: voices.filter(v => v.lang === 'en-IN' || (v.lang.includes('en') && v.name.toLowerCase().includes('india'))),
        others: voices.filter(v => !v.lang.includes('hi') && !v.name.toLowerCase().includes('hindi') && v.lang !== 'en-IN' && !v.name.toLowerCase().includes('india'))
    };
};

export const setPreferredVoice = (voiceURI: string) => {
    localStorage.setItem('nst_preferred_voice_uri', voiceURI);
};

export const getPreferredVoice = async (): Promise<SpeechSynthesisVoice | undefined> => {
    const uri = localStorage.getItem('nst_preferred_voice_uri');
    const voices = await getAvailableVoices();
    if (!uri) return undefined;
    return voices.find(v => v.voiceURI === uri);
};

export const stripHtml = (html: string): string => {
    if (!html) return "";

    let clean = html.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ');
    clean = clean.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ');
    clean = clean.replace(/<[^>]*>?/gm, ' ');

    const tempDiv = document.createElement("div");
    tempDiv.innerHTML = clean;
    clean = tempDiv.textContent || tempDiv.innerText || "";

    // NFC normalization: ensures Devanagari matras (ी, ि, ु, ू etc.) are
    // composed with their base consonant — prevents TTS from reading them as
    // separate sounds (the "tor tor" choppy reading issue).
    if (typeof clean.normalize === 'function') {
        clean = clean.normalize('NFC');
    }

    // Strip emoji / pictographic stickers (📌 ✅ 🔥 🎯 etc.) — TTS engines either
    // skip them silently (causing a pause) or read out garbled codepoints.
    // Using \p{Extended_Pictographic} with the Unicode 'u' flag covers all emoji
    // blocks across all planes (U+1F300–U+1FAFF, U+2600–U+27BF, etc.).
    try {
        clean = clean.replace(/\p{Extended_Pictographic}/gu, ' ');
    } catch (_) {
        // Fallback for older engines that don't support Unicode property escapes
        clean = clean.replace(/[\u2600-\u27BF]/g, ' ');
        clean = clean.replace(/[\uD83C-\uDBFF][\uDC00-\uDFFF]/g, ' ');
    }
    // Also strip any stray variation selectors left after emoji removal
    clean = clean.replace(/[\uFE00-\uFE0F\u20D0-\u20FF]/g, '');

    // Remove zero-width and invisible Unicode control chars that confuse TTS engines
    // (zero-width space, zero-width joiner/non-joiner, BOM, etc.)
    clean = clean.replace(/[\u200B\u200C\u200D\u200E\u200F\u2028\u2029\uFEFF]/g, '');

    clean = clean.replace(/\$\$/g, ' ');
    clean = clean.replace(/\$/g, ' ');

    clean = clean.replace(/^\s{0,3}#{1,6}\s+/gm, ' ');
    clean = clean.replace(/#+/g, ' ');
    clean = clean.replace(/\*+/g, ' ');

    // FIX: Replace ALL underscores with spaces.
    // The old logic `(\S)_+(\S) → $1$2` was REMOVING the underscore without a space,
    // causing words to merge — e.g. `हर_सौ` → `हरसौ` (TTS read as "harsau").
    // Underscores between words must become spaces so TTS reads each word separately.
    clean = clean.replace(/_+/g, ' ');

    clean = clean.replace(/~{2,}/g, ' ');
    clean = clean.replace(/`+/g, ' ');
    clean = clean.replace(/^\s*>+\s?/gm, ' ');
    clean = clean.replace(/^\s*[-+]\s+/gm, ' ');
    clean = clean.replace(/^\s*\d+\.\s+/gm, ' ');
    clean = clean.replace(/\|/g, ' ');
    clean = clean.replace(/\\([*_#`~])/g, '$1');

    // Replace ₹ sign with spoken word so TTS doesn't skip/mispronounce it
    clean = clean.replace(/₹/g, ' rupaye ');

    clean = clean.replace(/\s+/g, ' ').trim();

    return clean;
};

// ---------------------------------------------------------------------------
// HINDI NUMBER → WORDS
// Reads digits the way a human Hindi speaker would: 2019 → "do hazaar unnees".
// Used as a TTS preprocessor when lang starts with "hi".
//
// TWO variants:
//   ROMAN  — phonetic Roman spelling (ek, do, teen…)  → for Hinglish / mixed text
//   DEVANAGARI — actual Devanagari words (एक, दो, तीन…) → for pure Hindi content
//
// When the surrounding text is primarily Devanagari, using Devanagari number words
// prevents the TTS engine from switching between Hindi and English reading modes,
// which was causing the choppy/robotic "harsau / yebsab" artefact.
// ---------------------------------------------------------------------------

/** True if >25% of alphabetic chars are Devanagari → treat as Hindi text. */
export function isDevanagariText(text: string): boolean {
    if (!text) return false;
    const devaCount = (text.match(/[\u0900-\u097F]/g) || []).length;
    const alphaCount = (text.match(/[a-zA-Z\u0900-\u097F]/g) || []).length;
    return alphaCount > 0 && devaCount / alphaCount > 0.25;
}

// Devanagari number words 0–99
const DEVA_0_TO_99 = [
    'शून्य','एक','दो','तीन','चार','पाँच','छह','सात','आठ','नौ',
    'दस','ग्यारह','बारह','तेरह','चौदह','पंद्रह','सोलह','सत्रह','अठारह','उन्नीस',
    'बीस','इक्कीस','बाईस','तेईस','चौबीस','पच्चीस','छब्बीस','सत्ताईस','अट्ठाईस','उनतीस',
    'तीस','इकतीस','बत्तीस','तैंतीस','चौंतीस','पैंतीस','छत्तीस','सैंतीस','अड़तीस','उनतालीस',
    'चालीस','इकतालीस','बयालीस','तैंतालीस','चवालीस','पैंतालीस','छियालीस','सैंतालीस','अड़तालीस','उनचास',
    'पचास','इक्यावन','बावन','तिरेपन','चौवन','पचपन','छप्पन','सत्तावन','अट्ठावन','उनसठ',
    'साठ','इकसठ','बासठ','तिरसठ','चौंसठ','पैंसठ','छियासठ','सड़सठ','अड़सठ','उनहत्तर',
    'सत्तर','इकहत्तर','बहत्तर','तिहत्तर','चौहत्तर','पचहत्तर','छिहत्तर','सतहत्तर','अठहत्तर','उनासी',
    'अस्सी','इक्यासी','बयासी','तिरासी','चौरासी','पचासी','छियासी','सतासी','अठासी','नवासी',
    'नब्बे','इक्यानवे','बानवे','तिरानवे','चौरानवे','पचानवे','छियानवे','सतानवे','अठानवे','निन्यानवे'
];

const devaBelow1000 = (n: number): string => {
    if (n < 0) return '';
    if (n < 100) return DEVA_0_TO_99[n] || String(n);
    const hundreds = Math.floor(n / 100);
    const rest = n % 100;
    const head = `${DEVA_0_TO_99[hundreds]} सौ`;
    return rest === 0 ? head : `${head} ${DEVA_0_TO_99[rest]}`;
};

export const numberToDevanagariWords = (input: number | string): string => {
    let s = String(input).replace(/,/g, '').trim();
    if (!s) return '';
    const negative = s.startsWith('-');
    if (negative) s = s.slice(1);
    let decimalPart = '';
    if (s.includes('.')) {
        const [intRaw, decRaw] = s.split('.');
        s = intRaw || '0';
        if (decRaw) {
            decimalPart = ' दशमलव ' + decRaw.split('').map(d => DEVA_0_TO_99[parseInt(d, 10)] || d).join(' ');
        }
    }
    s = s.replace(/[^0-9]/g, '');
    if (!s) return '';
    let n = parseInt(s, 10);
    if (!Number.isFinite(n)) return s;
    if (n > 9999999999) {
        return (negative ? 'ऋण ' : '') + s.split('').map(d => DEVA_0_TO_99[parseInt(d, 10)] || d).join(' ') + decimalPart;
    }
    if (n === 0) return (negative ? 'ऋण ' : '') + 'शून्य' + decimalPart;
    const parts: string[] = [];
    const crore = Math.floor(n / 10000000); n %= 10000000;
    const lakh  = Math.floor(n / 100000);   n %= 100000;
    const hazaar = Math.floor(n / 1000);    n %= 1000;
    const rem = n;
    if (crore  > 0) parts.push(`${devaBelow1000(crore)} करोड़`);
    if (lakh   > 0) parts.push(`${devaBelow1000(lakh)} लाख`);
    if (hazaar > 0) parts.push(`${devaBelow1000(hazaar)} हजार`);
    if (rem    > 0) parts.push(devaBelow1000(rem));
    return (negative ? 'ऋण ' : '') + parts.join(' ') + decimalPart;
};

const yearStyleDevanagari = (cleaned: string): string | null => {
    if (!/^\d{4}$/.test(cleaned)) return null;
    const num = parseInt(cleaned, 10);
    if (num < 1100 || num > 9999) return null;
    const head = parseInt(cleaned.slice(0, 2), 10);
    const tail = parseInt(cleaned.slice(2, 4), 10);
    const headStr = DEVA_0_TO_99[head];
    if (!headStr) return null;
    if (tail === 0) return `${headStr} सौ`;
    return `${headStr} सौ ${DEVA_0_TO_99[tail]}`;
};

export const replaceNumbersWithDevanagariWords = (text: string): string => {
    if (!text) return text;
    return text.replace(/-?\d+(?:,\d+)*(?:\.\d+)?/g, (match) => {
        const cleaned = match.replace(/,/g, '');
        const yearForm = yearStyleDevanagari(cleaned);
        if (yearForm) return yearForm;
        const words = numberToDevanagariWords(cleaned);
        return words || match;
    });
};

const HINDI_ONES_TEENS_TO_99 = [
    'shunya', 'ek', 'do', 'teen', 'chaar', 'paanch', 'chhah', 'saat', 'aath', 'nau',
    'das', 'gyaarah', 'baarah', 'terah', 'chaudah', 'pandrah', 'solah', 'satrah', 'athaarah', 'unnees',
    'bees', 'ikkees', 'baees', 'teiees', 'chaubees', 'pachchees', 'chhabbees', 'sattaees', 'atthaees', 'unatees',
    'tees', 'ikatees', 'battees', 'taintees', 'chautees', 'paintees', 'chhattees', 'sentees', 'adhtees', 'untaalees',
    'chaalees', 'iktaalees', 'bayaalees', 'taintaalees', 'chavaalees', 'paintaalees', 'chhiyaalees', 'saintaalees', 'adhtaalees', 'unchaas',
    'pachaas', 'ikyaavan', 'baavan', 'tirepan', 'chauvan', 'pachpan', 'chhappan', 'sattaavan', 'atthaavan', 'unsath',
    'saath', 'iksath', 'baasath', 'tirsath', 'chausath', 'paisath', 'chhiyaasath', 'sadsath', 'adhsath', 'unhattar',
    'sattar', 'ikahattar', 'bahattar', 'tihattar', 'chauhattar', 'pachhattar', 'chhihattar', 'satahattar', 'athahattar', 'unaasee',
    'assee', 'ikyaasee', 'bayaasee', 'tirasee', 'chauraasee', 'pachaasee', 'chhiyaasee', 'sataasee', 'athaasee', 'navaasee',
    'nabbe', 'ikyaanave', 'banaave', 'tiraanave', 'chauraanave', 'pachaanave', 'chhiyaanave', 'sataanave', 'athaanave', 'ninyaanave'
];

const numBelow1000ToHindi = (n: number): string => {
    if (n < 0) return '';
    if (n < 100) return HINDI_ONES_TEENS_TO_99[n];
    const hundreds = Math.floor(n / 100);
    const rest = n % 100;
    const head = `${HINDI_ONES_TEENS_TO_99[hundreds]} sau`;
    return rest === 0 ? head : `${head} ${HINDI_ONES_TEENS_TO_99[rest]}`;
};

export const numberToHindiWords = (input: number | string): string => {
    let s = String(input).trim();
    if (!s) return '';
    const negative = s.startsWith('-');
    if (negative) s = s.slice(1);

    // Decimal handling: read digits after the point one-by-one ("point ek do teen")
    let decimalPart = '';
    if (s.includes('.')) {
        const [intPartRaw, decRaw] = s.split('.');
        s = intPartRaw || '0';
        if (decRaw) {
            decimalPart = ' point ' + decRaw.split('').map(d => HINDI_ONES_TEENS_TO_99[parseInt(d, 10)] || d).join(' ');
        }
    }

    // Strip non-digits (commas, spaces) before parsing
    s = s.replace(/[^0-9]/g, '');
    if (!s) return '';

    let n = parseInt(s, 10);
    if (!Number.isFinite(n)) return s;

    // Cap at crore-level. Anything beyond ~99,99,99,999 falls back to digit-by-digit.
    if (n > 9999999999) {
        const digitWise = s.split('').map(d => HINDI_ONES_TEENS_TO_99[parseInt(d, 10)] || d).join(' ');
        return (negative ? 'rina ' : '') + digitWise + decimalPart;
    }

    if (n === 0) return (negative ? 'rina ' : '') + 'shunya' + decimalPart;

    const parts: string[] = [];
    const crore = Math.floor(n / 10000000); n %= 10000000;
    const lakh  = Math.floor(n / 100000);   n %= 100000;
    const hazaar = Math.floor(n / 1000);    n %= 1000;
    const remainder = n;

    if (crore > 0) parts.push(`${numBelow1000ToHindi(crore)} crore`);
    if (lakh > 0)  parts.push(`${numBelow1000ToHindi(lakh)} laakh`);
    if (hazaar > 0) parts.push(`${numBelow1000ToHindi(hazaar)} hazaar`);
    if (remainder > 0) parts.push(numBelow1000ToHindi(remainder));

    return (negative ? 'rina ' : '') + parts.join(' ') + decimalPart;
};

/**
 * Replace every numeric token (e.g. "2019", "1,250", "7.5") in the input with its
 * spoken Hindi-words equivalent. Leaves non-numeric text untouched.
 */
/**
 * Read 4-digit year-like numbers in the natural Indian style:
 *   1901 → "unnees sau ek", 1947 → "unnees sau saintaalees",
 *   1501 → "pandrah sau ek", 2019 → "bees sau unnees".
 * Returns null if the value is not a clean 4-digit token in [1100, 9999].
 */
const yearStyleHindi = (cleaned: string): string | null => {
    if (!/^\d{4}$/.test(cleaned)) return null;
    const num = parseInt(cleaned, 10);
    if (num < 1100 || num > 9999) return null;
    const head = parseInt(cleaned.slice(0, 2), 10);
    const tail = parseInt(cleaned.slice(2, 4), 10);
    const headStr = HINDI_ONES_TEENS_TO_99[head];
    if (!headStr) return null;
    if (tail === 0) return `${headStr} sau`;
    const tailStr = HINDI_ONES_TEENS_TO_99[tail];
    return `${headStr} sau ${tailStr}`;
};

export const replaceNumbersWithHindiWords = (text: string): string => {
    if (!text) return text;
    // Match optional minus, digits with optional commas, optional .decimals
    return text.replace(/-?\d+(?:,\d+)*(?:\.\d+)?/g, (match) => {
        const cleaned = match.replace(/,/g, '');
        // Use year-style "X sau Y" for plain 4-digit numbers (1100–9999)
        // so years like 1947, 1857, 2019 read naturally instead of as
        // "ek hazaar nau sau saintaalees".
        const yearForm = yearStyleHindi(cleaned);
        if (yearForm) return yearForm;
        const words = numberToHindiWords(cleaned);
        return words || match;
    });
};

// Track the active TTS session so chunked playback can be cancelled cleanly.
let activeTtsSessionId = 0;

// Watchdog timer: if an utterance hasn't ended in MAX_CHUNK_SECS, force-advance.
let watchdogTimer: any = null;
let startGuardTimer: any = null;
let webKeepAliveTimer: any = null;
let activeFallbackAudio: HTMLAudioElement | null = null;

const clearWatchdog = () => {
    if (watchdogTimer) { clearTimeout(watchdogTimer); watchdogTimer = null; }
};

const clearWebTimers = () => {
    if (startGuardTimer) { clearTimeout(startGuardTimer); startGuardTimer = null; }
    if (webKeepAliveTimer) { clearInterval(webKeepAliveTimer); webKeepAliveTimer = null; }
};

const stopFallbackAudio = () => {
    if (activeFallbackAudio) {
        try {
            activeFallbackAudio.onplaying = null;
            activeFallbackAudio.onended = null;
            activeFallbackAudio.onerror = null;
            activeFallbackAudio.pause();
            activeFallbackAudio.removeAttribute('src');
            activeFallbackAudio.load();
        } catch (_) {}
        activeFallbackAudio = null;
    }
};

// Each chunk may take up to MAX_CHUNK_SECS seconds to speak before we force-advance.
const MAX_CHUNK_SECS = 60;

// Web Chrome silently stalls/drops utterances > ~300 chars; 210 chars also fits /api/tts fallback cleanly.
const MAX_WEB_CHUNK_LENGTH = 210;
const MAX_CHUNK_LENGTH = 40000;

/**
 * Split a long string into TTS-friendly chunks at natural boundaries.
 * Priority: Hindi full stop (।), sentence-end (.!?), mid-sentence (,;:/newline), word boundary, hard cut.
 */
export const chunkTextForTts = (raw: string, maxLen: number = MAX_CHUNK_LENGTH): string[] => {
    const text = (raw || '').trim();
    if (!text) return [];
    if (text.length <= maxLen) return [text];

    const minSplit = maxLen <= 400 ? 15 : 40;
    const chunks: string[] = [];
    let remaining = text;

    const findSplitIndex = (s: string): number => {
        const win = s.slice(0, maxLen);
        // 1. Sentence-ending punctuation (highest priority)
        const sentenceMatch = win.match(/[।.!?][^।.!?]*$/);
        if (sentenceMatch && sentenceMatch.index !== undefined) {
            const idx = sentenceMatch.index + 1;
            if (idx >= minSplit) return idx;
        }
        // 2. Mid-sentence punctuation / newlines
        const midPunct = Math.max(
            win.lastIndexOf('\n'),
            win.lastIndexOf(';'),
            win.lastIndexOf(','),
            win.lastIndexOf(':'),
        );
        if (midPunct >= minSplit) return midPunct + 1;
        // 3. Word boundary
        const space = win.lastIndexOf(' ');
        if (space >= minSplit) return space + 1;
        // 4. Hard cut
        return maxLen;
    };

    while (remaining.length > maxLen) {
        const idx = findSplitIndex(remaining);
        const piece = remaining.slice(0, idx).trim();
        if (piece) chunks.push(piece);
        remaining = remaining.slice(idx).trim();
    }
    if (remaining) chunks.push(remaining);
    return chunks;
};

const pickBestWebVoice = (
    voices: SpeechSynthesisVoice[],
    lang: string
): SpeechSynthesisVoice | null => {
    if (!voices || voices.length === 0) return null;
    try {
        const uri = localStorage.getItem('nst_preferred_voice_uri');
        if (uri) {
            const found = voices.find(v => v.voiceURI === uri);
            if (found) return found;
        }
    } catch (_) {}

    const lowerLang = (lang || '').toLowerCase();
    if (lowerLang.startsWith('hi')) {
        const hindiVoices = voices.filter(
            v => v.lang.toLowerCase().startsWith('hi') || v.name.toLowerCase().includes('hindi')
        );
        if (hindiVoices.length > 0) {
            return (
                hindiVoices.find(v => /google/i.test(v.name) && v.lang.toLowerCase() === 'hi-in') ||
                hindiVoices.find(v => /google/i.test(v.name) && v.lang.toLowerCase().startsWith('hi')) ||
                hindiVoices.find(v => v.lang.toLowerCase() === 'hi-in') ||
                hindiVoices.find(v => v.lang.toLowerCase().startsWith('hi')) ||
                hindiVoices[0] ||
                null
            );
        }
    } else if (lowerLang.startsWith('en')) {
        const enVoices = voices.filter(v => v.lang.toLowerCase().startsWith('en'));
        if (enVoices.length > 0) {
            return (
                enVoices.find(v => /google/i.test(v.name) && v.lang.toLowerCase() === 'en-in') ||
                enVoices.find(v => v.lang.toLowerCase() === 'en-in') ||
                enVoices.find(v => /google/i.test(v.name)) ||
                enVoices[0] ||
                null
            );
        }
    }
    return null;
};

export const speakText = async (
    text: string,
    voice?: SpeechSynthesisVoice | null,
    rate: number = 1.0,
    lang: string = 'en-US',
    onStart?: () => void,
    onEnd?: () => void,
    onProgress?: (percent: number) => void
): Promise<SpeechSynthesisUtterance | null> => {
    const isNative = isNativeAndroid();
    const hasSpeechApi =
        typeof window !== 'undefined' &&
        'speechSynthesis' in window &&
        typeof SpeechSynthesisUtterance !== 'undefined';

    // Stop any previous playback cleanly (only cancel speechSynthesis when active to avoid Chrome queue wedges)
    activeTtsSessionId += 1;
    const mySessionId = activeTtsSessionId;
    clearWatchdog();
    clearWebTimers();
    stopFallbackAudio();

    if (hasSpeechApi) {
        try {
            if (window.speechSynthesis.speaking || window.speechSynthesis.pending || isNative) {
                window.speechSynthesis.cancel();
            }
            if (!isNative && window.speechSynthesis.paused) {
                window.speechSynthesis.resume();
            }
        } catch (e) {
            console.error("Error canceling speech:", e);
        }
    } else if (isNative) {
        console.warn('Text-to-speech not supported.');
        if (onEnd) onEnd();
        return null;
    }

    let cleanText = stripHtml(text);
    if (!cleanText.trim()) {
        if (onEnd) onEnd();
        return null;
    }

    // For Hindi reading, convert digit sequences to spoken Hindi words
    if ((lang || '').toLowerCase().startsWith('hi')) {
        try {
            if (isDevanagariText(cleanText)) {
                cleanText = replaceNumbersWithDevanagariWords(cleanText);
            } else {
                cleanText = replaceNumbersWithHindiWords(cleanText);
            }
        } catch (e) {
            console.warn('Hindi number normalization failed:', e);
        }
    }

    let selectedVoice = voice || null;
    if (!selectedVoice && hasSpeechApi) {
        try {
            selectedVoice = pickBestWebVoice(window.speechSynthesis.getVoices(), lang);
        } catch (e) {
            console.warn("Failed to retrieve voices synchronously:", e);
        }
    }

    const effectiveMaxChunk = isNative ? 1600 : MAX_WEB_CHUNK_LENGTH;
    const chunks = chunkTextForTts(cleanText, effectiveMaxChunk);
    if (chunks.length === 0) {
        if (onEnd) onEnd();
        return null;
    }

    let firstStartFired = false;
    let lastUtterance: SpeechSynthesisUtterance | null = null;
    let usingAudioFallback = false;

    const notifyStartOnce = () => {
        if (!firstStartFired) {
            firstStartFired = true;
            if (onStart) onStart();
        }
    };

    const speakAudioFallbackChunk = (idx: number) => {
        if (mySessionId !== activeTtsSessionId) {
            clearWatchdog();
            clearWebTimers();
            stopFallbackAudio();
            return;
        }
        if (idx >= chunks.length) {
            clearWatchdog();
            clearWebTimers();
            stopFallbackAudio();
            if (onEnd) onEnd();
            return;
        }

        stopFallbackAudio();
        const shortLang = (lang || '').toLowerCase().startsWith('hi') ? 'hi' : 'en';
        const ttsUrl = getApiUrl(
            `/api/tts?lang=${encodeURIComponent(shortLang)}&q=${encodeURIComponent(chunks[idx])}`
        );
        const audio = new Audio(ttsUrl);
        audio.playbackRate = Math.min(2.0, Math.max(0.6, Number.isFinite(rate) ? rate : 1.0));
        activeFallbackAudio = audio;

        let advanced = false;
        const advanceNext = () => {
            if (advanced || mySessionId !== activeTtsSessionId) return;
            advanced = true;
            clearWatchdog();
            if (onProgress) {
                const pct = Math.round(((idx + 1) / chunks.length) * 100);
                try { onProgress(pct); } catch (_) {}
            }
            speakAudioFallbackChunk(idx + 1);
        };

        audio.onplaying = () => {
            if (mySessionId !== activeTtsSessionId) return;
            notifyStartOnce();
        };
        audio.onended = advanceNext;
        audio.onerror = () => {
            if (mySessionId !== activeTtsSessionId) return;
            console.warn('[WebTTS Fallback] Audio chunk failed, skipping:', idx);
            setTimeout(advanceNext, 120);
        };

        clearWatchdog();
        watchdogTimer = setTimeout(advanceNext, 30000);

        audio.play().catch((err) => {
            if (mySessionId !== activeTtsSessionId) return;
            console.warn('[WebTTS Fallback] Audio play blocked/failed:', err?.message || err);
            clearWatchdog();
            stopFallbackAudio();
            if (!firstStartFired && onEnd) {
                onEnd();
            } else {
                setTimeout(advanceNext, 150);
            }
        });
    };

    const switchToAudioFallback = (idx: number) => {
        if (usingAudioFallback || mySessionId !== activeTtsSessionId || isNative) return;
        usingAudioFallback = true;
        clearWatchdog();
        clearWebTimers();
        if (hasSpeechApi) {
            try { window.speechSynthesis.cancel(); } catch (_) {}
        }
        speakAudioFallbackChunk(idx);
    };

    const speakChunk = (idx: number) => {
        if (mySessionId !== activeTtsSessionId) { clearWatchdog(); clearWebTimers(); return; }
        if (usingAudioFallback) {
            speakAudioFallbackChunk(idx);
            return;
        }
        if (!hasSpeechApi) {
            switchToAudioFallback(idx);
            return;
        }
        if (idx >= chunks.length) {
            clearWatchdog();
            clearWebTimers();
            if (onEnd) onEnd();
            return;
        }

        // Re-check voices in case voiceschanged fired asynchronously after chunk 0
        if (!selectedVoice) {
            try {
                selectedVoice = pickBestWebVoice(window.speechSynthesis.getVoices(), lang);
            } catch (_) {}
        }

        const u = new SpeechSynthesisUtterance(chunks[idx]);
        if (selectedVoice) {
            u.voice = selectedVoice;
            u.lang = selectedVoice.lang;
        } else {
            u.lang = lang;
        }
        u.rate = rate;
        u.pitch = 1.0;

        const armWatchdog = () => {
            clearWatchdog();
            watchdogTimer = setTimeout(() => {
                if (mySessionId !== activeTtsSessionId || usingAudioFallback) return;
                console.warn(`TTS watchdog fired for chunk ${idx} — forcing advance`);
                try { window.speechSynthesis.cancel(); } catch (_) {}
                setTimeout(() => speakChunk(idx + 1), 150);
            }, MAX_CHUNK_SECS * 1000);
        };

        u.onstart = () => {
            if (mySessionId !== activeTtsSessionId || usingAudioFallback) return;
            if (startGuardTimer) { clearTimeout(startGuardTimer); startGuardTimer = null; }
            armWatchdog();
            notifyStartOnce();

            // Chrome Desktop/Android Web Speech workaround: keep engine alive past 15s
            if (!isNative && !webKeepAliveTimer) {
                webKeepAliveTimer = setInterval(() => {
                    if (mySessionId !== activeTtsSessionId || usingAudioFallback) {
                        clearWebTimers();
                        return;
                    }
                    try {
                        if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
                            window.speechSynthesis.pause();
                            window.speechSynthesis.resume();
                        }
                    } catch (_) {}
                }, 10000);
            }
        };

        u.onend = () => {
            if (mySessionId !== activeTtsSessionId || usingAudioFallback) { clearWatchdog(); return; }
            clearWatchdog();
            if (onProgress) {
                const pct = Math.round(((idx + 1) / chunks.length) * 100);
                try { onProgress(pct); } catch (_) {}
            }
            setTimeout(() => speakChunk(idx + 1), isNative ? 50 : 25);
        };

        u.onerror = (e: any) => {
            const err = (e?.error || '') as string;
            clearWatchdog();
            if (mySessionId !== activeTtsSessionId || usingAudioFallback) return;

            if (err === 'interrupted' || err === 'canceled') {
                return;
            }

            if (
                !isNative &&
                (err === 'synthesis-unavailable' ||
                    err === 'voice-unavailable' ||
                    err === 'language-unavailable' ||
                    err === 'audio-busy' ||
                    err === 'not-allowed' ||
                    err === 'synthesis-failed' ||
                    err === 'network')
            ) {
                console.warn(`Web speechSynthesis error (${err}) — switching to audio fallback`);
                switchToAudioFallback(idx);
                return;
            }

            if (err === 'network') {
                console.warn(`TTS network error on chunk ${idx}, retrying...`);
                setTimeout(() => speakChunk(idx), 300);
                return;
            }

            console.error('Speech Error (TTS):', err || e);
            setTimeout(() => speakChunk(idx + 1), 100);
        };

        lastUtterance = u;
        try {
            try { window.speechSynthesis.resume(); } catch (_) {}
            window.speechSynthesis.speak(u);

            // On Web/In-App browsers, if speechSynthesis never fires onstart within 1.6s, switch to /api/tts MP3 fallback
            if (!isNative && !firstStartFired && !startGuardTimer) {
                startGuardTimer = setTimeout(() => {
                    startGuardTimer = null;
                    if (mySessionId !== activeTtsSessionId || firstStartFired || usingAudioFallback) return;
                    const actuallySpeaking = (() => {
                        try { return window.speechSynthesis.speaking; } catch { return false; }
                    })();
                    if (!actuallySpeaking) {
                        console.warn('Web speechSynthesis silent/stuck — activating audio TTS fallback');
                        switchToAudioFallback(idx);
                    }
                }, 1600);
            } else if (isNative) {
                setTimeout(() => {
                    if (mySessionId !== activeTtsSessionId) return;
                    if (!firstStartFired) {
                        try { window.speechSynthesis.resume(); } catch (_) {}
                    }
                }, 3000);
            }
        } catch (e) {
            console.error('Speech Synthesis Failed:', e);
            clearWatchdog();
            if (mySessionId !== activeTtsSessionId) return;
            if (!isNative) {
                switchToAudioFallback(idx);
            } else {
                setTimeout(() => speakChunk(idx + 1), 100);
            }
        }
    };

    if (!hasSpeechApi) {
        switchToAudioFallback(0);
    } else if (isNative) {
        // Keep brief native flush delay for Android NstaTts plugin
        setTimeout(() => speakChunk(0), 120);
    } else {
        // Call synchronously on web so mobile browsers keep the user-tap activation token!
        speakChunk(0);
    }

    return lastUtterance;
};

export const stopSpeech = () => {
    activeTtsSessionId += 1;
    clearWatchdog();
    clearWebTimers();
    stopFallbackAudio();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try { window.speechSynthesis.cancel(); } catch (e) {}
    }
};
