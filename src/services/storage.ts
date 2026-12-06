import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocalDateKey, getLocalDateKeyOffset, parseLocalDateKey } from '../utils/localDate';
import { estimateWorkoutCalories } from '../utils/exerciseCalories';
import type {
  DayPlan,
  Exercise,
  MuscleVolumeStat,
  NewPRHighlight,
  PlanTemplateKey,
  ProfileBackupPayload,
  SessionExerciseConfig,
  WorkoutPlan,
} from '../types/workout';
import type { LocalDeviceSeedConfig } from '../data/localSeed.template';
import { LOCAL_DEVICE_SEED } from '../data/localSeed';
import {
  buildPlanDaysFromTemplate,
  cloneDays,
  EXERCISE_ID_ALIASES,
  MUSCLE_CATEGORY_META,
  MUSCLE_LABELS,
  normalizeDayPlan,
  resolveCanonicalExerciseId,
} from '../data/exerciseLibrary';
import {
  DayProgress,
  MuscleCategory,
  PRRecord,
  SetEntry,
  UserProfile,
  WeightEntry,
  WorkoutHistoryEntry,
} from '../types/workout';
import { generateRandomNickname, isValidNickname, normalizeNickname } from '../utils/nickname';
import { getStoredLanguageSync } from './languageStore';
import { getTranslatedDay, PLAN_MODE_LOCALE, translateText } from '../i18n/translations';
import { triggerNotificationHaptic, triggerSelectionHaptic } from './haptics';
import { getAppSettings, resetAppSettings, updateAppSettings } from './settings';

const STORAGE_KEYS = {
  PROFILES: '@iron_routine_profiles',
  ACTIVE_PROFILE_ID: '@iron_routine_active_profile_id',
  PR_RECORDS_PREFIX: '@iron_routine_prs_',
  WEEK_PREFIX: '@iron_routine_week_',
  HISTORY_PREFIX: '@iron_routine_history_',
  WEIGHT_PREFIX: '@iron_routine_weight_',
  PLANS_PREFIX: '@iron_routine_plans_',
  ACTIVE_PLAN_PREFIX: '@iron_routine_active_plan_',
  CUSTOM_EXERCISES: '@iron_routine_custom_exercises',
  FAVORITE_EXERCISES: '@iron_routine_favorite_exercises',
  LOCAL_SEED_VERSION: '@iron_routine_local_seed_version',
};

// Serializes read-modify-write AsyncStorage cycles per key so rapid typing / toggles never race.
const storageWriteQueues = new Map<string, Promise<unknown>>();

function enqueueStorageWrite<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = storageWriteQueues.get(key) || Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  const tracked = next.finally(() => {
    if (storageWriteQueues.get(key) === tracked) {
      storageWriteQueues.delete(key);
    }
  });
  storageWriteQueues.set(key, tracked);
  return next;
}

function normalizeWorkoutPlan(plan: WorkoutPlan): WorkoutPlan {
  return {
    ...plan,
    days: (plan.days || []).map(normalizeDayPlan),
  };
}

async function clearProfileDataKeys(profileId: string): Promise<void> {
  const allKeys = await AsyncStorage.getAllKeys();
  const keysToRemove = allKeys.filter(
    (k) =>
      k === `${STORAGE_KEYS.PR_RECORDS_PREFIX}${profileId}` ||
      k.startsWith(`${STORAGE_KEYS.PR_RECORDS_PREFIX}${profileId}_`) ||
      k === `${STORAGE_KEYS.HISTORY_PREFIX}${profileId}` ||
      k === `${STORAGE_KEYS.WEIGHT_PREFIX}${profileId}` ||
      k === `${STORAGE_KEYS.PLANS_PREFIX}${profileId}` ||
      k === `${STORAGE_KEYS.ACTIVE_PLAN_PREFIX}${profileId}` ||
      k.startsWith(`${STORAGE_KEYS.WEEK_PREFIX}${profileId}_`)
  );
  if (keysToRemove.length > 0) {
    await Promise.all(keysToRemove.map((k) => AsyncStorage.removeItem(k)));
  }
}

async function applyLocalDeviceSeedIfNeeded(): Promise<void> {
  if (!LOCAL_DEVICE_SEED) return;

  try {
    const appliedVersion = await AsyncStorage.getItem(STORAGE_KEYS.LOCAL_SEED_VERSION);
    if (appliedVersion === LOCAL_DEVICE_SEED.seedVersion) return;

    const rawProfiles = await AsyncStorage.getItem(STORAGE_KEYS.PROFILES);
    let profiles: UserProfile[] = rawProfiles ? JSON.parse(rawProfiles) : [];
    if (!Array.isArray(profiles)) profiles = [];

    if (LOCAL_DEVICE_SEED.replaceExampleProfiles) {
      const exampleIds = profiles
        .filter((p) => p.id === 'szymon_goral' || p.isOwner)
        .map((p) => p.id);
      for (const exId of exampleIds) {
        if (exId !== LOCAL_DEVICE_SEED.profile.id) {
          await clearProfileDataKeys(exId);
        }
      }
      profiles = profiles.filter((p) => p.id !== 'szymon_goral' && !p.isOwner);
    }

    const seededProfile = { ...LOCAL_DEVICE_SEED.profile };
    const withoutTarget = profiles.filter((p) => p.id !== seededProfile.id);
    const nextProfiles = [seededProfile, ...withoutTarget];

    await AsyncStorage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(nextProfiles));
    await AsyncStorage.setItem(STORAGE_KEYS.ACTIVE_PROFILE_ID, seededProfile.id);
    const normalizedPlans = LOCAL_DEVICE_SEED.plans.map(normalizeWorkoutPlan);
    await AsyncStorage.setItem(
      `${STORAGE_KEYS.PLANS_PREFIX}${seededProfile.id}`,
      JSON.stringify(normalizedPlans)
    );
    await AsyncStorage.setItem(
      `${STORAGE_KEYS.ACTIVE_PLAN_PREFIX}${seededProfile.id}`,
      LOCAL_DEVICE_SEED.activePlanId
    );
    if (Array.isArray(LOCAL_DEVICE_SEED.customExercises) && LOCAL_DEVICE_SEED.customExercises.length > 0) {
      const existingCustom = await getCustomExercises();
      const map = new Map<string, Exercise>();
      for (const item of existingCustom) map.set(item.id, item);
      for (const item of LOCAL_DEVICE_SEED.customExercises) map.set(item.id, { ...item, isCustom: true });
      await AsyncStorage.setItem(STORAGE_KEYS.CUSTOM_EXERCISES, JSON.stringify(Array.from(map.values())));
    }
    if (LOCAL_DEVICE_SEED.settings) {
      await updateAppSettings(LOCAL_DEVICE_SEED.settings);
    }
    if (seededProfile.weight && seededProfile.weight > 0) {
      const weightRaw = await AsyncStorage.getItem(
        `${STORAGE_KEYS.WEIGHT_PREFIX}${seededProfile.id}`
      );
      if (!weightRaw) {
        await AsyncStorage.setItem(
          `${STORAGE_KEYS.WEIGHT_PREFIX}${seededProfile.id}`,
          JSON.stringify([
            {
              id: `initial_weight_${seededProfile.id}`,
              date: getLocalDateKey(),
              weight: seededProfile.weight,
              note: translateText(getStoredLanguageSync(), 'initialMeasurementNote'),
            } satisfies WeightEntry,
          ])
        );
      }
    }
    if (LOCAL_DEVICE_SEED.prRecords) {
      await Promise.all(
        Object.entries(LOCAL_DEVICE_SEED.prRecords).map(([exId, records]) => {
          const cid = resolveCanonicalExerciseId(exId);
          return AsyncStorage.setItem(
            `${STORAGE_KEYS.PR_RECORDS_PREFIX}${seededProfile.id}_${cid}`,
            JSON.stringify(records.map((r) => ({ ...r, exerciseId: cid })))
          );
        })
      );
    }
    await AsyncStorage.setItem(STORAGE_KEYS.LOCAL_SEED_VERSION, LOCAL_DEVICE_SEED.seedVersion);
  } catch (e) {
    console.warn('Local device seed failed:', e);
  }
}

// ==================== PROFILE MANAGEMENT ====================

let cloudAutoSyncTrigger: ((profileId?: string) => void) | null = null;

export function registerCloudAutoSyncTrigger(fn: (profileId?: string) => void): void {
  cloudAutoSyncTrigger = fn;
}

function notifyCloudAutoSync(profileId?: string): void {
  if (cloudAutoSyncTrigger) {
    cloudAutoSyncTrigger(profileId);
  }
}

export async function getProfiles(): Promise<UserProfile[]> {
  try {
    await applyLocalDeviceSeedIfNeeded();
    const raw = await AsyncStorage.getItem(STORAGE_KEYS.PROFILES);
    if (!raw) return [];
    const parsed: UserProfile[] = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function getActiveProfile(): Promise<UserProfile | null> {
  try {
    const profiles = await getProfiles();
    if (profiles.length === 0) return null;
    const activeId = await AsyncStorage.getItem(STORAGE_KEYS.ACTIVE_PROFILE_ID);
    const found = profiles.find((p) => p.id === activeId);
    return found || profiles[0];
  } catch {
    return null;
  }
}

async function resolveProfileId(profileId?: string): Promise<string | null> {
  if (profileId) return profileId;
  const active = await getActiveProfile();
  return active?.id || null;
}

export async function setActiveProfileId(profileId: string): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEYS.ACTIVE_PROFILE_ID, profileId);
    triggerSelectionHaptic();
  } catch (error) {
    console.error('Error setting active profile:', error);
  }
}

