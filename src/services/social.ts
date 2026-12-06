import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocalDateKey, getLocalDateKeyOffset } from '../utils/localDate';
import {
  ChatMessage,
  ChatMessagePayload,
  ChatMessageType,
  FriendProfileSummary,
  SharedChatTheme,
  SocialHubData,
} from '../types/workout';
import { getStoredCloudSession, registerPostCloudPushHook } from './cloudSync';
import {
  getActiveProfile,
  getActiveWorkoutPlan,
  getAllBestPRs,
  getCustomExercises,
  getWorkoutHistory,
  getWorkoutStreak,
} from './storage';
import { EXERCISE_LIBRARY } from '../data/exerciseLibrary';
import { computePhysiqueAnalytics } from './muscleAnalytics';
import { getCurrentAppLanguage } from './settings';
import { getTranslatedExerciseName, translateText } from '../i18n/translations';
import { isValidNickname, normalizeNickname } from '../utils/nickname';
import {
  decryptChatEnvelope,
  encryptChatEnvelope,
  getOrCreateE2eeKeyPair,
  StoredE2eeKeyPair,
} from '../utils/e2ee';

const SOCIAL_API_URL = 'https://iron-routine-app.vercel.app/api/social';
const SOCIAL_CACHE_KEY_PREFIX = '@iron_routine:social_hub_v2_';
const CHAT_CACHE_KEY_PREFIX = '@iron_routine:chat_cache_v1_';
const CHAT_CACHE_MAX_PERSISTED_MESSAGES = 60;

export interface CachedChatSnapshot {
  messages: ChatMessage[];
  theme?: SharedChatTheme;
  friendLastReadAt?: string | null;
  updatedAt: number;
}

const chatCacheMemory = new Map<string, CachedChatSnapshot>();

export function clearChatMemoryCaches(): void {
  chatCacheMemory.clear();
}

function getChatCacheMapKey(myUserId: string, friendId: string): string {
  return `${myUserId}:${friendId}`;
}

function trimMessageForStorage(msg: ChatMessage): ChatMessage {
  // Strip redundant encrypted wire payload AND oversized base64 media before AsyncStorage persistence
  // (avoids Android 2MB SQLite CursorWindow limit while full media stays warm in RAM cache)
  if (!msg.decryptFailed) {
    const {
      ciphertext: _c,
      nonce: _n,
      senderPublicKey: _sp,
      recipientPublicKey: _rp,
      alg: _a,
      ...clean
    } = msg;
    if (clean.payload && (clean.payload.imageBase64 || clean.payload.audioBase64)) {
      const { imageBase64: _ib, audioBase64: _ab, ...lightPayload } = clean.payload;
      return { ...clean, payload: lightPayload };
    }
    return clean;
  }
  return msg;
}

export function getCachedChatSync(
  myUserId: string | null | undefined,
  friendId: string | null | undefined
): CachedChatSnapshot | null {
  if (!myUserId || !friendId) return null;
  return chatCacheMemory.get(getChatCacheMapKey(myUserId, friendId)) || null;
}

