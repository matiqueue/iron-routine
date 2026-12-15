import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Alert, Animated, AppState, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Linking from 'expo-linking';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Notifications from 'expo-notifications';

import { ThemeProvider, useAppTheme } from './src/context/ThemeContext';
import { LanguageProvider, useLanguage } from './src/context/LanguageContext';
import { TabActivityProvider } from './src/context/TabActivityContext';
import { WORKOUT_PLAN } from './src/data/planData';
import {
  DayPlan,
  DayProgress,
  Exercise,
  HealthDailySummary,
  NewPRHighlight,
  PRRecord,
  PendingCheerBurst,
  SessionExerciseConfig,
  SetEntry,
  SocialHubData,
  UserProfile,
  WorkoutHistoryEntry,
  WorkoutPlan,
} from './src/types/workout';
import {
  deleteSetEntry,
  getActiveProfile,
  getActiveWorkoutPlan,
  getAllBestPRs,
  getTodayDayId,
  getWorkoutHistory,
  getWorkoutStreak,
  loadDayProgress,
  loadWeekProgressMap,
  markWorkoutCompleted,
  markWorkoutHistoryHealthExported,
  markWorkoutStarted,
  registerCloudAutoSyncTrigger,
  resetDayProgress,
  saveBatchSetEntries,
  saveSessionExerciseConfig,
  saveSetEntry,
} from './src/services/storage';
import { pullIfCloudNewer, scheduleAutoCloudSync } from './src/services/cloudSync';
import { getAppSettings, updateAppSettings } from './src/services/settings';
import {
  fetchTodayHealthSummary,
  recordWorkoutCaloriesToHealth,
  requestHealthPermissions,
} from './src/services/health';
import { estimateWorkoutCalories } from './src/utils/exerciseCalories';
import { getLocalDateKey } from './src/utils/localDate';
import { syncWorkoutScheduleWithDevice } from './src/services/calendarSync';
import { parseVoiceDeepLink } from './src/services/voiceCommands';
import { maybePromptForStoreReview } from './src/services/storeReview';
import { triggerNotificationHaptic, triggerSelectionHaptic } from './src/services/haptics';
import {
  cancelRestFinishedNotification,
  ensureNotificationPermissions,
  handleNotificationResponse,
  notifyIncomingChatMessages,
  registerExpoPushTokenIfSupported,
  setupCreatineNotificationCategories,
  syncAppIconBadgeCount,
  syncRemindersWithSettings,
  syncSupplementScheduleFromHealth,
} from './src/services/notifications';
import {
  startWorkoutLiveActivity,
  stopWorkoutLiveActivity,
} from './src/services/liveActivity';
import {
  countCompletedSetsInProgress,
  resolveActiveSessionExercises,
  resolveResumeExerciseIndex,
  resolveSuggestedWorkoutDay,
  SuggestedWorkoutResolution,
} from './src/utils/sessionExercises';

import { SplashScreen } from './src/components/SplashScreen';
import { OnboardingScreen } from './src/components/OnboardingScreen';
import {
  ActiveWorkoutFinishSummary,
  ActiveWorkoutView,
} from './src/components/ActiveWorkoutView';
import { WorkoutLaunchOverlay } from './src/components/WorkoutLaunchOverlay';
import { AppTabKey, BottomTabBar } from './src/components/BottomTabBar';
import { TodayScreen } from './src/screens/TodayScreen';
import { PlanTab } from './src/components/PlanTab';
import { ProgressTab } from './src/components/ProgressTab';
import { FriendsTab } from './src/components/FriendsTab';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { CheerStormOverlay } from './src/components/CheerStormOverlay';
import {
  ChatNotificationBanner,
  IncomingChatToast,
} from './src/components/ChatNotificationBanner';
import { fetchSocialHub } from './src/services/social';
import { WorkoutSummaryModal } from './src/components/WorkoutSummaryModal';
import { ExerciseDetailModal } from './src/components/ExerciseDetailModal';
import { BodyStatsModal } from './src/components/BodyStatsModal';
import { PlanManagerModal } from './src/components/PlanManagerModal';
import { SessionExercisePickerModal } from './src/components/SessionExercisePickerModal';

