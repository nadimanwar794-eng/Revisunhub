export interface PedroKnowledgeTopic {
  id: string;
  title: string;
  icon: string;
  category: 'Study' | 'Revision' | 'Practice' | 'Account' | 'Controls' | 'Pedro';
  keywords: string[];
  summary: string;
  speech: string;
  steps: string[];
  tip: string;
  selector?: string;
  actionKey?: string;
  demoLabel?: string;
  /** If true, this action navigates away/opens a real modal so Pedro minimizes smoothly during the demo. */
  opensOverlay?: boolean;
}

export interface PedroTrainingStep {
  id: string;
  title: string;
  icon: string;
  summary: string;
  speech: string;
  steps: string[];
  selector?: string;
  actionKey?: string;
  demoLabel?: string;
}

export const PEDRO_MASTER_KNOWLEDGE: PedroKnowledgeTopic[] = [
  {
    id: 'SELF_STUDY',
    title: 'Self Study (Subjects, MCQs & Master)',
    icon: '📚',
    category: 'Study',
    keywords: [
      'self study', 'selfstudy', 'self stady', 'self', 'lesson', 'nats', 'subject',
      '40', '60', '80', '90', 'master', 'mastery', 'repeat days', 'grid', 'submit',
      'khud se padhai', 'custom mcq', 'question grid',
    ],
    summary: 'Apne Subjects aur Lessons ke saare MCQs ek saath lagao — phir score ke hisaab se Weak, Average, Strong aur Master auto-set hota hai.',
    speech: 'Self Study me pehle Subject aur Lesson chuno, phir saare MCQs ek saath solve karke Submit karo. 0 se 40 percent Weak, 41 se 79 Average, 80 se 89 Strong, aur do baar 90 percent se upar laane par Master ban jaata hai!',
    steps: [
      'Subjects tab se apna Subject aur Lesson chuno — tap karte hi us lesson ke saare MCQs start ho jayenge.',
      'Kisi bhi sawal ka option badal sakte ho. Header ke Grid button se seedha kisi bhi question number par jump karo.',
      'Previous, Next Question aur Submit Test button hamesha niche fix rahenge. Chhute sawal ho to confirmation ke saath submit kar sakte ho.',
      'Submit ke baad Revision tab me aaj ke Pending Notes aur Pending MCQs dikhenge, aur Strength tab me topic progress.',
    ],
    tip: 'Exact rule: 0–40% Weak · 41–79% Average · 80–89% Strong · 90%+ (2 baar) Master. Admin Panel → Self Study se rules aur repeat days badle ja sakte hain.',
    actionKey: 'GO_SELF_STUDY',
    demoLabel: 'Self Study Khol Kar Dikhao',
    opensOverlay: true,
  },
  {
    id: 'REVISION_HUB',
    title: 'Revision Hub (Spaced Repetition)',
    icon: '🧠',
    category: 'Revision',
    keywords: [
      'revision', 'revison', 'revision hub', 'weak', 'average', 'strong', 'master',
      'pending notes', 'pending mcq', 'today mcq', 'aaj kya karna hai', 'bhulna',
      'spaced repetition', 'upcoming', 'donut', 'yesterday',
    ],
    summary: 'Jo topics aap padhte ho aur jinme galti hoti hai, unhe Revision Hub sahi din par dobara yaad dilata hai taaki kabhi bhulo nahi.',
    speech: 'Revision Hub aapka smart yaad-dilane wala dost hai! Pehle Pending Notes padho, phir Pending MCQs lagao. Weak topics jaldi wapas aate hain aur Strong topics lambe gap ke baad.',
    steps: [
      'Home screen par Revision Hub card kholo (ya Today Revision list dekho).',
      'Sabse pehle Pending Notes ko expand karke padho aur Mark Read par tap karo.',
      'Mark Read hote hi topic Pending MCQs me aa jata hai — Start MCQ Session dabao aur sab ek saath revise karo.',
      'Strength chart par Weak, Average, Strong ya Mastery slice par tap karke us category ke topics filter karo.',
    ],
    tip: 'Revision Hub Lite me MCQ drill milta hai; Revision Hub Pro (Ultra) me full Revision Notes + smart repeat schedule milta hai.',
    selector: '#home-revision-card',
    actionKey: 'DEMO_REVISION',
    demoLabel: 'Revision Hub Kholo',
    opensOverlay: true,
  },
  {
    id: 'CLASS_6_12',
    title: 'Class 6–12 Syllabus & Chapters',
    icon: '🏫',
    category: 'Study',
    keywords: [
      'class', '6', '7', '8', '9', '10', '11', '12', 'syllabus', 'ncert', 'bseb',
      'bihar board', 'school', 'subject', 'chapter', 'math', 'science', 'english',
      'hindi', 'sst', 'social', 'padhai', 'padhna', 'start study',
    ],
    summary: 'Class 6 se 12 tak NCERT (English/Hindi) aur BSEB Bihar Board ke saare subjects aur chapter-wise notes, videos aur MCQs.',
    speech: 'Class 6 se 12 card par tap karke apni class aur subject chuno. Wahan notes, video lessons aur chapter MCQ sab ek jagah milenge.',
    steps: [
      'Home screen par Class 6–12 card par tap karo.',
      'Board galat ho to upar 3-Dot menu → Board Switcher se NCERT Hindi/English ya BSEB badal lo.',
      'Apni class aur subject chun kar chapter kholo.',
      'Har chapter me Notes, Video, Audio aur MCQ tabs se step-by-step padhai karo.',
    ],
    tip: 'Padhai shuru karne se pehle apne reading timer ko poora hone do taaki daily XP aur coins milein.',
    selector: '#home-class-6-12-card',
    actionKey: 'SPOTLIGHT_CLASS_6_12',
    demoLabel: 'Class 6–12 Dikhao',
  },
  {
    id: 'COMPETITION_MODE',
    title: 'Competition Mode & Practice Sets',
    icon: '🎯',
    category: 'Practice',
    keywords: [
      'competition', 'compitition', 'bihar police', 'bssc', 'ssc', 'railway', 'exam',
      'practice set', 'mock test', 'test series', 'sarkari', '60m', '120m', 'set',
    ],
    summary: 'Bihar Police, BSSC aur doosre competitive exams ke full-length practice sets aur timed mock tests.',
    speech: 'Competition Mode me Bihar Police aur BSSC jaise exams ke timed practice sets milte hain. Chaliye main khol kar dikhata hoon!',
    steps: [
      'Home screen par Competition card par tap karo.',
      'Apna exam aur subject ya practice set (60 min / 120 min) chuno.',
      'Timer ke saath real exam ki tarah questions solve karo aur Submit karo.',
      'Result me accuracy, rank aur wrong questions review karke kamzor topic pakdo.',
    ],
    tip: 'Mock test ke baad jo topic Weak dikhe, usko Revision Hub me zaroor revise karo.',
    selector: '#home-competition-card',
    actionKey: 'DEMO_COMPETITION',
    demoLabel: 'Competition Kholo',
    opensOverlay: true,
  },
  {
    id: 'STUDY_MODE_NOTES',
    title: 'Study Mode, Notes & Reading Timer',
    icon: '📖',
    category: 'Study',
    keywords: [
      'notes', 'study mode', 'reading', 'timer', 'page', 'pdf', 'html', 'chunk',
      'ultra mode', 'premium notes', 'highlight', 'font', 'color', 'correction',
    ],
    summary: 'Chapter notes, PDFs, HTML Ultra notes aur page-wise reading timer — jo padhne par XP aur coins unlock karta hai.',
    speech: 'Notes kholne par neeche reading timer chalta hai. Timer poora hone par hi us page ki reading count hoti hai aur aapko coins milte hain.',
    steps: [
      'Subjects se koi bhi chapter khol kar Notes ya Ultra Mode tab chuno.',
      'Page ko dhyan se padho aur reading timer ko 00:00 tak poora hone do.',
      'Apni pasand se font size, text color ya night reading theme set kar sakte ho.',
      'Koi typo dikhe to Correction Mode se report bhej sakte ho.',
    ],
    tip: 'Pedro Level 2+ par aapko khud voice me bata dega ki kis page ko kitne minute padhna hai.',
    actionKey: 'GO_COURSES',
    demoLabel: 'Courses Kholo',
    opensOverlay: true,
  },
  {
    id: 'MCQ_PRACTICE',
    title: 'MCQ Practice & Quiz Arena',
    icon: '⚔️',
    category: 'Practice',
    keywords: [
      'mcq', 'quiz', 'question', 'test', 'arena', 'practice', 'objective', 'battle',
      'answer', 'explanation', 'sawal', 'prashna',
    ],
    summary: 'Chapter-wise objective MCQs, timed practice aur live MCQ arena — instant explanation aur progress tracking ke saath.',
    speech: 'MCQ Arena me aap chapter-wise objective questions ki practice kar sakte ho. Sahi answer dene par XP aur coins milte hain, aur galat sawal Revision Hub me save ho jaate hain.',
    steps: [
      'Neeche MCQ tab ya kisi chapter ke MCQ section ko kholo.',
      'Question padh kar sahi option chuno aur Submit dabao.',
      'Har sawal ka detailed explanation dekho taaki concept clear ho.',
      'Galat hue sawal Revision Hub aur Mistakes review me apne aap aa jaate hain.',
    ],
    tip: 'Free user ko daily limited MCQ milte hain; Basic/Ultra plans me limit bahut zyada ya unlimited milti hai.',
    actionKey: 'GO_MCQ',
    demoLabel: 'MCQ Arena Kholo',
    opensOverlay: true,
  },
  {
    id: 'ROUTINE_PLANNER',
    title: 'My Routine & Daily Time-Table',
    icon: '⏰',
    category: 'Study',
    keywords: [
      'routine', 'routin', 'time table', 'timetable', 'schedule', 'slot', 'daily plan',
      'streak', 'alarm', 'target', 'dincharya', 'aaj ka target',
    ],
    summary: 'Apna daily study routine aur time-slots banao — task complete karke streak aur bonus rewards kamao.',
    speech: 'My Routine me aap subah se raat tak ke study slots set kar sakte ho. Roz slot complete karne se aapki streak bani rehti hai!',
    steps: [
      'Home screen par My Routine card par tap karo.',
      'Har subject ke liye apna time slot aur goal set karo.',
      'Padhai poori hote hi slot ko complete mark karo.',
      'Daily streak maintain karo — isse Pedro active rehta hai aur sleep mode me nahi jata.',
    ],
    tip: '24 ghante se zyada study miss karne par streak break ho sakti hai; Streak Freeze item use karke streak bacha sakte ho.',
    selector: '#home-routine-card',
    actionKey: 'DEMO_ROUTINE',
    demoLabel: 'Routine Kholo',
    opensOverlay: true,
  },
  {
    id: 'STUDY_ROOM',
    title: 'Live Study Room & Group Study',
    icon: '👥',
    category: 'Practice',
    keywords: [
      'study room', 'group study', 'live class', 'room', 'friends', 'whiteboard',
      'live mcq', 'battle', 'dost', 'saath padhna', 'call',
    ],
    summary: 'Doston aur teachers ke saath live classroom, shared whiteboard aur live MCQ battle rooms.',
    speech: 'Live Study Room me aap doston ke saath ek saath padh sakte ho, whiteboard dekh sakte ho aur live MCQ battle khel sakte ho!',
    steps: [
      'Pro & Updates page kholo (upar updates/badge se).',
      'Live Study Room card par tap karke room create karo ya Room ID se join karo.',
      'Live class ke dauran whiteboard aur MCQ battle me hissa lo.',
      'Exam pinning active hone par exam ke beech app switch mat karna.',
    ],
    tip: 'Study Room ke liye Basic ya Ultra subscription chahiye hota hai.',
    actionKey: 'GO_UPDATES',
    demoLabel: 'Updates & Study Room Kholo',
    opensOverlay: true,
  },
  {
    id: 'EVENTS_CHALLENGE',
    title: 'Live Events, Challenges & Boosters',
    icon: '⚡',
    category: 'Practice',
    keywords: [
      'event', 'live event', 'challenge', 'daily challenge', 'booster', '2x xp',
      'discount', 'sale', 'offer', 'countdown',
    ],
    summary: 'Active XP boosters, special discount sales aur daily study challenges ek drawer me.',
    speech: 'Top bar ke Lightning button par tap karke saare live events, 2x boosters aur discount sales dekh sakte ho.',
    steps: [
      'Home screen top bar me Events / Lightning icon par tap karo.',
      'Active score booster ya discount offer ki validity check karo.',
      'Pro & Updates page se Daily Study Challenge me hissa lo.',
    ],
    tip: 'Booster active hone ke time padhai aur MCQ karne par double XP milta hai!',
    selector: '#topbar-events-btn',
    actionKey: 'OPEN_EVENTS',
    demoLabel: 'Live Events Dikhao',
  },
  {
    id: 'COMMUNITY_CHAT',
    title: 'Community & Doubt Solving',
    icon: '💬',
    category: 'Practice',
    keywords: [
      'community', 'chat', 'doubt', 'sawal puchna', 'messenger', 'mentor', 'friend',
      'group', 'message', 'help',
    ],
    summary: 'Apne doubts text ya photo ke saath post karo aur peers/mentors se step-by-step solutions pao.',
    speech: 'Kisi sawal me atak jao to Community me photo ya text post karo — seniors aur mentors jawab denge!',
    steps: [
      'Community / Chat section kholo.',
      'Apna doubt clear likho ya question ki photo attach karo.',
      'Verified mentors aur doston ke replies dekho aur solution note kar lo.',
    ],
    tip: 'Basic/Ultra members Community MCQ send feature bina credit ke use kar sakte hain.',
    actionKey: 'GO_COMMUNITY',
    demoLabel: 'Community Kholo',
    opensOverlay: true,
  },
  {
    id: 'TOP_BAR_THREE_DOTS',
    title: 'Top Bar, 3-Dot Menu & Board Switcher',
    icon: '⋮',
    category: 'Controls',
    keywords: [
      'top bar', '3 dot', 'three dot', 'menu', 'board', 'ncert', 'bseb', 'theme',
      'dark mode', 'night mode', 'day mode', 'midnight', 'status dots', 'health',
      'language', 'hindi', 'english', 'settings',
    ],
    summary: 'Ek menu me Board Switcher (NCERT/BSEB), Mailbox, Score History, Themes (Day/Night/Midnight Blue) aur Pedro Guide.',
    speech: 'Upar 3-Dot menu me aapko Board badalne, Theme change karne, Mailbox dekhne aur Score History ke saare shortcuts milte hain.',
    steps: [
      'Home screen top bar ke right side 3-Dot (⋮) icon par tap karo.',
      'Board Switcher se NCERT English, NCERT Hindi ya BSEB Bihar Board chuno.',
      'Theme option se Day, Dark Night ya Midnight Blue mode lagao.',
      '5 Health Dots se live internet, account aur content sync status check karo.',
    ],
    tip: 'App Logo par tap karne se home assemble animation dobara play hota hai.',
    selector: '#topbar-3dots-btn',
    actionKey: 'OPEN_3DOTS',
    demoLabel: '3-Dot Menu Dikhao',
  },
  {
    id: 'MAILBOX_REWARDS',
    title: 'Mailbox, Notices & Free Daily Rewards',
    icon: '📬',
    category: 'Account',
    keywords: [
      'mail', 'mailbox', 'inbox', 'reward', 'gift', 'free coin', 'circular', 'notice',
      'notification', 'claim', 'updates', 'message',
    ],
    summary: 'Official notices, updates, free daily coins aur gift rewards ek hi jagah se claim karo.',
    speech: 'Mailbox me aapko saare official notices aur free daily gift rewards milte hain. Level 5 ke baad Pedro inhe khud auto-claim kar leta hai!',
    steps: [
      'Top bar (ya 3-Dot menu) se Mailbox / Inbox kholo.',
      'Unread notices aur study alerts padho.',
      'Free rewards aur bonus coins ke Claim button par tap karo.',
    ],
    tip: 'Pedro Level 5+ par Mailbox button top bar se hat kar clean ho jata hai kyunki Pedro khud rewards auto-claim kar leta hai!',
    selector: '#topbar-3dots-btn',
    actionKey: 'OPEN_INBOX',
    demoLabel: 'Mailbox Kholo',
    opensOverlay: true,
  },
  {
    id: 'QUICK_WHEEL',
    title: 'NSTA Quick Wheel & Shortcuts',
    icon: '🎡',
    category: 'Controls',
    keywords: [
      'wheel', 'quick wheel', 'fab', 'shortcut', 'gesture', 'floating button',
      'fast open', 'logo button',
    ],
    summary: 'Ek tap me poore app ke main features (Home, Revision, Routine, MCQ, Store) kholne wala quick launcher wheel.',
    speech: 'Floating NSTA Quick Wheel button se aap bina back kiye kisi bhi main feature par seedha jump kar sakte ho!',
    steps: [
      'Screen par floating NSTA Quick Wheel button par tap karo.',
      'Wheel ghum kar apna favourite tool (Revision, Routine, MCQ, Store) chuno.',
      'Is button ko drag karke screen par kahin bhi convenient jagah rakh sakte ho.',
    ],
    tip: 'Fast navigation ke liye ye mobile screen par sabse tez shortcut hai.',
    selector: '#nsta-quick-fab',
    actionKey: 'OPEN_WHEEL',
    demoLabel: 'Quick Wheel Dikhao',
  },
  {
    id: 'STORE_PLANS_CREDITS',
    title: 'Store, Credits & VIP Plans',
    icon: '💎',
    category: 'Account',
    keywords: [
      'store', 'vip', 'plan', 'subscription', 'basic', 'ultra', 'free', 'credit',
      'coin', 'diamond', 'buy', 'price', 'payment', 'renew', 'redeem', 'gift code',
    ],
    summary: 'Free, Basic aur Ultra VIP plans compare karo, credits lo, aur redeem/gift code apply karo.',
    speech: 'Store me aap Basic aur Ultra VIP plans compare kar sakte ho, credits le sakte ho aur gift code redeem kar sakte ho.',
    steps: [
      'Neeche navigation bar me Store tab kholo.',
      'Free, Basic aur Ultra ke features compare karke apna plan chuno.',
      'Gift code ho to Redeem Code option me code daal kar free rewards lo.',
      'Subscription expire hone se 24 ghante pehle Pedro aapko login par alert de deta hai.',
    ],
    tip: 'Ultra plan me Revision Hub Pro, Pedro Level 8 Shield, unlimited competition topics aur rich Ultra Notes milte hain.',
    actionKey: 'GO_STORE',
    demoLabel: 'Store Kholo',
    opensOverlay: true,
  },
  {
    id: 'PROFILE_SECURITY',
    title: 'Profile, Security Question & Recovery',
    icon: '👤',
    category: 'Account',
    keywords: [
      'profile', 'account', 'password', 'security question', 'recovery', 'forgot',
      'login', 'name', 'photo', 'logout', 'edit profile',
    ],
    summary: 'Apni profile edit karo, Security Question set karo taaki password bhulne par 1-min me instant recovery ho.',
    speech: 'Profile me jaakar apna naam, photo aur Security Question set kar lo — password bhulne par bina tension turant login recover ho jayega!',
    steps: [
      'Neeche navigation bar me Profile tab kholo.',
      'Apni basic details aur target class/exam check ya update karo.',
      'Security Question & Secret Answer zaroor save rakho.',
      'Refer & Earn section se doston ko invite karke bonus prizes kamao.',
    ],
    tip: 'Password bhulne par login screen se Instant Recovery option use karke account khol sakte ho.',
    actionKey: 'GO_PROFILE',
    demoLabel: 'Profile Kholo',
    opensOverlay: true,
  },
  {
    id: 'FEATURE_RULES',
    title: 'Feature Rules & Daily Limits',
    icon: '📋',
    category: 'Account',
    keywords: [
      'rule', 'rules', 'limit', 'daily limit', 'kitna free', 'free limit', 'basic limit',
      'ultra limit', 'permission', 'locked', 'lock',
    ],
    summary: 'Free, Basic aur Ultra users ke liye daily MCQ, notes, revision aur sabhi features ki exact limits.',
    speech: 'Feature Rules page par aapko saaf-saaf dikh jayega ki Free, Basic aur Ultra me kaunsa feature kitna unlock hai.',
    steps: [
      'Feature Rules page kholo (Profile ya Pedro ke niche button se).',
      'Apne plan (Free / Basic / Ultra) ke saamne daily limit check karo.',
      'Level system ON ho to padhai se XP badha kar locked features unlock karo.',
    ],
    tip: 'Limits Admin ki settings se live update hoti hain — is page par hamesha latest numbers dikhte hain.',
    actionKey: 'GO_RULES',
    demoLabel: 'Feature Rules Kholo',
    opensOverlay: true,
  },
  {
    id: 'SCREENSHOT_POLICY',
    title: 'Screenshot & Content Security',
    icon: '🔒',
    category: 'Controls',
    keywords: [
      'screenshot', 'screen shot', 'secrshot', 'screnshot', 'screen record',
      'recording', 'black screen', 'capture', 'copy', 'flag secure', 'blur',
    ],
    summary: 'Normal students ke liye Android APK me screenshots aur recording blocked rehti hain; Admin/Sub-Admin aram se screenshot le sakte hain.',
    speech: 'Content safety ke liye normal users ke Android app me screenshot aur recording block rehti hai. Sirf Admin aur Sub-Admin apne login par screenshot le sakte hain!',
    steps: [
      'Normal User (Android APK): Screenshot aur screen recording automatically block (black screen) rehti hai.',
      'Admin / Sub-Admin (APK + Web): Login hote hi protection automatically off ho jata hai — screenshot aur recording allow rahti hai.',
      'Desktop / Mobile Browser (Normal User): Right-click, PrintScreen, Ctrl+Shift+S aur tab-switch blur guard active rehta hai.',
      'Logout karte hi app dubara secure mode me chala jata hai.',
    ],
    tip: 'Note: Kisi bhi browser me OS-level screenshot button ko 100% hard-block karna possible nahi hota; 100% hard block Android APK me milta hai.',
  },
  {
    id: 'PEDRO_LEVELS_SYSTEM',
    title: 'Pedro Levels (L1–L8), Powers & Energy',
    icon: '🤖',
    category: 'Pedro',
    keywords: [
      'pedro', 'peodro', 'robot', 'level', 'l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'l7', 'l8',
      'overdrive', 'sleep', 'energy', 'wake up', 'so gaya', 'power', 'glasses', 'rocket',
      'headphone', 'book', 'magic',
    ],
    summary: 'Pedro ke 8 levels hote hain — har level par naya 3D look aur naye auto-features (Auto-Claim, 2x Overdrive, Streak Announce) unlock hote hain.',
    speech: 'Main Pedro hoon! Mere 8 levels hote hain. Level 2 par haath aur streak announce, Level 5 par chasma aur Mailbox auto-claim, aur Level 8 par 24 ghante ka 2x XP Overdrive unlock hota hai!',
    steps: [
      'Level 1: Head only + App Guide + VIP Expiry alert.',
      'Level 2–4: Haath, pair aur bada size — Daily Streak voice alert, Reading Time & Reward expiry reminders.',
      'Level 5–6: Chasma + Headphone + Rocket booster — Mailbox aur VIP daily rewards auto-claim.',
      'Level 7–8: Magic Book + 2 Colors + 24h 2x Study XP Overdrive & matching bonus credits!',
    ],
    tip: 'Streak miss hone par Pedro Power Sleep me ja sakta hai — 15 minute padhai karke ya Streak Freeze se jagao. Ultra VIP hamesha shielded rehta hai!',
    actionKey: 'OPEN_PEDRO_SYSTEM_GUIDE',
    demoLabel: 'Pedro L1–L8 Guide Kholo',
  },
  {
    id: 'ANALYSIS_MARKSHEET',
    title: 'My Analysis, Marksheet & History',
    icon: '📊',
    category: 'Account',
    keywords: [
      'analysis', 'marksheet', 'history', 'score', 'xp', 'rank', 'leaderboard',
      'report', 'accuracy', 'speed', 'mistake', 'omr', 'progress',
    ],
    summary: 'Apni accuracy, speed, monthly marksheet, test history, leaderboard rank aur XP ledger track karo.',
    speech: 'Analysis aur Marksheet me aapko apna poora study report card milta hai — accuracy, speed, weak areas aur monthly progress!',
    steps: [
      '3-Dot Menu → Score History ya Profile → Analysis / Marksheet kholo.',
      'Recommend Notes, OMR, Mistakes aur Official Marksheet tabs dekho.',
      'Leaderboard me doosre students ke saath apni rank compare karo.',
    ],
    tip: 'Daily thoda-thoda revise karne se Accuracy aur Leaderboard rank dono tezi se upar jaate hain.',
    actionKey: 'GO_PROFILE',
    demoLabel: 'Profile & Progress Kholo',
    opensOverlay: true,
  },
  {
    id: 'AUDIO_VIDEO_PDF',
    title: 'Audio Library, Video Lectures & PDF',
    icon: '🎧',
    category: 'Study',
    keywords: [
      'audio', 'voice', 'video', 'lecture', 'slide', 'audio slide', 'podcast',
      'listen', 'sunna', 'download', 'offline', 'deep dive',
    ],
    summary: 'Sun kar padhne ke liye Audio Lessons / Slides, samajhne ke liye Video Lectures aur offline PDF notes.',
    speech: 'Agar aankhen thak jayein to Audio Lessons suno ya Video Lectures se topic aasani se samajh lo!',
    steps: [
      'Courses me jaakar apna chapter kholo.',
      'Video tab se lecture dekho, Audio tab se sunte-sunte revision karo.',
      'PDF option se Basic/Ultra plan me offline padhne ke liye notes save karo.',
    ],
    tip: 'Mobile app me Pedro aur Notes dono Hindi/English awaz me bol kar padhate hain.',
    actionKey: 'GO_COURSES',
    demoLabel: 'Courses Kholo',
    opensOverlay: true,
  },
  {
    id: 'APP_GUIDE_HELP',
    title: 'App Guide, Feedback & Suggestions',
    icon: '❓',
    category: 'Controls',
    keywords: [
      'guide', 'app guide', 'help', 'madad', 'feedback', 'suggestion', 'bug',
      'problem', 'error', 'shikayat', 'kaise chalaye', 'how to use', 'training',
    ],
    summary: 'App documentation, help desk aur direct admin tak suggestions/feedback bhejne ka portal.',
    speech: 'Koi bhi dikkat ho ya naya idea dena ho, to App Guide ya Suggestions Panel se seedha Admin ko bhej sakte ho!',
    steps: [
      'App Guide khol kar sabhi tabs aur controls ki quick list dekho.',
      'Suggestions Panel me screenshot ya message ke saath feedback bhejo.',
      'Kisi bhi screen par Pedro button daba kar seedha live training le lo.',
    ],
    tip: 'Full App Training Tour chalakar 2 minute me poora app haath me seekh lo!',
    actionKey: 'OPEN_GUIDE',
    demoLabel: 'App Guide Kholo',
    opensOverlay: true,
  },
];

