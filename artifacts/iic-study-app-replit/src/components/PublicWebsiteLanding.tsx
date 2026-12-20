import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Bookmark,
  BookOpen,
  CalendarCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  GraduationCap,
  Headphones,
  Layers,
  MonitorSmartphone,
  PlayCircle,
  RotateCw,
  Trophy,
  Users,
  XCircle,
} from 'lucide-react';
import type { SystemSettings } from '../types';
import { DEFAULT_APK_DOWNLOAD_URL } from '../constants';

interface PublicWebsiteLandingProps {
  settings?: SystemSettings | null;
  onOpenWebApp: () => void;
  onTryDemoLogin?: () => void;
}

type DemoTab = 'NOTES' | 'MCQ' | 'FLASHCARD';

interface DemoNoteTopic {
  id: string;
  subject: string;
  title: string;
  meta: string;
  summary: string;
  points: { label: string; text: string }[];
  examTip: string;
}

interface DemoMcqQuestion {
  id: string;
  subject: string;
  question: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
}

interface DemoFlashcard {
  id: string;
  subject: string;
  front: string;
  back: string;
  trick: string;
}

const DEMO_NOTES: DemoNoteTopic[] = [
  {
    id: 'cell',
    subject: 'Biology',
    title: 'कोशिका (Cell) — मूल संरचना',
    meta: 'Class 9–12 · Competition',
    summary: 'कोशिका जीव की सबसे छोटी संरचनात्मक एवं क्रियात्मक इकाई है।',
    points: [
      { label: 'खोज', text: '1665 में रॉबर्ट हुक ने कॉर्क में मृत कोशिका देखी; जीवित कोशिका ल्यूवेनहॉक (1674) ने देखी।' },
      { label: 'कोशिका सिद्धांत', text: 'श्लाइडेन एवं श्वान (1838–39) ने प्रतिपादित किया।' },
      { label: 'माइटोकॉन्ड्रिया', text: 'ATP संश्लेषण के कारण इसे कोशिका का पावरहाउस कहते हैं।' },
      { label: 'राइबोसोम', text: 'प्रोटीन निर्माण का मुख्य केंद्र (प्रोटीन फैक्ट्री)।' },
    ],
    examTip: 'BSEB व Bihar Police में हर वर्ष कोशिकांग और उनके उपनाम से 1–2 प्रश्न पूछे जाते हैं।',
  },
  {
    id: 'polity',
    subject: 'Polity',
    title: 'मूल अधिकार (Fundamental Rights)',
    meta: 'भाग 3 · अनुच्छेद 12–35',
    summary: 'संविधान के भाग 3 में वर्णित मूल अधिकारों को भारत का मैग्नाकार्टा कहा जाता है।',
    points: [
      { label: 'समानता का अधिकार', text: 'अनुच्छेद 14 से 18 (विधि के समक्ष समता, अस्पृश्यता अंत — अनु. 17)।' },
      { label: 'स्वतंत्रता का अधिकार', text: 'अनुच्छेद 19 से 22 (प्राण एवं दैहिक स्वतंत्रता — अनु. 21)।' },
      { label: 'संवैधानिक उपचार', text: 'अनुच्छेद 32 — डॉ. अंबेडकर ने इसे संविधान की आत्मा कहा।' },
      { label: 'शिक्षा का अधिकार', text: 'अनुच्छेद 21(A) — 86वें संशोधन (2002) द्वारा जोड़ा गया।' },
    ],
    examTip: 'अनुच्छेद 17, 21A और 32 BSSC व SSC परीक्षाओं में सबसे अधिक दोहराए जाते हैं।',
  },
];

const DEMO_MCQS: DemoMcqQuestion[] = [
  {
    id: 'q1',
    subject: 'Biology',
    question: 'निम्न में से किसे कोशिका की "प्रोटीन फैक्ट्री" कहा जाता है?',
    options: ['माइटोकॉन्ड्रिया', 'राइबोसोम', 'लाइसोसोम', 'गॉल्जी काय'],
    correctIndex: 1,
    explanation: 'राइबोसोम mRNA से कोड पढ़कर अमीनो अम्ल को जोड़ता है और प्रोटीन बनाता है।',
  },
  {
    id: 'q2',
    subject: 'Polity',
    question: 'भारतीय संविधान का कौन-सा अनुच्छेद अस्पृश्यता (Untouchability) का अंत करता है?',
    options: ['अनुच्छेद 15', 'अनुच्छेद 16', 'अनुच्छेद 17', 'अनुच्छेद 18'],
    correctIndex: 2,
    explanation: 'अनुच्छेद 17 अस्पृश्यता का उन्मूलन करता है और इसका आचरण दंडनीय अपराध घोषित करता है।',
  },
  {
    id: 'q3',
    subject: 'Science',
    question: 'विद्युत धारा (Electric Current) की SI इकाई क्या होती है?',
    options: ['वोल्ट (Volt)', 'ओम (Ohm)', 'एम्पियर (Ampere)', 'वाट (Watt)'],
    correctIndex: 2,
    explanation: 'विद्युत धारा की SI इकाई एम्पियर (A) है। वोल्ट विभवांतर की और ओम प्रतिरोध की इकाई है।',
  },
];