export async function createProfile(
  name: string,
  options?: {
    nickname?: string;
    gender?: 'male' | 'female';
    height?: number;
    weight?: number;
    avatarUrl?: string | null;
    templateKey?: Exclude<PlanTemplateKey, 'clone_current'>;
    customDays?: DayPlan[];
    cloudUserId?: string;
    cloudProvider?: 'apple' | 'google';
    cloudEmail?: string;
  }
): Promise<UserProfile> {
  try {
    const profiles = await getProfiles();
    const colors = ['#CCFF00', '#38BDF8', '#F59E0B', '#A855F7', '#10B981', '#F43F5E'];
    const randomColor = colors[profiles.length % colors.length];

    const parsedHeight =
      options?.height && options.height > 0 ? Math.round(options.height) : undefined;
    const parsedWeight =
      options?.weight && options.weight > 0 ? Math.round(options.weight * 10) / 10 : undefined;

    const lang = getStoredLanguageSync();
    const displayName = name.trim() || translateText(lang, 'defaultProfileName');
    const normalizedNick = normalizeNickname(options?.nickname || '');
    const finalNickname = isValidNickname(normalizedNick)
      ? normalizedNick
      : generateRandomNickname(displayName);
    const createdIso = new Date().toISOString();

    const newProfile: UserProfile = {
      id: 'profile_' + Date.now(),
      name: displayName,
      nickname: finalNickname,
      nicknameUpdatedAt: createdIso,
      showActivityToFriends: true,
      createdAt: createdIso,
      avatarColor: randomColor,
      avatarUrl: options?.avatarUrl ?? null,
      gender: options?.gender || 'male',
      height: parsedHeight,
      weight: parsedWeight,
      cloudUserId: options?.cloudUserId,
      cloudProvider: options?.cloudProvider,
      cloudEmail: options?.cloudEmail,
    };

    const updated = [...profiles, newProfile];
    await AsyncStorage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(updated));
    await AsyncStorage.setItem(STORAGE_KEYS.ACTIVE_PROFILE_ID, newProfile.id);

    if (parsedWeight) {
      const initialWeight: WeightEntry = {
        id: 'initial_weight_' + Date.now(),
        date: getLocalDateKey(),
        weight: parsedWeight,
        note: translateText(lang, 'initialMeasurementNote'),
      };
      await AsyncStorage.setItem(
        `${STORAGE_KEYS.WEIGHT_PREFIX}${newProfile.id}`,
        JSON.stringify([initialWeight])
      );
    }

    const templateKey = options?.templateKey || 'blank';
    const templateLabelMap: Record<Exclude<PlanTemplateKey, 'clone_current'>, { name: string; subtitle: string }> = {
      blank: {
        name: translateText(lang, 'defaultPlanName'),
        subtitle: translateText(lang, 'blankPlanSubtitle'),
      },
      fbw3: {
        name: translateText(lang, 'fbw3PlanName'),
        subtitle: translateText(lang, 'fbw3PlanSubtitle'),
      },
      upper_lower: {
        name: translateText(lang, 'upperLowerPlanName'),
        subtitle: translateText(lang, 'upperLowerPlanSubtitle'),
      },
      ppl: {
        name: 'Push / Pull / Legs',
        subtitle: (PLAN_MODE_LOCALE[lang] || PLAN_MODE_LOCALE.pl).ppl.subtitle,
      },
      split4: {
        name: translateText(lang, 'split4PlanName'),
        subtitle: translateText(lang, 'split4PlanSubtitle'),
      },
    };
    const meta = templateLabelMap[templateKey] || templateLabelMap.fbw3;
    const nowIso = new Date().toISOString();
    const days =
      options?.customDays && options.customDays.length > 0
        ? cloneDays(options.customDays)
        : buildPlanDaysFromTemplate(templateKey, undefined, lang);
    const starterPlan: WorkoutPlan = {
      id: `plan_${templateKey}_${Date.now()}`,
      name: meta.name,
      subtitle: meta.subtitle,
      days,
      isDefault: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await AsyncStorage.setItem(
      `${STORAGE_KEYS.PLANS_PREFIX}${newProfile.id}`,
      JSON.stringify([starterPlan])
    );
    await AsyncStorage.setItem(`${STORAGE_KEYS.ACTIVE_PLAN_PREFIX}${newProfile.id}`, starterPlan.id);

    triggerNotificationHaptic('success');
    return newProfile;
  } catch (error) {
    console.error('Error creating profile:', error);
    throw error;
  }
}

export async function updateProfile(
  profileId: string,
  updates: {
    name?: string;
    nickname?: string;
    nicknameUpdatedAt?: string;
    statusNote?: string;
    showActivityToFriends?: boolean;
    avatarUrl?: string | null;
    gender?: 'male' | 'female';
    height?: number;
    weight?: number;
    cloudUserId?: string;
    cloudProvider?: 'apple' | 'google';
    cloudEmail?: string;
    lastCloudSyncAt?: string;
  },
  options?: { skipCloudSync?: boolean }
): Promise<UserProfile> {
  const profiles = await getProfiles();
  const target = profiles.find((p) => p.id === profileId);
  if (!target) throw new Error(translateText(getStoredLanguageSync(), 'errProfileNotFound'));

  if (updates.name !== undefined && updates.name.trim()) {
    target.name = updates.name.trim();
  }
  if (updates.nickname !== undefined) {
    const cleanNick = normalizeNickname(updates.nickname);
    if (isValidNickname(cleanNick) && cleanNick !== target.nickname) {
      target.nickname = cleanNick;
      target.nicknameUpdatedAt = updates.nicknameUpdatedAt || new Date().toISOString();
    }
  } else if (updates.nicknameUpdatedAt !== undefined) {
    target.nicknameUpdatedAt = updates.nicknameUpdatedAt;
  }
  if (updates.statusNote !== undefined) {
    target.statusNote = updates.statusNote.trim() || undefined;
  }
  if (updates.showActivityToFriends !== undefined) {
    target.showActivityToFriends = updates.showActivityToFriends;
  }
  if (updates.avatarUrl !== undefined) {
    target.avatarUrl = updates.avatarUrl || null;
  }
  if (updates.gender !== undefined) {
    target.gender = updates.gender;
  }
  if (updates.height !== undefined && updates.height > 0) {
    target.height = Math.round(updates.height);
  }
  if (updates.weight !== undefined && updates.weight > 0) {
    target.weight = Math.round(updates.weight * 10) / 10;
  }
  if (updates.cloudUserId !== undefined) {
    target.cloudUserId = updates.cloudUserId || undefined;
  }
  if (updates.cloudProvider !== undefined) {
    target.cloudProvider = updates.cloudProvider || undefined;
  }
  if (updates.cloudEmail !== undefined) {
    target.cloudEmail = updates.cloudEmail || undefined;
  }
  if (updates.lastCloudSyncAt !== undefined) {
    target.lastCloudSyncAt = updates.lastCloudSyncAt || undefined;
  }

  await AsyncStorage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(profiles));
  if (!options?.skipCloudSync) {
    notifyCloudAutoSync(profileId);
  }
  return target;
}

export async function deleteProfile(profileId: string): Promise<UserProfile | null> {
  const profiles = await getProfiles();
  const remaining = profiles.filter((p) => p.id !== profileId);
  await AsyncStorage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(remaining));
  await clearProfileDataKeys(profileId);

  if (remaining.length === 0) {
    await AsyncStorage.removeItem(STORAGE_KEYS.ACTIVE_PROFILE_ID);
    return null;
  }

  const active = await getActiveProfile();
  if (!active || active.id === profileId) {
    const fallback = remaining[0];
    await setActiveProfileId(fallback.id);
    return fallback;
  }
  return active;
}

// ==================== 1RM & PROGRESS TRACKER (MERITUM) ====================

// Epley formula for estimated 1 Rep Max
export function calculate1RM(weight: number, reps: number): number {
  if (reps <= 0 || weight <= 0) return 0;
  if (reps === 1) return Math.round(weight * 10) / 10;
  // Formula: 1RM = weight * (1 + reps / 30)
  return Math.round(weight * (1 + reps / 30) * 10) / 10;
}

export async function getExerciseHistory(
  exerciseId: string,
  profileId?: string
): Promise<PRRecord[]> {
  try {
    const pid = await resolveProfileId(profileId);
    if (!pid) return [];
    const canonicalId = resolveCanonicalExerciseId(exerciseId);

    const aliasIds = Object.entries(EXERCISE_ID_ALIASES)
      .filter(([, target]) => target === canonicalId)
      .map(([alias]) => alias);
    const keysToCheck = Array.from(new Set([canonicalId, exerciseId, ...aliasIds]));

    const combined: PRRecord[] = [];
    const seenRecordIds = new Set<string>();

    await Promise.all(
      keysToCheck.map(async (keySuffix) => {
        const raw = await AsyncStorage.getItem(
          `${STORAGE_KEYS.PR_RECORDS_PREFIX}${pid}_${keySuffix}`
        );
        if (!raw) return;
        const list: PRRecord[] = JSON.parse(raw);
        for (const rec of list) {
          if (!rec || seenRecordIds.has(rec.id)) continue;
          seenRecordIds.add(rec.id);
          combined.push({ ...rec, exerciseId: canonicalId });
        }
      })
    );

    return combined.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  } catch {
    return [];
  }
}