function MainApp() {
  const { theme, isDark } = useAppTheme();
  const { t, exerciseName } = useLanguage();

  // Startup splash
  const [showSplash, setShowSplash] = useState(true);

  // Active Tab + lazy keep-alive mounted tab set (prevents unmount/remount stutter)
  const [activeTab, setActiveTab] = useState<AppTabKey>('today');
  const [visitedTabs, setVisitedTabs] = useState<Set<AppTabKey>>(() => new Set(['today']));

  // Subtle tab micro-fade animation
  const tabFadeAnim = useRef(new Animated.Value(1)).current;

  // Single Device Profile, Plans & Shared Canonical Best PRs
  const [activeProfile, setActiveProfile] = useState<UserProfile | null>(null);
  const [profilePlans, setProfilePlans] = useState<WorkoutPlan[]>([]);
  const [activePlan, setActivePlan] = useState<WorkoutPlan | null>(null);
  const [bestPRs, setBestPRs] = useState<{ [exerciseId: string]: PRRecord }>({});
  const [showBodyStatsModal, setShowBodyStatsModal] = useState(false);
  const [showPlanManagerModal, setShowPlanManagerModal] = useState(false);
  const [progressRefreshKey, setProgressRefreshKey] = useState(0);
  const [unreadSocialCount, setUnreadSocialCount] = useState(0);
  const [pendingCheerBursts, setPendingCheerBursts] = useState<PendingCheerBurst[]>([]);
  const [pendingInviteNick, setPendingInviteNick] = useState<{
    nick?: string;
    code?: string;
    seq: number;
  } | null>(null);
  const [pendingChatFriend, setPendingChatFriend] = useState<{
    friendId: string;
    seq: number;
  } | null>(null);
  const [chatToast, setChatToast] = useState<IncomingChatToast | null>(null);
  const activeChatFriendIdRef = useRef<string | null>(null);
  const activeCloudUserIdRef = useRef<string | null>(null);

  // Active workout mode & Pre-workout Session Picker
  const [isAppForeground, setIsAppForeground] = useState(
    () => AppState.currentState === 'active'
  );
  const lastSyncedBadgeRef = useRef<number>(-1);
  const [isActiveWorkout, setIsActiveWorkout] = useState(false);
  const [activeWorkoutDayId, setActiveWorkoutDayId] = useState<string>(getTodayDayId());
  const [autoOpenSessionPicker, setAutoOpenSessionPicker] = useState(false);
  const [sessionPickerTarget, setSessionPickerTarget] = useState<{
    dayPlan: DayPlan;
    progress: DayProgress;
    mode: 'start' | 'edit';
  } | null>(null);

  // Health integration (Apple HealthKit / Health Connect)
  const [healthSummary, setHealthSummary] = useState<HealthDailySummary | null>(null);
  const [isHealthLoading, setIsHealthLoading] = useState(false);

  // Today / Sequence Queue / Active Workout Progress Data
  const [todayDayId, setTodayDayId] = useState<string>(getTodayDayId());
  const [selectedTodayDayId, setSelectedTodayDayId] = useState<string>(getTodayDayId());
  const [weekProgressMap, setWeekProgressMap] = useState<Record<string, DayProgress>>({});
  const [suggestedWorkout, setSuggestedWorkout] = useState<SuggestedWorkoutResolution>(() => ({
    dayId: getTodayDayId(),
    reason: 'scheduled_today',
  }));
  const [dayProgress, setDayProgress] = useState<DayProgress>({ sets: {} });
  const [workoutHistory, setWorkoutHistory] = useState<WorkoutHistoryEntry[]>([]);
  const [streak, setStreak] = useState<number>(0);
  const [launchOverlayInfo, setLaunchOverlayInfo] = useState<{
    workoutName: string;
    firstExerciseName?: string;
    exercisesCount: number;
    totalSets: number;
    isResuming: boolean;
  } | null>(null);

  // Monotonic write sequence guard prevents out-of-order AsyncStorage state reverts on typing
  const setWriteSeqRef = useRef(0);
  const isActiveWorkoutRef = useRef(isActiveWorkout);
  useEffect(() => {
    isActiveWorkoutRef.current = isActiveWorkout;
  }, [isActiveWorkout]);

  // Exercise Detail Modal
  const [previewExercise, setPreviewExercise] = useState<Exercise | null>(null);

  // Summary Modal
  const [showSummaryModal, setShowSummaryModal] = useState(false);
  const [summaryDayName, setSummaryDayName] = useState('');
  const [summaryCompletedSets, setSummaryCompletedSets] = useState(0);
  const [summaryTotalSets, setSummaryTotalSets] = useState(0);
  const [summaryDurationMinutes, setSummaryDurationMinutes] = useState<number | undefined>(undefined);
  const [summaryVolumeKg, setSummaryVolumeKg] = useState<number | undefined>(undefined);
  const [summaryCaloriesBurned, setSummaryCaloriesBurned] = useState<number | undefined>(undefined);
  const [summaryNewPRs, setSummaryNewPRs] = useState<NewPRHighlight[]>([]);

  const refreshHealthIfEnabled = useCallback(async () => {
    try {
      const settings = await getAppSettings();
      if (!settings.healthSyncEnabled) {
        setHealthSummary(null);
        return;
      }
      setIsHealthLoading(true);
      const summary = await fetchTodayHealthSummary();
      setHealthSummary(summary);
      if (settings.creatineRemindersEnabled && settings.creatineSyncWithHealth !== false) {
        void syncSupplementScheduleFromHealth().catch(() => {});
      }
    } finally {
      setIsHealthLoading(false);
    }
  }, []);

  const handleConnectHealth = useCallback(async () => {
    triggerSelectionHaptic();
    setIsHealthLoading(true);
    try {
      const granted = await requestHealthPermissions();
      if (!granted) {
        Alert.alert(
          t('noHealthAccessTitle'),
          Platform.OS === 'ios'
            ? t('healthAccessIosMsg')
            : t('healthAccessAndroidMsg')
        );
        return;
      }
      await updateAppSettings({ healthSyncEnabled: true });
      const summary = await fetchTodayHealthSummary();
      setHealthSummary(summary);
      void syncSupplementScheduleFromHealth().catch(() => {});
      triggerNotificationHaptic('success');
    } finally {
      setIsHealthLoading(false);
    }
  }, [t]);

  const applySocialHubUpdate = useCallback((hub: SocialHubData, explicitUserId?: string) => {
    const unread = hub.totalUnread || 0;
    setUnreadSocialCount((prev) => (prev === unread ? prev : unread));
    if (lastSyncedBadgeRef.current !== unread) {
      lastSyncedBadgeRef.current = unread;
      void syncAppIconBadgeCount(unread);
    }
    if (hub.pendingCheerBursts && hub.pendingCheerBursts.length > 0) {
      setPendingCheerBursts((prev) =>
        prev.length > 0 ? [...prev, ...hub.pendingCheerBursts!] : hub.pendingCheerBursts!
      );
    }
    const uid = explicitUserId || activeCloudUserIdRef.current;
    if (uid && Array.isArray(hub.friends)) {
      void notifyIncomingChatMessages(
        hub.friends,
        uid,
        activeChatFriendIdRef.current,
        (toast) => setChatToast(toast)
      );
    }
  }, []);

  useEffect(() => {
    activeCloudUserIdRef.current = activeProfile?.cloudUserId || null;
  }, [activeProfile?.cloudUserId]);

  useEffect(() => {
    if (activeTab !== 'friends') {
      activeChatFriendIdRef.current = null;
    }
  }, [activeTab]);

  // Keep screen awake ONLY during active workout in foreground (saves ProMotion + OLED power)
  useEffect(() => {
    if (isActiveWorkout && isAppForeground) {
      void activateKeepAwakeAsync('active-workout').catch(() => {});
    } else {
      void deactivateKeepAwake('active-workout').catch(() => {});
    }
    return () => {
      void deactivateKeepAwake('active-workout').catch(() => {});
    };
  }, [isActiveWorkout, isAppForeground]);

  useEffect(() => {
    registerCloudAutoSyncTrigger(scheduleAutoCloudSync);
    setupCreatineNotificationCategories();

    const routeChatNotification = (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      handleNotificationResponse(response);
      setProgressRefreshKey((k) => k + 1);
      const data: any = response.notification.request.content.data;
      if (data?.type === 'chat_message' && data?.friendId) {
        if (isActiveWorkoutRef.current) {
          cancelRestFinishedNotification();
          void stopWorkoutLiveActivity({
            summaryTitle: t('workoutAbortedTitle'),
            summarySubtitle: t('workoutAbortedSub'),
          });
          setIsActiveWorkout(false);
          setLaunchOverlayInfo(null);
        }
        setVisitedTabs((prev) => {
          if (prev.has('friends')) return prev;
          const next = new Set(prev);
          next.add('friends');
          return next;
        });
        setActiveTab('friends');
        setPendingChatFriend({ friendId: String(data.friendId), seq: Date.now() });
      }
    };

    const receivedSubscription = Notifications.addNotificationReceivedListener((notification) => {
      const data: any = notification?.request?.content?.data;
      // Only fetch social hub for remote/chat/cheer notifications, not local rest timers or supplements
      if (data?.type && data.type !== 'chat_message' && data.type !== 'cheer') {
        return;
      }
      fetchSocialHub()
        .then((res) => {
          if (res.ok && res.hub) {
            applySocialHubUpdate(res.hub);
          }
        })
        .catch(() => {});
    });

    const responseSubscription = Notifications.addNotificationResponseReceivedListener((response) => {
      routeChatNotification(response);
    });
    Notifications.getLastNotificationResponseAsync()
      .then((last) => {
        if (last) routeChatNotification(last);
      })
      .catch(() => {});

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      setIsAppForeground(nextState === 'active');
      if (nextState === 'active') {
        const freshDayId = getTodayDayId();
        setTodayDayId((prev) => (prev === freshDayId ? prev : freshDayId));
        refreshHealthIfEnabled();
        if (!isActiveWorkoutRef.current) {
          cancelRestFinishedNotification();
        }
        fetchSocialHub()
          .then((res) => {
            if (res.ok && res.hub) {
              applySocialHubUpdate(res.hub);
            }
          })
          .catch(() => {});
        if (!isActiveWorkoutRef.current) {
          pullIfCloudNewer()
            .then(async (pullRes) => {
              if (pullRes.updated) {
                const refreshed = await getActiveProfile();
                setActiveProfile(refreshed);
                await loadUserWorkspace(refreshed);
                setProgressRefreshKey((k) => k + 1);
              }
            })
            .catch(() => {});
        }
      }
    });

    return () => {
      receivedSubscription.remove();
      responseSubscription.remove();
      appStateSub.remove();
    };
  }, [refreshHealthIfEnabled, applySocialHubUpdate]);

  // Register push notifications ONCE per cloud login (never re-trigger on every tab switch)
  useEffect(() => {
    if (!activeProfile?.cloudUserId) return;
    void ensureNotificationPermissions(true);
    void registerExpoPushTokenIfSupported();
  }, [activeProfile?.cloudUserId]);

  // Background social poll ONLY when outside FriendsTab (FriendsTab manages its own poll while active)
  useEffect(() => {
    if (!activeProfile?.cloudUserId || !isAppForeground || activeTab === 'friends') return;
    const pollMs = isActiveWorkout ? 15000 : 12000;
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      fetchSocialHub()
        .then((res) => {
          if (res.ok && res.hub) {
            applySocialHubUpdate(res.hub, activeProfile.cloudUserId || undefined);
          }
        })
        .catch(() => {});
    }, pollMs);
    return () => clearInterval(timer);
  }, [activeProfile?.cloudUserId, activeTab, isActiveWorkout, isAppForeground, applySocialHubUpdate]);

  const loadUserWorkspace = useCallback(
    async (profile: UserProfile | null) => {
      if (!profile) {
        setProfilePlans([]);
        setActivePlan(null);
        setBestPRs({});
        setStreak(0);
        setWeekProgressMap({});
        setDayProgress({ sets: {} });
        return;
      }

      const [{ plans, activePlan: ap }, curStreak, weekMap, prs, history] = await Promise.all([
        getActiveWorkoutPlan(profile.id),
        getWorkoutStreak(profile.id),
        loadWeekProgressMap(undefined, profile.id),
        getAllBestPRs(profile.id),
        getWorkoutHistory(profile.id),
      ]);

      const resolvedDays = ap?.days?.length ? ap.days : WORKOUT_PLAN;
      const suggestion = resolveSuggestedWorkoutDay(resolvedDays, history, weekMap, todayDayId);

      setProfilePlans(plans);
      setActivePlan(ap);
      setWorkoutHistory(history);
      setStreak(curStreak);
      setWeekProgressMap(weekMap);
      setSuggestedWorkout(suggestion);
      setSelectedTodayDayId(suggestion.dayId);
      setDayProgress(weekMap[suggestion.dayId] || { sets: {} });
      setBestPRs(prs);

      activeCloudUserIdRef.current = profile.cloudUserId || null;
      if (profile.cloudUserId) {
        fetchSocialHub()
          .then((res) => {
            if (res.ok && res.hub) {
              applySocialHubUpdate(res.hub, profile.cloudUserId || undefined);
            }
          })
          .catch(() => {});
      } else {
        setUnreadSocialCount(0);
        void syncAppIconBadgeCount(0);
      }
    },
    [todayDayId, applySocialHubUpdate]
  );

  const initApp = useCallback(async () => {
    try {
      const [settings, current] = await Promise.all([
        getAppSettings(),
        getActiveProfile(),
      ]);
      syncRemindersWithSettings(settings);
      setActiveProfile(current);
      await loadUserWorkspace(current);
      if (current?.cloudUserId) {
        pullIfCloudNewer()
          .then(async (pullRes) => {
            if (pullRes.updated) {
              const refreshed = await getActiveProfile();
              setActiveProfile(refreshed);
              await loadUserWorkspace(refreshed);
              setProgressRefreshKey((k) => k + 1);
            }
          })
          .catch(() => {});
      }
      if (settings.healthSyncEnabled) {
        refreshHealthIfEnabled();
      }
    } catch (e) {
      console.warn('Initialization error', e);
    }
  }, [loadUserWorkspace, refreshHealthIfEnabled]);

  useEffect(() => {
    initApp();
  }, [initApp]);

  const handleSwitchTab = useCallback(
    (targetTab: AppTabKey) => {
      if (targetTab === activeTab) return;
      triggerSelectionHaptic();

      setVisitedTabs((prev) => {
        if (prev.has(targetTab)) return prev;
        const next = new Set(prev);
        next.add(targetTab);
        return next;
      });

      tabFadeAnim.setValue(0.92);
      setActiveTab(targetTab);

      Animated.timing(tabFadeAnim, {
        toValue: 1,
        duration: 100,
        useNativeDriver: true,
      }).start();
    },
    [activeTab, tabFadeAnim]
  );

  const handleOnboardingComplete = async (profile: UserProfile) => {
    setActiveProfile(profile);
    await loadUserWorkspace(profile);
    const settings = await getAppSettings();
    syncRemindersWithSettings(settings);
    if (settings.healthSyncEnabled) {
      refreshHealthIfEnabled();
    }
    setProgressRefreshKey((k) => k + 1);
  };

  const handlePlansUpdated = async () => {
    if (!activeProfile) return;
    const [{ plans, activePlan: ap }, weekMap, history] = await Promise.all([
      getActiveWorkoutPlan(activeProfile.id),
      loadWeekProgressMap(undefined, activeProfile.id),
      getWorkoutHistory(activeProfile.id),
    ]);
    const resolvedDays = ap?.days?.length ? ap.days : WORKOUT_PLAN;
    const suggestion = resolveSuggestedWorkoutDay(resolvedDays, history, weekMap, todayDayId);
    setProfilePlans(plans);
    setActivePlan(ap);
    setWorkoutHistory(history);
    setWeekProgressMap(weekMap);
    setSuggestedWorkout(suggestion);
    setSelectedTodayDayId(suggestion.dayId);
    setDayProgress(weekMap[suggestion.dayId] || { sets: {} });
    setProgressRefreshKey((k) => k + 1);
    if (ap) {
      getAppSettings()
        .then((s) => {
          if (s.calendarSyncEnabled) {
            return syncWorkoutScheduleWithDevice(ap, s);
          }
          return null;
        })
        .catch(() => {});
    }
  };

  const handleFullDataRefresh = async () => {
    const current = await getActiveProfile();
    setActiveProfile(current);
    await loadUserWorkspace(current);
    refreshHealthIfEnabled();
    setProgressRefreshKey((k) => k + 1);
  };

  const handleAppReset = () => {
    if (isActiveWorkoutRef.current) {
      cancelRestFinishedNotification();
      void stopWorkoutLiveActivity({
        summaryTitle: t('workoutAbortedTitle'),
        summarySubtitle: t('workoutAbortedSub'),
      });
    }
    setWriteSeqRef.current += 1;
    setIsActiveWorkout(false);
    setLaunchOverlayInfo(null);
    setSessionPickerTarget(null);
    setShowBodyStatsModal(false);
    setShowPlanManagerModal(false);
    setShowSummaryModal(false);
    setPreviewExercise(null);
    setHealthSummary(null);
    setActiveTab('today');
    setVisitedTabs(new Set(['today']));
    setActiveProfile(null);
    setProfilePlans([]);
    setActivePlan(null);
    setBestPRs({});
    setStreak(0);
    setWeekProgressMap({});
    setDayProgress({ sets: {} });
  };

  const handleSelectTodayWorkoutDay = async (dayId: string) => {
    setSelectedTodayDayId(dayId);
    const cached = weekProgressMap[dayId];
    if (cached) {
      setDayProgress(cached);
    } else if (activeProfile) {
      const fresh = await loadDayProgress(dayId, undefined, activeProfile.id);
      setDayProgress(fresh);
      setWeekProgressMap((prev) => ({ ...prev, [dayId]: fresh }));
    } else {
      setDayProgress({ sets: {} });
    }
  };

  const handleUpdateSet = async (
    exerciseId: string,
    setIndex: number,
    data: Partial<SetEntry>,
    _restSeconds: number
  ) => {
    if (!activeProfile) return;

    const seq = ++setWriteSeqRef.current;
    const targetDayId = activeWorkoutDayId;

    // Immediate synchronous UI state update prevents text input bounce/reset while typing
    setDayProgress((prev) => {
      const nextSets = { ...prev.sets };
      const exSets = { ...(nextSets[exerciseId] || {}) };
      const existing = exSets[setIndex] || { completed: false };
      exSets[setIndex] = { ...existing, ...data };
      nextSets[exerciseId] = exSets;
      return { ...prev, sets: nextSets };
    });

    try {
      const updated = await saveSetEntry(
        targetDayId,
        exerciseId,
        setIndex,
        data,
        undefined,
        activeProfile.id
      );
      setWeekProgressMap((prev) => ({ ...prev, [targetDayId]: updated }));
      if (seq === setWriteSeqRef.current && isActiveWorkoutRef.current) {
        setDayProgress(updated);
      }
    } catch (e) {
      console.error('Error saving set', e);
    }
  };

  const handleBatchUpdateSets = async (
    updates: Array<{ exerciseId: string; setIndex: number; entry: Partial<SetEntry> }>
  ) => {
    if (!activeProfile || updates.length === 0) return;

    const seq = ++setWriteSeqRef.current;
    const targetDayId = activeWorkoutDayId;

    setDayProgress((prev) => {
      const nextSets = { ...prev.sets };
      for (const u of updates) {
        const exSets = { ...(nextSets[u.exerciseId] || {}) };
        const existing = exSets[u.setIndex] || { completed: false };
        exSets[u.setIndex] = { ...existing, ...u.entry };
        nextSets[u.exerciseId] = exSets;
      }
      return { ...prev, sets: nextSets };
    });

    try {
      const updated = await saveBatchSetEntries(
        targetDayId,
        updates,
        undefined,
        activeProfile.id
      );
      setWeekProgressMap((prev) => ({ ...prev, [targetDayId]: updated }));
      if (seq === setWriteSeqRef.current && isActiveWorkoutRef.current) {
        setDayProgress(updated);
      }
    } catch (e) {
      console.error('Error batch saving sets', e);
    }
  };

  const handleDeleteSetEntry = async (exerciseId: string, setIndex: number) => {
    if (!activeProfile) return;
    const seq = ++setWriteSeqRef.current;
    const targetDayId = activeWorkoutDayId;

    setDayProgress((prev) => {
      const nextSets = { ...prev.sets };
      if (nextSets[exerciseId]) {
        const exSets = { ...nextSets[exerciseId] };
        delete exSets[setIndex];
        nextSets[exerciseId] = exSets;
      }
      return { ...prev, sets: nextSets };
    });

    try {
      const updated = await deleteSetEntry(
        targetDayId,
        exerciseId,
        setIndex,
        undefined,
        activeProfile.id
      );
      setWeekProgressMap((prev) => ({ ...prev, [targetDayId]: updated }));
      if (seq === setWriteSeqRef.current && isActiveWorkoutRef.current) {
        setDayProgress(updated);
      }
    } catch (e) {
      console.error('Error deleting set entry', e);
    }
  };

  const handleSaveSessionConfig = async (config: SessionExerciseConfig) => {
    if (!activeProfile) return;
    const seq = ++setWriteSeqRef.current;
    const targetDayId = activeWorkoutDayId;
    setDayProgress((prev) => ({ ...prev, sessionConfig: config }));
    try {
      const updated = await saveSessionExerciseConfig(
        targetDayId,
        config,
        undefined,
        activeProfile.id
      );
      setWeekProgressMap((prev) => ({ ...prev, [targetDayId]: updated }));
      if (seq === setWriteSeqRef.current && isActiveWorkoutRef.current) {
        setDayProgress(updated);
      }
    } catch (e) {
      console.error('Error saving session config', e);
    }
  };

  const planDays: DayPlan[] = activePlan?.days?.length ? activePlan.days : WORKOUT_PLAN;

  const launchActiveWorkout = async (plan: DayPlan, prog: DayProgress) => {
    setWriteSeqRef.current += 1;
    let workingProg = prog;
    if (activeProfile && (!prog.startedAt || prog.finishedAt)) {
      workingProg = await markWorkoutStarted(plan.id, undefined, activeProfile.id).catch(
        () => ({ ...prog, startedAt: new Date().toISOString() })
      );
      setWeekProgressMap((prev) => ({ ...prev, [plan.id]: workingProg }));
    }

    const raw = plan.exercises || [];
    const { active: effectiveList } = resolveActiveSessionExercises(raw, workingProg.sessionConfig);

    let completedInSession = 0;
    for (const ex of effectiveList) {
      const setsMap = workingProg.sets?.[ex.id] || {};
      for (const entry of Object.values(setsMap)) {
        if (entry?.completed) completedInSession++;
      }
    }

    const resumeIdx = resolveResumeExerciseIndex(
      effectiveList,
      workingProg.sets,
      workingProg.sessionConfig?.activeExerciseId
    );
    const firstEx = effectiveList[resumeIdx] || effectiveList[0] || raw[0];
    const total = effectiveList.reduce((sum, e) => {
      const loggedIndices = Object.keys(workingProg.sets?.[e.id] || {}).map((k) => Number(k));
      const maxLogged = loggedIndices.length > 0 ? Math.max(...loggedIndices) + 1 : 0;
      return sum + Math.max(e.sets, maxLogged);
    }, 0);

    let resumeSetOneBased = 1;
    if (firstEx) {
      const firstSets = workingProg.sets?.[firstEx.id] || {};
      for (let i = 0; i < firstEx.sets; i++) {
        if (!firstSets[i]?.completed) {
          resumeSetOneBased = i + 1;
          break;
        }
      }
    }

    const localizedFirstExName = firstEx ? exerciseName(firstEx.id, firstEx.name) : undefined;

    setDayProgress(workingProg);
    setActiveWorkoutDayId(plan.id);
    setSelectedTodayDayId(plan.id);
    setAutoOpenSessionPicker(false);
    setLaunchOverlayInfo({
      workoutName: plan.name,
      firstExerciseName: localizedFirstExName,
      exercisesCount: effectiveList.length,
      totalSets: total,
      isResuming: completedInSession > 0,
    });
    setIsActiveWorkout(true);

    if (firstEx && localizedFirstExName) {
      startWorkoutLiveActivity({
        workoutName: plan.name,
        exerciseName: localizedFirstExName,
        currentSet: resumeSetOneBased,
        totalSets: firstEx.sets,
        completedSets: completedInSession,
        totalWorkoutSets: total,
      });
    }
  };

  const handleConfigureSession = async (dayId?: string) => {
    const targetDay = dayId || selectedTodayDayId;
    const plan = planDays.find((p) => p.id === targetDay);
    if (!plan || !plan.exercises || plan.exercises.length === 0) return;

    let prog: DayProgress = dayProgress;
    if (activeProfile) {
      prog = await loadDayProgress(targetDay, undefined, activeProfile.id);
      if (targetDay === selectedTodayDayId) setDayProgress(prog);
    }

    setSessionPickerTarget({ dayPlan: plan, progress: prog, mode: 'edit' });
  };

  const handleStartWorkout = async (dayId?: string) => {
    const targetDay = dayId || selectedTodayDayId;
    const plan = planDays.find((p) => p.id === targetDay);
    if (!plan || !plan.exercises || plan.exercises.length === 0) return;

    let prog: DayProgress = weekProgressMap[targetDay] || { sets: {} };
    if (activeProfile) {
      prog = await loadDayProgress(targetDay, undefined, activeProfile.id);
      setWeekProgressMap((prev) => ({ ...prev, [targetDay]: prog }));
    }

    const completedInSession = countCompletedSetsInProgress(prog);

    if (!prog.sessionConfig && completedInSession === 0) {
      // Pre-workout configuration modal happens BEFORE launching ActiveWorkoutView
      setSessionPickerTarget({ dayPlan: plan, progress: prog, mode: 'start' });
      return;
    }

    await launchActiveWorkout(plan, prog);
  };

  const handleConfirmPreWorkoutPicker = async (config: SessionExerciseConfig) => {
    const target = sessionPickerTarget;
    if (!target) return;

    const mergedConfig: SessionExerciseConfig = {
      ...config,
      activeExerciseId: config.activeExerciseId ?? target.progress.sessionConfig?.activeExerciseId,
    };

    const updatedProgress: DayProgress = {
      ...target.progress,
      sessionConfig: mergedConfig,
    };

    if (activeProfile) {
      setWeekProgressMap((prev) => ({ ...prev, [target.dayPlan.id]: updatedProgress }));
      if (target.dayPlan.id === selectedTodayDayId) {
        setDayProgress(updatedProgress);
      }
      try {
        await saveSessionExerciseConfig(target.dayPlan.id, mergedConfig, undefined, activeProfile.id);
      } catch (e) {
        console.error('Error saving pre-workout session config', e);
      }
    }

    setSessionPickerTarget(null);
    if (target.mode === 'start') {
      await launchActiveWorkout(target.dayPlan, updatedProgress);
    }
  };

  const refreshQueueAfterWorkoutChange = async (preferredDayId?: string) => {
    if (!activeProfile) return;
    const [weekMap, history] = await Promise.all([
      loadWeekProgressMap(undefined, activeProfile.id),
      getWorkoutHistory(activeProfile.id),
    ]);
    const suggestion = resolveSuggestedWorkoutDay(planDays, history, weekMap, todayDayId);
    setWorkoutHistory(history);
    setWeekProgressMap(weekMap);
    setSuggestedWorkout(suggestion);
    const nextSelected = preferredDayId || suggestion.dayId;
    setSelectedTodayDayId(nextSelected);
    setDayProgress(weekMap[nextSelected] || { sets: {} });
  };

  const handleExitWorkout = async () => {
    setWriteSeqRef.current += 1;
    setLaunchOverlayInfo(null);
    setIsActiveWorkout(false);
    cancelRestFinishedNotification();
    await stopWorkoutLiveActivity({
      summaryTitle: t('workoutAbortedTitle'),
      summarySubtitle: t('workoutAbortedSub'),
    });
    await refreshQueueAfterWorkoutChange(activeWorkoutDayId);
  };

  const handleDiscardWorkout = async () => {
    setWriteSeqRef.current += 1;
    setLaunchOverlayInfo(null);
    setIsActiveWorkout(false);
    cancelRestFinishedNotification();
    await stopWorkoutLiveActivity({
      summaryTitle: t('workoutAbortedTitle'),
      summarySubtitle: t('workoutAbortedSub'),
    });
    if (activeProfile) {
      await resetDayProgress(activeWorkoutDayId, undefined, activeProfile.id);
    }
    await refreshQueueAfterWorkoutChange();
  };

  const handleFinishWorkout = async (summary?: ActiveWorkoutFinishSummary) => {
    const workoutDayPlan = planDays.find((p) => p.id === activeWorkoutDayId);
    if (!workoutDayPlan) return;

    setWriteSeqRef.current += 1;
    setLaunchOverlayInfo(null);
    setIsActiveWorkout(false);
    cancelRestFinishedNotification();

    const exercises = summary?.exercises || workoutDayPlan.exercises || [];
    const total = summary?.totalSets ?? exercises.reduce((sum, e) => sum + e.sets, 0);
    let done = summary?.completedSets ?? 0;
    if (summary?.completedSets === undefined) {
      for (const e of exercises) {
        const exSets = dayProgress.sets[e.id] || {};
        done += Object.values(exSets).filter((s) => s?.completed).length;
      }
    }

    let totalVolumeKg = summary?.totalVolumeKg || 0;
    let caloriesBurned = summary?.caloriesBurned || 0;
    let newPRs: NewPRHighlight[] = [];

    if (activeProfile) {
      const completedMeta = await markWorkoutCompleted(
        activeWorkoutDayId,
        workoutDayPlan.name,
        done,
        total,
        undefined,
        activeProfile.id,
        {
          planId: activePlan?.id,
          planName: activePlan?.name,
          durationMinutes: summary?.durationMinutes,
          caloriesBurned: summary?.caloriesBurned,
          bodyWeightKg: activeProfile.weight,
          exercises,
          setsMap: dayProgress.sets,
        }
      );
      totalVolumeKg = completedMeta.totalVolumeKg || totalVolumeKg;
      caloriesBurned = completedMeta.caloriesBurned || caloriesBurned;
      newPRs = completedMeta.newPRs || [];

      if (caloriesBurned > 0) {
        const endDate = new Date(completedMeta.completedAt);
        const startMs = completedMeta.startedAt
          ? new Date(completedMeta.startedAt).getTime()
          : endDate.getTime() - (summary?.durationMinutes || 45) * 60 * 1000;
        const startDate = new Date(isNaN(startMs) ? endDate.getTime() - 45 * 60 * 1000 : startMs);
        getAppSettings()
          .then(async (s) => {
            if (!s.healthSyncEnabled) return;
            const exported = await recordWorkoutCaloriesToHealth({
              workoutName: workoutDayPlan.name,
              caloriesBurned,
              startDate,
              endDate,
            });
            if (exported) {
              await markWorkoutHistoryHealthExported(activeProfile.id, completedMeta.completedAt);
              const updatedHist = await getWorkoutHistory(activeProfile.id);
              setWorkoutHistory(updatedHist);
              await refreshHealthIfEnabled();
            }
          })
          .catch(() => {});
      }

      const [curStreak, updatedPRs] = await Promise.all([
        getWorkoutStreak(activeProfile.id),
        getAllBestPRs(activeProfile.id),
      ]);
      setStreak(curStreak);
      setBestPRs(updatedPRs);
      setProgressRefreshKey((k) => k + 1);
      await refreshQueueAfterWorkoutChange();
    }

    await stopWorkoutLiveActivity({
      summaryTitle: t('workoutCompletedTitle'),
      summarySubtitle: t('workoutCompletedSub', { done, total }),
    });

    setSummaryDayName(workoutDayPlan.name);
    setSummaryCompletedSets(done);
    setSummaryTotalSets(total);
    setSummaryDurationMinutes(summary?.durationMinutes);
    setSummaryVolumeKg(totalVolumeKg);
    setSummaryCaloriesBurned(caloriesBurned > 0 ? caloriesBurned : undefined);
    setSummaryNewPRs(newPRs);
    setShowSummaryModal(true);

    triggerNotificationHaptic('success');
  };

  const currentPlan =
    planDays.find((p) => p.id === selectedTodayDayId) ||
    planDays.find((p) => p.id === todayDayId) ||
    planDays[0];
  const activeWorkoutPlan = planDays.find((p) => p.id === activeWorkoutDayId) || planDays[0];
  const extraLibraryExercises = useMemo(
    () => profilePlans.flatMap((p) => p.days.flatMap((d) => d.exercises || [])),
    [profilePlans]
  );

  const { todayWorkoutCalories, unexportedTodayWorkoutCalories } = useMemo(() => {
    const todayStr = getLocalDateKey();
    const todayEntries = workoutHistory.filter((h) => h.date === todayStr);
    let totalKcal = 0;
    let unexportedKcal = 0;
    const completedDayIds = new Set<string>();
    for (const h of todayEntries) {
      completedDayIds.add(h.dayId);
      const k = Math.round(h.caloriesBurned || 0);
      totalKcal += k;
      if (!h.healthExported) {
        unexportedKcal += k;
      }
    }
    // Include calories burned so far during any in-progress session today (not yet finished/exported)
    const liveProgress = weekProgressMap[selectedTodayDayId] || dayProgress;
    if (!completedDayIds.has(selectedTodayDayId) && liveProgress?.sets) {
      const liveEx = currentPlan?.exercises || [];
      const inProgressKcal = estimateWorkoutCalories({
        exercises: liveEx,
        setsMap: liveProgress.sets,
        bodyWeightKg: activeProfile?.weight,
      });
      totalKcal += inProgressKcal;
      unexportedKcal += inProgressKcal;
    }
    return {
      todayWorkoutCalories: totalKcal,
      unexportedTodayWorkoutCalories: unexportedKcal,
    };
  }, [workoutHistory, weekProgressMap, selectedTodayDayId, dayProgress, currentPlan, activeProfile?.weight]);

  const incomingUrl = Linking.useLinkingURL();
  const lastHandledUrlRef = useRef<string | null>(null);

  useEffect(() => {
    if (!incomingUrl || showSplash || !activeProfile) return;
    if (lastHandledUrlRef.current === incomingUrl) return;

    const cmd = parseVoiceDeepLink(incomingUrl);
    if (!cmd) return;
    lastHandledUrlRef.current = incomingUrl;

    const exitWorkoutForRoute = () => {
      if (isActiveWorkoutRef.current) {
        cancelRestFinishedNotification();
        void stopWorkoutLiveActivity({
          summaryTitle: t('workoutAbortedTitle'),
          summarySubtitle: t('workoutAbortedSub'),
        });
        setLaunchOverlayInfo(null);
        setIsActiveWorkout(false);
      }
    };

    if (cmd.type === 'start_workout') {
      handleStartWorkout(cmd.dayId);
    } else if (cmd.type === 'open_plan') {
      exitWorkoutForRoute();
      handleSwitchTab('plan');
    } else if (cmd.type === 'open_progress') {
      exitWorkoutForRoute();
      handleSwitchTab('progress');
    } else if (cmd.type === 'open_friends') {
      exitWorkoutForRoute();
      handleSwitchTab('friends');
    } else if (cmd.type === 'add_friend') {
      exitWorkoutForRoute();
      setPendingInviteNick({ nick: cmd.nickname || '', code: cmd.inviteCode, seq: Date.now() });
      handleSwitchTab('friends');
    } else if (cmd.type === 'open_settings') {
      exitWorkoutForRoute();
      handleSwitchTab('settings');
    } else if (cmd.type === 'log_weight') {
      exitWorkoutForRoute();
      setShowBodyStatsModal(true);
    } else if (cmd.type === 'sync_calendar' && activePlan) {
      getAppSettings()
        .then(async (s) => {
          const updated = await updateAppSettings({
            calendarSyncEnabled: true,
          });
          const res = await syncWorkoutScheduleWithDevice(activePlan, updated || s);
          if (res.ok) {
            Alert.alert(
              t('calendarSyncedSuccessTitle'),
              t('calendarSyncedSuccessBody', {
                events: res.eventsCreated,
              })
            );
          }
        })
        .catch(() => {});
    }
  }, [incomingUrl, showSplash, activeProfile, activePlan, t]);

  if (showSplash) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.bg }}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <SplashScreen onFinish={() => setShowSplash(false)} />
      </View>
    );
  }

  if (!activeProfile) {
    return (
      <View style={[styles.safeArea, { backgroundColor: theme.bg }]}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <OnboardingScreen onCompleted={handleOnboardingComplete} />
      </View>
    );
  }

  if (isActiveWorkout) {
    return (
      <TabActivityProvider active={isAppForeground}>
        <View style={[styles.safeArea, { backgroundColor: theme.bg }]}>
          <StatusBar style={isDark ? 'light' : 'dark'} />
          <ActiveWorkoutView
            dayPlan={activeWorkoutPlan}
            profileId={activeProfile.id}
            extraLibraryExercises={extraLibraryExercises}
            dayProgress={dayProgress}
            autoOpenSessionPicker={autoOpenSessionPicker}
            onUpdateSet={handleUpdateSet}
            onBatchUpdateSets={handleBatchUpdateSets}
            onDeleteSetEntry={handleDeleteSetEntry}
            onSaveSessionConfig={handleSaveSessionConfig}
            onFinishWorkout={handleFinishWorkout}
            onExitWorkout={handleExitWorkout}
            onDiscardWorkout={handleDiscardWorkout}
          />
          {launchOverlayInfo && (
            <WorkoutLaunchOverlay
              visible={true}
              workoutName={launchOverlayInfo.workoutName}
              firstExerciseName={launchOverlayInfo.firstExerciseName}
              exercisesCount={launchOverlayInfo.exercisesCount}
              totalSets={launchOverlayInfo.totalSets}
              isResuming={launchOverlayInfo.isResuming}
              onFinished={() => setLaunchOverlayInfo(null)}
            />
          )}
          <ChatNotificationBanner
            toast={chatToast}
            onDismiss={() => setChatToast(null)}
            onPress={async (fr) => {
              setChatToast(null);
              await handleExitWorkout();
              setVisitedTabs((prev) => {
                if (prev.has('friends')) return prev;
                const next = new Set(prev);
                next.add('friends');
                return next;
              });
              setActiveTab('friends');
              setPendingChatFriend({ friendId: fr.userId, seq: Date.now() });
            }}
          />
        </View>
      </TabActivityProvider>
    );
  }

  return (
    <View style={[styles.safeArea, { backgroundColor: theme.bg }]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

        {/* Animated Keep-Alive Tab Container */}
        <Animated.View
          style={[
            styles.animatedTabContainer,
            {
              opacity: tabFadeAnim,
            },
          ]}
        >
          {visitedTabs.has('today') && (
            <TabActivityProvider active={isAppForeground && activeTab === 'today'}>
              <View style={[styles.tabSlot, { display: activeTab === 'today' ? 'flex' : 'none' }]}>
                <TodayScreen
                  activeProfile={activeProfile}
                  activePlan={activePlan}
                  planDays={planDays}
                  todayDayId={todayDayId}
                  suggestedDayId={suggestedWorkout.dayId}
                  suggestedReason={suggestedWorkout.reason}
                  currentPlan={currentPlan}
                  dayProgress={dayProgress}
                  weekProgressMap={weekProgressMap}
                  streak={streak}
                  bestPRs={bestPRs}
                  healthSummary={healthSummary}
                  todayWorkoutCalories={todayWorkoutCalories}
                  unexportedTodayWorkoutCalories={unexportedTodayWorkoutCalories}
                  isHealthLoading={isHealthLoading}
                  onRefreshHealth={refreshHealthIfEnabled}
                  onConnectHealth={handleConnectHealth}
                  onConfigureSession={() => handleConfigureSession(currentPlan.id)}
                  onOpenPlanManager={() => setShowPlanManagerModal(true)}
                  onOpenBodyStats={() => setShowBodyStatsModal(true)}
                  onSelectWorkoutDay={handleSelectTodayWorkoutDay}
                  onStartWorkout={(dayId) => handleStartWorkout(dayId)}
                  onOpenExerciseDetail={(ex) => setPreviewExercise(ex)}
                  onSwitchToPlanTab={() => handleSwitchTab('plan')}
                />
              </View>
            </TabActivityProvider>
          )}

          {visitedTabs.has('plan') && (
            <TabActivityProvider active={isAppForeground && activeTab === 'plan'}>
              <View style={[styles.tabSlot, { display: activeTab === 'plan' ? 'flex' : 'none' }]}>
                <PlanTab
                  profileId={activeProfile.id}
                  activePlan={activePlan}
                  allPlansCount={profilePlans.length}
                  extraLibraryExercises={extraLibraryExercises}
                  bestPRs={bestPRs}
                  onOpenPlanManager={() => setShowPlanManagerModal(true)}
                  onPlanUpdated={handlePlansUpdated}
                  onLibraryChanged={() => setProgressRefreshKey((k) => k + 1)}
                  onSelectExerciseForPR={() => handleSwitchTab('progress')}
                  onStartWorkoutForDay={(dayId) => handleStartWorkout(dayId)}
                />
              </View>
            </TabActivityProvider>
          )}

          {visitedTabs.has('progress') && (
            <TabActivityProvider active={isAppForeground && activeTab === 'progress'}>
              <View style={[styles.tabSlot, { display: activeTab === 'progress' ? 'flex' : 'none' }]}>
                <ProgressTab
                  activeProfile={activeProfile}
                  activePlan={activePlan}
                  profilePlans={profilePlans}
                  extraExercises={extraLibraryExercises}
                  refreshKey={progressRefreshKey}
                  isTabActive={activeTab === 'progress'}
                />
              </View>
            </TabActivityProvider>
          )}

          {visitedTabs.has('friends') && (
            <TabActivityProvider active={isAppForeground && activeTab === 'friends'}>
              <View style={[styles.tabSlot, { display: activeTab === 'friends' ? 'flex' : 'none' }]}>
                <FriendsTab
                  activeProfile={activeProfile}
                  isTabActive={activeTab === 'friends'}
                  onProfileUpdated={(updated) => {
                    setActiveProfile(updated);
                    setProgressRefreshKey((k) => k + 1);
                  }}
                  onHubUpdated={(hub) => {
                    applySocialHubUpdate(hub, activeProfile.cloudUserId || undefined);
                  }}
                  onUnreadCountChanged={(count) => {
                    setUnreadSocialCount(count);
                    if (lastSyncedBadgeRef.current !== count) {
                      lastSyncedBadgeRef.current = count;
                      void syncAppIconBadgeCount(count);
                    }
                  }}
                  onDataImported={handleFullDataRefresh}
                  pendingInviteNick={pendingInviteNick}
                  pendingChatFriend={pendingChatFriend}
                  onActiveChatFriendChanged={(friendId) => {
                    activeChatFriendIdRef.current = friendId;
                  }}
                  onCheerBursts={(bursts) => {
                    if (bursts.length > 0) {
                      setPendingCheerBursts((prev) => [...prev, ...bursts]);
                    }
                  }}
                />
              </View>
            </TabActivityProvider>
          )}

          {visitedTabs.has('settings') && (
            <TabActivityProvider active={isAppForeground && activeTab === 'settings'}>
              <View style={[styles.tabSlot, { display: activeTab === 'settings' ? 'flex' : 'none' }]}>
                <SettingsScreen
                  activeProfile={activeProfile}
                  onProfileUpdated={(updated) => {
                    setActiveProfile(updated);
                    setProgressRefreshKey((k) => k + 1);
                  }}
                  onSettingsUpdated={(next) => {
                    if (!next.healthSyncEnabled) {
                      setHealthSummary(null);
                    }
                  }}
                  onDataImported={handleFullDataRefresh}
                  onLibraryChanged={() => setProgressRefreshKey((k) => k + 1)}
                  onHealthSynced={(summary) => setHealthSummary(summary)}
                  onAppReset={handleAppReset}
                />
              </View>
            </TabActivityProvider>
          )}
        </Animated.View>

        {/* Extracted 5-Tab Bottom Navigation Bar */}
        <BottomTabBar
          activeTab={activeTab}
          onSelectTab={handleSwitchTab}
          friendsBadgeCount={unreadSocialCount}
        />

        {/* Pre-Workout Session Checklist & Drag-Drop Order Picker */}
        {sessionPickerTarget && (
          <SessionExercisePickerModal
            visible={true}
            onClose={() => setSessionPickerTarget(null)}
            exercises={sessionPickerTarget.dayPlan.exercises || []}
            extraLibraryExercises={extraLibraryExercises}
            dayProgress={sessionPickerTarget.progress}
            initialConfig={sessionPickerTarget.progress.sessionConfig}
            mode={sessionPickerTarget.mode}
            onConfirm={handleConfirmPreWorkoutPicker}
            onLibraryChanged={() => setProgressRefreshKey((k) => k + 1)}
          />
        )}

        {/* Plan Manager Modal (replaces old Profile Switcher) */}
        {activePlan && (
          <PlanManagerModal
            visible={showPlanManagerModal}
            onClose={() => setShowPlanManagerModal(false)}
            activeProfile={activeProfile}
            plans={profilePlans}
            activePlan={activePlan}
            onPlansUpdated={handlePlansUpdated}
          />
        )}

        {/* Body Stats & Weigh-in Reminder Modal */}
        <BodyStatsModal
          visible={showBodyStatsModal}
          profile={activeProfile}
          onClose={() => setShowBodyStatsModal(false)}
          onProfileUpdated={(updated: UserProfile) => {
            setActiveProfile(updated);
            setProgressRefreshKey((k) => k + 1);
          }}
        />

        {/* Exercise Preview Modal from Today */}
        <ExerciseDetailModal
          visible={previewExercise !== null}
          exercise={previewExercise}
          onClose={() => setPreviewExercise(null)}
          onOpenPR={() => {
            setPreviewExercise(null);
            handleSwitchTab('progress');
          }}
        />

        {/* Workout Complete Modal */}
        <WorkoutSummaryModal
          visible={showSummaryModal}
          dayName={summaryDayName}
          completedSets={summaryCompletedSets}
          totalSets={summaryTotalSets}
          durationMinutes={summaryDurationMinutes}
          totalVolumeKg={summaryVolumeKg}
          caloriesBurned={summaryCaloriesBurned}
          newPRs={summaryNewPRs}
          onClose={() => {
            setShowSummaryModal(false);
            void maybePromptForStoreReview({
              totalWorkouts: workoutHistory.length,
              hasNewPR: summaryNewPRs.length > 0,
            });
          }}
        />

        <CheerStormOverlay
          bursts={pendingCheerBursts}
          onFinished={() => setPendingCheerBursts([])}
          onPressBanner={() => handleSwitchTab('friends')}
        />

        <ChatNotificationBanner
          toast={chatToast}
          onDismiss={() => setChatToast(null)}
          onPress={(fr) => {
            setChatToast(null);
            if (isActiveWorkoutRef.current) {
              cancelRestFinishedNotification();
              void stopWorkoutLiveActivity({
                summaryTitle: t('workoutAbortedTitle'),
                summarySubtitle: t('workoutAbortedSub'),
              });
              setLaunchOverlayInfo(null);
              setIsActiveWorkout(false);
            }
            setVisitedTabs((prev) => {
              if (prev.has('friends')) return prev;
              const next = new Set(prev);
              next.add('friends');
              return next;
            });
            setActiveTab('friends');
            setPendingChatFriend({ friendId: fr.userId, seq: Date.now() });
          }}
        />
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <LanguageProvider>
          <MainApp />
        </LanguageProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  animatedTabContainer: {
    flex: 1,
  },
  tabSlot: {
    flex: 1,
  },
});