const DEMO_FLASHCARDS: DemoFlashcard[] = [
  {
    id: 'f1',
    subject: 'Biology',
    front: 'आत्महत्या की थैली (Suicide Bag) किस कोशिकांग को कहते हैं?',
    back: 'लाइसोसोम (Lysosome)',
    trick: 'L = Lysosome = नष्ट करना (पाचक एंजाइम से भरी थैली)।',
  },
  {
    id: 'f2',
    subject: 'Polity',
    front: 'भारतीय संविधान का मैग्नाकार्टा किस भाग को कहा जाता है?',
    back: 'भाग 3 — मूल अधिकार (अनुच्छेद 12–35)',
    trick: '3 शब्द: मौलिक अधिकार (भाग 3)।',
  },
  {
    id: 'f3',
    subject: 'History',
    front: 'हड़प्पा सभ्यता की खोज किस वर्ष और किसने की थी?',
    back: '1921 — दयाराम साहनी (रावी नदी के तट पर)',
    trick: 'H-D-R: हड़प्पा = दयाराम = रावी (1921)।',
  },
  {
    id: 'f4',
    subject: 'Geography',
    front: 'कर्क रेखा भारत के कितने राज्यों से होकर गुजरती है?',
    back: '8 राज्यों से (गुजरात, राजस्थान, मध्य प्रदेश, छत्तीसगढ़, झारखंड, पश्चिम बंगाल, त्रिपुरा, मिजोरम)',
    trick: 'याद रखें: "मित्र पर गमछा झार"।',
  },
];

interface FeatureItem {
  id: string;
  title: string;
  meta: string;
  description: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  wide?: boolean;
}

const FEATURES: FeatureItem[] = [
  {
    id: 'mcq-bank',
    title: 'NSTA MCQ Bank',
    meta: '73,000+ MCQs · Chapter-wise & Mix',
    description:
      'Class 6–12 (NCERT, BSEB, CBSE) और Competition के सभी विषयों के प्रश्न। हर पाठ के अलग अभ्यास या Mix 25 / 50 / 100 टेस्ट।',
    icon: BookOpen,
    wide: true,
  },
  {
    id: 'revision-hub',
    title: 'Revision Hub (Pro & Lite)',
    meta: 'Spaced Repetition · Weak Tracker',
    description:
      'गलत और कमजोर प्रश्नों की ऑटोमैटिक सूची। रोज़ के Due Questions रिवाइज करें ताकि परीक्षा में याद रहे।',
    icon: Layers,
    wide: true,
  },
  {
    id: 'practice-sets',
    title: 'Practice Sets & Weekly Rank',
    meta: 'Bihar Police · BSSC · SSC',
    description:
      '100 Qs / 60 min और 150 Qs / 120 min के टाइम्ड मॉडल सेट, लाइव स्कोरकार्ड और साप्ताहिक रैंक।',
    icon: Trophy,
  },
  {
    id: 'study-room',
    title: 'Live Study Room',
    meta: 'Code/Password Room · XP',
    description:
      'दोस्तों के साथ रूम बनाकर एक साथ MCQ Battle खेलें, XP बढ़ाएं और लाइव लीडरबोर्ड देखें।',
    icon: Users,
  },
  {
    id: 'competition-books',
    title: 'Competition Books',
    meta: 'Lucent · Speedy · Sar Sangrah',
    description:
      'Lucent, Speedy Science, Speedy Social Science और Sar Sangrah के पाठ-वार तैयार प्रश्न।',
    icon: GraduationCap,
  },
  {
    id: 'audio-offline',
    title: 'Audio Studio & Offline Mode',
    meta: 'Listen & Save Offline',
    description:
      'चैप्टर ऑडियो सुनकर रिवीजन करें और सेव किए गए नोट्स व MCQs बिना इंटरनेट के पढ़ें।',
    icon: Headphones,
  },
  {
    id: 'routine-streak',
    title: 'Routine, Streak & Progress',
    meta: 'Study Timer · Daily Target',
    description:
      'रोज़ाना पढ़ाई का लक्ष्य, टाइमर, लॉगिन स्ट्रीक और विषय-वार एक्यूरेसी रिपोर्ट एक जगह।',
    icon: CalendarCheck,
  },
  {
    id: 'board-school',
    title: 'Class 6–12 & School / Coaching',
    meta: 'BSEB · CBSE · Homework',
    description:
      'बोर्ड सिलेबस के अनुसार नोट्स, होमवर्क अपडेट, पीडीएफ सामग्री और साप्ताहिक टेस्ट सपोर्ट।',
    icon: MonitorSmartphone,
  },
];