export async function loadCachedChat(
  myUserId: string | null | undefined,
  friendId: string | null | undefined
): Promise<CachedChatSnapshot | null> {
  if (!myUserId || !friendId) return null;
  const memKey = getChatCacheMapKey(myUserId, friendId);
  const existing = chatCacheMemory.get(memKey);
  if (existing) return existing;
  try {
    const raw = await AsyncStorage.getItem(`${CHAT_CACHE_KEY_PREFIX}${myUserId}_${friendId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedChatSnapshot;
    if (parsed && Array.isArray(parsed.messages)) {
      chatCacheMemory.set(memKey, parsed);
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveCachedChat(
  myUserId: string | null | undefined,
  friendId: string | null | undefined,
  snapshot: {
    messages: ChatMessage[];
    theme?: SharedChatTheme;
    friendLastReadAt?: string | null;
  }
): void {
  if (!myUserId || !friendId) return;
  const memKey = getChatCacheMapKey(myUserId, friendId);
  const prev = chatCacheMemory.get(memKey);
  // Never store unsent local optimistic placeholders in persistent cache
  const realMessages = snapshot.messages.filter((m) => !m.id.startsWith('local_'));
  const nextSnap: CachedChatSnapshot = {
    messages: realMessages,
    theme: snapshot.theme !== undefined ? snapshot.theme : prev?.theme,
    friendLastReadAt:
      snapshot.friendLastReadAt !== undefined
        ? snapshot.friendLastReadAt
        : prev?.friendLastReadAt,
    updatedAt: Date.now(),
  };
  chatCacheMemory.set(memKey, nextSnap);

  const safeTheme =
    nextSnap.theme &&
    nextSnap.theme.customUri &&
    nextSnap.theme.customUri.length > 20_000
      ? { ...nextSnap.theme, customUri: null }
      : nextSnap.theme;

  const persistedSnap: CachedChatSnapshot = {
    ...nextSnap,
    theme: safeTheme,
    messages: realMessages
      .slice(-CHAT_CACHE_MAX_PERSISTED_MESSAGES)
      .map(trimMessageForStorage),
  };
  AsyncStorage.setItem(
    `${CHAT_CACHE_KEY_PREFIX}${myUserId}_${friendId}`,
    JSON.stringify(persistedSnap)
  ).catch(() => {});
}

export async function prefetchRecentChats(
  myUserId: string,
  friends: Array<{ userId: string; unreadCount?: number }>
): Promise<void> {
  if (!myUserId || !friends.length) return;
  // 1. Warm all local AsyncStorage chat snapshots into memory (0 network, zero read-receipt impact)
  await Promise.all(
    friends.slice(0, 12).map((f) => loadCachedChat(myUserId, f.userId).catch(() => null))
  );
  // 2. Silently refresh top 3 friends that have 0 unread messages in background so opening is instant & fresh
  const safeTargets = friends
    .filter((f) => (f.unreadCount || 0) === 0)
    .slice(0, 3);
  for (const target of safeTargets) {
    const cached = getCachedChatSync(myUserId, target.userId);
    if (cached && Date.now() - cached.updatedAt < 45000) continue;
    await fetchChatMessages(target.userId, { markRead: false }).catch(() => null);
  }
}

export interface SocialSearchResult {
  profile: FriendProfileSummary;
  relationStatus: 'self' | 'friend' | 'incoming' | 'outgoing' | 'none';
}

function getFriendlySocialError(code?: string): string {
  const lang = getCurrentAppLanguage();
  switch (code) {
    case 'INVALID_NICKNAME':
      return translateText(lang, 'nicknameInvalidError');
    case 'NICKNAME_TAKEN':
      return translateText(lang, 'nicknameTakenError');
    case 'NICKNAME_COOLDOWN':
      return translateText(lang, 'nicknameCooldownError');
    case 'USER_NOT_FOUND':
      return translateText(lang, 'friendNotFoundError');
    case 'ALREADY_FRIENDS':
      return translateText(lang, 'friendAlreadyAddedError');
    case 'ALREADY_REQUESTED':
      return translateText(lang, 'friendAlreadyRequestedError');
    case 'UNAUTHORIZED':
      return translateText(lang, 'cloudErrNoAccount');
    default:
      return translateText(lang, 'socialRequestFailedError');
  }
}

function decryptWireChatMessage(
  raw: any,
  myUserId: string,
  myKeyPair: StoredE2eeKeyPair | null
): ChatMessage {
  const hasCiphertext = Boolean(raw.ciphertext && raw.nonce && raw.senderPublicKey && raw.recipientPublicKey);
  const plain = decryptChatEnvelope(raw, myUserId, myKeyPair);
  if (plain) {
    return {
      id: String(raw.id),
      senderId: String(raw.senderId),
      recipientId: String(raw.recipientId),
      type: plain.type,
      text: plain.text,
      payload: plain.payload,
      isEncrypted: hasCiphertext,
      decryptFailed: false,
      ciphertext: raw.ciphertext,
      nonce: raw.nonce,
      senderPublicKey: raw.senderPublicKey,
      recipientPublicKey: raw.recipientPublicKey,
      alg: raw.alg,
      editedAt: raw.editedAt || null,
      createdAt: String(raw.createdAt),
      reactions: raw.reactions || {},
    };
  }
  return {
    id: String(raw.id),
    senderId: String(raw.senderId),
    recipientId: String(raw.recipientId),
    type: 'text',
    text: translateText(getCurrentAppLanguage(), 'e2eeKeyChangedPlaceholder'),
    isEncrypted: true,
    decryptFailed: true,
    editedAt: raw.editedAt || null,
    createdAt: String(raw.createdAt),
    reactions: raw.reactions || {},
  };
}

export async function ensureE2eeKeyRegistered(): Promise<StoredE2eeKeyPair | null> {
  const session = await getStoredCloudSession();
  if (!session?.token || !session?.userId) return null;
  const keyPair = await getOrCreateE2eeKeyPair(session.userId);
  try {
    await fetch(SOCIAL_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        action: 'register_e2ee_key',
        publicKey: keyPair.publicKey,
      }),
    });
  } catch {}
  return keyPair;
}

export async function registerPushTokenInCloud(
  pushToken: string,
  platform: 'ios' | 'android'
): Promise<void> {
  const session = await getStoredCloudSession();
  if (!session?.token || !pushToken) return;
  try {
    await fetch(SOCIAL_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        action: 'register_push_token',
        token: pushToken,
        platform,
      }),
    });
  } catch {}
}

export async function unregisterPushTokenInCloud(pushToken?: string): Promise<void> {
  const session = await getStoredCloudSession();
  if (!session?.token) return;
  try {
    await fetch(SOCIAL_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        action: 'unregister_push_token',
        ...(pushToken ? { token: pushToken } : {}),
      }),
    });
  } catch {}
}

export async function getCachedSocialHub(userId: string): Promise<SocialHubData | null> {
  try {
    const raw = await AsyncStorage.getItem(`${SOCIAL_CACHE_KEY_PREFIX}${userId}`);
    return raw ? (JSON.parse(raw) as SocialHubData) : null;
  } catch {
    return null;
  }
}

let lastCachedHubJson = '';
let inFlightSocialHubPromise: Promise<{ ok: boolean; hub?: SocialHubData; error?: string }> | null = null;

async function saveCachedSocialHub(userId: string, hub: SocialHubData): Promise<void> {
  try {
    const serialized = JSON.stringify(hub);
    if (serialized === lastCachedHubJson) return;
    lastCachedHubJson = serialized;
    await AsyncStorage.setItem(`${SOCIAL_CACHE_KEY_PREFIX}${userId}`, serialized);
  } catch {}
}

export async function claimNicknameInCloud(params: {
  nickname: string;
  displayName?: string;
  enforceCooldown?: boolean;
}): Promise<{
  ok: boolean;
  nickname?: string;
  nicknameUpdatedAt?: string;
  daysRemaining?: number;
  errorCode?: string;
  error?: string;
}> {
  const cleanNick = normalizeNickname(params.nickname);
  if (!isValidNickname(cleanNick)) {
    return { ok: false, error: getFriendlySocialError('INVALID_NICKNAME') };
  }

  const session = await getStoredCloudSession();
  if (!session?.token) {
    return { ok: true, nickname: cleanNick, nicknameUpdatedAt: new Date().toISOString() };
  }

  try {
    const res = await fetch(SOCIAL_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        action: 'claim_nickname',
        nickname: cleanNick,
        displayName: params.displayName,
        enforceCooldown: params.enforceCooldown !== false,
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        daysRemaining: data?.daysRemaining,
        errorCode: data?.error ? String(data.error) : undefined,
        error: getFriendlySocialError(data?.error),
      };
    }
    return {
      ok: true,
      nickname: data.nickname,
      nicknameUpdatedAt: data.nicknameUpdatedAt,
    };
  } catch {
    return { ok: false, error: translateText(getCurrentAppLanguage(), 'socialNetworkError') };
  }
}

export async function buildAndPublishSocialProfile(
  explicitProfileId?: string
): Promise<FriendProfileSummary | null> {
  try {
    const session = await getStoredCloudSession();
    if (!session?.token) return null;

    const active = await getActiveProfile();
    const profileId = explicitProfileId || active?.id;
    if (!profileId || !active) return null;

    const [activePlan, history, streak, customExercises, bestPRs, keyPair] = await Promise.all([
      getActiveWorkoutPlan(profileId),
      getWorkoutHistory(profileId),
      getWorkoutStreak(profileId),
      getCustomExercises(),
      getAllBestPRs(profileId),
      getOrCreateE2eeKeyPair(session.userId),
    ]);

    const allExercises = [...EXERCISE_LIBRARY, ...customExercises];
    const physique = await computePhysiqueAnalytics({
      profileId,
      allExercises,
      activePlanDays: activePlan?.days || [],
      workoutHistory: history,
    });

    const cutoff7Str = getLocalDateKeyOffset(-7);
    const weeklyWorkouts = history.filter((h) => h.date >= cutoff7Str).length;

    const topMuscles = [...physique.muscleStatsList]
      .filter((m) => m.effectiveSetsTotal > 0)
      .sort((a, b) => b.effectiveSetsTotal - a.effectiveSetsTotal)
      .slice(0, 3)
      .map((m) => ({
        muscleId: m.muscleId,
        rank: m.rank,
        effectiveSetsTotal: Math.round(m.effectiveSetsTotal),
      }));

    const lang = getCurrentAppLanguage();
    const recentPrs = Object.values(bestPRs)
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
      .slice(0, 3)
      .map((pr) => ({
        exerciseId: pr.exerciseId,
        exerciseName: getTranslatedExerciseName(pr.exerciseId, pr.exerciseName, lang),
        weight: pr.weight,
        reps: pr.reps,
        date: pr.date,
      }));

    const latestWorkout = history.length > 0 ? history[0] : null;

    const res = await fetch(SOCIAL_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        action: 'publish_profile',
        profile: {
          displayName: active.name,
          nickname: active.nickname,
          e2eePublicKey: keyPair.publicKey,
          avatarColor: active.avatarColor || '#10B981',
          avatarUrl: active.avatarUrl !== undefined ? active.avatarUrl : undefined,
          gender: active.gender || 'male',
          overallRank: physique.overallRank,
          overallProgressPct: physique.overallProgressPct,
          balanceScorePct: physique.balanceScorePct,
          streak,
          totalWorkouts: history.length,
          totalSets: physique.totalLifetimeSets,
          weeklyWorkouts,
          topMuscles,
          recentPrs,
          lastWorkoutAt: latestWorkout?.date || null,
          latestWorkoutTitle: latestWorkout?.dayName || undefined,
          latestWorkoutSets: latestWorkout?.completedSets || undefined,
          latestWorkoutVolumeKg: latestWorkout?.totalVolumeKg || undefined,
          latestWorkoutDurationMin: latestWorkout?.durationMinutes || undefined,
          latestWorkoutCalories: latestWorkout?.caloriesBurned || undefined,
          statusNote: active.statusNote,
          showActivityToFriends: active.showActivityToFriends !== false,
        },
      }),
    });

    const data = await res.json().catch(() => null);
    if (res.ok && data?.ok && data?.profile) {
      return data.profile as FriendProfileSummary;
    }
    return null;
  } catch {
    return null;
  }
}

export async function fetchSocialHub(): Promise<{
  ok: boolean;
  hub?: SocialHubData;
  error?: string;
}> {
  if (inFlightSocialHubPromise) return inFlightSocialHubPromise;
  const session = await getStoredCloudSession();
  if (!session?.token) {
    return { ok: false, error: getFriendlySocialError('UNAUTHORIZED') };
  }
  const run = (async () => {
    try {
      const todayLocal = getLocalDateKey();
      const [keyPair, res] = await Promise.all([
        getOrCreateE2eeKeyPair(session.userId),
        fetch(`${SOCIAL_API_URL}?action=hub&localDate=${encodeURIComponent(todayLocal)}`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${session.token}` },
        }),
      ]);

      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !data?.hub) {
        return { ok: false, error: getFriendlySocialError(data?.error) };
      }

      const rawHub = data.hub as SocialHubData;
      const decryptedHub: SocialHubData = {
        ...rawHub,
        friends: (rawHub.friends || []).map((thread) => ({
          ...thread,
          lastMessage: thread.lastMessage
            ? decryptWireChatMessage(thread.lastMessage, session.userId, keyPair)
            : null,
        })),
      };

      await saveCachedSocialHub(session.userId, decryptedHub);
      return { ok: true, hub: decryptedHub };
    } catch {
      return { ok: false, error: translateText(getCurrentAppLanguage(), 'socialNetworkError') };
    } finally {
      inFlightSocialHubPromise = null;
    }
  })();
  inFlightSocialHubPromise = run;
  return run;
}

