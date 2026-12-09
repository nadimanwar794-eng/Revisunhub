// @ts-nocheck
import React, { useState, useEffect } from 'react';
import type { User, SystemSettings } from '../types';
import { ADMIN_EMAIL } from '../constants';
import { saveUserToLive, auth, getUserByEmail, getUserByMobileOrId, getUserData, getFreshUserData } from '../firebase';
import { createUserWithEmailAndPassword, signInWithEmailAndPassword, updatePassword, setPersistence, browserLocalPersistence, signInAnonymously } from 'firebase/auth';
import { Lock, User as UserIcon, Phone, Mail, ShieldCheck, KeyRound, Copy, Check, XCircle, HelpCircle, Eye, EyeOff, ShieldQuestion, Loader2, ArrowRight, CheckCircle2, Sparkles, RefreshCw } from 'lucide-react';
import { getApiUrl } from '../utils/nativeAndroid';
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
  const [otpToken, setOtpToken] = useState('');
  const [otpSender, setOtpSender] = useState('selfstudy.nsta@gmail.com');
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [otpInfoMsg, setOtpInfoMsg] = useState<string | null>(null);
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

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
    setError(null);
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

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const input = formData.id.trim();
    const pass = formData.password.trim();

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

          const completeUser: User = {
            ...(appUser || {}),
            id: uid,
            uid: uid,
            displayId: appUser?.displayId || `NST-${uid.slice(0, 6).toUpperCase()}`,
            email: appUser?.email || input.toLowerCase(),
            name: appUser?.name || res.user.displayName || "Student",
            mobile: appUser?.mobile || "",
            role: appUser?.role || "STUDENT",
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

          void saveUserToLive(completeUser, { immediate: true });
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

      let targetUser: any = await getUserByMobileOrId(input);
      if (!targetUser && input.includes('@')) targetUser = await getUserByEmail(input.toLowerCase());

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

          const finalUser: User = {
            ...raw,
            id: uid,
            uid: uid,
            displayId: raw.displayId || targetUser.displayId || `NST-${uid.slice(0, 6).toUpperCase()}`,
            email: raw.email || "",
            mobile: raw.mobile || "",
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
          setError("Is account ka password set nahi hai. 'Forgot Password (OTP)' par click karke Gmail OTP se naya password set karein.");
          setLoading(false);
          return;
        }

        setError("Galat Password! Sahi password enter karein ya 'Forgot Password (OTP)' use karein.");
        setLoading(false);
        return;
      }

      setError("Account nahi mila. Details check karein.");
    } catch (err: any) {
      setError(err.message || "Login fail hua.");
    } finally {
      setLoading(false);
    }
  };

  const handleSignUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanName = formData.name.trim();
    const cleanEmail = formData.email.trim().toLowerCase();
    const cleanMobile = formData.mobile.trim();
    const cleanPassword = formData.password.trim();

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

  const requestGmailOtpForEmail = async (email: string, name?: string) => {
    const resp = await fetch(getApiUrl('/api/auth/send-otp'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, name: name || 'Student' }),
    });
    const data = await resp.json().catch(() => ({ ok: false, message: 'Server response error.' }));
    if (!resp.ok || !data?.ok) {
      if (typeof data?.cooldownSeconds === 'number' && data.cooldownSeconds > 0) {
        setOtpCooldown(data.cooldownSeconds);
      }
      throw new Error(data?.message || 'OTP send karne me problem aayi.');
    }
    setOtpToken(data.otpToken || '');
    setOtpSender(data.sender || 'selfstudy.nsta@gmail.com');
    setOtpCooldown(data.cooldownSeconds || 60);
    setOtpInfoMsg(`6-digit OTP ${maskEmail(email)} par bhej diya gaya hai.`);
    return data;
  };

  const handleFindRecoveryAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setOtpInfoMsg(null);
    const identifier = formData.id.trim().toLowerCase();

    if (!identifier) {
      setError("Registered Email, Mobile ya Student ID (NSTA-XXXXXX) enter karein.");
      return;
    }

    setLoading(true);
    try {
      if (!auth.currentUser) await signInAnonymously(auth).catch(() => {});

      let targetUser: any = null;
      if (identifier.includes('@')) targetUser = await getUserByEmail(identifier);
      if (!targetUser) targetUser = await getUserByMobileOrId(identifier);

      if (!targetUser) {
        setError("Is detail se koi account nahi mila.");
        return;
      }

      if (targetUser.isArchived) {
        setError("Yeh account deleted hai.");
        return;
      }

      const uid = targetUser.id || targetUser.uid;
      const freshData = await getUserData(uid);
      const resolvedEmail = (
        freshData?.email ||
        targetUser.email ||
        (identifier.includes('@') ? identifier : '')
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
        mobile: targetUser.mobile || freshData?.mobile || (!identifier.includes('@') ? identifier : "")
      };

      await requestGmailOtpForEmail(resolvedEmail, mergedRecoveryUser.name);
      setRecoveryUserObj(mergedRecoveryUser);
      setOtpTargetEmail(resolvedEmail);
      setRecoveryOtp('');
      setRecoveryNewPassword('');
      setRecoveryConfirmPassword('');
      setRecoveryStep(2);
    } catch (err: any) {
      setError(err?.message || "OTP bhejne me samasya aayi. Dobara try karein.");
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (otpCooldown > 0 || !otpTargetEmail || loading) return;
    setError(null);
    setLoading(true);
    try {
      await requestGmailOtpForEmail(otpTargetEmail, recoveryUserObj?.name);
    } catch (err: any) {
      setError(err?.message || 'OTP dobara bhejne me samasya aayi.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtpAndResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanOtp = recoveryOtp.replace(/\D/g, '').trim();
    const nextPass = recoveryNewPassword.trim();
    const confirmPass = recoveryConfirmPassword.trim();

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
      const resp = await fetch(getApiUrl('/api/auth/verify-otp'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: otpTargetEmail,
          otp: cleanOtp,
          otpToken,
        }),
      });
      const data = await resp.json().catch(() => ({ ok: false, verified: false, message: 'Verification fail hui.' }));

      if (!resp.ok || !data?.verified) {
        setError(data?.message || "Galat ya expired OTP! Dobara check karein.");
        setLoading(false);
        return;
      }

      const validId = recoveryUserObj.id || recoveryUserObj.uid;
      const freshProfile = await getFreshUserData(validId);
      const raw = freshProfile || recoveryUserObj;

      // Best-effort sync with Firebase Auth password when old password is available
      if (otpTargetEmail && raw.password) {
        try {
          const cred = await signInWithEmailAndPassword(auth, otpTargetEmail, raw.password);
          if (cred?.user) {
            await updatePassword(cred.user, nextPass);
          }
        } catch {
          // Fallback still persists verified password on user profile
        }
      }

      const completeUser: User = {
        ...raw,
        id: validId,
        uid: validId,
        displayId: raw.displayId || recoveryUserObj.displayId || validId.slice(0, 8)?.toUpperCase(),
        name: raw.name || recoveryUserObj.name || "Student",
        email: otpTargetEmail,
        mobile: raw.mobile || recoveryUserObj.mobile || "",
        password: nextPass,
        securityQuestion: raw.securityQuestion || recoveryUserObj.securityQuestion || DEFAULT_QUESTIONS[0],
        securityAnswer: raw.securityAnswer || recoveryUserObj.securityAnswer || "",
        role: raw.role || "STUDENT",
        board: raw.board || "CBSE",
        classLevel: raw.classLevel || "10",
        credits: typeof raw.credits === 'number' ? raw.credits : 50,
        streak: raw.streak ?? 1,
        totalScore: raw.totalScore ?? 0,
        profileCompleted: true,
        provider: 'email'
      };

      if (!await saveUserToLive(completeUser, { immediate: true })) {
        throw new Error('Password save karne me samasya aayi. Dobara try karein.');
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

  if (view === 'SUCCESS_ID') {
    return (
      <div className="h-full max-h-[100dvh] w-full flex flex-col items-center justify-between bg-gradient-to-b from-slate-50 via-white to-blue-50/20 px-3 sm:px-4 pt-2 pb-0 select-none relative overflow-hidden overscroll-none">
        <div className="absolute -top-32 -left-32 w-80 h-80 rounded-full bg-blue-500/10 blur-[80px] pointer-events-none" />
        <div className="absolute -bottom-32 -right-32 w-80 h-80 rounded-full bg-indigo-500/10 blur-[80px] pointer-events-none" />

        <header className="w-full max-w-md mx-auto flex items-center justify-between px-2 pt-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 flex items-center justify-center shadow-lg shadow-indigo-950/20 p-1 border border-indigo-500/30 ring-2 ring-indigo-500/10">
              {settings?.appLogo ? (
                <img src={settings.appLogo} alt="Logo" className="w-full h-full object-contain rounded-xl" />
              ) : (
                <span className="text-xs font-black text-amber-400">{settings?.appShortName || 'NSTA'}</span>
              )}
            </div>
            <h1 className="text-base sm:text-lg font-black tracking-tight text-slate-900 leading-tight">{settings?.appName || 'NSTA'}</h1>
          </div>
        </header>

        <div className="w-full max-w-md p-6 sm:p-7 rounded-3xl bg-white/95 backdrop-blur-2xl shadow-[0_20px_50px_-12px_rgba(15,23,42,0.12),0_1px_3px_rgba(0,0,0,0.05)] border border-slate-200/90 text-center my-auto">
          <div className="w-14 h-14 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center mx-auto mb-3 shadow-md border border-emerald-100">
            <ShieldCheck size={30} />
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-slate-900 mb-1">Account Created!</h2>
          <p className="text-xs text-slate-500 mb-4">Aapka unique student login ID:</p>
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xl sm:text-2xl font-mono font-black text-emerald-600 mb-5 flex items-center justify-center gap-3 shadow-inner">
            <span>{generatedId}</span>
            <button type="button" onClick={handleCopyId} className="text-slate-400 hover:text-slate-700 p-1.5 transition-colors cursor-pointer" title="Copy ID">
              {copied ? <Check size={18} className="text-emerald-600" /> : <Copy size={18} />}
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              if (pendingLoginUser) triggerLoginSuccess(pendingLoginUser);
              else setView('LOGIN');
            }}
            className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 text-white font-black text-xs sm:text-sm uppercase tracking-wider shadow-lg shadow-blue-500/25 active:scale-[0.98] transition-all cursor-pointer"
          >
            Start Learning
          </button>
        </div>
        <div className="h-1 shrink-0" />
      </div>
    );
  }

  const isFlipped = view === 'SIGNUP';

  return (
    <div className="h-full max-h-[100dvh] w-full flex flex-col justify-between items-center bg-gradient-to-b from-slate-100/90 via-slate-50 to-slate-100/80 text-slate-800 px-3 sm:px-4 pt-1 sm:pt-2 pb-0 select-none font-sans overflow-hidden relative overscroll-none">
      {/* Premium Ambient Luminous Orbs */}
      <div className="absolute -top-32 -left-32 w-80 h-80 rounded-full bg-slate-400/10 blur-[90px] pointer-events-none" />
      <div className="absolute -bottom-32 -right-32 w-80 h-80 rounded-full bg-indigo-500/8 blur-[90px] pointer-events-none" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 rounded-full bg-slate-300/10 blur-[100px] pointer-events-none" />
      <div className="absolute inset-0 bg-[radial-gradient(#64748b_1px,transparent_1px)] [background-size:24px_24px] opacity-[0.035] pointer-events-none" />

      <CustomAlert 
        isOpen={alertConfig.isOpen} 
        message={alertConfig.message} 
        onClose={() => {
          setAlertConfig({ ...alertConfig, isOpen: false });
          if (pendingLoginUser) onLogin(pendingLoginUser);
        }} 
      />

      {showGuide && <LoginGuide onClose={() => setShowGuide(false)} />}

      {/* TOP HEADER */}
      <header className="w-full max-w-md mx-auto flex items-center justify-between px-2 pt-0.5 pb-1 z-20 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 flex items-center justify-center shadow-lg shadow-indigo-950/20 p-1 border border-indigo-500/30 ring-2 ring-indigo-500/10">
            {settings?.appLogo ? (
              <img src={settings.appLogo} alt="Logo" className="w-full h-full object-contain rounded-xl" />
            ) : (
              <span className="text-xs font-black text-amber-400">{settings?.appShortName || 'NSTA'}</span>
            )}
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-black tracking-tight text-slate-900 leading-tight">{settings?.appName || 'NSTA'}</h1>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span className="text-[10px] font-bold text-slate-500 tracking-wide uppercase">Student Portal</span>
            </div>
          </div>
        </div>

        {/* ── PEDRO IN TOP RIGHT (Replaced the ? Button completely) ── */}
        <div className="flex items-center">
          <PedroAuthGuide
            mode={view === 'SUCCESS_ID' ? 'LOGIN' : view}
            recoveryStep={recoveryStep}
            onSwitchMode={(newMode) => {
              setView(newMode);
              setError(null);
            }}
            highlightedField={highlightedField}
            onSelectFieldHighlight={setHighlightedField}
            isPasswordFocused={isPasswordFocused}
            showPassword={showPassword}
            trackingLength={formData.password.length}
            onOpenHelpGuide={() => setShowGuide(true)}
          />
        </div>
      </header>

      {/* ── 3D FLIP CONTAINER WRAPPER ── */}
      <div className="flex-1 w-full flex items-center justify-center px-1 sm:px-2 py-1 min-h-0 overflow-y-auto sm:overflow-hidden no-scrollbar overscroll-contain z-10">
        <div className="w-full max-w-[405px] my-auto" style={{ perspective: '1000px' }}>
        {view === 'RECOVERY' ? (
          <div className="w-full rounded-3xl bg-white/95 backdrop-blur-2xl shadow-[0_20px_50px_-12px_rgba(15,23,42,0.12),0_1px_3px_rgba(0,0,0,0.04)] border border-slate-200/90 p-5 sm:p-6 flex flex-col items-center relative overflow-hidden">
            <div className="absolute top-0 left-8 right-8 h-[2.5px] bg-gradient-to-r from-transparent via-indigo-500 to-transparent opacity-85" />
            <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mb-1.5 shadow-sm border border-indigo-100">
              <Mail size={22} />
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight mb-0.5 text-center">
              Forgot Password (OTP)
            </h2>
            <p className="text-[11px] sm:text-xs font-medium text-slate-500 mb-3.5 text-center">
              {recoveryStep === 1
                ? 'Registered Email, Mobile ya ID daalein — Gmail OTP milega'
                : 'Gmail OTP verify karke naya password set karein'}
            </p>

            {error && (
              <div className="w-full mb-3 px-3.5 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 text-xs font-bold flex items-start gap-2">
                <XCircle size={15} className="shrink-0 text-rose-500 mt-0.5" />
                <span className="leading-snug">{error}</span>
              </div>
            )}

            {recoveryStep === 1 && (
              <form onSubmit={handleFindRecoveryAccount} className="w-full space-y-3">
                <div
                  id="field-recovery_id"
                  className={`relative flex items-center rounded-xl transition-all duration-300 ${
                    highlightedField === 'recovery_id' ? 'ring-4 ring-amber-400 bg-amber-50/70 border-amber-400 shadow-[0_0_25px_rgba(245,158,11,0.55)] scale-[1.02]' : ''
                  }`}
                >
                  {highlightedField === 'recovery_id' && (
                    <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-black uppercase tracking-wider shadow-lg shadow-amber-500/40 animate-bounce flex items-center gap-1 z-30 pointer-events-none">
                      <span>👉 Registered Email, Mobile ya ID daalein</span>
                    </div>
                  )}
                  <Mail size={16} className="absolute left-3.5 text-slate-400" />
                  <input
                    name="id"
                    type="text"
                    required
                    placeholder="Registered Email / Mobile / Student ID"
                    value={formData.id}
                    onChange={handleChange}
                    onFocus={() => {
                      if (highlightedField === 'recovery_id') setHighlightedField(null);
                    }}
                    className="w-full bg-white hover:bg-slate-50/70 focus:bg-white border border-slate-200/90 focus:border-slate-900 focus:ring-4 focus:ring-slate-900/5 rounded-xl pl-10 pr-3.5 py-2.5 sm:py-3 text-xs sm:text-sm text-slate-900 placeholder-slate-400 outline-none transition-all shadow-2xs font-medium"
                    autoCapitalize="none"
                  />
                </div>

                <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center gap-2 text-[11px] text-slate-600">
                  <ShieldCheck size={14} className="text-emerald-600 shrink-0" />
                  <span>6-digit OTP <strong className="text-slate-800">{otpSender}</strong> se aapke registered Gmail par aayega.</span>
                </div>

                <div
                  id="field-find_btn"
                  className={`relative rounded-xl transition-all duration-300 ${
                    highlightedField === 'find_btn' ? 'ring-4 ring-amber-400 shadow-[0_0_25px_rgba(245,158,11,0.55)] scale-[1.02]' : ''
                  }`}
                >
                  {highlightedField === 'find_btn' && (
                    <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-black uppercase tracking-wider shadow-lg shadow-amber-500/40 animate-bounce flex items-center gap-1 z-30 pointer-events-none">
                      <span>👉 Send Gmail OTP par click karein</span>
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 sm:py-3 rounded-xl text-xs sm:text-sm font-black tracking-wider text-white bg-slate-900 hover:bg-black shadow-md shadow-slate-900/15 active:scale-[0.99] transition-all flex items-center justify-center gap-2 uppercase cursor-pointer border border-slate-800"
                  >
                    {loading ? <Loader2 size={16} className="animate-spin text-white" /> : <span>SEND GMAIL OTP</span>}
                    <ArrowRight size={16} />
                  </button>
                </div>
              </form>
            )}

            {recoveryStep === 2 && (
              <div className="w-full space-y-3">
                <div className="p-3 rounded-2xl bg-emerald-50/90 border border-emerald-200/80 text-left space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-black text-emerald-700 uppercase tracking-wider">GMAIL OTP SENT</span>
                    <button
                      type="button"
                      onClick={handleResendOtp}
                      disabled={otpCooldown > 0 || loading}
                      className="text-[10px] font-black text-indigo-700 hover:underline disabled:text-slate-400 disabled:no-underline flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw size={11} />
                      <span>{otpCooldown > 0 ? `Resend in ${otpCooldown}s` : 'Resend OTP'}</span>
                    </button>
                  </div>
                  <p className="text-xs font-bold text-slate-800">
                    {otpInfoMsg || `OTP ${maskEmail(otpTargetEmail)} par bhej diya gaya hai.`}
                  </p>
                  <p className="text-[10px] text-slate-500">
                    From: <span className="font-semibold text-slate-700">{otpSender}</span> · Valid 5 min
                  </p>
                </div>

                <form onSubmit={handleVerifyOtpAndResetSubmit} className="space-y-2.5">
                  <div
                    id="field-recovery_answer"
                    className={`relative flex items-center rounded-xl transition-all duration-300 ${
                      highlightedField === 'recovery_answer' ? 'ring-4 ring-amber-400 bg-amber-50/70 border-amber-400 shadow-[0_0_25px_rgba(245,158,11,0.55)] scale-[1.02]' : ''
                    }`}
                  >
                    {highlightedField === 'recovery_answer' && (
                      <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-black uppercase tracking-wider shadow-lg shadow-amber-500/40 animate-bounce flex items-center gap-1 z-30 pointer-events-none">
                        <span>👉 6-Digit Gmail OTP yahan daalein</span>
                      </div>
                    )}
                    <KeyRound size={16} className="absolute left-3.5 text-slate-400" />
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      placeholder="Enter 6-Digit Gmail OTP"
                      value={recoveryOtp}
                      onChange={(e) => { setRecoveryOtp(e.target.value.replace(/\D/g, '').slice(0, 6)); setError(null); }}
                      onFocus={() => {
                        if (highlightedField === 'recovery_answer') setHighlightedField(null);
                      }}
                      className="w-full bg-white hover:bg-slate-50/70 focus:bg-white border border-slate-200/90 focus:border-slate-900 focus:ring-4 focus:ring-slate-900/5 rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 outline-none transition-all shadow-2xs font-mono font-black tracking-[0.25em]"
                    />
                  </div>

                  <div
                    id="field-recovery_new_password"
                    className={`relative flex items-center rounded-xl transition-all duration-300 ${
                      highlightedField === 'recovery_new_password' ? 'ring-4 ring-amber-400 bg-amber-50/70 border-amber-400 shadow-[0_0_25px_rgba(245,158,11,0.55)] scale-[1.02]' : ''
                    }`}
                  >
                    {highlightedField === 'recovery_new_password' && (
                      <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-black uppercase tracking-wider shadow-lg shadow-amber-500/40 animate-bounce flex items-center gap-1 z-30 pointer-events-none">
                        <span>👉 Naya Password yahan banayein</span>
                      </div>
                    )}
                    <Lock size={15} className="absolute left-3.5 text-slate-400" />
                    <input
                      type={showRecoveryPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      placeholder="Naya Password (Min 6 chars)"
                      value={recoveryNewPassword}
                      onChange={(e) => { setRecoveryNewPassword(e.target.value); setError(null); }}
                      onFocus={() => {
                        if (highlightedField === 'recovery_new_password') setHighlightedField(null);
                      }}
                      className="w-full bg-white hover:bg-slate-50/70 focus:bg-white border border-slate-200/90 focus:border-slate-900 focus:ring-4 focus:ring-slate-900/5 rounded-xl pl-10 pr-10 py-2.5 text-xs sm:text-sm text-slate-900 placeholder-slate-400 outline-none transition-all shadow-2xs font-medium"
                    />
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => setShowRecoveryPassword((v) => !v)}
                      className="absolute right-3 text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                    >
                      {showRecoveryPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>

                  <div className="relative flex items-center rounded-xl">
                    <Lock size={15} className="absolute left-3.5 text-slate-400" />
                    <input
                      type={showRecoveryPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      placeholder="Confirm Naya Password"
                      value={recoveryConfirmPassword}
                      onChange={(e) => { setRecoveryConfirmPassword(e.target.value); setError(null); }}
                      className="w-full bg-white hover:bg-slate-50/70 focus:bg-white border border-slate-200/90 focus:border-slate-900 focus:ring-4 focus:ring-slate-900/5 rounded-xl pl-10 pr-3.5 py-2.5 text-xs sm:text-sm text-slate-900 placeholder-slate-400 outline-none transition-all shadow-2xs font-medium"
                    />
                  </div>

                  <div
                    id="field-verify_btn"
                    className={`relative rounded-xl transition-all duration-300 pt-0.5 ${
                      highlightedField === 'verify_btn' ? 'ring-4 ring-amber-400 shadow-[0_0_25px_rgba(245,158,11,0.55)] scale-[1.02]' : ''
                    }`}
                  >
                    {highlightedField === 'verify_btn' && (
                      <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-black uppercase tracking-wider shadow-lg shadow-amber-500/40 animate-bounce flex items-center gap-1 z-30 pointer-events-none">
                        <span>👉 Verify OTP & Reset dabayein</span>
                      </div>
                    )}
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full py-2.5 sm:py-3 rounded-xl text-xs sm:text-sm font-black tracking-wider text-white bg-slate-900 hover:bg-black shadow-md shadow-slate-900/15 active:scale-[0.99] transition-all flex items-center justify-center gap-2 uppercase cursor-pointer border border-slate-800"
                    >
                      {loading ? <Loader2 size={16} className="animate-spin text-white" /> : <span>VERIFY OTP &amp; LOGIN</span>}
                      <CheckCircle2 size={16} />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => { setRecoveryStep(1); setError(null); setOtpInfoMsg(null); }}
                    className="w-full py-1.5 text-[11px] font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    ← Doosra Email / Account try karein
                  </button>
                </form>
              </div>
            )}

            <p className="text-xs text-slate-500 mt-4 text-center">
              Wapas login screen par jaane ke liye:{' '}
              <button
                type="button"
                onClick={() => { setView('LOGIN'); setRecoveryStep(1); setError(null); setOtpInfoMsg(null); }}
                className="font-black text-slate-900 hover:underline cursor-pointer"
              >
                Login karein
              </button>
            </p>
          </div>
        ) : (
          <div
            className="w-full relative transition-transform duration-700"
            style={{
              transformStyle: 'preserve-3d',
              transform: isFlipped ? 'rotateY(180deg)' : 'rotateY(0deg)'
            }}
          >
            {/* ── FRONT: LOGIN ── */}
            <div
              className="w-full rounded-3xl bg-white/95 backdrop-blur-2xl shadow-[0_20px_50px_-12px_rgba(15,23,42,0.12),0_1px_3px_rgba(0,0,0,0.05)] border border-slate-200/90 p-5 sm:p-6 flex flex-col items-center relative overflow-hidden"
              style={{
                backfaceVisibility: 'hidden',
                WebkitBackfaceVisibility: 'hidden'
              }}
            >
              {/* Premium Top Shimmer Line */}
              <div className="absolute top-0 left-8 right-8 h-[2px] bg-gradient-to-r from-transparent via-slate-800/40 to-transparent" />

              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-900 text-white text-[10px] font-black uppercase tracking-wider mb-2 shadow-xs border border-slate-800">
                <Sparkles size={11} className="text-amber-400" />
                <span>Student Login</span>
              </div>

              <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight leading-none mb-1 text-center">Login</h2>
              <p className="text-[11px] sm:text-xs font-medium text-slate-500 mb-3.5 text-center">Sign in to access your classes &amp; notes</p>

              {error && (
                <div className="w-full mb-3 px-3.5 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 text-xs font-bold flex items-center gap-2">
                  <XCircle size={15} className="shrink-0 text-rose-500" />
                  <span className="truncate">{error}</span>
                </div>
              )}

              <form onSubmit={handleLoginSubmit} className="w-full space-y-2.5 sm:space-y-3">
                <div 
                  id="field-id"
                  className={`relative flex items-center rounded-xl transition-all duration-300 ${
                    highlightedField === 'id' 
                      ? 'ring-4 ring-amber-400 bg-amber-50/70 border-amber-400 shadow-[0_0_25px_rgba(245,158,11,0.55)] scale-[1.02]' 
                      : ''
                  }`}
                >
                  {highlightedField === 'id' && (
                    <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-black uppercase tracking-wider shadow-lg shadow-amber-500/40 animate-bounce flex items-center gap-1 z-30 pointer-events-none">
                      <span>👉 1. Mobile, Email ya ID yahan daalein</span>
                    </div>
                  )}
                  <UserIcon size={16} className="absolute left-3.5 text-slate-400" />
                  <input
                    name="id"
                    type="text"
                    required
                    placeholder="Mobile, Email ya Student ID"
                    value={formData.id}
                    onChange={handleChange}
                    onFocus={() => {
                      if (highlightedField === 'id') setHighlightedField(null);
                    }}
                    className="w-full bg-white hover:bg-slate-50/70 focus:bg-white border border-slate-200/90 focus:border-slate-900 focus:ring-4 focus:ring-slate-900/5 rounded-xl pl-10 pr-3.5 py-2.5 sm:py-3 text-xs sm:text-sm text-slate-900 placeholder-slate-400 font-medium outline-none transition-all shadow-2xs"
                    autoCapitalize="none"
                  />
                </div>

                {/* Password input with Focus reaction */}
                <div 
                  id="field-password"
                  className={`relative flex items-center rounded-xl transition-all duration-300 ${
                    highlightedField === 'password' 
                      ? 'ring-4 ring-amber-400 bg-amber-50/70 border-amber-400 shadow-[0_0_25px_rgba(245,158,11,0.55)] scale-[1.02]' 
                      : ''
                  }`}
                >
                  {highlightedField === 'password' && (
                    <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-black uppercase tracking-wider shadow-lg shadow-amber-500/40 animate-bounce flex items-center gap-1 z-30 pointer-events-none">
                      <span>👉 2. Password yahan likhein</span>
                    </div>
                  )}
                  <Lock size={16} className="absolute left-3.5 text-slate-400" />
                  <input
                    name="password"
                    type={showPassword ? "text" : "password"}
                    required
                    placeholder="Password"
                    value={formData.password}
                    onChange={handleChange}
                    onFocus={() => {
                      setIsPasswordFocused(true);
                      if (highlightedField === 'password') setHighlightedField(null);
                    }}
                    onBlur={() => setIsPasswordFocused(false)}
                    className="w-full bg-white hover:bg-slate-50/70 focus:bg-white border border-slate-200/90 focus:border-slate-900 focus:ring-4 focus:ring-slate-900/5 rounded-xl pl-10 pr-10 py-2.5 sm:py-3 text-xs sm:text-sm text-slate-900 placeholder-slate-400 font-medium outline-none transition-all shadow-2xs"
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => {
                      e.preventDefault();
                      setShowPassword((prev) => !prev);
                    }}
                    className="absolute right-3 text-slate-400 hover:text-slate-600 p-1.5 focus:outline-none cursor-pointer"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>

                <div className="flex items-center justify-between text-xs text-slate-500 pt-0.5 px-0.5">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <button
                      type="button"
                      onClick={() => setRememberMe(!rememberMe)}
                      className={`w-8 h-4.5 sm:w-9 sm:h-5 rounded-full p-0.5 transition-colors flex items-center ${rememberMe ? 'bg-slate-900 justify-end shadow-xs' : 'bg-slate-200 justify-start'}`}
                    >
                      <div className="w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full bg-white shadow-sm" />
                    </button>
                    <span className="text-slate-700 font-semibold text-[11px] sm:text-xs">Remember me</span>
                  </label>

                  <div className="relative">
                    {highlightedField === 'recovery' && (
                      <div className="absolute -top-4 right-0 px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[9px] font-black uppercase tracking-wider shadow-md animate-bounce whitespace-nowrap z-30 pointer-events-none">
                        <span>👉 Forgot Password (OTP) yahan hai</span>
                      </div>
                    )}
                    <button
                      id="field-recovery"
                      type="button"
                      onClick={() => { setView('RECOVERY'); setRecoveryStep(1); setError(null); setOtpInfoMsg(null); }}
                      className={`text-indigo-700 font-bold transition-all flex items-center gap-1.5 text-[11px] sm:text-xs px-2.5 py-1 rounded-full cursor-pointer border ${
                        highlightedField === 'recovery' ? 'ring-4 ring-indigo-400 bg-indigo-100/90 border-indigo-300 shadow-md scale-105 font-black' : 'bg-indigo-50/80 border-indigo-200/70 hover:bg-indigo-100 hover:border-indigo-300 shadow-2xs'
                      }`}
                    >
                      <Mail size={12} className="text-indigo-600" />
                      <span>Forgot Password (OTP)</span>
                    </button>
                  </div>
                </div>

                <div
                  id="field-login_btn"
                  className={`relative rounded-xl transition-all duration-300 mt-1 ${
                    highlightedField === 'login_btn' ? 'ring-4 ring-amber-400 shadow-[0_0_25px_rgba(245,158,11,0.55)] scale-[1.02]' : ''
                  }`}
                >
                  {highlightedField === 'login_btn' && (
                    <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-black uppercase tracking-wider shadow-lg shadow-amber-500/40 animate-bounce flex items-center gap-1 z-30 pointer-events-none">
                      <span>👉 3. SIGN IN button yahan dabayein</span>
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 sm:py-3 rounded-xl text-xs sm:text-sm font-black tracking-wider text-white bg-gradient-to-r from-slate-900 via-slate-800 to-slate-950 hover:from-black hover:to-slate-900 shadow-md shadow-slate-900/15 active:scale-[0.99] transition-all flex items-center justify-center gap-2 uppercase cursor-pointer border border-slate-800"
                  >
                    {loading ? <Loader2 size={16} className="animate-spin text-white" /> : <span>SIGN IN</span>}
                  </button>
                </div>
              </form>

              {/* 2. Naye user ke liye [ Create Account ] */}
              <div 
                id="field-signup"
                className={`text-[11px] sm:text-xs text-slate-500 mt-2 sm:mt-2.5 text-center rounded-xl transition-all duration-300 relative w-full ${
                  highlightedField === 'signup' ? 'ring-4 ring-blue-400 bg-blue-50/70 p-2 scale-105 shadow-md' : ''
                }`}
              >
                {highlightedField === 'signup' && (
                  <div className="absolute -top-3.5 right-1 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-blue-600 to-indigo-600 text-white text-[10px] font-black uppercase tracking-wider shadow-lg animate-bounce flex items-center gap-1 z-30 pointer-events-none">
                    <span>👉 Naya account banane ke liye yahan dabayein</span>
                  </div>
                )}
                Naye student hain?{' '}
                <button
                  type="button"
                  onClick={() => { setView('SIGNUP'); setError(null); }}
                  className="font-black text-indigo-600 hover:text-indigo-800 hover:underline ml-0.5 cursor-pointer px-1 py-0.5"
                >
                  Create Account (खाता बनाएं)
                </button>
              </div>

              {/* Separator before Guest */}
              <div className="w-full flex items-center my-2.5">
                <div className="flex-1 border-t border-slate-200" />
                <span className="px-3 text-[11px] font-semibold text-slate-400">or</span>
                <div className="flex-1 border-t border-slate-200" />
              </div>

              {/* 4. Professional & Clean "Continue as Guest" Button */}
              <div id="field-guest_btn" className="relative w-full">
                {highlightedField === 'guest_btn' && (
                  <div className="absolute -top-3.5 right-2 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-emerald-600 to-teal-600 text-white text-[10px] font-black uppercase tracking-wider shadow-lg animate-bounce flex items-center gap-1 z-30 pointer-events-none">
                    <span>👉 Bina Account ke 1-Click Guest Try</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleContinueAsGuest}
                  disabled={loading}
                  className={`w-full py-2.5 sm:py-3 rounded-xl bg-white border border-slate-200/90 hover:bg-slate-50/90 hover:border-slate-300 shadow-xs active:scale-[0.99] transition-all flex items-center justify-center gap-2 text-xs sm:text-sm font-bold text-slate-700 cursor-pointer ${
                    highlightedField === 'guest_btn' ? 'ring-4 ring-emerald-500 bg-emerald-50/70 shadow-[0_0_25px_rgba(16,185,129,0.55)] scale-[1.02] border-emerald-400' : ''
                  }`}
                >
                  <UserIcon size={16} className="text-slate-500 shrink-0" />
                  <span>Continue as Guest</span>
                </button>
              </div>

              {/* Trust Badge at bottom of card */}
              <div className="mt-2.5 sm:mt-3 pt-2 border-t border-slate-100/90 w-full flex items-center justify-center gap-1.5 text-[10px] font-semibold text-slate-400">
                <ShieldCheck size={12} className="text-emerald-500 shrink-0" />
                <span>256-bit Encrypted • Official Student Portal</span>
              </div>
            </div>

            {/* ── BACK: SIGN UP / CREATE ACCOUNT (180 DEGREE FLIPPED) ── */}
            <div
              className="w-full rounded-3xl bg-white/95 backdrop-blur-2xl shadow-[0_20px_50px_-12px_rgba(15,23,42,0.12),0_1px_3px_rgba(0,0,0,0.05)] border border-slate-200/90 p-5 sm:p-6 flex flex-col items-center absolute inset-0 overflow-y-auto no-scrollbar"
              style={{
                backfaceVisibility: 'hidden',
                WebkitBackfaceVisibility: 'hidden',
                transform: 'rotateY(180deg)'
              }}
            >
              {/* Premium Top Shimmer Line */}
              <div className="absolute top-0 left-8 right-8 h-[2px] bg-gradient-to-r from-transparent via-slate-800/40 to-transparent" />

              <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight mb-0.5 text-center">Sign Up</h2>
              <p className="text-[11px] sm:text-xs font-medium text-slate-500 mb-3 text-center">Create account &amp; get 50 bonus credits</p>

              {error && (
                <div className="w-full mb-2.5 px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 text-xs font-bold flex items-center gap-2">
                  <XCircle size={14} className="shrink-0 text-rose-500" />
                  <span className="truncate">{error}</span>
                </div>
              )}

              <form onSubmit={handleSignUpSubmit} className="w-full space-y-2">
                <div 
                  id="field-signup_name"
                  className={`relative flex items-center rounded-xl transition-all duration-300 ${
                    highlightedField === 'signup_name' 
                      ? 'ring-4 ring-amber-400 bg-amber-50/70 border-amber-400 shadow-[0_0_25px_rgba(245,158,11,0.55)] scale-[1.02]' 
                      : ''
                  }`}
                >
                  {highlightedField === 'signup_name' && (
                    <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-black uppercase tracking-wider shadow-lg shadow-amber-500/40 animate-bounce flex items-center gap-1 z-30 pointer-events-none">
                      <span>👉 1. Pura Naam yahan likhein</span>
                    </div>
                  )}
                  <UserIcon size={15} className="absolute left-3.5 text-slate-400" />
                  <input
                    name="name"
                    type="text"
                    required
                    placeholder="Full name"
                    value={formData.name}
                    onChange={handleChange}
                    onFocus={() => {
                      if (highlightedField === 'signup_name') setHighlightedField(null);
                    }}
                    className="w-full bg-white hover:bg-slate-50/70 focus:bg-white border border-slate-200/90 focus:border-slate-900 focus:ring-4 focus:ring-slate-900/5 rounded-xl pl-10 pr-3.5 py-2 text-xs sm:text-sm text-slate-900 placeholder-slate-400 font-medium outline-none transition-all shadow-2xs"
                  />
                </div>

                <div 
                  id="field-signup_mobile"
                  className={`relative flex items-center rounded-xl transition-all duration-300 ${
                    highlightedField === 'signup_mobile' 
                      ? 'ring-4 ring-amber-400 bg-amber-50/70 border-amber-400 shadow-[0_0_25px_rgba(245,158,11,0.55)] scale-[1.02]' 
                      : ''
                  }`}
                >
                  {highlightedField === 'signup_mobile' && (
                    <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-black uppercase tracking-wider shadow-lg shadow-amber-500/40 animate-bounce flex items-center gap-1 z-30 pointer-events-none">
                      <span>👉 2. 10-Digit Mobile number yahan daalein</span>
                    </div>
                  )}
                  <Phone size={15} className="absolute left-3.5 text-slate-400" />
                  <input
                    name="mobile"
                    type="tel"
                    placeholder="Mobile Number"
                    value={formData.mobile}
                    onChange={handleChange}
                    onFocus={() => {
                      if (highlightedField === 'signup_mobile') setHighlightedField(null);
                    }}
                    className="w-full bg-white hover:bg-slate-50/70 focus:bg-white border border-slate-200/90 focus:border-slate-900 focus:ring-4 focus:ring-slate-900/5 rounded-xl pl-10 pr-3.5 py-2 text-xs sm:text-sm text-slate-900 placeholder-slate-400 font-medium outline-none transition-all shadow-2xs"
                  />
                </div>

                <div 
                  id="field-signup_email"
                  className={`relative flex items-center rounded-xl transition-all duration-300 ${
                    highlightedField === 'signup_email' 
                      ? 'ring-4 ring-amber-400 bg-amber-50/70 border-amber-400 shadow-[0_0_25px_rgba(245,158,11,0.55)] scale-[1.02]' 
                      : ''
                  }`}
                >
                  {highlightedField === 'signup_email' && (
                    <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-black uppercase tracking-wider shadow-lg shadow-amber-500/40 animate-bounce flex items-center gap-1 z-30 pointer-events-none">
                      <span>👉 3. Active Gmail daalein (OTP ke liye)</span>
                    </div>
                  )}
                  <Mail size={15} className="absolute left-3.5 text-slate-400" />
                  <input
                    name="email"
                    type="email"
                    required
                    placeholder="Active Gmail / Email (OTP Recovery ke liye)"
                    value={formData.email}
                    onChange={handleChange}
                    onFocus={() => {
                      if (highlightedField === 'signup_email') setHighlightedField(null);
                    }}
                    className="w-full bg-white hover:bg-slate-50/70 focus:bg-white border border-slate-200/90 focus:border-slate-900 focus:ring-4 focus:ring-slate-900/5 rounded-xl pl-10 pr-3.5 py-2 text-xs sm:text-sm text-slate-900 placeholder-slate-400 font-medium outline-none transition-all shadow-2xs"
                  />
                </div>

                <div
                  id="field-signup_password"
                  className={`relative flex items-center rounded-xl transition-all duration-300 ${
                    highlightedField === 'signup_password'
                      ? 'ring-4 ring-amber-400 bg-amber-50/70 border-amber-400 shadow-[0_0_25px_rgba(245,158,11,0.55)] scale-[1.02]'
                      : ''
                  }`}
                >
                  {highlightedField === 'signup_password' && (
                    <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-black uppercase tracking-wider shadow-lg shadow-amber-500/40 animate-bounce flex items-center gap-1 z-30 pointer-events-none">
                      <span>👉 4. Secret Password yahan banayein</span>
                    </div>
                  )}
                  <Lock size={15} className="absolute left-3.5 text-slate-400" />
                  <input
                    name="password"
                    type="password"
                    required
                    placeholder="Password (Min 6 chars)"
                    value={formData.password}
                    onChange={handleChange}
                    onFocus={() => {
                      if (highlightedField === 'signup_password') setHighlightedField(null);
                    }}
                    className="w-full bg-white hover:bg-slate-50/70 focus:bg-white border border-slate-200/90 focus:border-slate-900 focus:ring-4 focus:ring-slate-900/5 rounded-xl pl-10 pr-3.5 py-2 text-xs sm:text-sm text-slate-900 placeholder-slate-400 font-medium outline-none transition-all shadow-2xs"
                  />
                </div>

                <div className="px-3 py-1.5 rounded-xl bg-emerald-50/80 border border-emerald-200/70 flex items-center gap-2 text-[10.5px] text-emerald-800 font-medium">
                  <ShieldCheck size={13} className="text-emerald-600 shrink-0" />
                  <span>Password bhoolne par aapke registered Gmail par instant 6-digit OTP milega.</span>
                </div>

                <div
                  id="field-signup_btn"
                  className={`relative rounded-xl transition-all duration-300 mt-1 ${
                    highlightedField === 'signup_btn' ? 'ring-4 ring-amber-400 shadow-[0_0_25px_rgba(245,158,11,0.55)] scale-[1.02]' : ''
                  }`}
                >
                  {highlightedField === 'signup_btn' && (
                    <div className="absolute -top-3.5 right-3 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[10px] font-black uppercase tracking-wider shadow-lg shadow-amber-500/40 animate-bounce flex items-center gap-1 z-30 pointer-events-none">
                      <span>👉 5. CREATE ACCOUNT dabayein &amp; 50 credits paayein</span>
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 sm:py-3 rounded-xl text-xs sm:text-sm font-black tracking-wider text-white bg-slate-900 hover:bg-black shadow-md shadow-slate-900/15 active:scale-[0.99] transition-all flex items-center justify-center gap-2 uppercase cursor-pointer border border-slate-800"
                  >
                    {loading ? <Loader2 size={16} className="animate-spin text-white" /> : <span>CREATE ACCOUNT</span>}
                  </button>
                </div>
              </form>

              <p className="text-xs text-slate-500 mt-2.5 pb-1 text-center">
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => { setView('LOGIN'); setError(null); }}
                  className="font-black text-slate-900 hover:underline ml-0.5 cursor-pointer px-1 py-0.5"
                >
                  Login
                </button>
              </p>

              {/* Guest option on Sign-up too */}
              <div className="w-full mt-3 pt-2.5 border-t border-slate-100">
                <button 
                  type="button" 
                  onClick={handleContinueAsGuest} 
                  disabled={loading}
                  className="w-full py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer transition-all shadow-xs active:scale-[0.99]"
                >
                  <UserIcon size={15} className="text-slate-500 shrink-0" />
                  <span>Continue as Guest</span>
                </button>
              </div>
            </div>
          </div>
        )}
        </div>
      </div>

      <div className="h-1 shrink-0" />
    </div>
  );
};

export default Auth;
