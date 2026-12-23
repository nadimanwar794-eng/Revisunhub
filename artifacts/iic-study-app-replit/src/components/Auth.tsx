// @ts-nocheck
import React, { useState, useEffect } from 'react';
import type { User, SystemSettings } from '../types';
import { ADMIN_EMAIL } from '../constants';
import { saveUserToLive, auth, getUserByEmail, getUserByMobileOrId, getUserData, getFreshUserData, lookupUserForAuth } from '../firebase';
import { createUserWithEmailAndPassword, signInWithEmailAndPassword, updatePassword, setPersistence, browserLocalPersistence, signInAnonymously, signInWithCustomToken, sendPasswordResetEmail } from 'firebase/auth';
import { Lock, User as UserIcon, Phone, Mail, ShieldCheck, KeyRound, Copy, Check, XCircle, Eye, EyeOff, Loader2, ArrowRight, CheckCircle2, RefreshCw } from 'lucide-react';
import { getApiUrl, isNativeApp } from '../utils/nativeAndroid';
import { LoginGuide } from './LoginGuide';
import { CustomAlert } from './CustomDialogs';
import { PedroAuthGuide } from './PedroAuthGuide';

interface Props {
  onLogin: (user: User) => void;
  logActivity?: (action: string, details: string, user?: User) => void;
  appSettings?: SystemSettings;
}

type AuthView = 'LOGIN' | 'SIGNUP' | 'RECOVERY' | 'SUCCESS_ID';

const BLOCKED_DOMAINS = [
  'tempmail.com', 'throwawaymail.com', 'mailinator.com', 'yopmail.com', 
  '10minutemail.com', 'guerrillamail.com', 'sharklasers.com', 'getairmail.com'
];

const DEFAULT_QUESTIONS = [
  "Aapka favorite subject kaunsa hai?",
  "Aapka favorite sport ya game kya hai?",
  "Aapka favorite teacher kaun hai?",
  "Aapka birth city / gaon kaunsa hai?"
];

const withTimeout = async <T,>(promise: Promise<T>, timeoutMs = 8000, fallback: T): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const getAuthErrorMessage = (error: any, fallback: string) => {
  switch (error?.code) {
    case 'auth/unauthorized-domain':
      return 'Is app domain ko Firebase Auth me authorize nahi kiya gaya. Firebase Console ke Authorized domains me current app domain add karein.';
    case 'auth/network-request-failed':
      return 'Network problem hai. Internet check karke dobara try karein.';
    case 'auth/too-many-requests':
      return 'Bahut attempts ho gaye. Thodi der baad dobara try karein.';
    case 'auth/user-disabled':
      return 'Yeh account disabled hai. Admin se contact karein.';
    case 'auth/invalid-email':
      return 'Email address sahi format me enter karein.';
    case 'auth/user-not-found':
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
      return 'Email ya password galat hai.';
    default:
      return error?.message || fallback;
  }
};

// Start persistence setup while the auth screen is rendering instead of
// making the user wait for it after pressing Login or Create Account.
const authPersistenceReady = setPersistence(auth, browserLocalPersistence).catch((error) => {
  console.warn('[Auth] Could not enable persistent auth session:', error);
});