export async function getAllBestPRs(
  profileId?: string
): Promise<{ [exerciseId: string]: PRRecord }> {
  try {
    const pid = await resolveProfileId(profileId);
    if (!pid) return {};
    const keys = await AsyncStorage.getAllKeys();
    const prefix = `${STORAGE_KEYS.PR_RECORDS_PREFIX}${pid}_`;
    const exerciseKeys = keys.filter((k) => k.startsWith(prefix));

    if (exerciseKeys.length === 0) return {};

    const result: { [exId: string]: PRRecord } = {};

    await Promise.all(
      exerciseKeys.map(async (key) => {
        const value = await AsyncStorage.getItem(key);
        if (value) {
          const rawExId = key.replace(prefix, '');
          const cid = resolveCanonicalExerciseId(rawExId);
          const records: PRRecord[] = JSON.parse(value);
          if (records.length > 0) {
            const bestForBucket = [...records].sort((a, b) => b.estimated1RM - a.estimated1RM)[0];
            if (!result[cid] || bestForBucket.estimated1RM > result[cid].estimated1RM) {
              result[cid] = { ...bestForBucket, exerciseId: cid };
            }
          }
        }
      })
    );

    return result;
  } catch {
    return {};
  }
}

export async function addPRRecord(
  exerciseId: string,
  exerciseName: string,
  category: MuscleCategory,
  weight: number,
  reps: number,
  note?: string,
  profileId?: string
): Promise<PRRecord> {
  try {
    const pid = await resolveProfileId(profileId);
    if (!pid) throw new Error('Brak aktywnego profilu.');
    const cid = resolveCanonicalExerciseId(exerciseId, exerciseName);
    const storageKey = `${STORAGE_KEYS.PR_RECORDS_PREFIX}${pid}_${cid}`;
    return enqueueStorageWrite(storageKey, async () => {
      const raw = await AsyncStorage.getItem(storageKey);
      const history: PRRecord[] = raw ? JSON.parse(raw) : [];

      const newRecord: PRRecord = {
        id: 'pr_' + Date.now(),
        exerciseId: cid,
        exerciseName,
        category,
        weight,
        reps,
        estimated1RM: calculate1RM(weight, reps),
        date: new Date().toISOString(),
        note: note?.trim(),
      };

      history.unshift(newRecord);
      await AsyncStorage.setItem(storageKey, JSON.stringify(history));
      triggerNotificationHaptic('success');
      notifyCloudAutoSync(pid);
      return newRecord;
    });
  } catch (error) {
    console.error('Error saving PR record:', error);
    throw error;
  }
}

export async function deletePRRecord(
  recordId: string,
  exerciseId: string,
  profileId?: string
): Promise<void> {
  try {
    const pid = await resolveProfileId(profileId);
    if (!pid) return;
    const cid = resolveCanonicalExerciseId(exerciseId);
    const aliasIds = Object.entries(EXERCISE_ID_ALIASES)
      .filter(([, target]) => target === cid)
      .map(([alias]) => alias);
    const candidates = Array.from(new Set([cid, exerciseId, ...aliasIds]));

    await Promise.all(
      candidates.map(async (suffix) => {
        const storageKey = `${STORAGE_KEYS.PR_RECORDS_PREFIX}${pid}_${suffix}`;
        const raw = await AsyncStorage.getItem(storageKey);
        if (!raw) return;
        const history: PRRecord[] = JSON.parse(raw);
        const filtered = history.filter((r) => r.id !== recordId);
        if (filtered.length !== history.length) {
          await AsyncStorage.setItem(storageKey, JSON.stringify(filtered));
        }
      })
    );
    notifyCloudAutoSync(pid);
  } catch (error) {
    console.error('Error deleting PR record:', error);
  }
}

// ==================== WORKOUTS & PROGRESS ====================

export function getMondayKey(date: Date = new Date()): string {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  return getLocalDateKey(d);
}

export function getTodayDayId(): string {
  const dayMap = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  return dayMap[new Date().getDay()];
}

