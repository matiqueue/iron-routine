import { Linking, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as StoreReview from 'expo-store-review';
import { APP_STORE_REVIEW_URL, PLAY_STORE_URL } from '../config/env';
import {
  shouldTriggerStoreReview,
  STORE_REVIEW_YEAR_MS,
  StoreReviewMeta,
} from '../utils/storeReviewPolicy';

export { shouldTriggerStoreReview, StoreReviewMeta };

const STORE_REVIEW_META_KEY = '@iron_routine:store_review_meta_v1';
const YEAR_MS = STORE_REVIEW_YEAR_MS;

async function loadMeta(): Promise<StoreReviewMeta> {
  try {
    const raw = await AsyncStorage.getItem(STORE_REVIEW_META_KEY);
    if (!raw) return { promptTimestamps: [] };
    const parsed = JSON.parse(raw);
    return {
      promptTimestamps: Array.isArray(parsed?.promptTimestamps) ? parsed.promptTimestamps : [],
    };
  } catch {
    return { promptTimestamps: [] };
  }
}

async function saveMeta(meta: StoreReviewMeta): Promise<void> {
  try {
    await AsyncStorage.setItem(STORE_REVIEW_META_KEY, JSON.stringify(meta));
  } catch {}
}

/**
 * Respectfully triggers the native iOS SKStoreReviewController / Android In-App Review sheet
 * only after a positive training milestone (3+ completed workouts or a new PR after 2+ workouts),
 * with a strict 90-day cooldown and max 2 prompts per year.
 */
export async function maybePromptForStoreReview(params: {
  totalWorkouts: number;
  hasNewPR?: boolean;
}): Promise<boolean> {
  try {
    const available = await StoreReview.isAvailableAsync();
    if (!available) return false;

    const meta = await loadMeta();
    const now = Date.now();
    if (!shouldTriggerStoreReview({ ...params, meta, nowMs: now })) {
      return false;
    }

    await StoreReview.requestReview();
    const nextTimestamps = [...meta.promptTimestamps.filter((ts) => now - ts < YEAR_MS), now];
    await saveMeta({ promptTimestamps: nextTimestamps });
    return true;
  } catch {
    return false;
  }
}

/**
 * Explicit user-triggered "Rate Iron Routine" action from Settings.
 * Opens the direct App Store / Play Store review sheet (so it always responds visibly).
 */
export async function openStoreReviewManually(): Promise<void> {
  try {
    if (Platform.OS === 'ios') {
      const canOpen = await Linking.canOpenURL(APP_STORE_REVIEW_URL);
      if (canOpen) {
        await Linking.openURL(APP_STORE_REVIEW_URL);
        return;
      }
    } else if (Platform.OS === 'android') {
      const canOpen = await Linking.canOpenURL(PLAY_STORE_URL);
      if (canOpen) {
        await Linking.openURL(PLAY_STORE_URL);
        return;
      }
    }
    if (await StoreReview.isAvailableAsync()) {
      await StoreReview.requestReview();
    }
  } catch {}
}