export async function searchUsersByNickname(query: string): Promise<{
  ok: boolean;
  results: SocialSearchResult[];
  error?: string;
}> {
  const clean = normalizeNickname(query);
  if (!clean) return { ok: true, results: [] };
  const session = await getStoredCloudSession();
  if (!session?.token) {
    return { ok: false, results: [], error: getFriendlySocialError('UNAUTHORIZED') };
  }
  try {
    const res = await fetch(
      `${SOCIAL_API_URL}?action=search&q=${encodeURIComponent(clean)}`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${session.token}` },
      }
    );
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      return { ok: false, results: [], error: getFriendlySocialError(data?.error) };
    }
    return { ok: true, results: (data.results || []) as SocialSearchResult[] };
  } catch {
    return {
      ok: false,
      results: [],
      error: translateText(getCurrentAppLanguage(), 'socialNetworkError'),
    };
  }
}

export async function sendFriendRequest(params: {
  targetNickname?: string;
  targetUserId?: string;
}): Promise<{ ok: boolean; matched?: boolean; error?: string }> {
  const session = await getStoredCloudSession();
  if (!session?.token) {
    return { ok: false, error: getFriendlySocialError('UNAUTHORIZED') };
  }
  try {
    const res = await fetch(SOCIAL_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        action: 'send_request',
        targetNickname: params.targetNickname,
        targetUserId: params.targetUserId,
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      return { ok: false, error: getFriendlySocialError(data?.error) };
    }
    return { ok: true, matched: Boolean(data.matched) };
  } catch {
    return { ok: false, error: translateText(getCurrentAppLanguage(), 'socialNetworkError') };
  }
}

export async function respondToFriendRequest(
  targetUserId: string,
  decision: 'accept' | 'decline' | 'cancel'
): Promise<{ ok: boolean; error?: string }> {
  const session = await getStoredCloudSession();
  if (!session?.token) {
    return { ok: false, error: getFriendlySocialError('UNAUTHORIZED') };
  }
  try {
    const res = await fetch(SOCIAL_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        action: 'respond_request',
        targetUserId,
        decision,
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      return { ok: false, error: getFriendlySocialError(data?.error) };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: translateText(getCurrentAppLanguage(), 'socialNetworkError') };
  }
}

export async function removeFriend(targetUserId: string): Promise<boolean> {
  const session = await getStoredCloudSession();
  if (!session?.token) return false;
  try {
    const res = await fetch(SOCIAL_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        action: 'remove_friend',
        targetUserId,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function sendSocialCheer(
  targetUserId: string,
  activityId?: string,
  count = 1
): Promise<{
  ok: boolean;
  cheersCount?: number;
  cheerStreakDays?: number;
  cheeredTodayWithMe?: boolean;
}> {
  const session = await getStoredCloudSession();
  if (!session?.token) return { ok: false };
  try {
    const res = await fetch(SOCIAL_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        action: 'send_cheer',
        targetUserId,
        activityId,
        count: Math.max(1, Math.min(200, Math.round(count || 1))),
        localDate: getLocalDateKey(),
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) return { ok: false };
    return {
      ok: true,
      cheersCount: data.cheersCount,
      cheerStreakDays: typeof data.cheerStreakDays === 'number' ? data.cheerStreakDays : undefined,
      cheeredTodayWithMe:
        typeof data.cheeredTodayWithMe === 'boolean' ? data.cheeredTodayWithMe : undefined,
    };
  } catch {
    return { ok: false };
  }
}

export async function fetchChatMessages(
  friendId: string,
  options?: { markRead?: boolean }
): Promise<{
  ok: boolean;
  messages: ChatMessage[];
  theme?: SharedChatTheme;
  friendLastReadAt?: string | null;
  error?: string;
}> {
  const session = await getStoredCloudSession();
  if (!session?.token) {
    return { ok: false, messages: [], error: getFriendlySocialError('UNAUTHORIZED') };
  }
  try {
    const markReadParam = options?.markRead === false ? '&markRead=0' : '';
    const [keyPair, res] = await Promise.all([
      getOrCreateE2eeKeyPair(session.userId),
      fetch(
        `${SOCIAL_API_URL}?action=messages&friendId=${encodeURIComponent(friendId)}${markReadParam}`,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${session.token}` },
        }
      ),
    ]);
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      return { ok: false, messages: [], error: getFriendlySocialError(data?.error) };
    }
    const decrypted = (data.messages || []).map((m: any) =>
      decryptWireChatMessage(m, session.userId, keyPair)
    );
    const parsedTheme = data.theme as SharedChatTheme | undefined;
    const parsedReadAt = data.friendLastReadAt ? String(data.friendLastReadAt) : null;
    saveCachedChat(session.userId, friendId, {
      messages: decrypted,
      theme: parsedTheme,
      friendLastReadAt: parsedReadAt,
    });
    return {
      ok: true,
      messages: decrypted,
      theme: parsedTheme,
      friendLastReadAt: parsedReadAt,
    };
  } catch {
    return {
      ok: false,
      messages: [],
      error: translateText(getCurrentAppLanguage(), 'socialNetworkError'),
    };
  }
}

