import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import {
  DayPlan,
  DayProgress,
  SharedWorkoutExerciseLog,
  WorkoutHistoryEntry,
  WorkoutPlan,
} from '../../types/workout';
import {
  getActiveProfile,
  getActiveWorkoutPlan,
  getWorkoutHistory,
  loadWeekProgressMap,
} from '../../services/storage';
import { estimateWorkoutCalories } from '../../utils/exerciseCalories';
import { resolveActiveSessionExercises } from '../../utils/sessionExercises';
import { triggerSelectionHaptic } from '../../services/haptics';

export interface ShareableWorkoutOption {
  id: string;
  source: 'latest' | 'plan_day';
  title: string;
  subtitle: string;
  workoutName: string;
  planName?: string;
  workoutDate?: string;
  durationMinutes?: number;
  completedSets: number;
  totalSets: number;
  volumeKg?: number;
  caloriesBurned?: number;
  exercises: SharedWorkoutExerciseLog[];
}

interface ChatAttachmentTrayProps {
  visible: boolean;
  accentColor: string;
  onSendPhoto: () => void;
  onSelectWorkout: (workout: ShareableWorkoutOption) => void;
  onSendRankCard: () => void;
}

export const ChatAttachmentTray: React.FC<ChatAttachmentTrayProps> = ({
  visible,
  accentColor,
  onSendPhoto,
  onSelectWorkout,
  onSendRankCard,
}) => {
  const { theme } = useAppTheme();
  const { t, exerciseName } = useLanguage();
  const insets = useSafeAreaInsets();

  const card1Anim = useRef(new Animated.Value(0)).current;
  const card2Anim = useRef(new Animated.Value(0)).current;
  const card3Anim = useRef(new Animated.Value(0)).current;

  const [showWorkoutPicker, setShowWorkoutPicker] = useState(false);
  const [loadingWorkouts, setLoadingWorkouts] = useState(false);
  const [workoutOptions, setWorkoutOptions] = useState<ShareableWorkoutOption[]>([]);

  useEffect(() => {
    if (!visible) {
      card1Anim.setValue(0);
      card2Anim.setValue(0);
      card3Anim.setValue(0);
      return;
    }
    Animated.stagger(55, [
      Animated.spring(card1Anim, { toValue: 1, friction: 7.5, tension: 140, useNativeDriver: true }),
      Animated.spring(card2Anim, { toValue: 1, friction: 7.5, tension: 140, useNativeDriver: true }),
      Animated.spring(card3Anim, { toValue: 1, friction: 7.5, tension: 140, useNativeDriver: true }),
    ]).start();
  }, [visible, card1Anim, card2Anim, card3Anim]);

  const loadShareableWorkouts = async () => {
    setLoadingWorkouts(true);
    setShowWorkoutPicker(true);
    try {
      const profile = await getActiveProfile();
      if (!profile) {
        setWorkoutOptions([]);
        return;
      }
      const [{ activePlan }, history, weekMap] = await Promise.all([
        getActiveWorkoutPlan(profile.id),
        getWorkoutHistory(profile.id),
        loadWeekProgressMap(undefined, profile.id),
      ]);

      const options: ShareableWorkoutOption[] = [];
      const plan: WorkoutPlan | null = activePlan;
      const days: DayPlan[] = plan?.days || [];

      const buildLogsForDay = (
        dayPlan: DayPlan | undefined,
        progress: DayProgress | undefined
      ): { exercises: SharedWorkoutExerciseLog[]; completedSets: number; totalSets: number; volumeKg: number } => {
        const rawExercises = dayPlan?.exercises || [];
        const { active } = resolveActiveSessionExercises(rawExercises, progress?.sessionConfig);
        let completedSets = 0;
        let totalSets = 0;
        let volumeKg = 0;
        const logs: SharedWorkoutExerciseLog[] = active.map((ex) => {
          const exSets = progress?.sets?.[ex.id] || {};
          let exDone = 0;
          let bestW = 0;
          let bestR = 0;
          const setLogs: Array<{ weight?: string; reps?: string; completed?: boolean }> = [];
          for (let i = 0; i < ex.sets; i++) {
            const entry = exSets[i];
            if (entry?.completed) {
              exDone += 1;
              const w = parseFloat(String(entry.weight || '').replace(',', '.'));
              const r = parseInt(String(entry.reps || ''), 10);
              if (!isNaN(w) && w > 0 && !isNaN(r) && r > 0) {
                volumeKg += w * r;
                if (w * (1 + r / 30) > bestW * (1 + bestR / 30)) {
                  bestW = w;
                  bestR = r;
                }
              }
            }
            if (entry) {
              setLogs.push({
                weight: entry.weight,
                reps: entry.reps,
                completed: Boolean(entry.completed),
              });
            }
          }
          completedSets += exDone;
          totalSets += ex.sets;
          return {
            id: ex.id,
            name: exerciseName(ex.id, ex.name),
            category: ex.category,
            equipment: ex.equipment,
            sets: ex.sets,
            reps: ex.reps,
            rest: ex.rest,
            completedSets: exDone > 0 ? exDone : undefined,
            bestWeight: bestW > 0 ? bestW : undefined,
            bestReps: bestR > 0 ? bestR : undefined,
            setLogs: setLogs.length > 0 ? setLogs : undefined,
          };
        });
        return { exercises: logs, completedSets, totalSets, volumeKg: Math.round(volumeKg) };
      };

      const latest: WorkoutHistoryEntry | undefined = history[0];
      if (latest) {
        const matchedDay = days.find((d) => d.id === latest.dayId);
        const dayProg = weekMap[latest.dayId];
        const built = buildLogsForDay(matchedDay, dayProg);
        const kcal =
          latest.caloriesBurned ||
          (matchedDay
            ? estimateWorkoutCalories({
                exercises: matchedDay.exercises || [],
                setsMap: dayProg?.sets,
                durationMinutes: latest.durationMinutes,
                bodyWeightKg: profile.weight,
              })
            : 0);
        options.push({
          id: `hist_${latest.date}_${latest.dayId}`,
          source: 'latest',
          title: latest.dayName,
          subtitle: `${latest.date}${latest.durationMinutes ? ` · ${latest.durationMinutes} min` : ''}${latest.totalVolumeKg ? ` · ${latest.totalVolumeKg} kg` : ''}`,
          workoutName: latest.dayName,
          planName: latest.planName || plan?.name,
          workoutDate: latest.date,
          durationMinutes: latest.durationMinutes,
          completedSets: latest.completedSets,
          totalSets: latest.totalSets,
          volumeKg: latest.totalVolumeKg || built.volumeKg || undefined,
          caloriesBurned: kcal > 0 ? kcal : undefined,
          exercises: built.exercises,
        });
      }

      for (const d of days) {
        if (d.type === 'rest' || !d.exercises || d.exercises.length === 0) continue;
        const dayProg = weekMap[d.id];
        const built = buildLogsForDay(d, dayProg);
        const plannedKcal = estimateWorkoutCalories({
          exercises: d.exercises,
          setsMap:
            dayProg?.sets ||
            Object.fromEntries(
              d.exercises.map((ex) => [
                ex.id,
                Object.fromEntries(Array.from({ length: ex.sets }, (_, idx) => [idx, { completed: true }])),
              ])
            ),
          bodyWeightKg: profile.weight,
        });
        options.push({
          id: `day_${d.id}`,
          source: 'plan_day',
          title: d.name,
          subtitle: `${d.exercises.length} ćw. · ${built.totalSets} serii${plannedKcal ? ` · ±${plannedKcal} kcal` : ''}`,
          workoutName: d.name,
          planName: plan?.name,
          completedSets: built.completedSets,
          totalSets: built.totalSets,
          volumeKg: built.volumeKg > 0 ? built.volumeKg : undefined,
          caloriesBurned: plannedKcal > 0 ? plannedKcal : undefined,
          exercises: built.exercises,
        });
      }

      setWorkoutOptions(options);
    } finally {
      setLoadingWorkouts(false);
    }
  };

  const makeCardStyle = (anim: Animated.Value) => ({
    opacity: anim,
    transform: [
      {
        translateY: anim.interpolate({
          inputRange: [0, 1],
          outputRange: [16, 0],
        }),
      },
      {
        scale: anim.interpolate({
          inputRange: [0, 1],
          outputRange: [0.92, 1],
        }),
      },
    ],
  });

  return (
    <>
      {visible && (
        <View style={styles.trayRow}>
          <Animated.View style={[styles.trayCardWrap, makeCardStyle(card1Anim)]}>
            <TouchableOpacity
              style={[
                styles.trayCard,
                { backgroundColor: theme.isDark ? '#18181E' : '#F4F4F5', borderColor: theme.border },
              ]}
              onPress={() => {
                triggerSelectionHaptic();
                onSendPhoto();
              }}
              activeOpacity={0.82}
            >
              <View style={[styles.iconBadge, { backgroundColor: 'rgba(56, 189, 248, 0.16)' }]}>
                <Ionicons name="image-outline" size={18} color="#38BDF8" />
              </View>
              <Text style={[styles.cardTitle, { color: theme.text }]} numberOfLines={1}>
                {t('chatSharePhoto')}
              </Text>
            </TouchableOpacity>
          </Animated.View>

          <Animated.View style={[styles.trayCardWrap, makeCardStyle(card2Anim)]}>
            <TouchableOpacity
              style={[
                styles.trayCard,
                { backgroundColor: theme.isDark ? '#18181E' : '#F4F4F5', borderColor: theme.border },
              ]}
              onPress={() => {
                triggerSelectionHaptic();
                void loadShareableWorkouts();
              }}
              activeOpacity={0.82}
            >
              <View style={[styles.iconBadge, { backgroundColor: 'rgba(16, 185, 129, 0.16)' }]}>
                <Ionicons name="barbell-outline" size={18} color="#10B981" />
              </View>
              <Text style={[styles.cardTitle, { color: theme.text }]} numberOfLines={1}>
                {t('friendsChatShareWorkout')}
              </Text>
            </TouchableOpacity>
          </Animated.View>

          <Animated.View style={[styles.trayCardWrap, makeCardStyle(card3Anim)]}>
            <TouchableOpacity
              style={[
                styles.trayCard,
                { backgroundColor: theme.isDark ? '#18181E' : '#F4F4F5', borderColor: theme.border },
              ]}
              onPress={() => {
                triggerSelectionHaptic();
                onSendRankCard();
              }}
              activeOpacity={0.82}
            >
              <View style={[styles.iconBadge, { backgroundColor: `${accentColor}22` }]}>
                <Ionicons name="ribbon-outline" size={18} color={accentColor} />
              </View>
              <Text style={[styles.cardTitle, { color: theme.text }]} numberOfLines={1}>
                {t('friendsChatShareRank')}
              </Text>
            </TouchableOpacity>
          </Animated.View>
        </View>
      )}

      <Modal
        visible={showWorkoutPicker}
        transparent
        animationType="slide"
        onRequestClose={() => setShowWorkoutPicker(false)}
      >
        <View style={styles.pickerOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setShowWorkoutPicker(false)} />
          <View
            style={[
              styles.pickerSheet,
              {
                backgroundColor: theme.bg,
                borderColor: theme.border,
                paddingBottom: Math.max(insets.bottom + 14, 24),
              },
            ]}
          >
            <View style={styles.pickerHeader}>
              <Text style={[styles.pickerTitle, { color: theme.text }]}>
                {t('chatPickWorkoutTitle')}
              </Text>
              <TouchableOpacity
                onPress={() => setShowWorkoutPicker(false)}
                style={[styles.closeCircle, { backgroundColor: theme.bgSecondary }]}
              >
                <Ionicons name="close" size={18} color={theme.text} />
              </TouchableOpacity>
            </View>

            {loadingWorkouts ? (
              <View style={{ paddingVertical: 34, alignItems: 'center' }}>
                <ActivityIndicator color={theme.text} />
              </View>
            ) : (
              <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 9, paddingBottom: 10 }}>
                {workoutOptions.map((opt) => (
                  <TouchableOpacity
                    key={opt.id}
                    style={[
                      styles.workoutOptionRow,
                      {
                        backgroundColor: theme.bgSecondary,
                        borderColor: opt.source === 'latest' ? '#10B981' : theme.border,
                      },
                    ]}
                    onPress={() => {
                      setShowWorkoutPicker(false);
                      onSelectWorkout(opt);
                    }}
                    activeOpacity={0.82}
                  >
                    <View
                      style={[
                        styles.optionIcon,
                        { backgroundColor: opt.source === 'latest' ? 'rgba(16,185,129,0.16)' : theme.card },
                      ]}
                    >
                      <Ionicons
                        name={opt.source === 'latest' ? 'checkmark-done-circle' : 'barbell-outline'}
                        size={19}
                        color={opt.source === 'latest' ? '#10B981' : theme.text}
                      />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[styles.optionKicker, { color: opt.source === 'latest' ? '#10B981' : theme.textMuted }]}>
                        {opt.source === 'latest' ? t('chatShareLatestSession') : t('chatSharePlanDay')}
                      </Text>
                      <Text style={[styles.optionTitle, { color: theme.text }]} numberOfLines={1}>
                        {opt.title}
                      </Text>
                      <Text style={[styles.optionSub, { color: theme.textSecondary }]} numberOfLines={1}>
                        {opt.subtitle}
                      </Text>
                    </View>
                    <Ionicons name="send" size={15} color={theme.textMuted} />
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  trayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  trayCardWrap: {
    flex: 1,
  },
  trayCard: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 11,
    paddingHorizontal: 8,
    borderRadius: 18,
    borderWidth: 1,
  },
  iconBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  pickerOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.58)',
    justifyContent: 'flex-end',
  },
  pickerSheet: {
    maxHeight: '72%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 16,
  },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  pickerTitle: {
    fontSize: 18,
    fontWeight: '900',
  },
  closeCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  workoutOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 13,
    borderRadius: 16,
    borderWidth: 1,
  },
  optionIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionKicker: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
  },
  optionTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    marginTop: 1,
  },
  optionSub: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 1,
  },
});