export async function loadWeekProgressMap(
  weekKey: string = getMondayKey(),
  profileId?: string
): Promise<Record<string, DayProgress>> {
  try {
    const pid = await resolveProfileId(profileId);
    if (!pid) return {};
    const key = `${STORAGE_KEYS.WEEK_PREFIX}${pid}_${weekKey}`;
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export async function loadDayProgress(
  dayId: string,
  weekKey: string = getMondayKey(),
  profileId?: string
): Promise<DayProgress> {
  try {
    const pid = await resolveProfileId(profileId);
    if (!pid) return { sets: {} };
    const key = `${STORAGE_KEYS.WEEK_PREFIX}${pid}_${weekKey}`;
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return { sets: {} };
    const weekData = JSON.parse(raw);
    return weekData[dayId] || { sets: {} };
  } catch {
    return { sets: {} };
  }
}

export async function markWorkoutStarted(
  dayId: string,
  weekKey: string = getMondayKey(),
  profileId?: string
): Promise<DayProgress> {
  const pid = await resolveProfileId(profileId);
  if (!pid) return { sets: {} };
  const key = `${STORAGE_KEYS.WEEK_PREFIX}${pid}_${weekKey}`;
  return enqueueStorageWrite(key, async () => {
    const raw = await AsyncStorage.getItem(key);
    const weekData = raw ? JSON.parse(raw) : {};
    if (!weekData[dayId]) weekData[dayId] = { sets: {} };
    if (!weekData[dayId].startedAt || weekData[dayId].finishedAt) {
      weekData[dayId].startedAt = new Date().toISOString();
      delete weekData[dayId].finishedAt;
      await AsyncStorage.setItem(key, JSON.stringify(weekData));
    }
    return weekData[dayId];
  });
}

export async function saveSetEntry(
  dayId: string,
  exerciseId: string,
  setIndex: number,
  entry: Partial<SetEntry>,
  weekKey: string = getMondayKey(),
  profileId?: string
): Promise<DayProgress> {
  try {
    const pid = await resolveProfileId(profileId);
    if (!pid) throw new Error('Brak aktywnego profilu.');
    const key = `${STORAGE_KEYS.WEEK_PREFIX}${pid}_${weekKey}`;
    return enqueueStorageWrite(key, async () => {
      const raw = await AsyncStorage.getItem(key);
      const weekData = raw ? JSON.parse(raw) : {};

      if (!weekData[dayId]) weekData[dayId] = { sets: {} };
      if (!weekData[dayId].startedAt) weekData[dayId].startedAt = new Date().toISOString();
      if (!weekData[dayId].sets[exerciseId]) weekData[dayId].sets[exerciseId] = {};

      const currentEntry: SetEntry = weekData[dayId].sets[exerciseId][setIndex] || {
        completed: false,
      };

      const updatedEntry: SetEntry = {
        ...currentEntry,
        ...entry,
      };

      weekData[dayId].sets[exerciseId][setIndex] = updatedEntry;
      await AsyncStorage.setItem(key, JSON.stringify(weekData));

      return weekData[dayId];
    });
  } catch (error) {
    console.error('Error saving set entry:', error);
    throw error;
  }
}

export async function saveBatchSetEntries(
  dayId: string,
  updates: Array<{ exerciseId: string; setIndex: number; entry: Partial<SetEntry> }>,
  weekKey: string = getMondayKey(),
  profileId?: string
): Promise<DayProgress> {
  const pid = await resolveProfileId(profileId);
  if (!pid) throw new Error('Brak aktywnego profilu.');
  const key = `${STORAGE_KEYS.WEEK_PREFIX}${pid}_${weekKey}`;
  return enqueueStorageWrite(key, async () => {
    const raw = await AsyncStorage.getItem(key);
    const weekData = raw ? JSON.parse(raw) : {};
    if (!weekData[dayId]) weekData[dayId] = { sets: {} };
    if (!weekData[dayId].startedAt) weekData[dayId].startedAt = new Date().toISOString();

    for (const u of updates) {
      if (!weekData[dayId].sets[u.exerciseId]) weekData[dayId].sets[u.exerciseId] = {};
      const existing: SetEntry = weekData[dayId].sets[u.exerciseId][u.setIndex] || {
        completed: false,
      };
      weekData[dayId].sets[u.exerciseId][u.setIndex] = { ...existing, ...u.entry };
    }

    await AsyncStorage.setItem(key, JSON.stringify(weekData));
    return weekData[dayId];
  });
}

export async function deleteSetEntry(
  dayId: string,
  exerciseId: string,
  setIndex: number,
  weekKey: string = getMondayKey(),
  profileId?: string
): Promise<DayProgress> {
  const pid = await resolveProfileId(profileId);
  if (!pid) return { sets: {} };
  const key = `${STORAGE_KEYS.WEEK_PREFIX}${pid}_${weekKey}`;
  return enqueueStorageWrite(key, async () => {
    const raw = await AsyncStorage.getItem(key);
    const weekData = raw ? JSON.parse(raw) : {};
    if (weekData[dayId]?.sets?.[exerciseId]?.[setIndex] !== undefined) {
      delete weekData[dayId].sets[exerciseId][setIndex];
      await AsyncStorage.setItem(key, JSON.stringify(weekData));
    }
    return weekData[dayId] || { sets: {} };
  });
}

export async function saveSessionExerciseConfig(
  dayId: string,
  sessionConfig: SessionExerciseConfig,
  weekKey: string = getMondayKey(),
  profileId?: string
): Promise<DayProgress> {
  const pid = await resolveProfileId(profileId);
  if (!pid) return { sets: {}, sessionConfig };
  const key = `${STORAGE_KEYS.WEEK_PREFIX}${pid}_${weekKey}`;
  return enqueueStorageWrite(key, async () => {
    const raw = await AsyncStorage.getItem(key);
    const weekData = raw ? JSON.parse(raw) : {};
    if (!weekData[dayId]) weekData[dayId] = { sets: {} };
    weekData[dayId].sessionConfig = sessionConfig;
    await AsyncStorage.setItem(key, JSON.stringify(weekData));
    return weekData[dayId];
  });
}

export async function resetDayProgress(
  dayId: string,
  weekKey: string = getMondayKey(),
  profileId?: string
): Promise<DayProgress> {
  try {
    const pid = await resolveProfileId(profileId);
    if (!pid) return { sets: {} };
    const key = `${STORAGE_KEYS.WEEK_PREFIX}${pid}_${weekKey}`;
    return enqueueStorageWrite(key, async () => {
      const raw = await AsyncStorage.getItem(key);
      const weekData = raw ? JSON.parse(raw) : {};

      if (weekData[dayId]) {
        delete weekData[dayId];
        await AsyncStorage.setItem(key, JSON.stringify(weekData));
      }
      return { sets: {} };
    });
  } catch {
    return { sets: {} };
  }
}

export async function markWorkoutCompleted(
  dayId: string,
  dayName: string,
  completedSets: number,
  totalSets: number,
  weekKey: string = getMondayKey(),
  profileId?: string,
  options?: {
    planId?: string;
    planName?: string;
    durationMinutes?: number;
    caloriesBurned?: number;
    healthExported?: boolean;
    bodyWeightKg?: number;
    exercises?: Exercise[];
    setsMap?: { [exId: string]: { [setIdx: string]: SetEntry } };
  }
): Promise<{
  totalVolumeKg: number;
  newPRs: NewPRHighlight[];
  caloriesBurned: number;
  startedAt?: string;
  completedAt: string;
}> {
  try {
    const pid = await resolveProfileId(profileId);
    const todayIso = new Date().toISOString();
    if (!pid) return { totalVolumeKg: 0, newPRs: [], caloriesBurned: 0, completedAt: todayIso };
    const key = `${STORAGE_KEYS.WEEK_PREFIX}${pid}_${weekKey}`;
    const persistedDayProgress = await enqueueStorageWrite(key, async () => {
      const raw = await AsyncStorage.getItem(key);
      const weekData = raw ? JSON.parse(raw) : {};
      if (!weekData[dayId]) weekData[dayId] = { sets: {} };
      weekData[dayId].finishedAt = todayIso;
      await AsyncStorage.setItem(key, JSON.stringify(weekData));
      return weekData[dayId] as DayProgress;
    });

    const rawSetsSource: { [exId: string]: { [setIdx: string]: SetEntry } } =
      options?.setsMap || persistedDayProgress?.sets || {};
    const activeIdsSet = options?.exercises?.length
      ? new Set(options.exercises.map((e) => e.id))
      : null;
    const setsSource: { [exId: string]: { [setIdx: string]: SetEntry } } = activeIdsSet
      ? Object.fromEntries(
          Object.entries(rawSetsSource).filter(([exId]) => activeIdsSet.has(exId))
        )
      : rawSetsSource;

    let totalVolumeKg = 0;
    const newPRs: NewPRHighlight[] = [];
    const currentBestPRs = await getAllBestPRs(pid);
    const exerciseSets: { [exerciseId: string]: number } = {};

    for (const [exId, setEntries] of Object.entries(setsSource)) {
      let bestExerciseWeight = 0;
      let bestExerciseReps = 0;
      let bestExercise1RM = 0;
      let exCompletedSetsCount = 0;

      for (const sEntry of Object.values(setEntries || {})) {
        if (!sEntry?.completed) continue;
        exCompletedSetsCount += 1;
        const w = parseFloat(String(sEntry.weight || '').replace(',', '.'));
        const r = parseInt(String(sEntry.reps || ''), 10);
        if (!isNaN(w) && w > 0 && !isNaN(r) && r > 0) {
          totalVolumeKg += w * r;
          const est = calculate1RM(w, r);
          if (est > bestExercise1RM) {
            bestExercise1RM = est;
            bestExerciseWeight = w;
            bestExerciseReps = r;
          }
        }
      }

      const matchedExMeta = options?.exercises?.find(
        (e) => e.id === exId || resolveCanonicalExerciseId(e.id, e.name) === resolveCanonicalExerciseId(exId)
      );
      const canonicalExId = resolveCanonicalExerciseId(exId, matchedExMeta?.name);

      if (exCompletedSetsCount > 0) {
        exerciseSets[canonicalExId] = (exerciseSets[canonicalExId] || 0) + exCompletedSetsCount;
      }

      if (bestExercise1RM > 0) {
        const prevBest = currentBestPRs[canonicalExId];
        if (!prevBest || bestExercise1RM > prevBest.estimated1RM) {
          if (matchedExMeta) {
            await addPRRecord(
              canonicalExId,
              matchedExMeta.name,
              matchedExMeta.category,
              bestExerciseWeight,
              bestExerciseReps,
              `Trening: ${dayName}`,
              pid
            );
            newPRs.push({
              exerciseId: canonicalExId,
              exerciseName: matchedExMeta.name,
              weight: bestExerciseWeight,
              reps: bestExerciseReps,
              estimated1RM: bestExercise1RM,
            });
          }
        }
      }
    }

    totalVolumeKg = Math.round(totalVolumeKg);
    const resolvedCalories =
      options?.caloriesBurned !== undefined
        ? Math.round(options.caloriesBurned)
        : estimateWorkoutCalories({
            exercises: options?.exercises || [],
            setsMap: setsSource,
            durationMinutes: options?.durationMinutes,
            bodyWeightKg: options?.bodyWeightKg,
          });

    // Save to profile history (use local date key so post-midnight sessions match local day!)
    const histKey = `${STORAGE_KEYS.HISTORY_PREFIX}${pid}`;
    const historyRaw = await AsyncStorage.getItem(histKey);
    const history: WorkoutHistoryEntry[] = historyRaw ? JSON.parse(historyRaw) : [];
    const dateStr = getLocalDateKey(new Date(todayIso));

    const existingIdx = history.findIndex((h) => h.date === dateStr && h.dayId === dayId);
    const entry: WorkoutHistoryEntry = {
      date: dateStr,
      dayId,
      dayName,
      planId: options?.planId,
      planName: options?.planName,
      completedSets,
      totalSets,
      durationMinutes: options?.durationMinutes,
      totalVolumeKg: totalVolumeKg > 0 ? totalVolumeKg : undefined,
      startedAt: persistedDayProgress?.startedAt,
      completedAt: todayIso,
      caloriesBurned: resolvedCalories > 0 ? resolvedCalories : undefined,
      healthExported: options?.healthExported || undefined,
      exerciseSets: Object.keys(exerciseSets).length > 0 ? exerciseSets : undefined,
    };

    if (existingIdx >= 0) {
      history[existingIdx] = entry;
    } else {
      history.unshift(entry);
    }

    await AsyncStorage.setItem(histKey, JSON.stringify(history.slice(0, 2000)));
    notifyCloudAutoSync(pid);
    return {
      totalVolumeKg,
      newPRs,
      caloriesBurned: resolvedCalories,
      startedAt: persistedDayProgress?.startedAt,
      completedAt: todayIso,
    };
  } catch (error) {
    console.error('Error marking workout completed:', error);
    return {
      totalVolumeKg: 0,
      newPRs: [],
      caloriesBurned: 0,
      completedAt: new Date().toISOString(),
    };
  }
}

export async function markWorkoutHistoryHealthExported(
  profileId: string,
  completedAt: string
): Promise<void> {
  try {
    const histKey = `${STORAGE_KEYS.HISTORY_PREFIX}${profileId}`;
    const historyRaw = await AsyncStorage.getItem(histKey);
    if (!historyRaw) return;
    const history: WorkoutHistoryEntry[] = JSON.parse(historyRaw);
    const idx = history.findIndex((h) => h.completedAt === completedAt);
    if (idx < 0) return;
    history[idx] = { ...history[idx], healthExported: true };
    await AsyncStorage.setItem(histKey, JSON.stringify(history));
  } catch {}
}

export async function getWorkoutStreak(profileId?: string): Promise<number> {
  try {
    const pid = await resolveProfileId(profileId);
    if (!pid) return 0;
    const histKey = `${STORAGE_KEYS.HISTORY_PREFIX}${pid}`;
    const raw = await AsyncStorage.getItem(histKey);
    if (!raw) return 0;
    const history: WorkoutHistoryEntry[] = JSON.parse(raw);
    if (history.length === 0) return 0;

    // Count consecutive local calendar workout days (timezone-safe via parseLocalDateKey)
    const uniqueDates = Array.from(new Set(history.map((h) => h.date)))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort()
      .reverse();
    if (uniqueDates.length === 0) return 0;

    const today = parseLocalDateKey(getLocalDateKey());
    const firstDate = parseLocalDateKey(uniqueDates[0]);
    const daysSinceLast = Math.round(
      (today.getTime() - firstDate.getTime()) / (1000 * 60 * 60 * 24)
    );
    if (daysSinceLast > 1 || daysSinceLast < -1) {
      return 0;
    }

    let streak = 1;
    let prevDate = firstDate;
    for (let i = 1; i < uniqueDates.length; i++) {
      const entryDate = parseLocalDateKey(uniqueDates[i]);
      const gapDays = Math.round(
        (prevDate.getTime() - entryDate.getTime()) / (1000 * 60 * 60 * 24)
      );
      if (gapDays === 1) {
        streak++;
        prevDate = entryDate;
      } else {
        break;
      }
    }
    return streak;
  } catch {
    return 0;
  }
}

export async function getLastExerciseMetrics(
  exerciseId: string,
  profileId?: string,
  exerciseName?: string
): Promise<{ weight?: string; reps?: string }> {
  try {
    const canonicalId = resolveCanonicalExerciseId(exerciseId, exerciseName);
    const history = await getExerciseHistory(canonicalId, profileId);
    if (history.length > 0) {
      return {
        weight: history[0].weight ? String(history[0].weight) : undefined,
        reps: history[0].reps ? String(history[0].reps) : undefined,
      };
    }
    return {};
  } catch {
    return {};
  }
}

// ==================== BODY WEIGHT & HEIGHT TRACKING ====================

export async function getWeightHistory(profileId?: string): Promise<WeightEntry[]> {
  try {
    const pid = await resolveProfileId(profileId);
    if (!pid) return [];
    const raw = await AsyncStorage.getItem(`${STORAGE_KEYS.WEIGHT_PREFIX}${pid}`);
    if (!raw) {
      const profiles = await getProfiles();
      const targetProfile = profiles.find((p) => p.id === pid);
      if (targetProfile?.weight && targetProfile.weight > 0) {
        const entry: WeightEntry = {
          id: `initial_weight_${pid}`,
          date: getLocalDateKey(),
          weight: targetProfile.weight,
          note: translateText(getStoredLanguageSync(), 'initialMeasurementNote'),
        };
        await AsyncStorage.setItem(
          `${STORAGE_KEYS.WEIGHT_PREFIX}${pid}`,
          JSON.stringify([entry])
        );
        return [entry];
      }
      return [];
    }
    const parsed: WeightEntry[] = JSON.parse(raw);
    return parsed.sort((a, b) => b.date.localeCompare(a.date));
  } catch {
    return [];
  }
}

export async function addWeightEntry(
  weight: number,
  date?: string,
  note?: string,
  profileId?: string
): Promise<WeightEntry> {
  const pid = await resolveProfileId(profileId);
  if (!pid) throw new Error('Brak aktywnego profilu.');
  const history = await getWeightHistory(pid);
  const entryDate = date || getLocalDateKey();

  // Check if today already has an entry - replace or add
  const existingIndex = history.findIndex((h) => h.date === entryDate);
  const newEntry: WeightEntry = {
    id: `weight_${Date.now()}`,
    date: entryDate,
    weight: Math.round(weight * 10) / 10,
    note,
  };

  if (existingIndex >= 0) {
    history[existingIndex] = newEntry;
  } else {
    history.unshift(newEntry);
  }

  const sorted = history.sort((a, b) => b.date.localeCompare(a.date));
  await AsyncStorage.setItem(`${STORAGE_KEYS.WEIGHT_PREFIX}${pid}`, JSON.stringify(sorted));

  // Sync active profile's weight with the chronologically newest weight entry
  try {
    const profiles = await getProfiles();
    const target = profiles.find((p) => p.id === pid);
    if (target && sorted[0]) {
      target.weight = sorted[0].weight;
      await AsyncStorage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(profiles));
    }
  } catch {}

  triggerNotificationHaptic('success');
  notifyCloudAutoSync(pid);

  return newEntry;
}

export async function deleteWeightEntry(id: string, profileId?: string): Promise<void> {
  const pid = await resolveProfileId(profileId);
  if (!pid) return;
  const history = await getWeightHistory(pid);
  const filtered = history
    .filter((h) => h.id !== id)
    .sort((a, b) => b.date.localeCompare(a.date));
  await AsyncStorage.setItem(`${STORAGE_KEYS.WEIGHT_PREFIX}${pid}`, JSON.stringify(filtered));
  try {
    const profiles = await getProfiles();
    const target = profiles.find((p) => p.id === pid);
    if (target && filtered[0]) {
      target.weight = filtered[0].weight;
      await AsyncStorage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(profiles));
    }
  } catch {}
  notifyCloudAutoSync(pid);
}