export async function deleteChatMessage(friendId: string, messageId: string): Promise<boolean> {
  const session = await getStoredCloudSession();
  if (!session?.token || !friendId || !messageId) return false;
  try {
    const res = await fetch(SOCIAL_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        action: 'delete_message',
        friendId,
        messageId,
      }),
    });
    const data = await res.json().catch(() => null);
    return Boolean(res.ok && data?.ok);
  } catch {
    return false;
  }
}

export async function saveSharedChatTheme(
  friendId: string,
  theme: SharedChatTheme
): Promise<SharedChatTheme | null> {
  const session = await getStoredCloudSession();
  if (!session?.token || !friendId) return null;
  try {
    const res = await fetch(SOCIAL_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        action: 'set_chat_theme',
        friendId,
        themeId: theme.themeId,
        wallpaperId: theme.wallpaperId,
        customUri: theme.customUri || null,
        bubbleStyle: theme.bubbleStyle || 'solid',
        dimOpacity: theme.dimOpacity,
        blurCustom: theme.blurCustom,
      }),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.ok && data?.theme) {
      return data.theme as SharedChatTheme;
    }
    return null;
  } catch {
    return null;
  }
}

export async function sendChatMessage(params: {
  friendId: string;
  recipientPublicKey: string;
  type?: ChatMessageType;
  text: string;
  payload?: ChatMessagePayload;
  silent?: boolean;
}): Promise<{ ok: boolean; message?: ChatMessage; error?: string }> {
  const session = await getStoredCloudSession();
  if (!session?.token) {
    return { ok: false, error: getFriendlySocialError('UNAUTHORIZED') };
  }
  if (!params.recipientPublicKey) {
    return {
      ok: false,
      error: translateText(getCurrentAppLanguage(), 'e2eeMissingRecipientKey'),
    };
  }

  try {
    const myKeyPair = await getOrCreateE2eeKeyPair(session.userId);
    const wire = encryptChatEnvelope(
      {
        type: params.type || 'text',
        text: params.text,
        payload: params.payload,
      },
      params.recipientPublicKey,
      myKeyPair
    );

    const res = await fetch(SOCIAL_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        action: 'send_message',
        friendId: params.friendId,
        silent: params.silent,
        localDate: getLocalDateKey(),
        ...wire,
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok || !data?.message) {
      return { ok: false, error: getFriendlySocialError(data?.error) };
    }
    return {
      ok: true,
      message: decryptWireChatMessage(data.message, session.userId, myKeyPair),
    };
  } catch {
    return { ok: false, error: translateText(getCurrentAppLanguage(), 'socialNetworkError') };
  }
}

