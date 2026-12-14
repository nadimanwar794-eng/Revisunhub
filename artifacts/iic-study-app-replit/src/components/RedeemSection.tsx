import React, { useState, useRef, useEffect } from 'react';
import { Gift, ArrowRight, AlertCircle, CheckCircle, Map, ExternalLink, X } from 'lucide-react';
import { User, SystemSettings, SubscriptionHistoryEntry } from '../types';
import { SUBSCRIPTION_BONUS } from '../utils/levelSystem';
import { activateDiamondSub } from '../utils/diamondUtils';
import { safeSaveUsersCache, safeSetItem } from '../utils/safeUtils';
import { ref, get, update, runTransaction } from "firebase/database";
import { doc, getDoc, updateDoc } from "firebase/firestore";
import { rtdb, db, saveUserToLive } from "../firebase";

interface Props {
  user: User;
  onSuccess: (updatedUser: User) => void;
  settings?: SystemSettings;
}

export const RedeemSection: React.FC<Props> = ({ user, onSuccess }) => {
  const draftKey = `nst_redeem_draft_${user?.id || 'guest'}`;
  const prevUserIdRef = useRef<string | undefined>(user?.id);
  const [code, setCodeState] = useState<string>(() => {
    try {
      return sessionStorage.getItem(draftKey) || '';
    } catch {
      return '';
    }
  });
  const [status, setStatus] = useState<'IDLE' | 'LOADING' | 'SUCCESS' | 'ERROR'>('IDLE');
  const [msg, setMsg] = useState('');
  const [showUnlockPopup, setShowUnlockPopup] = useState(false);
  const [unlockedDetails, setUnlockedDetails] = useState<any>(null);

  const setCode = (nextValue: string) => {
    setCodeState(nextValue);
    try {
      if (nextValue) {
        sessionStorage.setItem(draftKey, nextValue);
      } else {
        sessionStorage.removeItem(draftKey);
      }
    } catch {}
  };

  useEffect(() => {
    if (prevUserIdRef.current !== user?.id) {
      prevUserIdRef.current = user?.id;
      try {
        setCodeState(sessionStorage.getItem(`nst_redeem_draft_${user?.id || 'guest'}`) || '');
      } catch {}
    }
  }, [user?.id]);

  const handleRedeem = async () => {
    const cleanCode = code.trim();
    if (!cleanCode) return;
    setStatus('LOADING');
    
    try {
        let targetCode: any = null;
        let source = 'NONE';

        // 1. Check RTDB
        const codeRef = ref(rtdb, `redeem_codes/${cleanCode}`);
        const snapshot = await get(codeRef);
        
        if (snapshot.exists()) {
            targetCode = snapshot.val();
            source = 'RTDB';
        } else {
            // 2. Check Firestore
            try {
                const docRef = doc(db, "redeem_codes", cleanCode);
                const docSnap = await getDoc(docRef);
                if (docSnap.exists()) {
                    targetCode = docSnap.data();
                    source = 'FIRESTORE';
                }
            } catch(e) { console.error("Firestore Code Check Error", e); }
        }

        if (!targetCode) {
            // Check user's inbox for auto-generated REDEEM_CODE messages (store-visit discounts)
            const inboxCode = (user.inbox || []).find((m: any) =>
                m.type === 'REDEEM_CODE' &&
                m.redeemCode === cleanCode &&
                (!m.expiresAt || new Date(m.expiresAt) > new Date()) &&
                !m.isClaimed
            );
            if (inboxCode) {
                targetCode = {
                    type: 'DISCOUNT',
                    discountPercent: inboxCode.discountPercent || 10,
                    code: cleanCode,
                    maxUses: 1,
                    usedCount: 0,
                    redeemedBy: []
                };
                source = 'INBOX';
            } else {
                setStatus('ERROR');
                setMsg('Invalid Code. Please check and try again.');
                return;
            }
        }
        
        // CHECK IF REDEEMED / EXHAUSTED
        // Ensure strictly numerical comparison
        const maxUses = Number(targetCode.maxUses) || 1;
        const currentUses = Number(targetCode.usedCount) || 0;

        // If explicitly marked redeemed OR count exceeded
        // Fix: Don't trust isRedeemed flag alone if maxUses > 1, rely on count.
        if (currentUses >= maxUses) {
            setStatus('ERROR');
            setMsg('This code has reached its maximum usage limit.');
            return;
        }

        // CHECK IF ALREADY USED BY THIS USER (For Multi-Use Codes)
        // Handle various formats of redeemedBy (string, array, undefined)
        let redeemedList: string[] = [];
        if (Array.isArray(targetCode.redeemedBy)) {
            redeemedList = targetCode.redeemedBy;
        } else if (typeof targetCode.redeemedBy === 'string') {
            redeemedList = [targetCode.redeemedBy];
        } else if (targetCode.redeemedBy && typeof targetCode.redeemedBy === 'object') {
             // Handle RTDB object map {0: 'uid', 1: 'uid'}
             redeemedList = Object.values(targetCode.redeemedBy);
        }

        if (redeemedList.includes(user.id)) {
            setStatus('ERROR');
            setMsg('You have already used this code.');
            return;
        }

        // TRANSACTIONAL UPDATE (Prevention against Race Conditions)
        if (source === 'RTDB') {
            const result = await runTransaction(codeRef, (currentCode) => {
                if (currentCode) {
                    if (currentCode.usedCount >= currentCode.maxUses) {
                        return; // Abort if max reached
                    }
                    const currentRedeemedBy = Array.isArray(currentCode.redeemedBy)
                        ? currentCode.redeemedBy
                        : (currentCode.redeemedBy ? Object.values(currentCode.redeemedBy) : []);

                    if (currentRedeemedBy.includes(user.id)) {
                        return; // Abort if already used
                    }

                    currentCode.usedCount = (currentCode.usedCount || 0) + 1;
                    currentCode.isRedeemed = currentCode.usedCount >= currentCode.maxUses;

                    if (Array.isArray(currentCode.redeemedBy)) {
                        currentCode.redeemedBy.push(user.id);
                    } else {
                        currentCode.redeemedBy = [...currentRedeemedBy, user.id];
                    }
                    return currentCode;
                }
                return currentCode;
            });

            if (!result.committed) {
                setStatus('ERROR');
                setMsg('Code usage limit reached or collision detected. Please try again.');
                return;
            }
            // Sync to Firestore (Best Effort) — send ONLY the changed fields so it
            // passes the strict Firestore redeem rule (`affectedKeys().hasOnly(...)`).
            try {
                const committed = result.snapshot.val() || {};
                const patch: Record<string, any> = {
                    usedCount: committed.usedCount ?? (currentUses + 1),
                    isRedeemed: !!committed.isRedeemed,
                    redeemedBy: committed.redeemedBy ?? [...redeemedList, user.id],
                    lastRedeemedAt: new Date().toISOString(),
                };
                await updateDoc(doc(db, "redeem_codes", cleanCode), patch);
            } catch(e){ /* non-blocking */ }
        } else {
            // Firestore Transaction (Simulated via Pre-check, real transaction is harder here due to mix)
            // Since we prefer RTDB for codes, we will just use update but with a re-check or optimistic locking if possible.
            // For now, standard update is acceptable for Firestore-only codes (less traffic expected there).

            const newUsedCount = currentUses + 1;
            const isFullyRedeemed = newUsedCount >= maxUses;
            const newRedeemedBy = [...redeemedList, user.id];

            const updatePayload = {
                isRedeemed: isFullyRedeemed,
                usedCount: newUsedCount,
                redeemedBy: newRedeemedBy
            };

            await updateDoc(doc(db, "redeem_codes", cleanCode), updatePayload);
            try { await update(codeRef, updatePayload); } catch(e){}
        }

        // 3. APPLY REWARD TO USER
        let updatedUser: User = { 
            ...user, 
            redeemedCodes: [...(user.redeemedCodes || []), targetCode.code],
            totalScore: (user.totalScore || 0) + 5  // +5 score for any redeem code
        };
        let successMessage = '';

        if (targetCode.type === 'SUBSCRIPTION' || targetCode.type === 'VIP_PLUS') {
            // Handle Subscription & VIP+
            const now = new Date();
            let endDate: Date | null = null;
            const subTier = targetCode.subTier || 'WEEKLY';
            const rawLevel = targetCode.vipPlusTier || targetCode.subLevel || 'BASIC';
            const isVipPlus = rawLevel === 'PRO_PLUS' || rawLevel === 'MAX_PLUS' || targetCode.type === 'VIP_PLUS';
            const vipTier: 'PRO_PLUS' | 'MAX_PLUS' | undefined = rawLevel === 'MAX_PLUS' ? 'MAX_PLUS' : isVipPlus ? 'PRO_PLUS' : undefined;
            const subLevel: 'BASIC' | 'ULTRA' = (rawLevel === 'ULTRA' || rawLevel === 'MAX_PLUS') ? 'ULTRA' : 'BASIC';

            let durDays = targetCode.vipPlusDurationDays || 7;
            if (subTier === 'WEEKLY') { durDays = 7; endDate = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000); }
            else if (subTier === 'MONTHLY') { durDays = 30; endDate = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000); }
            else if (subTier === '3_MONTHLY') { durDays = 90; endDate = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000); }
            else if (subTier === 'YEARLY') { durDays = 365; endDate = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000); }
            else if (subTier === 'LIFETIME') { durDays = 3650; endDate = new Date(now.getTime() + 365 * 10 * 24 * 60 * 60 * 1000); } // 10 Years fallback
            else { endDate = new Date(now.getTime() + durDays * 24 * 60 * 60 * 1000); }
            
            const isoEndDate = endDate ? endDate.toISOString() : undefined;

            // Handle the new ActiveSubscription model to prevent random expiry overwrites
            const newSub = {
                id: `sub_${Date.now()}`,
                tier: subTier,
                level: subLevel,
                startDate: now.toISOString(),
                endDate: isoEndDate,
                source: isVipPlus ? 'VIP_PLUS' : 'REWARD'
            };

            updatedUser.activeSubscriptions = [...(updatedUser.activeSubscriptions || []), newSub as any];

            // Keep legacy fields updated for simple checks
            updatedUser.subscriptionTier = subTier;
            updatedUser.subscriptionLevel = subLevel;
            updatedUser.subscriptionEndDate = isoEndDate;
            updatedUser.isPremium = true;
            updatedUser.grantedByAdmin = false;

            if (vipTier) {
                const dailyDiamonds = targetCode.vipPlusDailyDiamonds || (vipTier === 'MAX_PLUS'
                    ? (durDays <= 7 ? 35 : durDays <= 30 ? 50 : durDays <= 90 ? 70 : 100)
                    : (durDays <= 7 ? 10 : durDays <= 30 ? 25 : durDays <= 90 ? 40 : 60));
                updatedUser.vipPlusTier = vipTier;
                updatedUser.dailyVipDiamonds = dailyDiamonds;
                updatedUser.diamondSubscription = {
                    planId: `vipplus_${vipTier.toLowerCase()}_${Date.now()}`,
                    planName: `${subTier} (${vipTier === 'MAX_PLUS' ? 'MAX+' : 'PRO+'})`,
                    dailyDiamonds,
                    totalDays: durDays,
                    startDate: now.toISOString(),
                    endDate: isoEndDate || new Date(now.getTime() + durDays * 86400000).toISOString(),
                    totalClaimedDays: 0,
                    totalDiamondsClaimed: 0,
                    pricePaid: 0,
                    status: 'ACTIVE',
                };
            }

            // Add History Entry
            const historyEntry: SubscriptionHistoryEntry = {
                id: `hist-${Date.now()}`,
                tier: subTier,
                level: subLevel,
                startDate: now.toISOString(),
                endDate: isoEndDate || 'LIFETIME',
                durationHours: endDate ? Math.round((endDate.getTime() - now.getTime()) / (1000 * 60 * 60)) : 999999,
                price: 0,
                originalPrice: 0,
                isFree: true,
                grantSource: 'REWARD' // Via Code
            };
            updatedUser.subscriptionHistory = [historyEntry, ...(updatedUser.subscriptionHistory || [])];

            // Subscription bonus: +100 score + permanentCredits
            const bonusKey = `${subTier}_${subLevel}`;
            const bonus = SUBSCRIPTION_BONUS[bonusKey] || { score: 100, bonusCredits: 0 };
            updatedUser.totalScore = (updatedUser.totalScore || 0) + bonus.score;
            if (bonus.bonusCredits > 0) {
                // Add as permanent credits (not expiry-based bonus)
                updatedUser.credits = (updatedUser.credits || 0) + bonus.bonusCredits;
            }
            
            const planLabel = vipTier ? `${subTier} ${vipTier === 'MAX_PLUS' ? 'MAX+ (VIP+)' : 'PRO+ (VIP+)'}` : `${subTier} ${subLevel}`;
            successMessage = `Success! Unlocked ${planLabel} Plan!${vipTier ? ` +${updatedUser.dailyVipDiamonds} 💎/day!` : ''}${bonus.bonusCredits > 0 ? ` +${bonus.bonusCredits} Permanent Credits!` : ''} (+${bonus.score} Score)`;

        } else if (targetCode.type === 'DISCOUNT') {
            // Handle Discount Coupon
            const discount = targetCode.discountPercent || 10;
            updatedUser.storeDiscount = discount;
            successMessage = `Success! ${discount}% Discount applied to Store!`;
        } else if (targetCode.type === 'CONTENT_UNLOCK') {
            // Handle Content Unlock
            const contentId = targetCode.contentId;
            if (contentId) {
                const expiresAt = (targetCode as any).expiresAt as string | undefined;
                if (expiresAt) {
                    // Time-limited unlock — store in timedUnlocks
                    const currentTimedUnlocks: { contentId: string; expiresAt: string }[] = (updatedUser as any).timedUnlocks || [];
                    const existingIdx = currentTimedUnlocks.findIndex((u: any) => u.contentId === contentId);
                    const newEntry = { contentId, expiresAt };
                    if (existingIdx >= 0) {
                        const updated = [...currentTimedUnlocks];
                        updated[existingIdx] = newEntry;
                        (updatedUser as any).timedUnlocks = updated;
                        successMessage = `Content unlock time refresh ho gaya! Expiry: ${new Date(expiresAt).toLocaleString()}`;
                    } else {
                        (updatedUser as any).timedUnlocks = [...currentTimedUnlocks, newEntry];
                        successMessage = `Content unlock hua! Valid till: ${new Date(expiresAt).toLocaleString()}`;
                    }
                } else {
                    // Permanent unlock (existing behavior)
                    const currentUnlocked = updatedUser.unlockedContent || [];
                    if (!currentUnlocked.includes(contentId)) {
                        updatedUser.unlockedContent = [...currentUnlocked, contentId];
                        successMessage = `Success! Content Unlocked: ${targetCode.contentType || 'Item'}`;
                    } else {
                        successMessage = `You already have access to this content.`;
                    }
                }
            } else {
                successMessage = "Error: Invalid Content Code.";
            }
        } else if (targetCode.type === 'TOPBAR_EFFECT_COLOR') {
            // Handle Top Bar Effect Color Gift
            const color = targetCode.effectColor || '#fbbf24';
            (updatedUser as any).topBarEffectColor = color;
            successMessage = `🎨 Top Bar Effect Color applied! Your app now glows with a custom shimmer.`;
        } else if (targetCode.type === 'SCORE') {
            // Handle Score Points code
            const scoreAmount = (targetCode as any).scoreAmount || 100;
            updatedUser.totalScore = (updatedUser.totalScore || 0) + scoreAmount;
            successMessage = `⭐ Score Mila! +${scoreAmount} Points aapke account mein add ho gaye!`;
        } else if (targetCode.type === 'SCORE_BOOST') {
            // Handle Score Booster code
            const boostPct = (targetCode as any).scoreBoostPercent || 10;
            const durationHrs = (targetCode as any).scoreBoostDurationHours || 24;
            const expiry = new Date(Date.now() + durationHrs * 60 * 60 * 1000).toISOString();
            (updatedUser as any).scoreBoostPercent = boostPct;
            (updatedUser as any).scoreBoostExpiry = expiry;
            successMessage = `🚀 Score Boost Activated! +${boostPct}% extra score for the next ${durationHrs} hour${durationHrs === 1 ? '' : 's'}!`;
        } else if (targetCode.type === 'SCORE_LIMIT_BOOST') {
            // Handle Daily Score Limit Boost — temporarily increases the user's daily limit by %
            const limitBoostPct = (targetCode as any).scoreLimitBoostPercent || 10;
            const durationHrs = (targetCode as any).scoreLimitBoostDurationHours || 24;
            const expiry = new Date(Date.now() + durationHrs * 60 * 60 * 1000).toISOString();
            (updatedUser as any).scoreLimitBoostPercent = limitBoostPct;
            (updatedUser as any).scoreLimitBoostExpiry = expiry;
            const timeLabel = durationHrs >= 24 ? `${Math.round(durationHrs / 24)} din` : `${durationHrs} ghante`;
            successMessage = `📈 Daily Limit Boost Active! +${limitBoostPct}% zyada score limit ${timeLabel} ke liye! Expiry ke baad default limit pe wapis aa jayegi.`;
        } else if (targetCode.type === 'DIAMONDS') {
            // Handle Diamonds Redeem Code
            const diaAmount = Number(targetCode.diamondAmount || targetCode.amount || 50);
            updatedUser.diamonds = (updatedUser.diamonds || 0) + diaAmount;
            successMessage = `💎 Shandaar! +${diaAmount} Diamonds aapke account mein add ho gaye!`;
        } else if (targetCode.type === 'DIAMOND_SUBSCRIPTION') {
            // Handle Diamond Subscription Pass Redeem Code
            const planId = targetCode.diamondSubPlanId || 'starter_diamond';
            updatedUser = activateDiamondSub(updatedUser, planId, targetCode.diamondSubDurationDays, targetCode.diamondSubPlanName);
            const planName = targetCode.diamondSubPlanName || 'Diamond Pass';
            successMessage = `💎 Mubarak ho! ${planName} Activate ho gaya! Store se roz apne diamonds claim karein!`;
        } else if (targetCode.type === 'THEME_COLOR') {
            // Handle Temporary App Theme Color
            const color = (targetCode as any).themeColor || '#3b82f6';
            const durationHours = (targetCode as any).themeDurationHours || 24;
            const expiry = new Date(Date.now() + durationHours * 60 * 60 * 1000).toISOString();
            updatedUser.tempThemeColor = color;
            updatedUser.tempThemeColorExpiry = expiry;
            const endDate = new Date(Date.now() + durationHours * 60 * 60 * 1000);
            const timeLabel = durationHours >= 24
                ? `${Math.round(durationHours / 24)} din`
                : `${durationHours} ghante`;
            successMessage = `🎨 App Theme Color Change! Aapka app ab ${color} color mein ${timeLabel} ke liye glow karega!`;
        } else if (targetCode.type === 'CREDIT_SUBSCRIPTION') {
            const planId = targetCode.creditPlanId || 'csp_100';
            const daily = targetCode.creditDailyAmount || 100;
            const days = targetCode.creditDurationDays || 30;
            const pName = targetCode.creditPlanName || 'Credit Pass';
            
            updatedUser.creditSubscription = {
                planId: planId,
                planName: pName,
                dailyCredits: daily,
                
                startDate: new Date().toISOString(),
                endDate: new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString(),
                totalClaimedDays: 0,
                totalCreditsClaimed: 0,
                status: 'ACTIVE',
            };
            successMessage = `⚡ Mubarak ho! ${pName} Activate ho gaya! Roz +${daily} Credits claim karein ${days} din tak.`;
        } else {
            // Handle Credits (Default)
            const amount = targetCode.amount || 0;
            updatedUser.credits = (updatedUser.credits || 0) + amount;
            successMessage = `Success! Added ${amount} Premium Notes.`;
        }

        // If code came from inbox (auto-generated store-visit discount), mark it as claimed
        if (source === 'INBOX') {
            const updatedInbox = (updatedUser.inbox || []).map((m: any) =>
                m.type === 'REDEEM_CODE' && m.redeemCode === cleanCode
                    ? { ...m, isClaimed: true, read: true }
                    : m
            );
            updatedUser = { ...updatedUser, inbox: updatedInbox };
        }
        
        // Persist the reward to the backend before updating any device cache.
        // A redeem is not successful unless the account state is durable.
        if (!await saveUserToLive(updatedUser)) {
            throw new Error('Account credits and rewards could not be saved to the backend.');
        }

        // Local storage is only a convenience cache for the already-persisted
        // account state. It must never be the only successful write.
        const allUsersStr = localStorage.getItem('nst_users');
        if (allUsersStr) {
            try {
                const allUsers: User[] = JSON.parse(allUsersStr);
                const userIdx = allUsers.findIndex(u => u.id === user.id);
                if (userIdx !== -1) {
                    allUsers[userIdx] = updatedUser;
                    safeSaveUsersCache(allUsers);
                }
            } catch (_) {}
        }
        safeSetItem('nst_current_user', JSON.stringify(updatedUser));

        setStatus('SUCCESS');
        setMsg(successMessage);
        setCode('');

        if (targetCode.type === 'CONTENT_UNLOCK') {
            setUnlockedDetails({
                type: targetCode.contentType || 'Item',
                id: targetCode.contentId,
                duration: targetCode.duration || { days: 1, hours: 0 } // Assuming 24h fallback if not specified
            });
            setShowUnlockPopup(true);
        } else if (targetCode.type === 'SUBSCRIPTION') {
            setUnlockedDetails({
                type: 'Subscription Plan',
                tier: targetCode.subTier || 'Premium',
                level: targetCode.subLevel || 'Access',
                startDate: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }),
                endDate: updatedUser.subscriptionEndDate ? new Date(updatedUser.subscriptionEndDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Lifetime',
                isSubscription: true
            });
            setShowUnlockPopup(true);
        } else if (targetCode.type === 'DIAMONDS') {
            setUnlockedDetails({
                type: 'Diamonds Added',
                amount: Number(targetCode.diamondAmount || targetCode.amount || 50),
                isDiamond: true
            });
            setShowUnlockPopup(true);
        } else if (targetCode.type === 'DIAMOND_SUBSCRIPTION') {
            const planId = targetCode.diamondSubPlanId || '7_DAYS_PASS';
            setUnlockedDetails({
                type: 'Diamond Pass Active',
                planName: planId === '30_DAYS_PASS' ? 'Monthly Diamond Pass (25💎/day)' : '7-Day Diamond Pass (10💎/day)',
                dailyDiamonds: planId === '30_DAYS_PASS' ? 25 : 10,
                totalDays: planId === '30_DAYS_PASS' ? 30 : 7,
                isDiamondPass: true
            });
            setShowUnlockPopup(true);
        }

        onSuccess(updatedUser);
        
        setTimeout(() => {
            setStatus('IDLE');
            setMsg('');
        }, 3000);

    } catch (e: any) {
        console.error("Redeem error:", e);
        const msg = e?.message || '';
        if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('denied')) {
            setStatus('ERROR');
            setMsg('Permission Error. Please contact admin.');
        } else if (msg.toLowerCase().includes('network') || msg.toLowerCase().includes('offline') || msg.toLowerCase().includes('unavailable')) {
            setStatus('ERROR');
            setMsg('Network Error. Check your internet and try again.');
        } else {
            setStatus('ERROR');
            setMsg('Something went wrong. Please try again.');
        }
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2">
        {/* REDEEM CODE FORM */}
        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
            <div className="flex items-center gap-3 mb-4">
                <div className="bg-purple-100 p-2 rounded-lg text-purple-600">
                    <Gift size={24} />
                </div>
                <div>
                    <h3 className="font-bold text-slate-800">Redeem Gift Code</h3>
                    <p className="text-xs text-slate-600">Have a code from Admin? Enter it here.</p>
                </div>
            </div>
            
            <div className="relative">
                <input 
                    type="text"
                    name="redeem_gift_code"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    enterKeyHint="go"
                    data-no-longpress="true"
                    style={{ userSelect: 'text', WebkitUserSelect: 'text' }}
                    placeholder="Enter Gift / Redeem Code..." 
                    value={code}
                    onChange={e => {
                        setCode(e.target.value);
                        if (status === 'ERROR') {
                            setStatus('IDLE');
                            setMsg('');
                        }
                    }}
                    onKeyDown={e => {
                        if (e.key === 'Enter' && code.trim() && status !== 'LOADING') {
                            e.preventDefault();
                            handleRedeem();
                        }
                    }}
                    className="w-full pl-4 pr-14 py-3 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-xl font-mono text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-purple-500 transition-colors"
                />
                <button 
                    type="button"
                    aria-label="Redeem Code"
                    onClick={handleRedeem}
                    disabled={status === 'LOADING' || !code.trim()}
                    className="absolute right-2 top-2 bottom-2 bg-purple-600 text-white px-2.5 rounded-lg hover:bg-purple-700 disabled:opacity-50 transition-colors flex items-center justify-center"
                >
                    <ArrowRight size={20} />
                </button>
            </div>

            {status === 'ERROR' && (
                <div className="mt-3 flex items-center gap-2 text-red-500 text-sm font-medium animate-in slide-in-from-top-1">
                    <AlertCircle size={16} /> {msg}
                </div>
            )}
            
            {status === 'SUCCESS' && (
                <div className="mt-3 flex items-center gap-2 text-green-600 text-sm font-medium animate-in slide-in-from-top-1">
                    <CheckCircle size={16} /> {msg}
                </div>
            )}
        </div>

        {/* ROADMAP POPUP */}
        {showUnlockPopup && unlockedDetails && (
            <div className="fixed inset-0 z-[200] bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
                <div className="bg-white rounded-3xl w-full shadow-2xl overflow-hidden transform transition-all">
                    <div className="bg-gradient-to-r from-purple-600 to-indigo-600 p-6 text-white text-center relative">
                        <Gift size={48} className="mx-auto mb-3 opacity-90 drop-shadow-md" />
                        <h3 className="text-2xl font-black mb-1">Content Unlocked!</h3>
                        <p className="text-purple-100 text-sm font-medium">Your redeem code was successful.</p>
                    </div>

                    <div className="p-6 space-y-6">
                        <div className="bg-purple-50 rounded-2xl p-4 border border-purple-100">
                            <div className="flex justify-between items-center mb-2">
                                <span className="text-xs font-bold text-purple-600 uppercase tracking-wider">Content Type</span>
                                <span className="text-sm font-black text-slate-800">{unlockedDetails.type}</span>
                            </div>
                            {unlockedDetails.isDiamond ? (
                                <div className="text-center py-4">
                                    <div className="text-4xl mb-2">💎</div>
                                    <div className="text-2xl font-black text-sky-600">+{unlockedDetails.amount} Diamonds</div>
                                    <p className="text-xs text-slate-500 mt-1 font-medium">Aapke diamond wallet balance mein add ho gaye hain!</p>
                                </div>
                            ) : unlockedDetails.isDiamondPass ? (
                                <div>
                                    <div className="flex justify-between items-center mb-2">
                                        <span className="text-xs font-bold text-sky-600 uppercase tracking-wider">Pass</span>
                                        <span className="text-sm font-black text-slate-800">{unlockedDetails.planName}</span>
                                    </div>
                                    <div className="flex justify-between items-center mb-2">
                                        <span className="text-xs font-bold text-sky-600 uppercase tracking-wider">Daily Drop</span>
                                        <span className="text-sm font-bold text-sky-700 font-mono">+{unlockedDetails.dailyDiamonds} 💎 / Day</span>
                                    </div>
                                    <div className="flex justify-between items-center mb-2">
                                        <span className="text-xs font-bold text-sky-600 uppercase tracking-wider">Duration</span>
                                        <span className="text-sm font-bold text-slate-700">{unlockedDetails.totalDays} Days</span>
                                    </div>
                                    <p className="text-[11px] text-sky-700 bg-sky-50 p-2.5 rounded-xl border border-sky-200 mt-3 font-medium">
                                        ✨ Store tab mein jakar roz subah apne 💎 Diamonds claim karein!
                                    </p>
                                </div>
                            ) : unlockedDetails.isSubscription ? (
                                <>
                                    <div className="flex justify-between items-center mb-2">
                                        <span className="text-xs font-bold text-purple-600 uppercase tracking-wider">Plan</span>
                                        <span className="text-sm font-bold text-slate-700">{unlockedDetails.tier} {unlockedDetails.level}</span>
                                    </div>
                                    <div className="flex justify-between items-center mb-2">
                                        <span className="text-xs font-bold text-purple-600 uppercase tracking-wider">Valid From</span>
                                        <span className="text-sm font-bold text-slate-700">{unlockedDetails.startDate}</span>
                                    </div>
                                    <div className="flex justify-between items-center mb-2">
                                        <span className="text-xs font-bold text-purple-600 uppercase tracking-wider">Valid Until</span>
                                        <span className="text-sm font-bold text-slate-700">{unlockedDetails.endDate}</span>
                                    </div>
                                </>
                            ) : (
                                <>
                                    <div className="flex justify-between items-center mb-2">
                                        <span className="text-xs font-bold text-purple-600 uppercase tracking-wider">Valid For</span>
                                        <span className="text-sm font-bold text-slate-700">
                                            {unlockedDetails.duration?.days ? `${unlockedDetails.duration.days} Days ` : ''}
                                            {unlockedDetails.duration?.hours ? `${unlockedDetails.duration.hours} Hours` : ''}
                                        </span>
                                    </div>
                                </>
                            )}
                        </div>

                        {!unlockedDetails.isSubscription && !unlockedDetails.isDiamond && !unlockedDetails.isDiamondPass && (
                            <div className="space-y-3">
                                <h4 className="text-xs font-black text-slate-600 uppercase tracking-widest flex items-center gap-2">
                                    <Map size={14} className="text-slate-500" /> How to Access
                                </h4>
                                <ol className="text-sm text-slate-600 space-y-2 list-decimal list-inside pl-2">
                                    <li>Go to the <span className="font-bold text-slate-800">Library / Search</span> tab.</li>
                                    <li>Find the specific Subject and Chapter.</li>
                                    <li>Look for the <span className="font-bold text-purple-600">Premium {unlockedDetails.type}</span> section.</li>
                                    <li>Tap to open and start learning immediately!</li>
                                </ol>
                            </div>
                        )}

                        <button
                            onClick={() => setShowUnlockPopup(false)}
                            className="w-full py-4 bg-slate-900 text-white rounded-xl font-bold hover:bg-slate-800 active:scale-95 transition-all shadow-xl shadow-slate-900/20"
                        >
                            Got It, Thanks!
                        </button>
                    </div>
                </div>
            </div>
        )}
    </div>
  );
};
