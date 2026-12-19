import { User, SystemSettings } from '../types';

/**
 * Checks whether the user currently has a non-expired paid subscription (BASIC / ULTRA / LIFETIME).
 * Returns false for FREE users or users whose subscription has expired.
 */
export const hasActivePaidSubscription = (user?: User | null): boolean => {
  if (!user) return false;
  const now = Date.now();

  if (Array.isArray(user.activeSubscriptions) && user.activeSubscriptions.length > 0) {
    const hasValidSub = user.activeSubscriptions.some((sub: any) => {
      if (!sub) return false;
      if (sub.tier === 'LIFETIME') return true;
      const exp = sub.endDate ? new Date(sub.endDate).getTime() : NaN;
      return !isNaN(exp) && exp > now;
    });
    if (hasValidSub) return true;
  }

  const level = (user.subscriptionLevel || '').toUpperCase();
  const tier = (user.subscriptionTier || '').toUpperCase();
  const hasPaidTier =
    Boolean(user.isPremium) ||
    level === 'BASIC' ||
    level === 'ULTRA' ||
    tier === 'LIFETIME';

  if (!hasPaidTier) return false;
  if (tier === 'LIFETIME') return true;

  if (user.subscriptionEndDate) {
    const endMs = new Date(user.subscriptionEndDate).getTime();
    if (!isNaN(endMs)) {
      return endMs > now;
    }
  }

  // Fallback when isPremium is true without an explicit expiry date
  return Boolean(user.isPremium && (level === 'BASIC' || level === 'ULTRA'));
};

/**
 * Checks whether sequential page reading rule is strictly enforced for a user.
 * Rule:
 * - Credit Mode ON (`studyMode === 'CREDIT'`): NEVER enforced (users study freely in any order).
 * - Admin / Sub-Admin: Always bypassed.
 * - Active Paid Subscribers (BASIC / ULTRA / LIFETIME not expired): NEVER enforced.
 * - Free users OR Expired subscription users (when Credit Mode is OFF): ALWAYS enforced.
 */
export const isSequentialReadingEnforced = (
  user?: User | null,
  settings?: SystemSettings | null
): boolean => {
  if (!user) return true;
  const isAdmin = user.role === 'ADMIN' || user.role === 'SUB_ADMIN';
  if (isAdmin) return false;

  // Credit Mode ON: no sequential lock
  if (user.studyMode === 'CREDIT') {
    return false;
  }

  // Active Subscription users are exempt from sequential flow locks
  if (hasActivePaidSubscription(user)) {
    return false;
  }

  // Free users & expired subscription users in Without-Credit mode
  if (settings?.enforceSequentialPages === false) {
    return false;
  }
  return true;
};

/**
 * Flashcard card-count limit per tier:
 * - FREE (or expired subscription): 10 cards
 * - BASIC (active): 30 cards
 * - ULTRA (active) or Admin: All cards (Infinity)
 */
export const FREE_FLASHCARD_LIMIT = 10;
export const BASIC_FLASHCARD_LIMIT = 30;

export const getFlashcardTierLimit = (user?: User | null): number => {
  if (!user) return FREE_FLASHCARD_LIMIT;
  if (user.role === 'ADMIN' || user.role === 'SUB_ADMIN') return Infinity;
  if (!hasActivePaidSubscription(user)) return FREE_FLASHCARD_LIMIT;

  const level = (user.subscriptionLevel || '').toUpperCase();
  if (level === 'ULTRA') return Infinity;
  if (level === 'BASIC') return BASIC_FLASHCARD_LIMIT;
  return FREE_FLASHCARD_LIMIT;
};

/**
 * Rule: Har user ko har subject ka 1st lesson 100% FREE milega (all features unlocked).
 */
export const isFirstLessonOfSubject = (
  entry?: any,
  allNotes?: any[]
): boolean => {
  if (!entry) return false;
  if (entry.isSampleLesson) return true;
  if (entry.chapterIndex === 0 || entry.lessonIndex === 0) return true;

  if (Array.isArray(allNotes) && allNotes.length > 0) {
    const sub = (entry.subject || '').trim().toLowerCase();
    const book = (entry.bookName || '').trim().toLowerCase();
    const classLvl = (entry.classLevel || '').trim().toLowerCase();

    const sameSubNotes = allNotes.filter((n: any) => {
      if ((n.subject || '').trim().toLowerCase() !== sub) return false;
      if (book && (n.bookName || '').trim().toLowerCase() !== book) return false;
      if (classLvl && (n.classLevel || '').trim().toLowerCase() !== classLvl) return false;
      return true;
    });

    if (sameSubNotes.length > 0 && sameSubNotes[0].id === entry.id) {
      return true;
    }
  }

  return false;
};

export type SequentialStep =
  | 'READING'
  | 'FLASHCARD'
  | 'WRITE_OR_PDF'
  | 'MCQ'
  | 'MEDIA'
  | 'COMPLETED';

export const SEQUENTIAL_STEPS: { step: SequentialStep; title: string; short: string; emoji: string }[] = [
  { step: 'READING',      title: 'Study (Required Reading Time)',           short: 'Study',        emoji: '📖' },
  { step: 'FLASHCARD',    title: 'Active Recall (Flashcards)',              short: 'Flashcard',    emoji: '🃏' },
  { step: 'WRITE_OR_PDF', title: 'Write Mode / PDF Notes (Ya Skip Karein)', short: 'Write / PDF',  emoji: '✍️' },
  { step: 'MCQ',          title: 'MCQ Practice (Questions Solve Karein)',   short: 'MCQ',          emoji: '🧠' },
  { step: 'MEDIA',        title: 'Video / Audio (Ya Skip Karein)',          short: 'Video / Audio',emoji: '🎬' },
];