export async function editChatMessage(params: {
  friendId: string;
  messageId: string;
  recipientPublicKey: string;
  text: string;
}): Promise<{ ok: boolean; message?: ChatMessage; error?: string }> {
  const session = await getStoredCloudSession();
  if (!session?.token) {
    return { ok: false, error: getFriendlySocialError('UNAUTHORIZED') };
  }
  if (!params.recipientPublicKey || !params.messageId) {
    return {
      ok: false,
      error: translateText(getCurrentAppLanguage(), 'socialRequestFailedError'),
    };
  }

  try {
    const myKeyPair = await getOrCreateE2eeKeyPair(session.userId);
    const wire = encryptChatEnvelope(
      {
        type: 'text',
        text: params.text,
      },
      params.recipientPublicKey,
      myKeyPair
    );

    const res = await fetch(SOCIAL_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        action: 'edit_message',
        friendId: params.friendId,
        messageId: params.messageId,
        ...wire,
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok || !data?.message) {
      return { ok: false, error: getFriendlySocialError(data?.error) };
    }
    return {
      ok: true,
      message: decryptWireChatMessage(data.message, session.userId, myKeyPair),
    };
  } catch {
    return { ok: false, error: translateText(getCurrentAppLanguage(), 'socialNetworkError') };
  }
}

