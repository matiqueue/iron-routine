export const STORE_REVIEW_COOLDOWN_MS = 90 * 24 * 60 * 60 * 1000; // 90 days
export const STORE_REVIEW_YEAR_MS = 365 * 24 * 60 * 60 * 1000;
export const STORE_REVIEW_MAX_PROMPTS_PER_YEAR = 2;

export interface StoreReviewMeta {
  promptTimestamps: number[];
}

export function shouldTriggerStoreReview(params: {
  totalWorkouts: number;
  hasNewPR?: boolean;
  meta: StoreReviewMeta;
  nowMs?: number;
}): boolean {
  const now = params.nowMs ?? Date.now();
  const eligibleMilestone =
    params.totalWorkouts >= 3 || (params.totalWorkouts >= 2 && Boolean(params.hasNewPR));
  if (!eligibleMilestone) return false;

  const recentYearPrompts = (params.meta.promptTimestamps || []).filter(
    (ts) => typeof ts === 'number' && now - ts < STORE_REVIEW_YEAR_MS
  );
  if (recentYearPrompts.length >= STORE_REVIEW_MAX_PROMPTS_PER_YEAR) return false;

  const lastPrompt = recentYearPrompts.length > 0 ? Math.max(...recentYearPrompts) : 0;
  if (lastPrompt > 0 && now - lastPrompt < STORE_REVIEW_COOLDOWN_MS) return false;

  return true;
}