export const PEDRO_QUICK_CHIPS: { label: string; topicId: string; icon: string }[] = [
  { label: 'Self Study', topicId: 'SELF_STUDY', icon: '📚' },
  { label: 'Revision Hub', topicId: 'REVISION_HUB', icon: '🧠' },
  { label: 'Routine', topicId: 'ROUTINE_PLANNER', icon: '⏰' },
  { label: 'Competition', topicId: 'COMPETITION_MODE', icon: '🎯' },
  { label: 'Store & VIP', topicId: 'STORE_PLANS_CREDITS', icon: '💎' },
  { label: 'Study Room', topicId: 'STUDY_ROOM', icon: '👥' },
  { label: 'Screenshot', topicId: 'SCREENSHOT_POLICY', icon: '🔒' },
  { label: 'Pedro L1–L8', topicId: 'PEDRO_LEVELS_SYSTEM', icon: '🤖' },
];

export const PEDRO_TRAINING_TOUR: PedroTrainingStep[] = [
  {
    id: 'TOUR_TOP_BAR',
    title: 'Top Bar & 3-Dot Menu',
    icon: '⋮',
    summary: 'Yahan se Board (NCERT/BSEB), Theme (Day/Night/Midnight Blue), Mailbox, Live Events aur Health Dots milte hain.',
    speech: 'Step 1: Yeh hai Top Bar aur 3-Dot Menu! Yahan se aap Board badal sakte ho, Theme set kar sakte ho, Mailbox rewards aur Live Events dekh sakte ho.',
    steps: [
      '3-Dot (⋮) menu tap karo — Board Switcher, Themes aur Mailbox sab yahan hain.',
      '5 Health Dots se live internet aur sync status dekho.',
    ],
    selector: '#topbar-3dots-btn',
    actionKey: 'OPEN_3DOTS',
    demoLabel: '3-Dot Menu Kholo',
  },
  {
    id: 'TOUR_CLASS_6_12',
    title: 'Class 6–12 Syllabus',
    icon: '🏫',
    summary: 'Apni school class (6th–12th) ke NCERT aur Bihar Board subjects, chapter notes, videos aur MCQs.',
    speech: 'Step 2: Class 6 se 12 card par tap karke apni class aur subject ke notes, videos aur MCQs shuru kar sakte ho.',
    steps: [
      'Apni Class aur Subject chuno.',
      'Har chapter me Reading Timer poora karke XP aur coins kamao.',
    ],
    selector: '#home-class-6-12-card',
    actionKey: 'SPOTLIGHT_CLASS_6_12',
    demoLabel: 'Highlight Dikhao',
  },
  {
    id: 'TOUR_COMPETITION',
    title: 'Competition & Practice Sets',
    icon: '🎯',
    summary: 'Bihar Police, BSSC aur competitive exams ke timed 60m/120m practice sets aur mock tests.',
    speech: 'Step 3: Competition Mode me Bihar Police aur BSSC jaise exams ke full practice sets aur timed mock tests milte hain.',
    steps: [
      'Exam select karke timed test lagao.',
      'Submit ke baad accuracy aur wrong questions check karo.',
    ],
    selector: '#home-competition-card',
    actionKey: 'DEMO_COMPETITION',
    demoLabel: 'Competition Kholo',
  },
  {
    id: 'TOUR_SELF_STUDY',
    title: 'Self Study (40/60/80/90×2)',
    icon: '📚',
    summary: 'Subjects → Lesson chuno, saare MCQs ek saath lagao. 0–40% Weak, 41–79% Average, 80–89% Strong, aur 2 baar 90%+ = Master!',
    speech: 'Step 4: Self Study sabse khaas feature hai! Subject aur lesson chun kar saare MCQs solve karo, Grid se kisi bhi question par jump karo aur Submit karo. 2 baar 90 percent se upar laane par topic Master ho jata hai!',
    steps: [
      'Subjects se Lesson tap karo — saare MCQs seedha start honge.',
      'Grid se jump karo, fixed Previous/Next/Submit buttons use karo.',
      'Revision tab me Pending Notes & MCQs aur Strength tab me chart dekho.',
    ],
    actionKey: 'GO_SELF_STUDY',
    demoLabel: 'Self Study Kholo',
  },
  {
    id: 'TOUR_REVISION_HUB',
    title: 'Revision Hub (Yaad Rakhne Ka System)',
    icon: '🧠',
    summary: 'Weak topics ko sahi din par dobara yaad dilata hai — Pending Notes padho, phir Pending MCQs solve karo.',
    speech: 'Step 5: Revision Hub aapke kamzor topics pakadta hai! Pehle Pending Notes padh kar Mark Read karo, phir Today MCQ Session lagao.',
    steps: [
      'Pending Notes padho → Mark Read → Pending MCQs me shift.',
      'Strength Donut chart par tap karke Weak/Average/Strong/Master filter karo.',
    ],
    selector: '#home-revision-card',
    actionKey: 'DEMO_REVISION',
    demoLabel: 'Revision Hub Kholo',
  },
  {
    id: 'TOUR_ROUTINE',
    title: 'My Routine & Streak',
    icon: '⏰',
    summary: 'Daily study slots aur goals banao. Roz study karne se streak aur Pedro ki energy 100% rehti hai.',
    speech: 'Step 6: My Routine me apna daily time-table set karo. Roz padhai karke streak bachao taaki Pedro kabhi sleep mode me na jaye!',
    steps: [
      'Subah se raat tak ke time slots add karo.',
      'Complete mark karte hi bonus progress aur streak safe rehti hai.',
    ],
    selector: '#home-routine-card',
    actionKey: 'DEMO_ROUTINE',
    demoLabel: 'Routine Kholo',
  },
  {
    id: 'TOUR_STORE',
    title: 'Store, Credits & VIP Plans',
    icon: '💎',
    summary: 'Free, Basic aur Ultra VIP plans compare karo, credits lo aur redeem/gift code lagao.',
    speech: 'Step 7: Store tab se Basic aur Ultra plans compare kar sakte ho, aur gift code redeem karke extra perks le sakte ho.',
    steps: [
      'Free vs Basic vs Ultra comparison dekho.',
      'Expire hone se 24 ghante pehle Pedro aapko khud alert karega.',
    ],
    actionKey: 'GO_STORE',
    demoLabel: 'Store Kholo',
  },
  {
    id: 'TOUR_QUICK_WHEEL',
    title: 'Quick Wheel & Pedro Levels',
    icon: '🤖',
    summary: 'Floating Quick Wheel se tez navigation aur Pedro L1–L8 se Auto-Claim & 2x XP Overdrive perks!',
    speech: 'Step 8: Aakhiri step! Floating NSTA Quick Wheel se kisi bhi feature par 1 tap me jao, aur mera level badha kar Auto-Claim aur 2x XP Overdrive unlock karo. Training poori hui dost!',
    steps: [
      'Floating NSTA wheel ko drag karke kahin bhi set karo.',
      '3-Dot menu → Pedro Guide me Level 1 se 8 ke saare powers dekho.',
    ],
    selector: '#nsta-quick-fab',
    actionKey: 'OPEN_WHEEL',
    demoLabel: 'Quick Wheel Dikhao',
  },
];