const FAQ_ITEMS = [
  {
    q: 'Android फोन में NSTA APK कैसे इंस्टॉल करें?',
    a: 'ऊपर दिए गए "Download APK" बटन से फ़ाइल डाउनलोड करें, फिर उसे खोलकर Install पर टैप करें। यदि फोन पूछे तो उस ब्राउज़र के लिए "Install unknown apps" अनुमति चालू करें।',
  },
  {
    q: 'iPhone या PC / Laptop पर ऐप कैसे चलाएं?',
    a: 'ब्राउज़र में "Open Web App" बटन दबाएं या सीधे /?app=1 लिंक खोलकर बुकमार्क कर लें। Desktop Admin और iPhone यूज़र्स के लिए पूरा ऐप वेब में उपलब्ध है।',
  },
  {
    q: 'क्या MCQs और Practice Sets मुफ़्त हैं?',
    a: 'जी हां, मुख्य MCQ अभ्यास, डेली रिवीजन और बिहार पुलिस व BSSC के शुरुआती सेट्स सभी विद्यार्थियों के लिए मुफ़्त हैं। अधिक अल्ट्रा सेट्स के लिए विकल्प ऐप के अंदर दिए गए हैं।',
  },
  {
    q: 'क्या सेव किए गए नोट्स और MCQs ऑफ़लाइन चलते हैं?',
    a: 'जी हां, एक बार लोड या सेव किया गया स्टडी मटेरियल कम नेटवर्क या ऑफ़लाइन स्थिति में भी पढ़ा जा सकता है।',
  },
];

type ResolvedVideo =
  | { kind: 'youtube'; embedUrl: string }
  | { kind: 'direct'; src: string }
  | { kind: 'external'; href: string }
  | null;

function resolveDemoVideo(raw?: string): ResolvedVideo {
  const url = (raw || '').trim();
  if (!url) return null;

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;

    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      let id = '';
      if (parsed.pathname === '/watch') {
        id = parsed.searchParams.get('v') || '';
      } else if (parsed.pathname.startsWith('/shorts/')) {
        id = parsed.pathname.split('/')[2] || '';
      } else if (parsed.pathname.startsWith('/embed/')) {
        id = parsed.pathname.split('/')[2] || '';
      } else if (parsed.pathname.startsWith('/live/')) {
        id = parsed.pathname.split('/')[2] || '';
      }
      if (/^[A-Za-z0-9_-]{11}$/.test(id)) {
        return { kind: 'youtube', embedUrl: `https://www.youtube.com/embed/${id}?rel=0&modestbranding=1` };
      }
    }

    if (host === 'youtu.be') {
      const id = parsed.pathname.replace('/', '').split('/')[0] || '';
      if (/^[A-Za-z0-9_-]{11}$/.test(id)) {
        return { kind: 'youtube', embedUrl: `https://www.youtube.com/embed/${id}?rel=0&modestbranding=1` };
      }
    }

    if (/\.(mp4|webm|ogg|mov)(\?.*)?$/i.test(parsed.pathname)) {
      return { kind: 'direct', src: url };
    }

    return { kind: 'external', href: url };
  } catch {
    return null;
  }
}