export async function updateProfileStats(
  profileId: string,
  height: number,
  weight: number
): Promise<UserProfile> {
  const profiles = await getProfiles();
  const profile = profiles.find((p) => p.id === profileId);
  if (!profile) throw new Error('Profile not found');

  profile.height = Math.round(height);
  profile.weight = Math.round(weight * 10) / 10;
  await AsyncStorage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(profiles));
  notifyCloudAutoSync(profileId);
  return profile;
}

// ==================== CREATINE & DETAILED PROGRESS TRACKING ====================

export interface CreatineDayEntry {
  date: string;
  dayLabel: string;
  dayNum: string;
  taken: boolean;
  isToday: boolean;
}

export interface WeightStatsSummary {
  current: number;
  start: number;
  diff: number;
  diffPercent: number;
  min: number;
  max: number;
  entries: WeightEntry[];
}

export interface ExerciseImprovement {
  id: string;
  name: string;
  category: string;
  currentWeight: number;
  previousWeight: number;
  diffWeight: number;
  percentImprovement: number;
  current1RM: number;
  previous1RM: number;
  diff1RM: number;
}

const DAY_INDEX_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

const SUPP_LOG_PREFIX = '@iron_routine:supp_day_log_';

export async function getSupplementDayTakenIds(
  dateStr: string = getLocalDateKey(),
  profileId?: string
): Promise<string[]> {
  try {
    const pid = await resolveProfileId(profileId);
    const raw = pid ? await AsyncStorage.getItem(`${SUPP_LOG_PREFIX}${pid}`) : null;
    const map: Record<string, string[]> = raw ? JSON.parse(raw) : {};
    if (Array.isArray(map[dateStr])) {
      return map[dateStr];
    }
    const legacy = await AsyncStorage.getItem(`@iron_routine_creatine_taken_${dateStr}`);
    if (legacy === 'true') {
      return ['__all__'];
    }
    return [];
  } catch {
    return [];
  }
}

export async function setSupplementDayTakenIds(
  ids: string[],
  dateStr: string = getLocalDateKey(),
  profileId?: string
): Promise<string[]> {
  const pid = await resolveProfileId(profileId);
  const cleanIds = Array.from(new Set(ids));
  if (pid) {
    try {
      const key = `${SUPP_LOG_PREFIX}${pid}`;
      const raw = await AsyncStorage.getItem(key);
      const map: Record<string, string[]> = raw ? JSON.parse(raw) : {};
      map[dateStr] = cleanIds;
      await AsyncStorage.setItem(key, JSON.stringify(map));
    } catch {}
  }
  await AsyncStorage.setItem(
    `@iron_routine_creatine_taken_${dateStr}`,
    cleanIds.length > 0 ? 'true' : 'false'
  );
  return cleanIds;
}

export async function getCreatineLog(
  daysCount: number = 7,
  profileId?: string
): Promise<CreatineDayEntry[]> {
  const result: CreatineDayEntry[] = [];
  const lang = getStoredLanguageSync();
  const today = new Date();
  const todayStr = getLocalDateKey(today);
  let profileMap: Record<string, string[]> = {};
  try {
    const pid = await resolveProfileId(profileId);
    if (pid) {
      const raw = await AsyncStorage.getItem(`${SUPP_LOG_PREFIX}${pid}`);
      if (raw) profileMap = JSON.parse(raw) || {};
    }
  } catch {}

  for (let i = daysCount - 1; i >= 0; i--) {
    const dateStr = getLocalDateKeyOffset(-i, today);
    const d = parseLocalDateKey(dateStr);
    const dayLabel = getTranslatedDay(DAY_INDEX_KEYS[d.getDay()], lang, true);
    const dayNum = String(d.getDate());
    const isToday = dateStr === todayStr;

    let taken = false;
    if (Array.isArray(profileMap[dateStr])) {
      taken = profileMap[dateStr].length > 0;
    } else {
      const val = await AsyncStorage.getItem(`@iron_routine_creatine_taken_${dateStr}`);
      taken = val === 'true';
    }

    result.push({
      date: dateStr,
      dayLabel,
      dayNum,
      taken,
      isToday,
    });
  }

  return result;
}

export async function toggleCreatineDay(
  dateStr: string,
  taken: boolean,
  profileId?: string
): Promise<void> {
  await setSupplementDayTakenIds(taken ? ['__all__'] : [], dateStr, profileId);
}

export async function getWeightStatsSummary(
  daysCount: number = 7,
  profileId?: string
): Promise<WeightStatsSummary> {
  const pid = await resolveProfileId(profileId);
  if (!pid) {
    return { current: 0, start: 0, diff: 0, diffPercent: 0, min: 0, max: 0, entries: [] };
  }
  const history = await getWeightHistory(pid);

  // Filter within daysCount using local date key
  const cutoffStr = getLocalDateKeyOffset(-daysCount);

  const filtered = history.filter((h) => h.date >= cutoffStr).reverse();

  const weights = filtered.map((e) => e.weight);
  const current = weights.length > 0 ? weights[weights.length - 1] : 0;
  const start = weights.length > 0 ? weights[0] : 0;
  const diff = Math.round((current - start) * 10) / 10;
  const diffPercent = start > 0 ? Math.round((diff / start) * 1000) / 10 : 0;
  const min = weights.length > 0 ? Math.min(...weights) : 0;
  const max = weights.length > 0 ? Math.max(...weights) : 0;

  return {
    current,
    start,
    diff,
    diffPercent,
    min,
    max,
    entries: filtered,
  };
}