export const Auth: React.FC<Props> = ({ onLogin, logActivity, appSettings }) => {
  const canUseForgotPassword = isNativeApp();
  const [view, setView] = useState<AuthView>('LOGIN');
  const [generatedId, setGeneratedId] = useState<string>('');
  
  const [formData, setFormData] = useState({
    id: '',
    password: '',
    name: '',
    mobile: '',
    email: '',
    securityQuestion: DEFAULT_QUESTIONS[0],
    securityAnswer: ''
  });

  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [showGuide, setShowGuide] = useState(false);
  const [alertConfig, setAlertConfig] = useState<{isOpen: boolean, message: string}>({ isOpen: false, message: '' });
  const [pendingLoginUser, setPendingLoginUser] = useState<User | null>(null);
  
  const [showPassword, setShowPassword] = useState(false);
  const [showSignUpPassword, setShowSignUpPassword] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const [isPasswordFocused, setIsPasswordFocused] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [loading, setLoading] = useState(false);

  const [recoveryUserObj, setRecoveryUserObj] = useState<any>(null);
  const [recoveryStep, setRecoveryStep] = useState<1 | 2>(1);
  const [recoveryOtp, setRecoveryOtp] = useState('');
  const [recoveryNewPassword, setRecoveryNewPassword] = useState('');
  const [recoveryConfirmPassword, setRecoveryConfirmPassword] = useState('');
  const [showRecoveryPassword, setShowRecoveryPassword] = useState(false);
  const [otpTargetEmail, setOtpTargetEmail] = useState('');
  const [otpMaskedTarget, setOtpMaskedTarget] = useState('');
  const [otpRecoveryIdentifier, setOtpRecoveryIdentifier] = useState('');
  const [otpToken, setOtpToken] = useState('');
  const [otpSender, setOtpSender] = useState('selfstudy.nsta@gmail.com');
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [otpInfoMsg, setOtpInfoMsg] = useState<string | null>(null);
  const [firebaseResetFallbackEmail, setFirebaseResetFallbackEmail] = useState<string | null>(null);
  const [firebaseResetSentMsg, setFirebaseResetSentMsg] = useState<string | null>(null);
  const [highlightedField, setHighlightedField] = useState<string | null>(null);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const timer = setInterval(() => {
      setOtpCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [otpCooldown]);

  useEffect(() => {
    if (highlightedField) {
      const timer = setTimeout(() => setHighlightedField(null), 6000);
      return () => clearTimeout(timer);
    }
  }, [highlightedField]);

  useEffect(() => {
    const s = localStorage.getItem('nst_system_settings');
    if (s) { try { setSettings(JSON.parse(s)); } catch {} }
  }, []);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement> | React.FormEvent<HTMLInputElement>) => {
    const target = e.currentTarget;
    const fieldName = target.name;
    const fieldValue = target.value;
    if (fieldName) {
      setFormData((prev) => (prev[fieldName as keyof typeof prev] === fieldValue ? prev : { ...prev, [fieldName]: fieldValue }));
    }
    setError(null);
  };

  const readFormField = (
    form: HTMLFormElement | null,
    fieldName: string,
    fallback: string,
    elementId?: string
  ): string => {
    if (form) {
      const named = form.elements.namedItem(fieldName);
      if (named && 'value' in named && typeof (named as HTMLInputElement).value === 'string') {
        return (named as HTMLInputElement).value;
      }
      try {
        const fdVal = new FormData(form).get(fieldName);
        if (typeof fdVal === 'string') return fdVal;
      } catch {}
    }
    if (elementId && typeof document !== 'undefined') {
      const el = document.getElementById(elementId) as HTMLInputElement | null;
      if (el && typeof el.value === 'string') return el.value;
    }
    return fallback;
  };

  const generateUserId = () => {
    const prefix = (appSettings?.appShortName || settings?.appShortName || 'NSTA')?.toUpperCase().replace(/[^A-Z0-9]/g, '') || 'NSTA';
    const randomPart = String(Math.floor(100000 + Math.random() * 900000));
    return `${prefix}-${randomPart}`;
  };

  const handleCopyId = () => {
    navigator.clipboard.writeText(generatedId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const validateEmail = (email: string): boolean => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) return false;
    const domain = email.split('@')[1].toLowerCase();
    return !BLOCKED_DOMAINS.includes(domain);
  };

  const triggerLoginSuccess = (user: User) => {
    const validId = user.id || user.uid;
    const isGuest = Boolean(user.isGuest || user.isAnonymous);
    let displayId = user.displayId;
    if (!isGuest && (!displayId || displayId.startsWith('IIC-') || /^\d{8,12}$/.test(displayId))) {
      const digits = displayId ? displayId.replace(/\D/g, '').slice(-6).padStart(6, '0') : String(Math.floor(100000 + Math.random() * 900000));
      displayId = `NSTA-${digits}`;
    }
    const safeUser = {
      ...user,
      id: validId,
      uid: validId,
      displayId: isGuest ? '' : displayId,
      profileCompleted: true
    };
    onLogin(safeUser);
  };

  const maskEmail = (email: string) => {
    const [localPart, domainPart] = email.split('@');
    if (!localPart || !domainPart) return email;
    const visible = localPart.slice(0, Math.min(2, localPart.length));
    return `${visible}***@${domainPart}`;
  };

  const handleContinueAsGuest = () => {
    setError(null);
    try {
      // Clean guest initialization: fresh unique ID, strictly Day 1 streak
      const uid = 'guest_' + Date.now().toString(36) + Math.random().toString(36).substring(2, 8);
      const guestDisplayId = '';
      const nowIso = new Date().toISOString();
      const todayStr = new Date().toDateString();

      // Suppress any false streak popups on guest creation day (starts at Day 1)
      try {
        localStorage.setItem('nst_streak_popup_date', todayStr);
      } catch (_) {}

      const guestUser: User = {
        id: uid,
        uid: uid,
        displayId: guestDisplayId,
        name: 'Guest Student',
        email: '',
        mobile: '',
        role: 'STUDENT',
        isGuest: true,
        isAnonymous: true,
        board: 'CBSE',
        classLevel: '10',
        credits: 50,
        streak: 1,
        longestStreak: 1,
        totalScore: 0,
        createdAt: nowIso,
        lastLoginDate: nowIso,
        redeemedCodes: [],
        studyMode: 'CREDIT',
        profileCompleted: true,
      };

      // Instantly save to local storage
      localStorage.setItem('nst_current_user', JSON.stringify(guestUser));
      localStorage.setItem('nst_last_user_id', uid);
      localStorage.setItem('nst_is_guest', 'true');

      // 1-Second Direct Entrance: Immediately trigger success without waiting for network!
      if (logActivity) logActivity("LOGIN", "Entered as Guest", guestUser);
      triggerLoginSuccess(guestUser);

      // In background, ensure Firebase anonymous session is active for storage access, but do NOT register guest in users collection
      if (!auth.currentUser) {
        signInAnonymously(auth).catch((err) => {
          console.warn('[Auth] Background signInAnonymously notice:', err);
        });
      }
    } catch (err: any) {
      console.error('[Auth] Guest login failed:', err);
      setError('Guest mode shuru nahi ho saka: ' + (err.message || 'Error'));
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    const rawId = readFormField(e.currentTarget, 'id', formData.id, 'login-id-input');
    const rawPass = readFormField(e.currentTarget, 'password', formData.password, 'login-password-input');
    if (rawId !== formData.id || rawPass !== formData.password) {
      setFormData((prev) => ({ ...prev, id: rawId, password: rawPass }));
    }
    const input = rawId.trim();
    const pass = rawPass.trim();

    if (!input || !pass) {
      setError("Email/Mobile aur Password dono bharein.");
      return;
    }

    setLoading(true);
    try {
      await authPersistenceReady;

      if (input.includes('@')) {
        try {
          const res = await signInWithEmailAndPassword(auth, input.toLowerCase(), pass);
          const uid = res.user.uid;
          let appUser: any = await withTimeout(getFreshUserData(uid), 8000, null);
          if (!appUser) appUser = await withTimeout(getUserByEmail(input.toLowerCase()), 8000, null);

          const emailNorm = (appUser?.email || res.user.email || input).toLowerCase().trim();
          const isCanonicalAdmin = emailNorm === ADMIN_EMAIL.toLowerCase();
          let resolvedRole: User['role'] | undefined = isCanonicalAdmin ? 'ADMIN' : appUser?.role;
          if (!resolvedRole || resolvedRole === 'STUDENT') {
            try {
              const cachedRaw = localStorage.getItem(`nst_user_profile_${uid}`) || localStorage.getItem('nst_current_user');
              if (cachedRaw) {
                const cached = JSON.parse(cachedRaw);
                if ((cached?.id === uid || cached?.email?.toLowerCase() === emailNorm) && (cached?.role === 'ADMIN' || cached?.role === 'SUB_ADMIN')) {
                  resolvedRole = cached.role;
                }
              }
            } catch {}
          }

          const completeUser: User = {
            ...(appUser || {}),
            id: uid,
            uid: uid,
            displayId: appUser?.displayId || `NST-${uid.slice(0, 6).toUpperCase()}`,
            email: appUser?.email || input.toLowerCase(),
            name: appUser?.name || res.user.displayName || (isCanonicalAdmin ? "Admin" : "Student"),
            mobile: appUser?.mobile || "",
            role: resolvedRole || "STUDENT",
            isGuest: false,
            isAnonymous: false,
            provider: 'email',
            securityQuestion: appUser?.securityQuestion || DEFAULT_QUESTIONS[0],
            securityAnswer: appUser?.securityAnswer || "",
            board: appUser?.board || "CBSE",
            classLevel: appUser?.classLevel || "10",
            credits: appUser?.credits ?? 50,
            streak: appUser?.streak ?? 1,
            totalScore: appUser?.totalScore ?? 0,
            profileCompleted: true
          };

          // Only persist immediately if DB profile actually loaded or canonical Admin verified;
          // avoids overwriting an existing server role when getFreshUserData timed out.
          if (appUser || isCanonicalAdmin) {
            void saveUserToLive(completeUser, { immediate: true });
          }
          localStorage.setItem('nst_current_user', JSON.stringify(completeUser));
          localStorage.setItem('nst_last_user_id', uid);
          localStorage.removeItem('nst_is_guest');

          if (logActivity) logActivity("LOGIN", "Logged In via Email", completeUser);
          triggerLoginSuccess(completeUser);
          return;
         } catch (e: any) {
           // Allow fallback lookup in case password was reset via Gmail OTP
           const code = e?.code || '';
           if (!['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found'].includes(code)) {
             setError(getAuthErrorMessage(e, 'Email Login fail hua.'));
             setLoading(false);
             return;
           }
        }
      }

      try {
        if (!auth.currentUser) await signInAnonymously(auth);
      } catch {}

      const lookupRes = await lookupUserForAuth(input);
      let targetUser: any = lookupRes.user;
      if (!targetUser && input.includes('@')) targetUser = await getUserByEmail(input.toLowerCase());

      if (!targetUser && lookupRes.blockedByAuthRules) {
        try {
          const mobResp = await fetch(getApiUrl('/api/auth/mobile-login'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ identifier: input, password: pass }),
          });
          const mobData = await mobResp.json().catch(() => ({ ok: false }));
          if (mobResp.ok && mobData?.ok && mobData?.customToken) {
            const cred = await signInWithCustomToken(auth, mobData.customToken);
            const uid = mobData.uid || cred.user.uid;
            const raw: any = (await withTimeout(getFreshUserData(uid), 8000, null)) || {};
            const rawEmail = (raw.email || cred.user.email || "").toLowerCase().trim();
            const safeMobRole: User['role'] = rawEmail === ADMIN_EMAIL.toLowerCase() ? 'ADMIN' : (raw.role || "STUDENT");
            const finalUser: User = {
              ...raw,
              id: uid,
              uid: uid,
              displayId: raw.displayId || `NSTA-${uid.slice(0, 6).toUpperCase()}`,
              email: raw.email || cred.user.email || "",
              mobile: raw.mobile || "",
              name: raw.name || (safeMobRole === 'ADMIN' ? "Admin" : "Student"),
              role: safeMobRole,
              isGuest: false,
              isAnonymous: false,
              provider: raw.provider || 'email',
              securityQuestion: raw.securityQuestion || DEFAULT_QUESTIONS[0],
              securityAnswer: raw.securityAnswer || "",
              board: raw.board || "CBSE",
              classLevel: raw.classLevel || "10",
              credits: typeof raw.credits === 'number' ? raw.credits : 50,
              streak: raw.streak ?? 1,
              totalScore: raw.totalScore ?? 0,
              profileCompleted: true
            };
            if (Object.keys(raw).length > 0 || safeMobRole === 'ADMIN') {
              void saveUserToLive(finalUser, { immediate: true });
            }
            localStorage.setItem('nst_current_user', JSON.stringify(finalUser));
            localStorage.setItem('nst_last_user_id', uid);
            localStorage.removeItem('nst_is_guest');
            if (logActivity) logActivity("LOGIN", "Logged In via Student ID / Mobile", finalUser);
            triggerLoginSuccess(finalUser);
            return;
          }
          if (mobResp.status === 401 || mobResp.status === 403) {
            setError(mobData?.message || "Account ya Password galat hai.");
            setLoading(false);
            return;
          }
          if (mobData?.code === 'FIREBASE_ADMIN_NOT_CONFIGURED') {
            setError("Mobile/Student ID login ke liye apna Email daalkar Sign In karein (ya Admin Vercel me FIREBASE_SERVICE_ACCOUNT_JSON add karein).");
            setLoading(false);
            return;
          }
        } catch {
          // fall through to standard message
        }
      }

      if (targetUser) {
        if (targetUser.isArchived) {
          setError("Yeh account deleted/blocked hai.");
          setLoading(false);
          return;
        }

        // Try Firebase Auth with targetUser.email if present, OR check stored password
        let authSuccess = false;
        if (targetUser.email) {
          try {
            await signInWithEmailAndPassword(auth, targetUser.email, pass);
            authSuccess = true;
          } catch (_) {}
        }

        const passwordMatch = authSuccess || (targetUser.password && (targetUser.password === pass || pass === settings?.adminCode || pass === appSettings?.adminCode));

        if (passwordMatch) {
          // Restore the real Firebase account before reading user_data. This
          // is required for secure Firestore rules on a fresh device; the
          // anonymous session is only a lookup fallback for mobile/UID login.
          if (targetUser.email && !auth.currentUser?.email) {
            await signInWithEmailAndPassword(auth, targetUser.email, pass).catch(() => {});
          }
          let freshProfile = await getFreshUserData(targetUser.id);
          const raw = freshProfile || targetUser;
          const uid = raw.id || raw.uid;

          const finalEmail = (raw.email || targetUser.email || "").toLowerCase().trim();
          const finalRole = finalEmail === ADMIN_EMAIL.toLowerCase()
            ? 'ADMIN'
            : (raw.role === 'ADMIN' || targetUser.role === 'ADMIN')
            ? 'ADMIN'
            : (raw.role === 'SUB_ADMIN' || targetUser.role === 'SUB_ADMIN')
            ? 'SUB_ADMIN'
            : (raw.role || targetUser.role || 'STUDENT');
          const finalUser: User = {
            ...raw,
            id: uid,
            uid: uid,
            displayId: raw.displayId || targetUser.displayId || `NST-${uid.slice(0, 6).toUpperCase()}`,
            email: raw.email || "",
            mobile: raw.mobile || "",
            role: finalRole,
            isGuest: false,
            isAnonymous: false,
            provider: raw.provider || 'email',
            securityQuestion: raw.securityQuestion || DEFAULT_QUESTIONS[0],
            securityAnswer: raw.securityAnswer || "",
            profileCompleted: true
          };

           if (!await saveUserToLive(finalUser, { immediate: true })) throw new Error('Account could not be saved to the backend.');
           localStorage.setItem('nst_current_user', JSON.stringify(finalUser));
           localStorage.setItem('nst_last_user_id', uid);
           localStorage.removeItem('nst_is_guest');

          if (logActivity) logActivity("LOGIN", "Logged In via Student ID", finalUser);
          triggerLoginSuccess(finalUser);

          if (finalUser.email && !auth.currentUser?.email) signInWithEmailAndPassword(auth, finalUser.email, pass).catch(() => {});
          return;
        }

        if ((targetUser.provider === 'google' || targetUser.provider === 'gmail') && !targetUser.password) {
          setError(
            canUseForgotPassword
              ? "Is account ka password set nahi hai. 'Forgot Password (OTP)' par click karke Gmail OTP se naya password set karein."
              : "Is account ka password set nahi hai. NSTA Android App ke 'Forgot Password (OTP)' se naya password set karein."
          );
          setLoading(false);
          return;
        }

        setError(
          canUseForgotPassword
            ? "Galat Password! Sahi password enter karein ya 'Forgot Password (OTP)' use karein."
            : "Galat Password! Sahi password enter karein."
        );
        setLoading(false);
        return;
      }

      setError(
        lookupRes.blockedByAuthRules
          ? "Mobile/ID se account lookup abhi blocked hai. Apna Email daalkar Sign In karein."
          : "Account nahi mila. Details check karein."
      );
    } catch (err: any) {
      setError(err.message || "Login fail hua.");
    } finally {
      setLoading(false);
    }
  };

  const handleSignUpSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);

    const rawName = readFormField(e.currentTarget, 'name', formData.name, 'signup-name-input');
    const rawEmail = readFormField(e.currentTarget, 'email', formData.email, 'signup-email-input');
    const rawMobile = readFormField(e.currentTarget, 'mobile', formData.mobile, 'signup-mobile-input');
    const rawPassword = readFormField(e.currentTarget, 'password', formData.password, 'signup-password-input');
    if (
      rawName !== formData.name ||
      rawEmail !== formData.email ||
      rawMobile !== formData.mobile ||
      rawPassword !== formData.password
    ) {
      setFormData((prev) => ({
        ...prev,
        name: rawName,
        email: rawEmail,
        mobile: rawMobile,
        password: rawPassword,
      }));
    }

    const cleanName = rawName.trim();
    const cleanEmail = rawEmail.trim().toLowerCase();
    const cleanMobile = rawMobile.trim();
    const cleanPassword = rawPassword.trim();

    if (!cleanName || !cleanEmail || !cleanPassword) {
      setError("Naam, Email aur Password bharna zaroori hai.");
      return;
    }

    if (!validateEmail(cleanEmail)) {
      setError("Valid Gmail / Email address enter karein.");
      return;
    }

    if (cleanPassword.length < 6) {
      setError("Password kam se kam 6 characters ka hona chahiye.");
      return;
    }

    setLoading(true);
    try {
      await authPersistenceReady;
      const res = await createUserWithEmailAndPassword(auth, cleanEmail, cleanPassword);
      const uid = res.user.uid;
      const newId = generateUserId();
      const signupCoins = (settings && typeof settings.signupBonus === 'number') ? settings.signupBonus : (appSettings?.signupBonus || 50);

      const newStudentUser: User = {
        id: uid,
        uid: uid,
        displayId: newId,
        name: cleanName,
        email: cleanEmail,
        mobile: cleanMobile,
        password: cleanPassword,
        securityQuestion: formData.securityQuestion || DEFAULT_QUESTIONS[0],
        securityAnswer: '',
        role: 'STUDENT',
        isGuest: false,
        isAnonymous: false,
        createdAt: new Date().toISOString(),
        credits: signupCoins,
        streak: 1,
        totalScore: 0,
        lastLoginDate: new Date().toISOString(),
        board: 'CBSE',
        classLevel: '10',
        provider: 'email',
        profileCompleted: true,
        progress: {},
        redeemedCodes: [],
        studyMode: 'CREDIT',
        subscriptionTier: 'FREE',
        isPremium: false,
        inbox: [
          {
            id: `welcome-bonus-${Date.now()}`,
            text: `🎉 Welcome to NSTA! Aapko ${signupCoins} Welcome Credits mil gaye hain.`,
            date: new Date().toISOString(),
            read: false,
            type: 'GIFT',
            gift: { type: 'CREDITS', value: signupCoins },
            isClaimed: true
          }
        ]
      };

      void saveUserToLive(newStudentUser, { immediate: true });
      localStorage.setItem('nst_current_user', JSON.stringify(newStudentUser));
      localStorage.setItem('nst_last_user_id', uid);
      localStorage.removeItem('nst_is_guest');
      try {
        localStorage.removeItem('nsta_first_assembly_seen');
        sessionStorage.removeItem('nsta_home_assembly_seen');
      } catch {}
      if (logActivity) logActivity("SIGNUP_EMAIL", "New Student Registered", newStudentUser);

      setGeneratedId(newId);
      setPendingLoginUser(newStudentUser);
      setView('SUCCESS_ID');
    } catch (err: any) {
      if (err.code === 'auth/email-already-in-use') {
        setError("Yeh email pehle se registered hai. Login karein.");
      } else {
        setError(err.message || "Signup failed.");
      }
    } finally {
      setLoading(false);
    }
  };

  const requestGmailOtpForEmail = async (opts: { email?: string; identifier?: string; name?: string }) => {
    let resp: Response;
    try {
      resp = await fetch(getApiUrl('/api/auth/send-otp'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: opts.email || undefined,
          identifier: opts.identifier || undefined,
          name: opts.name || 'Student',
        }),
      });
    } catch {
      throw new Error('OTP server se connection nahi ban pa raha. Internet check karein ya thodi der baad try karein.');
    }
    const data = await resp.json().catch(() => null);
    if (!data || typeof data !== 'object') {
      const err: any = new Error(
        `OTP server se valid response nahi mila (HTTP ${resp.status}). Neeche Firebase Reset Link button se turant password reset kar sakte hain.`
      );
      err.code = 'SERVER_RESPONSE_ERROR';
      err.status = resp.status;
      throw err;
    }
    if (!resp.ok || !data?.ok) {
      if (typeof data?.cooldownSeconds === 'number' && data.cooldownSeconds > 0) {
        setOtpCooldown(data.cooldownSeconds);
      }
      const err: any = new Error(data?.message || 'OTP send karne me problem aayi.');
      err.code = data?.code;
      err.status = resp.status;
      throw err;
    }
    const displayTarget = data.maskedEmail || (opts.email ? maskEmail(opts.email) : 'registered Gmail');
    setOtpToken(data.otpToken || '');
    setOtpSender(data.sender || 'selfstudy.nsta@gmail.com');
    setOtpMaskedTarget(displayTarget);
    setOtpCooldown(data.cooldownSeconds || 60);
    setOtpInfoMsg(`6-digit OTP ${displayTarget} par bhej diya gaya hai.`);
    return data;
  };

  const handleSendFirebaseResetFallback = async () => {
    if (!firebaseResetFallbackEmail) return;
    setError(null);
    setFirebaseResetSentMsg(null);
    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, firebaseResetFallbackEmail);
      setFirebaseResetSentMsg(`Password reset link ${firebaseResetFallbackEmail} par bhej diya gaya hai. Gmail Inbox / Spam check karein.`);
    } catch (err: any) {
      setError(getAuthErrorMessage(err, 'Firebase reset email bhejne me samasya aayi.'));
    } finally {
      setLoading(false);
    }
  };

  const handleFindRecoveryAccount = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setOtpInfoMsg(null);
    setFirebaseResetFallbackEmail(null);
    setFirebaseResetSentMsg(null);

    const rawFromDom = readFormField(e.currentTarget, 'id', formData.id, 'recovery-id-input');
    if (rawFromDom !== formData.id) {
      setFormData((prev) => ({ ...prev, id: rawFromDom }));
    }
    const rawIdentifier = rawFromDom.trim();
    const lowerIdentifier = rawIdentifier.toLowerCase();

    if (!rawIdentifier) {
      setError("Registered Email, Mobile ya Student ID (NSTA-XXXXXX) enter karein.");
      return;
    }

    setLoading(true);
    try {
      if (!auth.currentUser) await signInAnonymously(auth).catch(() => {});

      const lookupRes = await lookupUserForAuth(rawIdentifier);
      let targetUser: any = lookupRes.user;
      if (!targetUser && lowerIdentifier.includes('@')) {
        targetUser = await getUserByEmail(lowerIdentifier);
      }

      if (targetUser) {
        if (targetUser.isArchived) {
          setError("Yeh account deleted hai.");
          return;
        }

        const uid = targetUser.id || targetUser.uid;
        const freshData = uid ? await getUserData(uid).catch(() => null) : null;
        const resolvedEmail = (
          freshData?.email ||
          targetUser.email ||
          (lowerIdentifier.includes('@') ? lowerIdentifier : '')
        ).trim().toLowerCase();

        if (!resolvedEmail || !resolvedEmail.includes('@')) {
          setError("Is account ke saath koi Gmail/Email linked nahi hai. Admin se contact karein.");
          return;
        }

        const mergedRecoveryUser = {
          ...targetUser,
          ...(freshData || {}),
          id: uid,
          uid: uid,
          email: resolvedEmail,
          mobile: targetUser.mobile || freshData?.mobile || (!lowerIdentifier.includes('@') ? rawIdentifier : "")
        };

        try {
          await requestGmailOtpForEmail({ email: resolvedEmail, name: mergedRecoveryUser.name });
        } catch (otpErr: any) {
          const isFallbackCode =
            otpErr?.code === 'SMTP_NOT_CONFIGURED' ||
            otpErr?.code === 'FIREBASE_ADMIN_NOT_CONFIGURED' ||
            otpErr?.code === 'SERVER_RESPONSE_ERROR' ||
            (typeof otpErr?.status === 'number' && otpErr.status >= 500);
          if (isFallbackCode) {
            setFirebaseResetFallbackEmail(resolvedEmail);
            if (otpErr?.code === 'SMTP_NOT_CONFIGURED') {
              setError(
                'Gmail OTP abhi active nahi hai (Server Secrets me GMAIL_SMTP_PASS set nahi hai). Neeche "Send Firebase Reset Link" button dabakar turant password reset karein.'
              );
            } else {
              setError(
                `${otpErr?.message || 'OTP server me dikkat aayi.'} Neeche Firebase Reset Link button se turant password reset karein.`
              );
            }
            return;
          }
          throw otpErr;
        }
        setRecoveryUserObj(mergedRecoveryUser);
        setOtpTargetEmail(resolvedEmail);
        setOtpRecoveryIdentifier(rawIdentifier);
        setRecoveryOtp('');
        setRecoveryNewPassword('');
        setRecoveryConfirmPassword('');
        setRecoveryStep(2);
        return;
      }

      // Client lookup could not find user — try server-side Firebase lookup if configured
      try {
        await requestGmailOtpForEmail({ identifier: rawIdentifier });
        setRecoveryUserObj({
          id: '',
          uid: '',
          email: lowerIdentifier.includes('@') ? lowerIdentifier : '',
          name: 'Student',
        });
        setOtpTargetEmail(lowerIdentifier.includes('@') ? lowerIdentifier : '');
        setOtpRecoveryIdentifier(rawIdentifier);
        setRecoveryOtp('');
        setRecoveryNewPassword('');
        setRecoveryConfirmPassword('');
        setRecoveryStep(2);
        return;
      } catch (serverErr: any) {
        const isFallbackCode =
          serverErr?.code === 'SMTP_NOT_CONFIGURED' ||
          serverErr?.code === 'FIREBASE_ADMIN_NOT_CONFIGURED' ||
          serverErr?.code === 'SERVER_RESPONSE_ERROR' ||
          (typeof serverErr?.status === 'number' && serverErr.status >= 500);
        if (isFallbackCode) {
          if (lowerIdentifier.includes('@')) {
            setFirebaseResetFallbackEmail(lowerIdentifier);
          }
          if (serverErr?.code === 'SMTP_NOT_CONFIGURED') {
            setError(
              lowerIdentifier.includes('@')
                ? 'Gmail OTP abhi active nahi hai (Server Secrets me GMAIL_SMTP_PASS set nahi hai). Neeche "Send Firebase Reset Link" button dabakar turant password reset karein.'
                : 'Gmail OTP abhi active nahi hai (Server Secrets me GMAIL_SMTP_PASS set nahi hai). Kripya apna registered Gmail address enter karein taaki Firebase Reset Link bheja ja sake.'
            );
          } else if (serverErr?.code === 'FIREBASE_ADMIN_NOT_CONFIGURED' && lookupRes.blockedByAuthRules) {
            setError(
              lowerIdentifier.includes('@')
                ? 'OTP server lookup abhi available nahi hai. Neeche "Send Firebase Reset Link" button se turant apna password reset karein.'
                : 'Logged-out device se ID/Mobile lookup abhi available nahi hai. Kripya apna registered Gmail address enter karein.'
            );
          } else {
            setError(
              lowerIdentifier.includes('@')
                ? `${serverErr?.message || 'OTP server me dikkat aayi.'} Neeche Firebase Reset Link button se turant password reset karein.`
                : serverErr?.message || 'OTP bhejne me samasya aayi. Kripya registered Email enter karke try karein.'
            );
          }
          return;
        }
        throw serverErr;
      }
    } catch (err: any) {
      if (lowerIdentifier.includes('@') && (err?.code === 'SERVER_RESPONSE_ERROR' || err?.status >= 500)) {
        setFirebaseResetFallbackEmail(lowerIdentifier);
      }
      setError(err?.message || "OTP bhejne me samasya aayi. Dobara try karein.");
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (otpCooldown > 0 || (!otpTargetEmail && !otpRecoveryIdentifier) || loading) return;
    setError(null);
    setLoading(true);
    try {
      await requestGmailOtpForEmail({
        email: otpTargetEmail || undefined,
        identifier: !otpTargetEmail ? otpRecoveryIdentifier : undefined,
        name: recoveryUserObj?.name,
      });
    } catch (err: any) {
      const isFallbackCode =
        err?.code === 'SMTP_NOT_CONFIGURED' ||
        err?.code === 'FIREBASE_ADMIN_NOT_CONFIGURED' ||
        err?.code === 'SERVER_RESPONSE_ERROR' ||
        (typeof err?.status === 'number' && err.status >= 500);
      if (isFallbackCode && otpTargetEmail) {
        setFirebaseResetFallbackEmail(otpTargetEmail);
        setError(
          'Gmail OTP abhi available nahi hai. Neeche "Send Firebase Reset Link" button se turant password reset karein.'
        );
      } else {
        setError(err?.message || 'OTP dobara bhejne me samasya aayi.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtpAndResetSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setFirebaseResetFallbackEmail(null);
    setFirebaseResetSentMsg(null);

    const rawOtp = readFormField(e.currentTarget, 'otp', recoveryOtp, 'recovery-otp-input');
    const rawNewPass = readFormField(e.currentTarget, 'newPassword', recoveryNewPassword, 'recovery-new-pass');
    const rawConfirmPass = readFormField(e.currentTarget, 'confirmPassword', recoveryConfirmPassword, 'recovery-confirm-pass');
    if (rawOtp !== recoveryOtp) setRecoveryOtp(rawOtp.replace(/\D/g, '').slice(0, 6));
    if (rawNewPass !== recoveryNewPassword) setRecoveryNewPassword(rawNewPass);
    if (rawConfirmPass !== recoveryConfirmPassword) setRecoveryConfirmPassword(rawConfirmPass);

    const cleanOtp = rawOtp.replace(/\D/g, '').trim();
    const nextPass = rawNewPass.trim();
    const confirmPass = rawConfirmPass.trim();

    if (!/^\d{6}$/.test(cleanOtp)) {
      setError("Gmail par aaya 6-digit OTP enter karein.");
      return;
    }
    if (nextPass.length < 6) {
      setError("Naya password kam se kam 6 characters ka hona chahiye.");
      return;
    }
    if (nextPass !== confirmPass) {
      setError("Naya password aur Confirm password match nahi kar rahe.");
      return;
    }

    setLoading(true);
    try {
      let resp: Response;
      try {
        resp = await fetch(getApiUrl('/api/auth/reset-password'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: otpTargetEmail || undefined,
            otp: cleanOtp,
            otpToken,
            newPassword: nextPass,
          }),
        });
      } catch {
        setError('OTP server se connection nahi ban pa raha. Internet check karein ya thodi der baad try karein.');
        setLoading(false);
        return;
      }
      const data = await resp.json().catch(() => ({
        ok: false,
        verified: false,
        message: `OTP server se valid response nahi mila (HTTP ${resp.status}).`,
      }));

      if (!resp.ok || !data?.verified) {
        setError(data?.message || "Galat ya expired OTP! Dobara check karein.");
        setLoading(false);
        return;
      }

      const resolvedEmail = (data.email || otpTargetEmail || '').trim().toLowerCase();

      // Path A: Server updated Firebase Auth directly and issued customToken
      if (data.passwordUpdated && data.customToken) {
        const cred = await signInWithCustomToken(auth, data.customToken);
        const uid = data.uid || cred.user.uid;
        const freshProfile = await withTimeout(getFreshUserData(uid), 8000, null);
        const raw = freshProfile || recoveryUserObj || {};

        const otpEmail = (resolvedEmail || raw.email || cred.user.email || "").toLowerCase().trim();
        const otpRole: User['role'] = otpEmail === ADMIN_EMAIL.toLowerCase()
          ? 'ADMIN'
          : (freshProfile?.role === 'ADMIN' || recoveryUserObj?.role === 'ADMIN')
          ? 'ADMIN'
          : (freshProfile?.role === 'SUB_ADMIN' || recoveryUserObj?.role === 'SUB_ADMIN')
          ? 'SUB_ADMIN'
          : (raw.role || "STUDENT");
        const completeUser: User = {
          ...raw,
          id: uid,
          uid: uid,
          displayId: raw.displayId || `NSTA-${uid.slice(0, 6).toUpperCase()}`,
          name: raw.name || cred.user.displayName || "Student",
          email: resolvedEmail || raw.email || cred.user.email || "",
          mobile: raw.mobile || "",
          password: nextPass,
          securityQuestion: raw.securityQuestion || DEFAULT_QUESTIONS[0],
          securityAnswer: raw.securityAnswer || "",
          role: otpRole,
          board: raw.board || "CBSE",
          classLevel: raw.classLevel || "10",
          credits: typeof raw.credits === 'number' ? raw.credits : 50,
          streak: raw.streak ?? 1,
          totalScore: raw.totalScore ?? 0,
          profileCompleted: true,
          provider: 'email'
        };

        void saveUserToLive(completeUser, { immediate: true });
        localStorage.setItem('nst_current_user', JSON.stringify(completeUser));
        localStorage.setItem('nst_last_user_id', uid);
        localStorage.removeItem('nst_is_guest');

        if (logActivity) logActivity("OTP_PASSWORD_RESET", "Password reset & login via Gmail OTP", completeUser);
        setLoading(false);
        triggerLoginSuccess(completeUser);
        return;
      }

      // Path B: Client fallback when FIREBASE_SERVICE_ACCOUNT_JSON is not configured on server
      const validId = data.uid || recoveryUserObj?.id || recoveryUserObj?.uid;
      if (!validId) {
        if (resolvedEmail) setFirebaseResetFallbackEmail(resolvedEmail);
        setError("OTP verify hua par server par FIREBASE_SERVICE_ACCOUNT_JSON set na hone se Firebase Auth password update nahi ho saka. Niche Firebase Reset Link use karein.");
        setLoading(false);
        return;
      }

      const freshProfile = await getFreshUserData(validId);
      const raw = freshProfile || recoveryUserObj;

      if (resolvedEmail && raw?.password) {
        try {
          const cred = await signInWithEmailAndPassword(auth, resolvedEmail, raw.password);
          if (cred?.user) {
            await updatePassword(cred.user, nextPass);
          }
        } catch {
          // Fallback still tries saving verified password if auth session exists
        }
      }

      const otpRoleB: User['role'] = (resolvedEmail || raw?.email || "").toLowerCase().trim() === ADMIN_EMAIL.toLowerCase()
        ? 'ADMIN'
        : (freshProfile?.role === 'ADMIN' || recoveryUserObj?.role === 'ADMIN')
        ? 'ADMIN'
        : (freshProfile?.role === 'SUB_ADMIN' || recoveryUserObj?.role === 'SUB_ADMIN')
        ? 'SUB_ADMIN'
        : (raw.role || "STUDENT");
      const completeUser: User = {
        ...raw,
        id: validId,
        uid: validId,
        displayId: raw.displayId || recoveryUserObj.displayId || validId.slice(0, 8)?.toUpperCase(),
        name: raw.name || recoveryUserObj.name || "Student",
        email: resolvedEmail,
        mobile: raw.mobile || recoveryUserObj.mobile || "",
        password: nextPass,
        securityQuestion: raw.securityQuestion || recoveryUserObj.securityQuestion || DEFAULT_QUESTIONS[0],
        securityAnswer: raw.securityAnswer || recoveryUserObj.securityAnswer || "",
        role: otpRoleB,
        board: raw.board || "CBSE",
        classLevel: raw.classLevel || "10",
        credits: typeof raw.credits === 'number' ? raw.credits : 50,
        streak: raw.streak ?? 1,
        totalScore: raw.totalScore ?? 0,
        profileCompleted: true,
        provider: 'email'
      };

      if (!await saveUserToLive(completeUser, { immediate: true })) {
        if (resolvedEmail) setFirebaseResetFallbackEmail(resolvedEmail);
        throw new Error('Firebase permission ke bina password save nahi ho saka. Niche Firebase Reset Link button try karein.');
      }
      localStorage.setItem('nst_current_user', JSON.stringify(completeUser));
      localStorage.setItem('nst_last_user_id', validId);
      localStorage.removeItem('nst_is_guest');

      if (logActivity) logActivity("OTP_PASSWORD_RESET", "Password reset & login via Gmail OTP", completeUser);
      setLoading(false);
      triggerLoginSuccess(completeUser);
    } catch (err: any) {
      setLoading(false);
      setError(err?.message || "OTP verification fail hui.");
    }
  };

  const brandName = appSettings?.appName || settings?.appName || 'NSTA';
  const brandShortName = appSettings?.appShortName || settings?.appShortName || 'NSTA';
  const brandLogo = appSettings?.appLogo || settings?.appLogo || '/branding/nsta-logo.png';
  const signupBonusAmount = (settings && typeof settings.signupBonus === 'number')
    ? settings.signupBonus
    : (appSettings?.signupBonus || 50);

  const inputBaseClass =
    'w-full h-12 bg-slate-50/80 hover:bg-slate-50 focus:bg-white border border-slate-200 focus:border-slate-950 focus:ring-4 focus:ring-slate-900/5 rounded-xl text-sm text-slate-950 placeholder:text-slate-400 font-medium outline-none transition-all';

  return (
    <div className="min-h-[100dvh] w-full bg-white text-slate-900 grid lg:grid-cols-12 select-none font-sans">
      <CustomAlert
        isOpen={alertConfig.isOpen}
        message={alertConfig.message}
        onClose={() => {
          setAlertConfig({ ...alertConfig, isOpen: false });
          if (pendingLoginUser) onLogin(pendingLoginUser);
        }}
      />

      {showGuide && <LoginGuide onClose={() => setShowGuide(false)} />}

      {/* ── DESKTOP LEFT ARCHITECTURAL BRAND PANEL (Zero Card, Full-Bleed Split) ── */}
      <aside className="hidden lg:flex lg:col-span-5 xl:col-span-6 flex-col justify-between bg-[#070f26] text-white p-12 xl:p-16 relative overflow-hidden">
        <div
          className="absolute inset-0 opacity-[0.06] pointer-events-none"
          style={{
            backgroundImage: 'radial-gradient(circle at 1px 1px, #ffffff 1px, transparent 0)',
            backgroundSize: '28px 28px',
          }}
        />
        <div className="absolute -top-24 -right-24 w-96 h-96 rounded-full bg-indigo-500/20 blur-[110px] pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-80 h-80 rounded-full bg-amber-400/12 blur-[100px] pointer-events-none" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center p-1.5 shrink-0">
            {!logoFailed ? (
              <img
                src={brandLogo}
                alt={brandName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain rounded-lg"
                onError={() => setLogoFailed(true)}
              />
            ) : (
              <span className="text-xs font-extrabold text-amber-300">{brandShortName}</span>
            )}
          </div>
          <span className="font-['Plus_Jakarta_Sans',sans-serif] text-lg font-extrabold tracking-tight text-white whitespace-nowrap">
            {brandName}
          </span>
        </div>

        <div className="relative z-10 max-w-lg my-auto py-10">
          <p className="text-xs font-semibold text-amber-300/90 tracking-wide mb-3">
            National Study &amp; Tracking App
          </p>
          <h2 className="font-['Plus_Jakarta_Sans',sans-serif] text-4xl xl:text-[44px] font-extrabold tracking-tight leading-[1.12] text-white [text-wrap:balance] mb-4">
            Focused preparation, built for daily progress.
          </h2>
          <p className="text-[15px] leading-relaxed text-slate-300 max-w-md mb-10">
            Structured chapter notes, timed daily MCQs, audio revision studio, and live study rooms inside one clean student workspace.
          </p>

          <div className="divide-y divide-white/10 border-t border-white/10 max-w-md">
            <div className="py-4">
              <p className="text-sm font-semibold text-white">01. Complete Syllabus &amp; Audio Notes</p>
              <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                Organized board chapters, concise revision sheets, and quick audio lessons.
              </p>
            </div>
            <div className="py-4">
              <p className="text-sm font-semibold text-white">02. Daily 100 MCQ &amp; Mistake Notebook</p>
              <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                Timed practice sets that automatically track and drill your weak topics.
              </p>
            </div>
            <div className="py-4">
              <p className="text-sm font-semibold text-white">03. Streaks, Levels &amp; Live Study Rooms</p>
              <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                Build daily momentum with streaks, milestones, and peer study timers.
              </p>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex items-center gap-2 text-xs text-slate-400">
          <span>{brandShortName} Student Portal</span>
          <span aria-hidden="true">·</span>
          <span>Encrypted Sign-In</span>
          {canUseForgotPassword && (
            <>
              <span aria-hidden="true">·</span>
              <span>Gmail OTP Recovery</span>
            </>
          )}
        </div>
      </aside>

      {/* ── MAIN FULL-PAGE AUTH CANVAS (Zero Floating Card Box) ── */}
      <div className="lg:col-span-7 xl:col-span-6 flex flex-col min-h-[100dvh] bg-white">
        {/* Top Navigation Bar integrated flush into the page */}
        <header className="w-full flex items-center justify-between gap-4 px-5 sm:px-8 lg:px-10 pt-[max(14px,env(safe-area-inset-top,0px))] pb-3.5 border-b border-slate-100 shrink-0 bg-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="lg:hidden w-9 h-9 rounded-xl bg-[#070f26] flex items-center justify-center p-1 shrink-0">
              {!logoFailed ? (
                <img
                  src={brandLogo}
                  alt={brandName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain rounded-lg"
                  onError={() => setLogoFailed(true)}
                />
              ) : (
                <span className="text-[10px] font-extrabold text-amber-300">{brandShortName}</span>
              )}
            </div>
            <h1 className="lg:hidden font-['Plus_Jakarta_Sans',sans-serif] text-base font-extrabold tracking-tight text-slate-950 whitespace-nowrap truncate">
              {brandName}
            </h1>
            <span className="hidden lg:inline text-xs font-medium text-slate-500 whitespace-nowrap">
              Student Portal
            </span>
          </div>

          <div className="flex items-center shrink-0">
            {view !== 'SUCCESS_ID' && (
              <PedroAuthGuide
                mode={view}
                recoveryStep={recoveryStep}
                onSwitchMode={(newMode) => {
                  setView(newMode === 'RECOVERY' && !canUseForgotPassword ? 'LOGIN' : newMode);
                  setError(null);
                  setOtpInfoMsg(null);
                  setFirebaseResetFallbackEmail(null);
                  setFirebaseResetSentMsg(null);
                }}
                highlightedField={highlightedField}
                onSelectFieldHighlight={setHighlightedField}
                isPasswordFocused={isPasswordFocused}
                showPassword={showPassword}
                trackingLength={formData.password.length}
                onOpenHelpGuide={() => setShowGuide(true)}
              />
            )}
          </div>
        </header>

        {/* Built-In Main Page Form Surface */}
        <main className="flex-1 w-full flex flex-col justify-start sm:justify-center px-6 sm:px-10 py-7 sm:py-10 overflow-y-auto">
          <div className="w-full max-w-[420px] mx-auto">
            {view === 'SUCCESS_ID' ? (
              <div className="py-4">
                <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mb-5 border border-emerald-100">
                  <ShieldCheck size={26} />
                </div>
                <h2 className="font-['Plus_Jakarta_Sans',sans-serif] text-2xl sm:text-[28px] font-extrabold text-slate-950 tracking-tight mb-1.5">
                  Account created
                </h2>
                <p className="text-sm text-slate-500 leading-relaxed mb-6">
                  Aapka unique student login ID ready hai. Future sign-in ke liye ise copy ya save kar lein.
                </p>

                <div className="mb-6">
                  <span className="block text-xs font-semibold text-slate-600 mb-1.5">
                    Student Login ID
                  </span>
                  <div className="px-4 py-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                    <span className="text-xl sm:text-2xl font-mono tabular-nums font-bold text-slate-950 tracking-wide">
                      {generatedId}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyId}
                      className="min-h-[44px] min-w-[44px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      title="Copy Student ID"
                    >
                      {copied ? (
                        <>
                          <Check size={15} className="text-emerald-600" />
                          <span className="text-emerald-700">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy size={15} />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (pendingLoginUser) triggerLoginSuccess(pendingLoginUser);
                    else setView('LOGIN');
                  }}
                  className="w-full h-12 rounded-xl bg-[#070f26] hover:bg-[#101e47] text-white font-semibold text-sm flex items-center justify-center gap-2 active:scale-[0.99] transition-all cursor-pointer"
                >
                  <span>Start Learning</span>
                  <ArrowRight size={16} />
                </button>
              </div>
            ) : view === 'RECOVERY' && canUseForgotPassword ? (
              <div>
                <button
                  type="button"
                  onClick={() => {
                    setView('LOGIN');
                    setRecoveryStep(1);
                    setError(null);
                    setOtpInfoMsg(null);
                    setFirebaseResetFallbackEmail(null);
                    setFirebaseResetSentMsg(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-950 mb-5 min-h-[36px] transition-colors cursor-pointer"
                >
                  <span aria-hidden="true">←</span>
                  <span>Back to Sign In</span>
                </button>

                <div className="mb-6">
                  <h2 className="font-['Plus_Jakarta_Sans',sans-serif] text-2xl sm:text-[28px] font-extrabold text-slate-950 tracking-tight leading-tight mb-1.5">
                    Reset your password
                  </h2>
                  <p className="text-sm text-slate-500 leading-relaxed">
                    {recoveryStep === 1
                      ? 'Apna registered Email, Mobile ya Student ID enter karein — 6-digit Gmail OTP bheja jayega.'
                      : 'Gmail inbox me aaya 6-digit OTP verify karke apna naya password set karein.'}
                  </p>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="w-full mb-5 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium space-y-2"
                  >
                    <div className="flex items-start gap-2.5">
                      <XCircle size={16} className="shrink-0 text-rose-500 mt-0.5" />
                      <span className="leading-snug">{error}</span>
                    </div>
                    {firebaseResetFallbackEmail && (
                      <div className="pt-1 pl-6">
                        <button
                          type="button"
                          onClick={handleSendFirebaseResetFallback}
                          disabled={loading}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#070f26] text-white text-[11px] font-semibold hover:bg-[#101e47] transition-colors cursor-pointer disabled:opacity-60"
                        >
                          <Mail size={13} />
                          <span>Send Firebase Reset Link to {firebaseResetFallbackEmail}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {firebaseResetSentMsg && (
                  <div className="w-full mb-5 px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-start gap-2.5">
                    <CheckCircle2 size={16} className="shrink-0 text-emerald-600 mt-0.5" />
                    <span className="leading-snug">{firebaseResetSentMsg}</span>
                  </div>
                )}

                {recoveryStep === 1 && (
                  <form onSubmit={handleFindRecoveryAccount} className="space-y-4">
                    <div>
                      <label htmlFor="recovery-id-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Registered Email, Mobile or Student ID
                      </label>
                      <div
                        id="field-recovery_id"
                        className={`relative flex items-center rounded-xl transition-all duration-300 ${
                          highlightedField === 'recovery_id'
                            ? 'ring-4 ring-amber-400 bg-amber-50/70 shadow-[0_0_24px_rgba(245,158,11,0.45)] scale-[1.01]'
                            : ''
                        }`}
                      >
                        {highlightedField === 'recovery_id' && (
                          <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-bold tracking-wide shadow-md animate-bounce z-30 pointer-events-none">
                            <span>👉 Registered Email, Mobile ya ID daalein</span>
                          </div>
                        )}
                        <Mail size={17} className="absolute left-3.5 text-slate-400 pointer-events-none" />
                        <input
                          id="recovery-id-input"
                          name="id"
                          type="text"
                          inputMode="email"
                          autoComplete="username email"
                          required
                          placeholder="e.g. student@gmail.com or NSTA-123456"
                          value={formData.id}
                          onChange={handleChange}
                          onInput={handleChange}
                          onFocus={() => {
                            if (highlightedField === 'recovery_id') setHighlightedField(null);
                          }}
                          className={`${inputBaseClass} pl-10 pr-4`}
                          autoCapitalize="none"
                        />
                      </div>
                    </div>

                    <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-start gap-2.5 text-xs text-slate-600">
                      <ShieldCheck size={15} className="text-emerald-600 shrink-0 mt-0.5" />
                      <span className="leading-relaxed">
                        6-digit OTP <strong className="text-slate-800">{otpSender}</strong> se aapke registered Gmail par bheja jayega.
                      </span>
                    </div>

                    <div
                      id="field-find_btn"
                      className={`relative rounded-xl transition-all duration-300 pt-1 ${
                        highlightedField === 'find_btn'
                          ? 'ring-4 ring-amber-400 shadow-[0_0_24px_rgba(245,158,11,0.45)] scale-[1.01]'
                          : ''
                      }`}
                    >
                      {highlightedField === 'find_btn' && (
                        <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-bold tracking-wide shadow-md animate-bounce z-30 pointer-events-none">
                          <span>👉 Send Gmail OTP par click karein</span>
                        </div>
                      )}
                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full h-12 rounded-xl text-sm font-semibold text-white bg-[#070f26] hover:bg-[#101e47] active:scale-[0.99] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                      >
                        {loading ? <Loader2 size={17} className="animate-spin text-white" /> : <span>Send Gmail OTP</span>}
                        <ArrowRight size={16} />
                      </button>
                    </div>
                  </form>
                )}

                {recoveryStep === 2 && (
                  <div className="space-y-4">
                    <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-emerald-800">Gmail OTP Sent</span>
                        <button
                          type="button"
                          onClick={handleResendOtp}
                          disabled={otpCooldown > 0 || loading}
                          className="text-xs font-semibold text-indigo-700 hover:text-indigo-900 hover:underline disabled:text-slate-400 disabled:no-underline inline-flex items-center gap-1 cursor-pointer tabular-nums"
                        >
                          <RefreshCw size={12} />
                          <span>{otpCooldown > 0 ? `Resend in ${otpCooldown}s` : 'Resend OTP'}</span>
                        </button>
                      </div>
                      <p className="text-xs font-medium text-slate-800">
                        {otpInfoMsg || `OTP ${otpMaskedTarget || maskEmail(otpTargetEmail)} par bhej diya gaya hai.`}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        From {otpSender} · Valid for 5 minutes
                      </p>
                    </div>

                    <form onSubmit={handleVerifyOtpAndResetSubmit} className="space-y-3.5">
                      <div>
                        <label htmlFor="recovery-otp-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
                          6-Digit Gmail OTP
                        </label>
                        <div
                          id="field-recovery_answer"
                          className={`relative flex items-center rounded-xl transition-all duration-300 ${
                            highlightedField === 'recovery_answer'
                              ? 'ring-4 ring-amber-400 bg-amber-50/70 shadow-[0_0_24px_rgba(245,158,11,0.45)] scale-[1.01]'
                              : ''
                          }`}
                        >
                          {highlightedField === 'recovery_answer' && (
                            <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-bold tracking-wide shadow-md animate-bounce z-30 pointer-events-none">
                              <span>👉 6-Digit Gmail OTP yahan daalein</span>
                            </div>
                          )}
                          <KeyRound size={17} className="absolute left-3.5 text-slate-400 pointer-events-none" />
                          <input
                            id="recovery-otp-input"
                            name="otp"
                            type="text"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            maxLength={6}
                            required
                            placeholder="000000"
                            value={recoveryOtp}
                            onChange={(e) => {
                              setRecoveryOtp(e.target.value.replace(/\D/g, '').slice(0, 6));
                              setError(null);
                            }}
                            onInput={(e) => {
                              setRecoveryOtp(e.currentTarget.value.replace(/\D/g, '').slice(0, 6));
                              setError(null);
                            }}
                            onFocus={() => {
                              if (highlightedField === 'recovery_answer') setHighlightedField(null);
                            }}
                            className={`${inputBaseClass} pl-10 pr-4 font-mono tabular-nums font-bold tracking-[0.28em]`}
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="recovery-new-pass" className="block text-xs font-semibold text-slate-700 mb-1.5">
                          New Password
                        </label>
                        <div
                          id="field-recovery_new_password"
                          className={`relative flex items-center rounded-xl transition-all duration-300 ${
                            highlightedField === 'recovery_new_password'
                              ? 'ring-4 ring-amber-400 bg-amber-50/70 shadow-[0_0_24px_rgba(245,158,11,0.45)] scale-[1.01]'
                              : ''
                          }`}
                        >
                          {highlightedField === 'recovery_new_password' && (
                            <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-bold tracking-wide shadow-md animate-bounce z-30 pointer-events-none">
                              <span>👉 Naya Password yahan banayein</span>
                            </div>
                          )}
                          <Lock size={16} className="absolute left-3.5 text-slate-400 pointer-events-none" />
                          <input
                            id="recovery-new-pass"
                            name="newPassword"
                            type={showRecoveryPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            required
                            minLength={6}
                            placeholder="Minimum 6 characters"
                            value={recoveryNewPassword}
                            onChange={(e) => {
                              setRecoveryNewPassword(e.target.value);
                              setError(null);
                            }}
                            onInput={(e) => {
                              setRecoveryNewPassword(e.currentTarget.value);
                              setError(null);
                            }}
                            onFocus={() => {
                              if (highlightedField === 'recovery_new_password') setHighlightedField(null);
                            }}
                            className={`${inputBaseClass} pl-10 pr-12`}
                          />
                          <button
                            type="button"
                            tabIndex={-1}
                            aria-label={showRecoveryPassword ? 'Hide password' : 'Show password'}
                            onClick={() => setShowRecoveryPassword((v) => !v)}
                            className="absolute right-1 min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer"
                          >
                            {showRecoveryPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label htmlFor="recovery-confirm-pass" className="block text-xs font-semibold text-slate-700 mb-1.5">
                          Confirm New Password
                        </label>
                        <div className="relative flex items-center rounded-xl">
                          <Lock size={16} className="absolute left-3.5 text-slate-400 pointer-events-none" />
                          <input
                            id="recovery-confirm-pass"
                            name="confirmPassword"
                            type={showRecoveryPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            required
                            minLength={6}
                            placeholder="Re-enter new password"
                            value={recoveryConfirmPassword}
                            onChange={(e) => {
                              setRecoveryConfirmPassword(e.target.value);
                              setError(null);
                            }}
                            onInput={(e) => {
                              setRecoveryConfirmPassword(e.currentTarget.value);
                              setError(null);
                            }}
                            className={`${inputBaseClass} pl-10 pr-4`}
                          />
                        </div>
                      </div>

                      <div
                        id="field-verify_btn"
                        className={`relative rounded-xl transition-all duration-300 pt-1 ${
                          highlightedField === 'verify_btn'
                            ? 'ring-4 ring-amber-400 shadow-[0_0_24px_rgba(245,158,11,0.45)] scale-[1.01]'
                            : ''
                        }`}
                      >
                        {highlightedField === 'verify_btn' && (
                          <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-bold tracking-wide shadow-md animate-bounce z-30 pointer-events-none">
                            <span>👉 Verify OTP &amp; Login dabayein</span>
                          </div>
                        )}
                        <button
                          type="submit"
                          disabled={loading}
                          className="w-full h-12 rounded-xl text-sm font-semibold text-white bg-[#070f26] hover:bg-[#101e47] active:scale-[0.99] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                        >
                          {loading ? <Loader2 size={17} className="animate-spin text-white" /> : <span>Verify OTP &amp; Login</span>}
                          <CheckCircle2 size={16} />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setRecoveryStep(1);
                          setError(null);
                          setOtpInfoMsg(null);
                          setFirebaseResetFallbackEmail(null);
                          setFirebaseResetSentMsg(null);
                        }}
                        className="w-full py-2 text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                      >
                        ← Doosra Email / Account try karein
                      </button>
                    </form>
                  </div>
                )}
              </div>
            ) : (
              <div>
                {/* Integrated Page Heading */}
                <div className="mb-6">
                  <h2 className="font-['Plus_Jakarta_Sans',sans-serif] text-2xl sm:text-[28px] font-extrabold text-slate-950 tracking-tight leading-tight mb-1.5">
                    {view === 'LOGIN' ? 'Welcome back' : 'Create your account'}
                  </h2>
                  <p className="text-sm text-slate-500 leading-relaxed">
                    {view === 'LOGIN'
                      ? 'Sign in to access your classes, notes, and daily MCQs.'
                      : `Join ${brandShortName} and start with ${signupBonusAmount} welcome credits.`}
                  </p>
                </div>

                {/* Built-In Segmented Mode Switcher */}
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 mb-6" role="tablist" aria-label="Authentication mode">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={view === 'LOGIN'}
                    onClick={() => {
                      setView('LOGIN');
                      setError(null);
                    }}
                    className={`h-10 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                      view === 'LOGIN'
                        ? 'bg-white text-slate-950 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={view === 'SIGNUP'}
                    onClick={() => {
                      setView('SIGNUP');
                      setError(null);
                    }}
                    className={`h-10 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                      view === 'SIGNUP'
                        ? 'bg-white text-slate-950 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Create Account
                  </button>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="w-full mb-5 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2.5"
                  >
                    <XCircle size={16} className="shrink-0 text-rose-500 mt-0.5" />
                    <span className="leading-snug">{error}</span>
                  </div>
                )}

                {view === 'LOGIN' ? (
                  <>
                    <form onSubmit={handleLoginSubmit} className="space-y-4">
                      <div>
                        <label htmlFor="login-id-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
                          Mobile, Email or Student ID
                        </label>
                        <div
                          id="field-id"
                          className={`relative flex items-center rounded-xl transition-all duration-300 ${
                            highlightedField === 'id'
                              ? 'ring-4 ring-amber-400 bg-amber-50/70 shadow-[0_0_24px_rgba(245,158,11,0.45)] scale-[1.01]'
                              : ''
                          }`}
                        >
                          {highlightedField === 'id' && (
                            <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-bold tracking-wide shadow-md animate-bounce z-30 pointer-events-none">
                              <span>👉 1. Mobile, Email ya ID yahan daalein</span>
                            </div>
                          )}
                          <UserIcon size={17} className="absolute left-3.5 text-slate-400 pointer-events-none" />
                          <input
                            id="login-id-input"
                            name="id"
                            type="text"
                            autoComplete="username"
                            required
                            placeholder="Enter mobile, email or NSTA ID"
                            value={formData.id}
                            onChange={handleChange}
                            onInput={handleChange}
                            onFocus={() => {
                              if (highlightedField === 'id') setHighlightedField(null);
                            }}
                            className={`${inputBaseClass} pl-10 pr-4`}
                            autoCapitalize="none"
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="login-password-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
                          Password
                        </label>
                        <div
                          id="field-password"
                          className={`relative flex items-center rounded-xl transition-all duration-300 ${
                            highlightedField === 'password'
                              ? 'ring-4 ring-amber-400 bg-amber-50/70 shadow-[0_0_24px_rgba(245,158,11,0.45)] scale-[1.01]'
                              : ''
                          }`}
                        >
                          {highlightedField === 'password' && (
                            <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-bold tracking-wide shadow-md animate-bounce z-30 pointer-events-none">
                              <span>👉 2. Password yahan likhein</span>
                            </div>
                          )}
                          <Lock size={17} className="absolute left-3.5 text-slate-400 pointer-events-none" />
                          <input
                            id="login-password-input"
                            name="password"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="current-password"
                            required
                            placeholder="Enter your password"
                            value={formData.password}
                            onChange={handleChange}
                            onInput={handleChange}
                            onFocus={() => {
                              setIsPasswordFocused(true);
                              if (highlightedField === 'password') setHighlightedField(null);
                            }}
                            onBlur={() => setIsPasswordFocused(false)}
                            className={`${inputBaseClass} pl-10 pr-12`}
                          />
                          <button
                            type="button"
                            tabIndex={-1}
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={(e) => {
                              e.preventDefault();
                              setShowPassword((prev) => !prev);
                            }}
                            className="absolute right-1 min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-slate-700 focus:outline-none cursor-pointer"
                          >
                            {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <label className="flex items-center gap-2 cursor-pointer select-none min-h-[36px]">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={rememberMe}
                            onClick={() => setRememberMe(!rememberMe)}
                            className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center cursor-pointer ${
                              rememberMe ? 'bg-[#070f26] justify-end' : 'bg-slate-200 justify-start'
                            }`}
                          >
                            <span className="w-4 h-4 rounded-full bg-white shadow-xs block" />
                          </button>
                          <span className="text-slate-600 font-medium text-xs">Remember me</span>
                        </label>

                        {canUseForgotPassword && (
                          <div className="relative">
                            {highlightedField === 'recovery' && (
                              <div className="absolute -top-5 right-0 px-2.5 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-bold tracking-wide shadow-md animate-bounce whitespace-nowrap z-30 pointer-events-none">
                                <span>👉 Forgot Password (OTP) yahan hai</span>
                              </div>
                            )}
                            <button
                              id="field-recovery"
                              type="button"
                              onClick={() => {
                                setView('RECOVERY');
                                setRecoveryStep(1);
                                setError(null);
                                setOtpInfoMsg(null);
                                setFirebaseResetFallbackEmail(null);
                                setFirebaseResetSentMsg(null);
                              }}
                              className={`text-xs font-semibold text-indigo-700 hover:text-indigo-900 hover:underline min-h-[36px] px-1.5 rounded-lg inline-flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
                                highlightedField === 'recovery'
                                  ? 'ring-4 ring-indigo-400 bg-indigo-50 px-2.5 font-bold scale-105'
                                  : ''
                              }`}
                            >
                              <span>Forgot password (OTP)?</span>
                            </button>
                          </div>
                        )}
                      </div>

                      <div
                        id="field-login_btn"
                        className={`relative rounded-xl transition-all duration-300 pt-1 ${
                          highlightedField === 'login_btn'
                            ? 'ring-4 ring-amber-400 shadow-[0_0_24px_rgba(245,158,11,0.45)] scale-[1.01]'
                            : ''
                        }`}
                      >
                        {highlightedField === 'login_btn' && (
                          <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-bold tracking-wide shadow-md animate-bounce z-30 pointer-events-none">
                            <span>👉 3. Sign In button yahan dabayein</span>
                          </div>
                        )}
                        <button
                          type="submit"
                          disabled={loading}
                          className="w-full h-12 rounded-xl text-sm font-semibold text-white bg-[#070f26] hover:bg-[#101e47] active:scale-[0.99] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                        >
                          {loading ? <Loader2 size={17} className="animate-spin text-white" /> : <span>Sign In</span>}
                        </button>
                      </div>
                    </form>

                    {/* New Student Link (Pedro Highlight Target) */}
                    <div
                      id="field-signup"
                      className={`text-xs text-slate-500 mt-4 text-center rounded-xl transition-all duration-300 relative ${
                        highlightedField === 'signup' ? 'ring-4 ring-blue-400 bg-blue-50/80 py-2 px-3 scale-[1.02]' : ''
                      }`}
                    >
                      {highlightedField === 'signup' && (
                        <div className="absolute -top-3.5 right-2 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-blue-600 to-indigo-600 text-white text-[10px] font-bold tracking-wide shadow-md animate-bounce z-30 pointer-events-none">
                          <span>👉 Naya account banane ke liye yahan dabayein</span>
                        </div>
                      )}
                      Naye student hain?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setView('SIGNUP');
                          setError(null);
                        }}
                        className="font-semibold text-indigo-700 hover:text-indigo-900 hover:underline cursor-pointer px-1 py-1"
                      >
                        Create Account (खाता बनाएं)
                      </button>
                    </div>

                    {/* Continue as Guest is only available from the public website landing page */}
                  </>
                ) : (
                  <>
                    <form onSubmit={handleSignUpSubmit} className="space-y-3.5">
                      <div>
                        <label htmlFor="signup-name-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
                          Full Name
                        </label>
                        <div
                          id="field-signup_name"
                          className={`relative flex items-center rounded-xl transition-all duration-300 ${
                            highlightedField === 'signup_name'
                              ? 'ring-4 ring-amber-400 bg-amber-50/70 shadow-[0_0_24px_rgba(245,158,11,0.45)] scale-[1.01]'
                              : ''
                          }`}
                        >
                          {highlightedField === 'signup_name' && (
                            <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-bold tracking-wide shadow-md animate-bounce z-30 pointer-events-none">
                              <span>👉 1. Pura Naam yahan likhein</span>
                            </div>
                          )}
                          <UserIcon size={16} className="absolute left-3.5 text-slate-400 pointer-events-none" />
                          <input
                            id="signup-name-input"
                            name="name"
                            type="text"
                            autoComplete="name"
                            required
                            placeholder="Enter your full name"
                            value={formData.name}
                            onChange={handleChange}
                            onInput={handleChange}
                            onFocus={() => {
                              if (highlightedField === 'signup_name') setHighlightedField(null);
                            }}
                            className={`${inputBaseClass} h-11 pl-10 pr-4`}
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="signup-mobile-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
                          Mobile Number <span className="font-normal text-slate-400">· Optional</span>
                        </label>
                        <div
                          id="field-signup_mobile"
                          className={`relative flex items-center rounded-xl transition-all duration-300 ${
                            highlightedField === 'signup_mobile'
                              ? 'ring-4 ring-amber-400 bg-amber-50/70 shadow-[0_0_24px_rgba(245,158,11,0.45)] scale-[1.01]'
                              : ''
                          }`}
                        >
                          {highlightedField === 'signup_mobile' && (
                            <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-bold tracking-wide shadow-md animate-bounce z-30 pointer-events-none">
                              <span>👉 2. 10-Digit Mobile number yahan daalein</span>
                            </div>
                          )}
                          <Phone size={16} className="absolute left-3.5 text-slate-400 pointer-events-none" />
                          <input
                            id="signup-mobile-input"
                            name="mobile"
                            type="tel"
                            autoComplete="tel"
                            placeholder="10-digit mobile number"
                            value={formData.mobile}
                            onChange={handleChange}
                            onInput={handleChange}
                            onFocus={() => {
                              if (highlightedField === 'signup_mobile') setHighlightedField(null);
                            }}
                            className={`${inputBaseClass} h-11 pl-10 pr-4`}
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="signup-email-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
                          Active Gmail / Email
                        </label>
                        <div
                          id="field-signup_email"
                          className={`relative flex items-center rounded-xl transition-all duration-300 ${
                            highlightedField === 'signup_email'
                              ? 'ring-4 ring-amber-400 bg-amber-50/70 shadow-[0_0_24px_rgba(245,158,11,0.45)] scale-[1.01]'
                              : ''
                          }`}
                        >
                          {highlightedField === 'signup_email' && (
                            <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-bold tracking-wide shadow-md animate-bounce z-30 pointer-events-none">
                              <span>👉 3. Active Gmail daalein (OTP ke liye)</span>
                            </div>
                          )}
                          <Mail size={16} className="absolute left-3.5 text-slate-400 pointer-events-none" />
                          <input
                            id="signup-email-input"
                            name="email"
                            type="email"
                            autoComplete="email"
                            required
                            placeholder="you@gmail.com"
                            value={formData.email}
                            onChange={handleChange}
                            onInput={handleChange}
                            onFocus={() => {
                              if (highlightedField === 'signup_email') setHighlightedField(null);
                            }}
                            className={`${inputBaseClass} h-11 pl-10 pr-4`}
                          />
                        </div>
                        <p className="text-[11px] text-slate-500 mt-1">
                          Password bhoolne par 6-digit OTP isi Gmail par aayega.
                        </p>
                      </div>

                      <div>
                        <label htmlFor="signup-password-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
                          Password
                        </label>
                        <div
                          id="field-signup_password"
                          className={`relative flex items-center rounded-xl transition-all duration-300 ${
                            highlightedField === 'signup_password'
                              ? 'ring-4 ring-amber-400 bg-amber-50/70 shadow-[0_0_24px_rgba(245,158,11,0.45)] scale-[1.01]'
                              : ''
                          }`}
                        >
                          {highlightedField === 'signup_password' && (
                            <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-bold tracking-wide shadow-md animate-bounce z-30 pointer-events-none">
                              <span>👉 4. Secret Password yahan banayein</span>
                            </div>
                          )}
                          <Lock size={16} className="absolute left-3.5 text-slate-400 pointer-events-none" />
                          <input
                            id="signup-password-input"
                            name="password"
                            type={showSignUpPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            required
                            minLength={6}
                            placeholder="Minimum 6 characters"
                            value={formData.password}
                            onChange={handleChange}
                            onInput={handleChange}
                            onFocus={() => {
                              if (highlightedField === 'signup_password') setHighlightedField(null);
                            }}
                            className={`${inputBaseClass} h-11 pl-10 pr-12`}
                          />
                          <button
                            type="button"
                            tabIndex={-1}
                            aria-label={showSignUpPassword ? 'Hide password' : 'Show password'}
                            onClick={() => setShowSignUpPassword((prev) => !prev)}
                            className="absolute right-1 min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer"
                          >
                            {showSignUpPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                          </button>
                        </div>
                      </div>

                      <div
                        id="field-signup_btn"
                        className={`relative rounded-xl transition-all duration-300 pt-1 ${
                          highlightedField === 'signup_btn'
                            ? 'ring-4 ring-amber-400 shadow-[0_0_24px_rgba(245,158,11,0.45)] scale-[1.01]'
                            : ''
                        }`}
                      >
                        {highlightedField === 'signup_btn' && (
                          <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-bold tracking-wide shadow-md animate-bounce z-30 pointer-events-none">
                            <span>👉 5. Create Account dabayein &amp; {signupBonusAmount} credits paayein</span>
                          </div>
                        )}
                        <button
                          type="submit"
                          disabled={loading}
                          className="w-full h-12 rounded-xl text-sm font-semibold text-white bg-[#070f26] hover:bg-[#101e47] active:scale-[0.99] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                        >
                          {loading ? <Loader2 size={17} className="animate-spin text-white" /> : <span>Create Account</span>}
                        </button>
                      </div>
                    </form>

                    <p className="text-xs text-slate-500 mt-4 text-center">
                      Already have an account?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setView('LOGIN');
                          setError(null);
                        }}
                        className="font-semibold text-indigo-700 hover:text-indigo-900 hover:underline cursor-pointer px-1 py-1"
                      >
                        Sign In
                      </button>
                    </p>

                    {/* Continue as Guest is only available from the public website landing page */}
                  </>
                )}
              </div>
            )}
          </div>
        </main>

        {/* Quiet Flush Page Footer */}
        <footer className="w-full px-6 sm:px-10 pt-3 pb-[max(16px,env(safe-area-inset-bottom,0px))] text-center text-xs text-slate-400 shrink-0 flex items-center justify-center gap-2">
          <ShieldCheck size={13} className="text-emerald-600 shrink-0" />
          <span>Encrypted sign-in</span>
          <span aria-hidden="true">·</span>
          <span>Official {brandShortName} Student Portal</span>
        </footer>
      </div>
    </div>
  );
};

export default Auth;