export const PublicWebsiteLanding: React.FC<PublicWebsiteLandingProps> = ({
  settings,
  onOpenWebApp,
  onTryDemoLogin,
}) => {
  const appName = settings?.appName?.trim() || 'NSTA';
  const apkUrl = useMemo(() => {
    const raw = (settings?.apkDownloadUrl || '').trim();
    if (!raw) return DEFAULT_APK_DOWNLOAD_URL;
    try {
      const parsed = new URL(raw);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : DEFAULT_APK_DOWNLOAD_URL;
    } catch {
      return DEFAULT_APK_DOWNLOAD_URL;
    }
  }, [settings?.apkDownloadUrl]);
  const demoVideo = useMemo(
    () => resolveDemoVideo(settings?.websiteDemoVideoUrl),
    [settings?.websiteDemoVideoUrl],
  );

  const [demoTab, setDemoTab] = useState<DemoTab>('NOTES');
  const [noteIdx, setNoteIdx] = useState(0);
  const [savedNotes, setSavedNotes] = useState<Record<string, boolean>>({});
  const [apkNotice, setApkNotice] = useState(false);

  const [mcqIdx, setMcqIdx] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [mcqScore, setMcqScore] = useState(0);
  const [mcqFinished, setMcqFinished] = useState(false);

  const [cardIdx, setCardIdx] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);

  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [logoError, setLogoError] = useState(false);

  const currentNote = DEMO_NOTES[noteIdx];
  const currentMcq = DEMO_MCQS[mcqIdx];
  const currentCard = DEMO_FLASHCARDS[cardIdx];

  const handleToggleSaveNote = () => {
    setSavedNotes((prev) => ({ ...prev, [currentNote.id]: !prev[currentNote.id] }));
  };

  const handleSubmitMcq = () => {
    if (selectedOption === null || submitted) return;
    setSubmitted(true);
    if (selectedOption === currentMcq.correctIndex) {
      setMcqScore((s) => s + 1);
    }
  };

  const handleNextMcq = () => {
    if (mcqIdx < DEMO_MCQS.length - 1) {
      setMcqIdx((i) => i + 1);
      setSelectedOption(null);
      setSubmitted(false);
    } else {
      setMcqFinished(true);
    }
  };

  const handleRestartMcq = () => {
    setMcqIdx(0);
    setSelectedOption(null);
    setSubmitted(false);
    setMcqScore(0);
    setMcqFinished(false);
  };

  const handleApkClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!apkUrl) {
      e.preventDefault();
      setApkNotice(true);
    }
  };

  const logoSrc = settings?.appLogo || '/branding/nsta-logo.png';

  return (
    <div className="min-h-screen w-full bg-slate-50 text-slate-900 selection:bg-teal-100 selection:text-teal-900">
      {/* Sticky Single-Row Top Bar */}
      <header className="sticky top-0 z-40 border-b border-slate-200/90 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <a href="#top" className="flex shrink-0 items-center gap-2.5 whitespace-nowrap">
            {!logoError ? (
              <img
                src={logoSrc}
                alt={appName}
                className="h-8 w-8 rounded-lg border border-slate-200 object-contain bg-white"
                onError={() => setLogoError(true)}
              />
            ) : (
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-600 text-xs font-extrabold text-white">
                NS
              </span>
            )}
            <span className="text-base font-extrabold tracking-tight text-slate-900">
              {appName}
            </span>
          </a>

          <nav className="hidden items-center gap-6 md:flex" aria-label="Primary navigation">
            <a href="#features" className="shrink-0 whitespace-nowrap text-sm font-medium text-slate-600 transition hover:text-slate-900">
              Features
            </a>
            <a href="#demo" className="shrink-0 whitespace-nowrap text-sm font-medium text-slate-600 transition hover:text-slate-900">
              Live Demo
            </a>
            <a href="#video" className="shrink-0 whitespace-nowrap text-sm font-medium text-slate-600 transition hover:text-slate-900">
              Video
            </a>
            <a href="#faq" className="shrink-0 whitespace-nowrap text-sm font-medium text-slate-600 transition hover:text-slate-900">
              FAQ
            </a>
          </nav>

          <button
            type="button"
            onClick={onOpenWebApp}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 sm:text-sm"
          >
            <span>Open Web App</span>
            <ArrowRight size={14} />
          </button>
        </div>
      </header>

      <main id="top">
        {/* Hero Split */}
        <section className="border-b border-slate-200/80 bg-white">
          <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-10 px-4 py-10 sm:px-6 sm:py-14 lg:grid-cols-12 lg:gap-12 lg:py-16">
            {/* Left Copy */}
            <div className="lg:col-span-6">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-teal-700">
                Class 6–12 · Bihar Police · BSSC · SSC
              </p>

              <h1
                className="mt-3 text-balance font-extrabold tracking-tight text-slate-950"
                style={{ fontSize: 'clamp(2rem, 4.1vw, 3.15rem)', lineHeight: 1.12 }}
              >
                Padhai, MCQ practice aur revision — ek hi app mein.
              </h1>

              <p className="mt-4 max-w-xl text-base leading-relaxed text-slate-600 sm:text-[17px]">
                NCERT, BSEB, CBSE और Competition परीक्षाओं के 73,000+ MCQs, स्मार्ट रिवीजन हब,
                टाइम्ड प्रैक्टिस सेट्स और लाइव स्टडी रूम — Android APK में तेज़ और ऑफ़लाइन सपोर्ट के साथ।
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <a
                  href={apkUrl || '#download-note'}
                  target={apkUrl ? '_blank' : undefined}
                  rel={apkUrl ? 'noopener noreferrer' : undefined}
                  onClick={handleApkClick}
                  className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-teal-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700 active:scale-[0.99]"
                >
                  <Download size={17} />
                  <span>Download APK</span>
                </a>

                <button
                  type="button"
                  onClick={onOpenWebApp}
                  className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 transition hover:border-slate-400 hover:bg-slate-50"
                >
                  <span>Open Web App / Login</span>
                  <ArrowRight size={15} />
                </button>
              </div>

              {apkNotice && !apkUrl && (
                <p
                  id="download-note"
                  className="mt-3 max-w-md rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-900"
                >
                  APK डाउनलोड लिंक अभी Admin द्वारा अपडेट हो रहा है। तब तक{' '}
                  <button
                    type="button"
                    onClick={onOpenWebApp}
                    className="font-semibold underline underline-offset-2"
                  >
                    Open Web App
                  </button>{' '}
                  से ऐप चला सकते हैं।
                </p>
              )}

              <p className="mt-5 text-sm font-medium text-slate-500 tabular-nums">
                73,000+ MCQs · Offline Notes &amp; Sets · Free Practice Sets
              </p>

              <p className="mt-3 text-xs leading-relaxed text-slate-500">
                Desktop Admin और iPhone यूज़र्स ब्राउज़र में{' '}
                <button
                  type="button"
                  onClick={onOpenWebApp}
                  className="font-semibold text-teal-700 hover:underline"
                >
                  /?app=1
                </button>{' '}
                लिंक से सीधे लॉगिन कर सकते हैं।
              </p>
            </div>

            {/* Right Phone Frame Live Mini-Demo */}
            <div id="demo" className="scroll-mt-20 lg:col-span-6">
              <div className="mx-auto w-full max-w-[390px] rounded-[2rem] border border-slate-300 bg-slate-900 p-2.5 shadow-xl shadow-slate-900/10">
                <div className="overflow-hidden rounded-[1.55rem] bg-slate-50">
                  {/* Phone Top Bar */}
                  <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
                    <span className="text-xs font-bold tracking-tight text-slate-900">
                      {appName} Interactive Demo
                    </span>
                    <span className="text-[11px] font-medium text-slate-500">
                      Try tapping below
                    </span>
                  </div>

                  {/* Segmented Switcher */}
                  <div className="bg-white px-3 pb-3 pt-2.5 border-b border-slate-200">
                    <div
                      role="tablist"
                      aria-label="Live app demo switcher"
                      className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1"
                    >
                      {(['NOTES', 'MCQ', 'FLASHCARD'] as DemoTab[]).map((tab) => {
                        const active = demoTab === tab;
                        const label =
                          tab === 'NOTES' ? 'Notes' : tab === 'MCQ' ? 'MCQ' : 'Flashcard';
                        return (
                          <button
                            key={tab}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => setDemoTab(tab)}
                            className={`rounded-lg py-1.5 text-xs font-semibold transition whitespace-nowrap ${
                              active
                                ? 'bg-white text-teal-700 shadow-sm'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Phone Screen Content */}
                  <div className="min-h-[370px] p-4 flex flex-col justify-between">
                    {demoTab === 'NOTES' && (
                      <div className="flex h-full flex-col justify-between gap-4">
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-[11px] font-semibold uppercase tracking-wide text-teal-700">
                                {currentNote.subject} · {currentNote.meta}
                              </p>
                              <h2 className="mt-1 text-base font-bold leading-snug text-slate-900">
                                {currentNote.title}
                              </h2>
                            </div>
                            <button
                              type="button"
                              onClick={handleToggleSaveNote}
                              aria-label={savedNotes[currentNote.id] ? 'Remove bookmark' : 'Save note'}
                              className={`shrink-0 rounded-lg border p-2 transition ${
                                savedNotes[currentNote.id]
                                  ? 'border-teal-200 bg-teal-50 text-teal-700'
                                  : 'border-slate-200 bg-white text-slate-500 hover:text-slate-800'
                              }`}
                            >
                              <Bookmark
                                size={15}
                                className={savedNotes[currentNote.id] ? 'fill-teal-600' : ''}
                              />
                            </button>
                          </div>

                          <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
                            {currentNote.summary}
                          </p>

                          <ul className="mt-3 space-y-2 rounded-xl border border-slate-200 bg-white p-3">
                            {currentNote.points.map((pt) => (
                              <li key={pt.label} className="text-xs leading-relaxed text-slate-700">
                                <span className="font-semibold text-slate-900">{pt.label}: </span>
                                {pt.text}
                              </li>
                            ))}
                          </ul>

                          <p className="mt-3 rounded-lg bg-teal-50 px-3 py-2 text-[11px] leading-relaxed text-teal-900">
                            <span className="font-semibold">Exam Tip: </span>
                            {currentNote.examTip}
                          </p>
                        </div>

                        <div className="flex items-center justify-between border-t border-slate-200 pt-3">
                          <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                            Topic {noteIdx + 1} / {DEMO_NOTES.length}
                            {savedNotes[currentNote.id] ? ' · Saved' : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => setNoteIdx((i) => (i + 1) % DEMO_NOTES.length)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                          >
                            <span>Next Topic</span>
                            <ChevronRight size={13} />
                          </button>
                        </div>
                      </div>
                    )}

                    {demoTab === 'MCQ' && (
                      <div className="flex h-full flex-col justify-between gap-3">
                        {mcqFinished ? (
                          <div className="my-auto rounded-2xl border border-slate-200 bg-white p-5 text-center">
                            <CheckCircle2 size={32} className="mx-auto text-teal-600" />
                            <h2 className="mt-3 text-lg font-bold text-slate-900 tabular-nums">
                              Score: {mcqScore} / {DEMO_MCQS.length}
                            </h2>
                            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                              असली ऐप में ऐसे ही 73,000+ प्रश्न, टाइमर और विस्तृत व्याख्या के साथ मिलते हैं।
                            </p>
                            <div className="mt-4 flex flex-col gap-2">
                              <button
                                type="button"
                                onClick={handleRestartMcq}
                                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-50"
                              >
                                Retry Demo Quiz
                              </button>
                              <button
                                type="button"
                                onClick={onOpenWebApp}
                                className="w-full rounded-xl bg-teal-600 py-2.5 text-xs font-semibold text-white transition hover:bg-teal-700"
                              >
                                Start Full Practice in App
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div>
                              <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 tabular-nums">
                                <span className="font-semibold text-teal-700">
                                  {currentMcq.subject}
                                </span>
                                <span>
                                  Q {mcqIdx + 1} / {DEMO_MCQS.length} · Score {mcqScore}
                                </span>
                              </div>

                              <h2 className="mt-2 text-sm font-bold leading-snug text-slate-900">
                                {currentMcq.question}
                              </h2>

                              <div className="mt-3 space-y-2">
                                {currentMcq.options.map((opt, idx) => {
                                  const isSelected = selectedOption === idx;
                                  const isCorrect = idx === currentMcq.correctIndex;
                                  let style =
                                    'border-slate-200 bg-white text-slate-800 hover:border-slate-300';

                                  if (!submitted && isSelected) {
                                    style = 'border-teal-600 bg-teal-50 text-teal-950 font-semibold';
                                  } else if (submitted && isCorrect) {
                                    style = 'border-emerald-500 bg-emerald-50 text-emerald-950 font-semibold';
                                  } else if (submitted && isSelected && !isCorrect) {
                                    style = 'border-rose-400 bg-rose-50 text-rose-900 font-semibold';
                                  }

                                  return (
                                    <button
                                      key={opt}
                                      type="button"
                                      disabled={submitted}
                                      onClick={() => setSelectedOption(idx)}
                                      className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-xs transition ${style}`}
                                    >
                                      <span className="flex items-center gap-2">
                                        <span className="font-semibold text-slate-500">
                                          {String.fromCharCode(65 + idx)}.
                                        </span>
                                        <span>{opt}</span>
                                      </span>
                                      {submitted && isCorrect && (
                                        <Check size={14} className="shrink-0 text-emerald-600" />
                                      )}
                                      {submitted && isSelected && !isCorrect && (
                                        <XCircle size={14} className="shrink-0 text-rose-500" />
                                      )}
                                    </button>
                                  );
                                })}
                              </div>

                              {submitted && (
                                <p className="mt-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] leading-relaxed text-slate-700">
                                  <span className="font-semibold text-slate-900">व्याख्या: </span>
                                  {currentMcq.explanation}
                                </p>
                              )}
                            </div>

                            <div className="border-t border-slate-200 pt-3">
                              {!submitted ? (
                                <button
                                  type="button"
                                  disabled={selectedOption === null}
                                  onClick={handleSubmitMcq}
                                  className="w-full rounded-xl bg-teal-600 py-2.5 text-xs font-semibold text-white transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                                >
                                  Submit Answer
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={handleNextMcq}
                                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-800"
                                >
                                  <span>
                                    {mcqIdx < DEMO_MCQS.length - 1 ? 'Next Question' : 'View Score'}
                                  </span>
                                  <ChevronRight size={14} />
                                </button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {demoTab === 'FLASHCARD' && (
                      <div className="flex h-full flex-col justify-between gap-4">
                        <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 tabular-nums">
                          <span className="font-semibold text-teal-700">
                            {currentCard.subject}
                          </span>
                          <span>
                            Card {cardIdx + 1} / {DEMO_FLASHCARDS.length}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => setIsFlipped((f) => !f)}
                          className={`flex min-h-[215px] w-full flex-col items-center justify-center rounded-2xl border p-5 text-center transition ${
                            isFlipped
                              ? 'border-teal-200 bg-teal-50/70'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                            {isFlipped ? 'Answer' : 'Question'}
                          </span>
                          <p className="mt-3 text-sm font-bold leading-relaxed text-slate-900">
                            {isFlipped ? currentCard.back : currentCard.front}
                          </p>
                          {isFlipped && (
                            <p className="mt-3 rounded-lg bg-white px-3 py-1.5 text-[11px] leading-relaxed text-teal-900 border border-teal-100">
                              <span className="font-semibold">Trick: </span>
                              {currentCard.trick}
                            </p>
                          )}
                          <span className="mt-4 inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700">
                            <RotateCw size={12} />
                            {isFlipped ? 'Tap to see question' : 'Tap to flip answer'}
                          </span>
                        </button>

                        <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-3">
                          <button
                            type="button"
                            onClick={() => {
                              setIsFlipped(false);
                              setCardIdx((i) => (i - 1 + DEMO_FLASHCARDS.length) % DEMO_FLASHCARDS.length);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                          >
                            <ChevronLeft size={14} />
                            <span>Prev</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setIsFlipped((f) => !f)}
                            className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
                          >
                            Flip Card
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setIsFlipped(false);
                              setCardIdx((i) => (i + 1) % DEMO_FLASHCARDS.length);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                          >
                            <span>Next</span>
                            <ChevronRight size={14} />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* All 8 Features */}
        <section id="features" className="scroll-mt-16 mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-16">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-teal-700">
              App Features
            </p>
            <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
              विद्यार्थियों के लिए हर ज़रूरी टूल एक ही जगह
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 sm:text-base">
              स्कूल की बोर्ड पढ़ाई से लेकर बिहार पुलिस, BSSC और SSC की तैयारी तक — सब कुछ साफ़ और व्यवस्थित।
            </p>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((feat) => {
              const Icon = feat.icon;
              return (
                <article
                  key={feat.id}
                  className={`flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-slate-300 ${
                    feat.wide ? 'lg:col-span-2' : ''
                  }`}
                >
                  <div>
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                      <Icon size={18} />
                    </div>
                    <h3 className="mt-3.5 text-base font-bold text-slate-900">
                      {feat.title}
                    </h3>
                    <p className="mt-1 text-xs font-medium text-teal-700">
                      {feat.meta}
                    </p>
                    <p className="mt-2.5 text-sm leading-relaxed text-slate-600">
                      {feat.description}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Demo Login & Optional Video Walkthrough Section */}
        <section id="video" className="scroll-mt-16 border-y border-slate-200/80 bg-white">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-16">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-teal-700">
                  Live App Demo
                </p>
                <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
                  देखें {appName} कैसे काम करता है
                </h2>
              </div>
              <p className="text-xs text-slate-500">
                1-Click Demo Login केवल वेबसाइट पर उपलब्ध है (APK में नहीं)
              </p>
            </div>

            <div className="mt-7 space-y-5">
              {demoVideo?.kind === 'youtube' ? (
                <div className="aspect-video w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 shadow-sm">
                  <iframe
                    src={demoVideo.embedUrl}
                    title={`${appName} Demo Video`}
                    className="h-full w-full"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                </div>
              ) : demoVideo?.kind === 'direct' ? (
                <div className="aspect-video w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 shadow-sm">
                  <video
                    src={demoVideo.src}
                    controls
                    playsInline
                    preload="metadata"
                    className="h-full w-full object-contain"
                  />
                </div>
              ) : demoVideo?.kind === 'external' ? (
                <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-6 sm:flex-row sm:items-center">
                  <div className="flex items-start gap-3">
                    <PlayCircle size={24} className="mt-0.5 shrink-0 text-teal-600" />
                    <div>
                      <h3 className="text-base font-bold text-slate-900">App Demo Video उपलब्ध है</h3>
                      <p className="mt-1 text-sm text-slate-600">
                        वीडियो देखने के लिए नीचे बटन दबाएं।
                      </p>
                    </div>
                  </div>
                  <a
                    href={demoVideo.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-100"
                  >
                    <PlayCircle size={16} />
                    <span>Watch Video</span>
                  </a>
                </div>
              ) : null}

              {/* Website-only 1-Click Demo Login Card */}
              <div className="flex flex-col items-start justify-between gap-5 rounded-2xl border border-teal-200 bg-teal-50/60 p-6 sm:flex-row sm:items-center">
                <div className="max-w-2xl">
                  <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
                    Website Only · No Signup Needed
                  </p>
                  <h3 className="mt-1 text-lg font-bold text-slate-950">
                    बिना अकाउंट बनाए असली ऐप अंदर से चलाकर देखें
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
                    1-Click Guest Demo Login से आप सीधे {appName} के अंदर MCQ Bank, Notes, Revision Hub,
                    Flashcards और Practice Sets आज़मा सकते हैं। Android APK में केवल असली Login / Sign Up रहेगा।
                  </p>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={onTryDemoLogin || onOpenWebApp}
                    className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl bg-teal-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700 active:scale-[0.99]"
                  >
                    <PlayCircle size={17} />
                    <span>Try Demo Login</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenWebApp}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-800 transition hover:bg-slate-50"
                  >
                    <span>Real Login</span>
                    <ArrowRight size={15} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* APK vs Desktop/iPhone Access Strip */}
        <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-6">
              <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
                Android Phone
              </p>
              <h3 className="mt-1.5 text-lg font-bold text-slate-900">
                APK से सबसे तेज़ अनुभव
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                स्टूडेंट्स के लिए APK बेस्ट है — बेहतर स्पीड, रिमाइंडर नोटिफिकेशन और ऑफ़लाइन नोट्स सपोर्ट।
              </p>
              <a
                href={apkUrl || '#download-note'}
                target={apkUrl ? '_blank' : undefined}
                rel={apkUrl ? 'noopener noreferrer' : undefined}
                onClick={handleApkClick}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-teal-700"
              >
                <Download size={14} />
                <span>Download APK</span>
              </a>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-6">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Desktop Admin &amp; iPhone
              </p>
              <h3 className="mt-1.5 text-lg font-bold text-slate-900">
                सीधे ब्राउज़र से लॉगिन करें
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                PC/Laptop Admin और iPhone यूज़र्स बिना APK के सीधे वेब लिंक <span className="font-semibold text-slate-800">/?app=1</span> से पूरा ऐप चला सकते हैं।
              </p>
              <button
                type="button"
                onClick={onOpenWebApp}
                className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50"
              >
                <span>Open Web App</span>
                <ArrowRight size={14} />
              </button>
            </div>
          </div>
        </section>

        {/* Compact FAQ */}
        <section id="faq" className="scroll-mt-16 mx-auto max-w-6xl px-4 pb-14 pt-2 sm:px-6">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-teal-700">
              FAQ
            </p>
            <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-slate-950">
              आम सवाल और जवाब
            </h2>
          </div>

          <div className="mt-6 divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition hover:bg-slate-50"
                  >
                    <span className="text-sm font-semibold text-slate-900">
                      {item.q}
                    </span>
                    <ChevronDown
                      size={17}
                      className={`shrink-0 text-slate-500 transition-transform ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-4 text-sm leading-relaxed text-slate-600">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Final CTA */}
        <section className="border-t border-slate-200 bg-white">
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-4 py-12 sm:flex-row sm:items-center sm:px-6">
            <div>
              <h2 className="text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
                आज से अपनी तैयारी को आसान बनाएं
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Android पर APK डाउनलोड करें या ब्राउज़र में सीधा वेब ऐप खोलें।
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <a
                href={apkUrl || '#download-note'}
                target={apkUrl ? '_blank' : undefined}
                rel={apkUrl ? 'noopener noreferrer' : undefined}
                onClick={handleApkClick}
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-700"
              >
                <Download size={16} />
                <span>Download APK</span>
              </a>
              <button
                type="button"
                onClick={onOpenWebApp}
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-50"
              >
                <span>Open Web App</span>
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-slate-50">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-3 px-4 py-6 text-xs text-slate-500 sm:flex-row sm:items-center sm:px-6">
          <p>© {new Date().getFullYear()} {appName} · Study App for Class 6–12 &amp; Competition Exams</p>
          <div className="flex flex-wrap items-center gap-4">
            <a href="#features" className="hover:text-slate-900">Features</a>
            <a href="#demo" className="hover:text-slate-900">Live Demo</a>
            <a href="#faq" className="hover:text-slate-900">FAQ</a>
            <button type="button" onClick={onOpenWebApp} className="font-medium text-teal-700 hover:underline">
              Open Web App
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default PublicWebsiteLanding;