export async function getExerciseImprovements(
  profileId?: string
): Promise<ExerciseImprovement[]> {
  const pid = await resolveProfileId(profileId);
  if (!pid) return [];
  const allPRs = await getAllBestPRs(pid);
  const results: ExerciseImprovement[] = [];

  for (const [exId, pr] of Object.entries(allPRs)) {
    const hist = await getExerciseHistory(exId, pid);
    if (hist.length >= 2) {
      const current = hist[0];
      const previous = hist[1];
      const diffWeight = Math.round((current.weight - previous.weight) * 10) / 10;
      const diff1RM = Math.round((current.estimated1RM - previous.estimated1RM) * 10) / 10;
      const percentImprovement =
        previous.weight > 0
          ? Math.round((diffWeight / previous.weight) * 1000) / 10
          : 0;

      results.push({
        id: exId,
        name: pr.exerciseName,
        category: pr.category,
        currentWeight: current.weight,
        previousWeight: previous.weight,
        diffWeight,
        percentImprovement,
        current1RM: current.estimated1RM,
        previous1RM: previous.estimated1RM,
        diff1RM,
      });
    } else if (hist.length === 1) {
      const cur = hist[0];
      results.push({
        id: exId,
        name: pr.exerciseName,
        category: pr.category,
        currentWeight: cur.weight,
        previousWeight: cur.weight,
        diffWeight: 0,
        percentImprovement: 0,
        current1RM: cur.estimated1RM,
        previous1RM: cur.estimated1RM,
        diff1RM: 0,
      });
    }
  }

  return results;
}

// ==================== MULTI-PLAN STORAGE PER PROFILE ====================