export async function reactToChatMessage(
  friendId: string,
  messageId: string,
  emoji: string
): Promise<ChatMessage | null> {
  const session = await getStoredCloudSession();
  if (!session?.token) return null;
  try {
    const [keyPair, res] = await Promise.all([
      getOrCreateE2eeKeyPair(session.userId),
      fetch(SOCIAL_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({
          action: 'react_message',
          friendId,
          messageId,
          emoji,
          localDate: getLocalDateKey(),
        }),
      }),
    ]);
    const data = await res.json().catch(() => null);
    return res.ok && data?.ok
      ? decryptWireChatMessage(data.message, session.userId, keyPair)
      : null;
  } catch {
    return null;
  }
}

export async function blockSocialUser(targetUserId: string): Promise<boolean> {
  const session = await getStoredCloudSession();
  if (!session?.token || !targetUserId) return false;
  try {
    const res = await fetch(SOCIAL_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        action: 'block_user',
        targetUserId,
      }),
    });
    const data = await res.json().catch(() => null);
    return Boolean(res.ok && data?.ok);
  } catch {
    return false;
  }
}

export async function reportSocialUser(
  targetUserId: string,
  reason: 'spam' | 'harassment' | 'inappropriate',
  details?: string
): Promise<boolean> {
  const session = await getStoredCloudSession();
  if (!session?.token || !targetUserId) return false;
  try {
    const res = await fetch(SOCIAL_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        action: 'report_user',
        targetUserId,
        reason,
        details,
      }),
    });
    const data = await res.json().catch(() => null);
    return Boolean(res.ok && data?.ok);
  } catch {
    return false;
  }
}

