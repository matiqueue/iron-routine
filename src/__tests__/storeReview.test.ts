import { describe, expect, it } from 'vitest';
import { shouldTriggerStoreReview } from '../utils/storeReviewPolicy';

describe('shouldTriggerStoreReview', () => {
  const now = 1_800_000_000_000;
  const day = 24 * 60 * 60 * 1000;

  it('does not prompt before 3 workouts (unless 2 workouts + new PR)', () => {
    expect(
      shouldTriggerStoreReview({ totalWorkouts: 1, hasNewPR: true, meta: { promptTimestamps: [] }, nowMs: now })
    ).toBe(false);
    expect(
      shouldTriggerStoreReview({ totalWorkouts: 2, hasNewPR: false, meta: { promptTimestamps: [] }, nowMs: now })
    ).toBe(false);
    expect(
      shouldTriggerStoreReview({ totalWorkouts: 2, hasNewPR: true, meta: { promptTimestamps: [] }, nowMs: now })
    ).toBe(true);
    expect(
      shouldTriggerStoreReview({ totalWorkouts: 3, hasNewPR: false, meta: { promptTimestamps: [] }, nowMs: now })
    ).toBe(true);
  });

  it('enforces 90-day cooldown and max 2 prompts per year', () => {
    expect(
      shouldTriggerStoreReview({
        totalWorkouts: 10,
        meta: { promptTimestamps: [now - 30 * day] },
        nowMs: now,
      })
    ).toBe(false);
    expect(
      shouldTriggerStoreReview({
        totalWorkouts: 10,
        meta: { promptTimestamps: [now - 95 * day] },
        nowMs: now,
      })
    ).toBe(true);
    expect(
      shouldTriggerStoreReview({
        totalWorkouts: 10,
        meta: { promptTimestamps: [now - 200 * day, now - 100 * day] },
        nowMs: now,
      })
    ).toBe(false);
  });
});