export async function getProfilePlans(profileId?: string): Promise<WorkoutPlan[]> {
  try {
    const pid = await resolveProfileId(profileId);
    if (!pid) return [];
    const key = `${STORAGE_KEYS.PLANS_PREFIX}${pid}`;
    const raw = await AsyncStorage.getItem(key);

    if (raw) {
      const parsed: WorkoutPlan[] = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map(normalizeWorkoutPlan);
      }
    }

    const lang = getStoredLanguageSync();
    const nowIso = new Date().toISOString();
    const initialPlan: WorkoutPlan = {
      id: `plan_blank_${pid}`,
      name: translateText(lang, 'defaultPlanName'),
      subtitle: translateText(lang, 'blankPlanSubtitle'),
      days: buildPlanDaysFromTemplate('blank', undefined, lang),
      isDefault: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const seeded = [initialPlan];
    await AsyncStorage.setItem(key, JSON.stringify(seeded));
    await AsyncStorage.setItem(`${STORAGE_KEYS.ACTIVE_PLAN_PREFIX}${pid}`, initialPlan.id);
    return seeded;
  } catch (e) {
    console.error('Error loading profile plans:', e);
    const lang = getStoredLanguageSync();
    const nowIso = new Date().toISOString();
    return [
      {
        id: 'fallback_plan',
        name: translateText(lang, 'defaultPlanName'),
        days: buildPlanDaysFromTemplate('blank', undefined, lang),
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];
  }
}

export async function getActivePlanId(profileId?: string): Promise<string> {
  const pid = await resolveProfileId(profileId);
  if (!pid) return '';
  const stored = await AsyncStorage.getItem(`${STORAGE_KEYS.ACTIVE_PLAN_PREFIX}${pid}`);
  if (stored) return stored;
  const plans = await getProfilePlans(pid);
  const firstId = plans[0]?.id || '';
  if (firstId) {
    await AsyncStorage.setItem(`${STORAGE_KEYS.ACTIVE_PLAN_PREFIX}${pid}`, firstId);
  }
  return firstId;
}

export async function setActivePlanId(planId: string, profileId?: string): Promise<void> {
  const pid = await resolveProfileId(profileId);
  if (!pid) return;
  await AsyncStorage.setItem(`${STORAGE_KEYS.ACTIVE_PLAN_PREFIX}${pid}`, planId);
  triggerSelectionHaptic();
}

export async function getActiveWorkoutPlan(profileId?: string): Promise<{
  plans: WorkoutPlan[];
  activePlan: WorkoutPlan | null;
  days: DayPlan[];
}> {
  const pid = await resolveProfileId(profileId);
  if (!pid) {
    return { plans: [], activePlan: null, days: buildPlanDaysFromTemplate('blank') };
  }
  const plans = await getProfilePlans(pid);
  const activeId = await AsyncStorage.getItem(`${STORAGE_KEYS.ACTIVE_PLAN_PREFIX}${pid}`);
  const activePlan = plans.find((p) => p.id === activeId) || plans[0] || null;

  if (activePlan && activePlan.id !== activeId) {
    await AsyncStorage.setItem(`${STORAGE_KEYS.ACTIVE_PLAN_PREFIX}${pid}`, activePlan.id);
  }

  return {
    plans,
    activePlan,
    days: activePlan ? activePlan.days : buildPlanDaysFromTemplate('blank'),
  };
}

export async function createWorkoutPlan(params: {
  name: string;
  subtitle?: string;
  templateKey: PlanTemplateKey;
  cloneFromDays?: DayPlan[];
  setActive?: boolean;
  profileId?: string;
}): Promise<WorkoutPlan> {
  const lang = getStoredLanguageSync();
  const pid = await resolveProfileId(params.profileId);
  if (!pid) throw new Error(translateText(lang, 'errNoActiveProfile'));
  const plans = await getProfilePlans(pid);
  const nowIso = new Date().toISOString();

  const days =
    params.templateKey === 'clone_current'
      ? cloneDays(
          params.cloneFromDays?.length
            ? params.cloneFromDays
            : buildPlanDaysFromTemplate('blank', undefined, lang)
        )
      : buildPlanDaysFromTemplate(params.templateKey, undefined, lang);

  const newPlan: WorkoutPlan = {
    id: `plan_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    name: params.name.trim() || translateText(lang, 'newTrainingPlanDefault'),
    subtitle: params.subtitle?.trim() || undefined,
    days,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const updated = [normalizeWorkoutPlan(newPlan), ...plans];
  await AsyncStorage.setItem(`${STORAGE_KEYS.PLANS_PREFIX}${pid}`, JSON.stringify(updated));

  if (params.setActive !== false) {
    await setActivePlanId(newPlan.id, pid);
  }

  triggerNotificationHaptic('success');
  notifyCloudAutoSync(pid);
  return newPlan;
}

export async function saveWorkoutPlan(
  updatedPlan: WorkoutPlan,
  profileId?: string
): Promise<WorkoutPlan[]> {
  const lang = getStoredLanguageSync();
  const pid = await resolveProfileId(profileId);
  if (!pid) throw new Error(translateText(lang, 'errNoActiveProfile'));
  const plans = await getProfilePlans(pid);
  const stamped: WorkoutPlan = normalizeWorkoutPlan({
    ...updatedPlan,
    updatedAt: new Date().toISOString(),
  });

  const next = plans.some((p) => p.id === stamped.id)
    ? plans.map((p) => (p.id === stamped.id ? stamped : p))
    : [stamped, ...plans];

  await AsyncStorage.setItem(`${STORAGE_KEYS.PLANS_PREFIX}${pid}`, JSON.stringify(next));
  notifyCloudAutoSync(pid);
  return next;
}

export async function updateDayInPlan(
  planId: string,
  updatedDay: DayPlan,
  profileId?: string
): Promise<WorkoutPlan> {
  const lang = getStoredLanguageSync();
  const pid = await resolveProfileId(profileId);
  if (!pid) throw new Error(translateText(lang, 'errNoActiveProfile'));
  const plans = await getProfilePlans(pid);
  const target = plans.find((p) => p.id === planId);
  if (!target) throw new Error(translateText(lang, 'errPlanNotFound'));

  const updatedPlan: WorkoutPlan = {
    ...target,
    days: target.days.map((d) => (d.id === updatedDay.id ? updatedDay : d)),
    updatedAt: new Date().toISOString(),
  };

  await saveWorkoutPlan(updatedPlan, pid);
  return updatedPlan;
}

export async function duplicateWorkoutPlan(
  planId: string,
  newName?: string,
  profileId?: string
): Promise<WorkoutPlan> {
  const lang = getStoredLanguageSync();
  const pid = await resolveProfileId(profileId);
  if (!pid) throw new Error(translateText(lang, 'errNoActiveProfile'));
  const plans = await getProfilePlans(pid);
  const source = plans.find((p) => p.id === planId);
  if (!source) throw new Error(translateText(lang, 'errSourcePlanNotFound'));

  return createWorkoutPlan({
    name: newName || `${source.name} (${translateText(lang, 'copySuffix')})`,
    subtitle: source.subtitle,
    templateKey: 'clone_current',
    cloneFromDays: source.days,
    setActive: true,
    profileId: pid,
  });
}

export async function deleteWorkoutPlan(planId: string, profileId?: string): Promise<string> {
  const lang = getStoredLanguageSync();
  const pid = await resolveProfileId(profileId);
  if (!pid) throw new Error(translateText(lang, 'errNoActiveProfile'));
  const plans = await getProfilePlans(pid);
  const remaining = plans.filter((p) => p.id !== planId);

  if (remaining.length === 0) {
    const nowIso = new Date().toISOString();
    const blankReplacement: WorkoutPlan = normalizeWorkoutPlan({
      id: `plan_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      name: (PLAN_MODE_LOCALE[lang] || PLAN_MODE_LOCALE.pl).blank.label,
      subtitle: translateText(lang, 'blankPlanSubtitle'),
      days: buildPlanDaysFromTemplate('blank', undefined, lang),
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    await AsyncStorage.setItem(
      `${STORAGE_KEYS.PLANS_PREFIX}${pid}`,
      JSON.stringify([blankReplacement])
    );
    await setActivePlanId(blankReplacement.id, pid);
    notifyCloudAutoSync(pid);
    return blankReplacement.id;
  }

  await AsyncStorage.setItem(`${STORAGE_KEYS.PLANS_PREFIX}${pid}`, JSON.stringify(remaining));

  const currentActive = await getActivePlanId(pid);
  if (currentActive === planId) {
    const nextActiveId = remaining[0].id;
    await setActivePlanId(nextActiveId, pid);
    notifyCloudAutoSync(pid);
    return nextActiveId;
  }
  notifyCloudAutoSync(pid);
  return currentActive;
}

// ==================== CUSTOM EXERCISE DATABASE ====================

export async function getCustomExercises(): Promise<Exercise[]> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEYS.CUSTOM_EXERCISES);
    if (!raw) return [];
    const parsed: Exercise[] = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveCustomExercise(
  input: Omit<Exercise, 'id' | 'imageUrl' | 'isCustom'> & { id?: string; imageUrl?: string }
): Promise<Exercise> {
  const existing = await getCustomExercises();
  const exercise: Exercise = {
    ...input,
    id: input.id || `custom_ex_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    imageUrl: input.imageUrl || '',
    isCustom: true,
  };

  const next = existing.some((item) => item.id === exercise.id)
    ? existing.map((item) => (item.id === exercise.id ? exercise : item))
    : [exercise, ...existing];

  await AsyncStorage.setItem(STORAGE_KEYS.CUSTOM_EXERCISES, JSON.stringify(next));
  triggerNotificationHaptic('success');
  notifyCloudAutoSync();
  return exercise;
}

export async function deleteCustomExercise(exerciseId: string): Promise<void> {
  const existing = await getCustomExercises();
  const filtered = existing.filter((item) => item.id !== exerciseId);
  await AsyncStorage.setItem(STORAGE_KEYS.CUSTOM_EXERCISES, JSON.stringify(filtered));
  notifyCloudAutoSync();
}

export async function getFavoriteExerciseIds(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEYS.FAVORITE_EXERCISES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(
        parsed
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((id) => resolveCanonicalExerciseId(id))
      )
    );
  } catch {
    return [];
  }
}

export async function setFavoriteExerciseIds(
  ids: string[],
  options?: { skipCloudSync?: boolean }
): Promise<string[]> {
  const normalized = Array.from(
    new Set(
      ids
        .filter((id) => typeof id === 'string' && id.trim().length > 0)
        .map((id) => resolveCanonicalExerciseId(id))
    )
  );
  await AsyncStorage.setItem(STORAGE_KEYS.FAVORITE_EXERCISES, JSON.stringify(normalized));
  if (!options?.skipCloudSync) {
    notifyCloudAutoSync();
  }
  return normalized;
}

export async function toggleFavoriteExercise(
  exerciseOrId: Pick<Exercise, 'id' | 'name'> | string
): Promise<string[]> {
  const rawId = typeof exerciseOrId === 'string' ? exerciseOrId : exerciseOrId.id;
  const rawName = typeof exerciseOrId === 'string' ? undefined : exerciseOrId.name;
  const canonicalId = resolveCanonicalExerciseId(rawId, rawName);

  const current = await getFavoriteExerciseIds();
  const exists = current.includes(canonicalId) || current.includes(rawId);
  const next = exists
    ? current.filter((id) => id !== canonicalId && id !== rawId)
    : [canonicalId, ...current];

  triggerSelectionHaptic();
  await AsyncStorage.setItem(STORAGE_KEYS.FAVORITE_EXERCISES, JSON.stringify(next));
  notifyCloudAutoSync();
  return next;
}

// ==================== WORKOUT HISTORY & WEEKLY VOLUME ANALYTICS ====================

export async function getWorkoutHistory(profileId?: string): Promise<WorkoutHistoryEntry[]> {
  try {
    const pid = await resolveProfileId(profileId);
    if (!pid) return [];
    const raw = await AsyncStorage.getItem(`${STORAGE_KEYS.HISTORY_PREFIX}${pid}`);
    if (!raw) return [];
    const parsed: WorkoutHistoryEntry[] = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function getWeeklyVolumeByMuscle(
  days: DayPlan[],
  weekKey: string = getMondayKey(),
  profileId?: string
): Promise<MuscleVolumeStat[]> {
  const pid = await resolveProfileId(profileId);
  let weekData: { [dayId: string]: DayProgress } = {};

  if (pid) {
    try {
      const raw = await AsyncStorage.getItem(`${STORAGE_KEYS.WEEK_PREFIX}${pid}_${weekKey}`);
      weekData = raw ? JSON.parse(raw) : {};
    } catch {}
  }

  const statsMap: Record<MuscleCategory, MuscleVolumeStat> = {} as Record<
    MuscleCategory,
    MuscleVolumeStat
  >;

  for (const meta of MUSCLE_CATEGORY_META) {
    statsMap[meta.id] = {
      category: meta.id,
      label: MUSCLE_LABELS[meta.id] || meta.label,
      plannedSets: 0,
      completedSets: 0,
      volumeKg: 0,
    };
  }

  for (const day of days) {
    if (day.type !== 'workout' || !day.exercises?.length) continue;
    const daySets = weekData[day.id]?.sets || {};

    for (const ex of day.exercises) {
      const bucket = statsMap[ex.category] || statsMap.ogolne;
      bucket.plannedSets += ex.sets || 0;

      const loggedMap = daySets[ex.id] || {};
      for (const sEntry of Object.values(loggedMap)) {
        if (!sEntry?.completed) continue;
        bucket.completedSets += 1;
        const w = parseFloat(String(sEntry.weight || '').replace(',', '.'));
        const r = parseInt(String(sEntry.reps || ''), 10);
        if (!isNaN(w) && w > 0 && !isNaN(r) && r > 0) {
          bucket.volumeKg += Math.round(w * r);
        }
      }
    }
  }

  return Object.values(statsMap).filter(
    (s) => s.plannedSets > 0 || s.completedSets > 0
  );
}

// ==================== JSON BACKUP EXPORT & IMPORT ====================

export async function exportProfileBackup(profileId?: string): Promise<ProfileBackupPayload> {
  const profiles = await getProfiles();
  const active = await getActiveProfile();
  const target =
    profiles.find((p) => p.id === (profileId || active?.id)) || active;
  if (!target) {
    throw new Error('Brak profilu do wyeksportowania.');
  }

  const [plans, activePlanId, customExercises, favoriteExerciseIds, history, weightHistory] =
    await Promise.all([
      getProfilePlans(target.id),
      getActivePlanId(target.id),
      getCustomExercises(),
      getFavoriteExerciseIds(),
      getWorkoutHistory(target.id),
      getWeightHistory(target.id),
    ]);

  const prRecords: { [exerciseId: string]: PRRecord[] } = {};
  const weekProgress: Record<string, unknown> = {};
  try {
    const allKeys = await AsyncStorage.getAllKeys();
    const prPrefix = `${STORAGE_KEYS.PR_RECORDS_PREFIX}${target.id}_`;
    const weekPrefix = `${STORAGE_KEYS.WEEK_PREFIX}${target.id}_`;
    const prKeys = allKeys.filter((k) => k.startsWith(prPrefix));
    const weekKeys = allKeys.filter((k) => k.startsWith(weekPrefix));
    await Promise.all([
      ...prKeys.map(async (k) => {
        const raw = await AsyncStorage.getItem(k);
        if (raw) {
          const exId = k.slice(prPrefix.length);
          const list = JSON.parse(raw);
          if (Array.isArray(list)) {
            prRecords[exId] = list;
          }
        }
      }),
      ...weekKeys.map(async (k) => {
        const raw = await AsyncStorage.getItem(k);
        if (raw) {
          const suffix = k.slice(weekPrefix.length);
          weekProgress[suffix] = JSON.parse(raw);
        }
      }),
    ]);
  } catch {}

  return {
    version: 2,
    app: 'iron-routine',
    exportedAt: new Date().toISOString(),
    profile: target,
    plans,
    activePlanId,
    customExercises,
    favoriteExerciseIds,
    prRecords,
    history,
    weightHistory,
    weekProgress,
    settings: await getAppSettings(),
  };
}

export async function importProfileBackup(
  rawJson: string,
  mode: 'overwrite_active' | 'create_new' = 'overwrite_active',
  options?: { silent?: boolean }
): Promise<{ profile: UserProfile; plansCount: number; prsCount: number }> {
  const lang = getStoredLanguageSync();
  let payload: Partial<ProfileBackupPayload> & Partial<LocalDeviceSeedConfig>;
  try {
    payload = JSON.parse(rawJson.trim());
  } catch {
    throw new Error(translateText(lang, 'invalidJsonError'));
  }

  const isValidFormat =
    payload &&
    (payload.app === 'iron-routine' || typeof payload.seedVersion === 'string') &&
    payload.profile &&
    Array.isArray(payload.plans) &&
    payload.plans.length > 0;

  if (!isValidFormat || !payload.profile || !payload.plans) {
    throw new Error(translateText(lang, 'errInvalidBackupFile'));
  }

  const active = await getActiveProfile();

  let targetProfile: UserProfile;
  if (active && mode === 'overwrite_active') {
    targetProfile = {
      ...active,
      name: payload.profile.name?.trim() || active.name,
      gender: payload.profile.gender || active.gender || 'male',
      height: payload.profile.height ?? active.height,
      weight: payload.profile.weight ?? active.weight,
      nickname: payload.profile.nickname ?? active.nickname,
      nicknameUpdatedAt: payload.profile.nicknameUpdatedAt ?? active.nicknameUpdatedAt,
      avatarColor: payload.profile.avatarColor ?? active.avatarColor,
      avatarUrl: payload.profile.avatarUrl !== undefined ? payload.profile.avatarUrl : active.avatarUrl,
      statusNote: payload.profile.statusNote !== undefined ? payload.profile.statusNote : active.statusNote,
      showActivityToFriends:
        payload.profile.showActivityToFriends !== undefined
          ? payload.profile.showActivityToFriends
          : active.showActivityToFriends,
      cloudUserId: payload.profile.cloudUserId ?? active.cloudUserId,
      cloudProvider: payload.profile.cloudProvider ?? active.cloudProvider,
      cloudEmail: payload.profile.cloudEmail ?? active.cloudEmail,
      lastCloudSyncAt: payload.profile.lastCloudSyncAt ?? active.lastCloudSyncAt,
    };
    await AsyncStorage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify([targetProfile]));
    await setActiveProfileId(targetProfile.id);
  } else {
    targetProfile = {
      ...payload.profile,
      id: active ? active.id : payload.profile.id || `profile_${Date.now()}`,
      name: payload.profile.name?.trim() || translateText(lang, 'defaultProfileName'),
      gender: payload.profile.gender || active?.gender || 'male',
      isOwner: false,
      createdAt: active?.createdAt || payload.profile.createdAt || new Date().toISOString(),
    };
    await AsyncStorage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify([targetProfile]));
    await setActiveProfileId(targetProfile.id);
  }

  const normalizedPlans = payload.plans.map(normalizeWorkoutPlan);
  const pid = targetProfile.id;
  await AsyncStorage.setItem(`${STORAGE_KEYS.PLANS_PREFIX}${pid}`, JSON.stringify(normalizedPlans));
  const nextPlanId =
    payload.activePlanId && normalizedPlans.some((p) => p.id === payload.activePlanId)
      ? payload.activePlanId
      : normalizedPlans[0].id;
  await AsyncStorage.setItem(`${STORAGE_KEYS.ACTIVE_PLAN_PREFIX}${pid}`, nextPlanId);

  if (payload.settings) {
    // Strip device-local EventKit IDs so restoring backup on a new phone never carries stale calendar IDs
    const { calendarSyncedIds: _ignoredCalIds, ...portableSettings } = payload.settings as any;
    await updateAppSettings(portableSettings);
  }

  if (Array.isArray(payload.customExercises) && payload.customExercises.length > 0) {
    const existingCustom = await getCustomExercises();
    const map = new Map<string, Exercise>();
    for (const ex of existingCustom) map.set(ex.id, ex);
    for (const ex of payload.customExercises) map.set(ex.id, { ...ex, isCustom: true });
    await AsyncStorage.setItem(
      STORAGE_KEYS.CUSTOM_EXERCISES,
      JSON.stringify(Array.from(map.values()))
    );
  }

  if (Array.isArray(payload.favoriteExerciseIds)) {
    await setFavoriteExerciseIds(payload.favoriteExerciseIds, { skipCloudSync: true });
  }

  // Always purge existing PRs & weekly progress keys for this profile before restoring backup
  // so an empty/reset cloud backup cleanly wipes local PRs and completed sets on the device.
  try {
    const allKeys = await AsyncStorage.getAllKeys();
    const prExact = `${STORAGE_KEYS.PR_RECORDS_PREFIX}${pid}`;
    const prPrefix = `${STORAGE_KEYS.PR_RECORDS_PREFIX}${pid}_`;
    const weekPrefix = `${STORAGE_KEYS.WEEK_PREFIX}${pid}_`;
    const staleKeys = allKeys.filter(
      (k) => k === prExact || k.startsWith(prPrefix) || k.startsWith(weekPrefix)
    );
    if (staleKeys.length > 0) {
      await Promise.all(staleKeys.map((k) => AsyncStorage.removeItem(k)));
    }
  } catch {}

  if (payload.prRecords && typeof payload.prRecords === 'object') {
    await Promise.all(
      Object.entries(payload.prRecords).map(([exId, records]) => {
        if (!Array.isArray(records) || records.length === 0) return Promise.resolve();
        const cid = resolveCanonicalExerciseId(exId);
        return AsyncStorage.setItem(
          `${STORAGE_KEYS.PR_RECORDS_PREFIX}${pid}_${cid}`,
          JSON.stringify(records.map((r) => ({ ...r, exerciseId: cid })))
        );
      })
    );
  }
  if (payload.weekProgress && typeof payload.weekProgress === 'object') {
    await Promise.all(
      Object.entries(payload.weekProgress).map(([suffix, val]) => {
        if (!suffix || val == null) return Promise.resolve();
        return AsyncStorage.setItem(
          `${STORAGE_KEYS.WEEK_PREFIX}${pid}_${suffix}`,
          JSON.stringify(val)
        );
      })
    );
  }
  if (Array.isArray(payload.history)) {
    await AsyncStorage.setItem(
      `${STORAGE_KEYS.HISTORY_PREFIX}${pid}`,
      JSON.stringify(payload.history)
    );
  }
  if (Array.isArray(payload.weightHistory)) {
    await AsyncStorage.setItem(
      `${STORAGE_KEYS.WEIGHT_PREFIX}${pid}`,
      JSON.stringify(payload.weightHistory)
    );
  }

  const prsCount = Object.values(payload.prRecords || {}).reduce(
    (acc, arr) => acc + (Array.isArray(arr) ? arr.length : 0),
    0
  );

  if (!options?.silent) {
    triggerNotificationHaptic('success');
  }

  return {
    profile: targetProfile,
    plansCount: payload.plans.length,
    prsCount,
  };
}

/**
 * Imports plans (and optional custom exercises) from either a seed preset JSON
 * or a ProfileBackupPayload JSON directly into the single active user without
 * clobbering their existing PRs or body measurements.
 */
export async function importPlansFromSeedOrBackupJson(
  rawJson: string
): Promise<{ importedCount: number; activePlanId: string }> {
  const lang = getStoredLanguageSync();
  let parsed: Partial<ProfileBackupPayload> & Partial<LocalDeviceSeedConfig>;
  try {
    parsed = JSON.parse(rawJson.trim());
  } catch {
    throw new Error(translateText(lang, 'invalidJsonError'));
  }

  const incomingPlans = Array.isArray(parsed?.plans) ? parsed.plans.map(normalizeWorkoutPlan) : [];
  if (incomingPlans.length === 0) {
    throw new Error(translateText(lang, 'errNoPlansInJson'));
  }

  const active = await getActiveProfile();
  if (!active) {
    throw new Error(translateText(lang, 'errCreateProfileFirst'));
  }

  if (Array.isArray(parsed.customExercises) && parsed.customExercises.length > 0) {
    const existingCustom = await getCustomExercises();
    const map = new Map<string, Exercise>();
    for (const ex of existingCustom) map.set(ex.id, ex);
    for (const ex of parsed.customExercises) map.set(ex.id, { ...ex, isCustom: true });
    await AsyncStorage.setItem(
      STORAGE_KEYS.CUSTOM_EXERCISES,
      JSON.stringify(Array.from(map.values()))
    );
  }

  const existingPlans = await getProfilePlans(active.id);
  const ts = Date.now();
  const clonedPlans: WorkoutPlan[] = incomingPlans.map((p, idx) => ({
    ...p,
    id: `plan_seed_${ts}_${idx}`,
    isDefault: false,
    updatedAt: new Date().toISOString(),
  }));

  const mergedPlans = [...clonedPlans, ...existingPlans];
  await AsyncStorage.setItem(`${STORAGE_KEYS.PLANS_PREFIX}${active.id}`, JSON.stringify(mergedPlans));
  await setActivePlanId(clonedPlans[0].id, active.id);
  triggerNotificationHaptic('success');

  return { importedCount: clonedPlans.length, activePlanId: clonedPlans[0].id };
}

/**
 * Completely resets all persisted app data (profiles, plans, PRs, logs, settings)
 * returning the app cleanly to the first-launch Onboarding flow.
 */
export async function resetAllAppData(): Promise<void> {
  const allKeys = await AsyncStorage.getAllKeys();
  const ironKeys = allKeys.filter((k) => k.startsWith('@iron_routine'));
  if (ironKeys.length > 0) {
    await Promise.all(ironKeys.map((k) => AsyncStorage.removeItem(k)));
  }
  await resetAppSettings();
}