const normalizeText = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export function searchPedroKnowledge(query: string): PedroKnowledgeTopic[] {
  const clean = normalizeText(query);
  if (!clean) return [];
  const tokens = clean.split(' ').filter((t) => t.length >= 2);
  if (tokens.length === 0) return [];

  const scored = PEDRO_MASTER_KNOWLEDGE.map((topic) => {
    const titleN = normalizeText(topic.title);
    const summaryN = normalizeText(topic.summary);
    const tipN = normalizeText(topic.tip);
    const keywordsN = topic.keywords.map(normalizeText);
    const fullHaystack = `${titleN} ${summaryN} ${tipN} ${keywordsN.join(' ')}`;

    let score = 0;
    if (titleN.includes(clean)) score += 40;
    if (keywordsN.some((k) => k === clean)) score += 50;
    if (keywordsN.some((k) => k.includes(clean) || (clean.length >= 4 && clean.includes(k)))) score += 28;
    if (summaryN.includes(clean)) score += 16;

    for (const tok of tokens) {
      if (titleN.includes(tok)) score += 14;
      if (keywordsN.some((k) => k === tok)) score += 18;
      else if (keywordsN.some((k) => k.includes(tok) || (tok.length >= 4 && k.startsWith(tok.slice(0, 4))))) score += 10;
      else if (fullHaystack.includes(tok)) score += 5;
    }

    return { topic, score };
  });

  return scored
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((entry) => entry.topic);
}

export function getPedroTopicById(id: string): PedroKnowledgeTopic | undefined {
  return PEDRO_MASTER_KNOWLEDGE.find((t) => t.id === id);
}