export interface CreatedInviteToken {
  code: string;
  kind: 'qr' | 'link';
  expiresAt: string;
  ttlSeconds: number;
  maxUses: number;
  usesCount: number;
  url: string;
}

export async function createInviteToken(
  kind: 'qr' | 'link' = 'qr'
): Promise<{ ok: boolean; invite?: CreatedInviteToken; error?: string }> {
  const session = await getStoredCloudSession();
  if (!session?.token) {
    return { ok: false, error: getFriendlySocialError('UNAUTHORIZED') };
  }
  try {
    const res = await fetch(SOCIAL_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        action: 'create_invite_token',
        kind,
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok || !data?.code) {
      return { ok: false, error: getFriendlySocialError(data?.error) };
    }
    return {
      ok: true,
      invite: {
        code: String(data.code),
        kind: data.kind === 'link' ? 'link' : 'qr',
        expiresAt: String(data.expiresAt),
        ttlSeconds: Number(data.ttlSeconds || 30),
        maxUses: Number(data.maxUses || 5),
        usesCount: Number(data.usesCount || 0),
        url: String(data.url),
      },
    };
  } catch {
    return { ok: false, error: translateText(getCurrentAppLanguage(), 'socialNetworkError') };
  }
}

export async function redeemInviteToken(code: string): Promise<{
  ok: boolean;
  alreadyFriends?: boolean;
  friend?: FriendProfileSummary | null;
  errorCode?: string;
  error?: string;
}> {
  const cleanCode = String(code || '').trim();
  if (!cleanCode) {
    return { ok: false, errorCode: 'INVITE_EXPIRED' };
  }
  const session = await getStoredCloudSession();
  if (!session?.token) {
    return { ok: false, errorCode: 'UNAUTHORIZED', error: getFriendlySocialError('UNAUTHORIZED') };
  }
  try {
    const res = await fetch(SOCIAL_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        action: 'redeem_invite_token',
        code: cleanCode,
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        errorCode: data?.error ? String(data.error) : 'INVITE_EXPIRED',
        error:
          data?.error === 'INVITE_EXPIRED'
            ? translateText(getCurrentAppLanguage(), 'qrExpiredError')
            : getFriendlySocialError(data?.error),
      };
    }
    return {
      ok: true,
      alreadyFriends: Boolean(data.alreadyFriends),
      friend: (data.friend as FriendProfileSummary) || null,
    };
  } catch {
    return { ok: false, error: translateText(getCurrentAppLanguage(), 'socialNetworkError') };
  }
}

registerPostCloudPushHook((profileId) => {
  void buildAndPublishSocialProfile(profileId);
});
