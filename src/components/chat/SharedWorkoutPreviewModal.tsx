import React, { useState } from 'react';
import {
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
import { ChatMessage, Exercise, RankTier } from '../../types/workout';
import { EXERCISE_LIBRARY } from '../../data/exerciseLibrary';
import { RANK_TIER_MAP } from '../../data/muscleMap';
import { ExerciseDetailModal } from '../ExerciseDetailModal';
import { triggerSelectionHaptic } from '../../services/haptics';

interface SharedWorkoutPreviewModalProps {
  message: ChatMessage | null;
  senderName?: string;
  onClose: () => void;
}

export const SharedWorkoutPreviewModal: React.FC<SharedWorkoutPreviewModalProps> = ({
  message,
  senderName,
  onClose,
}) => {
  const { theme } = useAppTheme();
  const { t, exerciseName } = useLanguage();
  const insets = useSafeAreaInsets();
  const [inspectExercise, setInspectExercise] = useState<Exercise | null>(null);

  if (!message) return null;

  const p = message.payload || {};
  const isRank = message.type === 'rank_card';
  const rankTier = p.rank || 'F';
  const rankColor = RANK_TIER_MAP[rankTier]?.color || '#38BDF8';
  const exercises = Array.isArray(p.exercises) ? p.exercises : [];

  const handleOpenExercise = (exId: string, exName: string) => {
    const found = EXERCISE_LIBRARY.find((e) => e.id === exId);
    if (found) {
      triggerSelectionHaptic();
      setInspectExercise(found);
      return;
    }
    const foundByName = EXERCISE_LIBRARY.find(
      (e) => e.name.toLowerCase() === exName.toLowerCase()
    );
    if (foundByName) {
      triggerSelectionHaptic();
      setInspectExercise(foundByName);
    }
  };

  return (
    <Modal
      visible={Boolean(message)}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.bg,
              borderColor: theme.border,
              paddingBottom: Math.max(insets.bottom + 14, 24),
            },
          ]}
        >
          <View style={styles.header}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.eyebrow, { color: isRank ? rankColor : '#10B981' }]}>
                {senderName || 'Athlete'} ·{' '}
                {isRank ? t('chatRankCardTapHint') : t('chatWorkoutPreviewTitle')}
              </Text>
              <Text style={[styles.title, { color: theme.text }]} numberOfLines={2}>
                {p.workoutName || p.title || message.text}
              </Text>
              {(p.planName || p.workoutDate || p.subtitle) ? (
                <Text style={[styles.sub, { color: theme.textSecondary }]} numberOfLines={2}>
                  {[p.planName, p.workoutDate, p.subtitle].filter(Boolean).join(' · ')}
                </Text>
              ) : null}
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={[styles.closeBtn, { backgroundColor: theme.bgSecondary }]}
              activeOpacity={0.78}
            >
              <Ionicons name="close" size={18} color={theme.text} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingBottom: 10 }}>
            {isRank ? (
              <>
                <View style={[styles.rankHero, { backgroundColor: theme.bgSecondary, borderColor: `${rankColor}55` }]}>
                  <View style={[styles.rankBadge, { backgroundColor: `${rankColor}22`, borderColor: rankColor }]}>
                    <Text style={[styles.rankBadgeText, { color: rankColor }]}>{rankTier}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.rankHeroTitle, { color: theme.text }]}>
                      {t('friendsRankByTier')} {rankTier}
                      {typeof p.overallProgressPct === 'number' ? ` · ${p.overallProgressPct}%` : ''}
                    </Text>
                    <Text style={[styles.sub, { color: theme.textSecondary }]}>
                      {p.subtitle || message.text}
                    </Text>
                  </View>
                </View>

                {Array.isArray(p.topMuscles) && p.topMuscles.length > 0 && (
                  <View style={[styles.statsBox, { backgroundColor: theme.bgSecondary, borderColor: theme.border }]}>
                    {p.topMuscles.map((m) => (
                      <View key={m.muscleId} style={styles.muscleRow}>
                        <Text style={[styles.muscleName, { color: theme.text }]}>{m.muscleId}</Text>
                        <Text
                          style={[
                            styles.muscleRank,
                            { color: RANK_TIER_MAP[m.rank as RankTier]?.color || '#38BDF8' },
                          ]}
                        >
                          {m.rank} ({m.effectiveSetsTotal} s.)
                        </Text>
                      </View>
                    ))}
                  </View>
                )}
              </>
            ) : (
              <>
                <View style={[styles.metricsRow, { backgroundColor: theme.bgSecondary, borderColor: theme.border }]}>
                  <View style={styles.metricCell}>
                    <Text style={[styles.metricLabel, { color: theme.textMuted }]}>{t('sets').toUpperCase()}</Text>
                    <Text style={[styles.metricVal, { color: theme.text }]}>
                      {p.completedSets ?? p.sets ?? 0}
                      {p.totalSets ? `/${p.totalSets}` : ''}
                    </Text>
                  </View>
                  <View style={[styles.divider, { backgroundColor: theme.border }]} />
                  <View style={styles.metricCell}>
                    <Text style={[styles.metricLabel, { color: theme.textMuted }]}>{t('summaryVolumeKg').toUpperCase()}</Text>
                    <Text style={[styles.metricVal, { color: '#38BDF8' }]}>
                      {p.volumeKg ? `${p.volumeKg}` : '--'}
                    </Text>
                  </View>
                  <View style={[styles.divider, { backgroundColor: theme.border }]} />
                  <View style={styles.metricCell}>
                    <Text style={[styles.metricLabel, { color: theme.textMuted }]}>{t('summaryTime').toUpperCase()}</Text>
                    <Text style={[styles.metricVal, { color: theme.text }]}>
                      {p.durationMinutes ? `${p.durationMinutes}m` : '--'}
                    </Text>
                  </View>
                  <View style={[styles.divider, { backgroundColor: theme.border }]} />
                  <View style={styles.metricCell}>
                    <Text style={[styles.metricLabel, { color: theme.textMuted }]}>{t('kcalBurnLabel')}</Text>
                    <Text style={[styles.metricVal, { color: '#F59E0B' }]}>
                      {p.caloriesBurned ? `${p.caloriesBurned}` : '--'}
                    </Text>
                  </View>
                </View>

                {exercises.length > 0 ? (
                  <View style={{ gap: 8 }}>
                    {exercises.map((ex, idx) => (
                      <TouchableOpacity
                        key={`${ex.id}_${idx}`}
                        style={[styles.exRow, { backgroundColor: theme.bgSecondary, borderColor: theme.border }]}
                        onPress={() => handleOpenExercise(ex.id, ex.name)}
                        activeOpacity={0.78}
                      >
                        <View style={[styles.exIdx, { backgroundColor: theme.card }]}>
                          <Text style={[styles.exIdxText, { color: theme.textMuted }]}>{idx + 1}</Text>
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={[styles.exTitle, { color: theme.text }]} numberOfLines={1}>
                            {exerciseName(ex.id, ex.name)}
                          </Text>
                          <Text style={[styles.exSub, { color: theme.textSecondary }]}>
                            {ex.completedSets ? `${ex.completedSets}/${ex.sets}` : ex.sets} × {ex.reps}
                            {ex.bestWeight && ex.bestReps ? ` · Top: ${ex.bestWeight} kg × ${ex.bestReps}` : ''}
                          </Text>
                          {Array.isArray(ex.setLogs) && ex.setLogs.length > 0 && (
                            <View style={styles.setLogsRow}>
                              {ex.setLogs.filter((s) => s.completed && s.weight).slice(0, 5).map((s, si) => (
                                <View key={si} style={[styles.setLogChip, { backgroundColor: theme.card }]}>
                                  <Text style={[styles.setLogChipText, { color: theme.text }]}>
                                    {s.weight}kg×{s.reps || ex.reps}
                                  </Text>
                                </View>
                              ))}
                            </View>
                          )}
                        </View>
                        <Ionicons name="chevron-forward" size={15} color={theme.textMuted} />
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : (
                  <View style={[styles.statsBox, { backgroundColor: theme.bgSecondary, borderColor: theme.border }]}>
                    <Text style={[styles.sub, { color: theme.textSecondary }]}>{message.text}</Text>
                  </View>
                )}
              </>
            )}
          </ScrollView>
        </View>
      </View>

      <ExerciseDetailModal
        visible={inspectExercise !== null}
        exercise={inspectExercise}
        onClose={() => setInspectExercise(null)}
      />
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '82%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 18,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    marginBottom: 14,
  },
  eyebrow: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
  },
  title: {
    fontSize: 19,
    fontWeight: '900',
    marginTop: 2,
  },
  sub: {
    fontSize: 12.5,
    fontWeight: '600',
    marginTop: 3,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 6,
  },
  metricCell: {
    flex: 1,
    alignItems: 'center',
  },
  metricLabel: {
    fontSize: 9.5,
    fontWeight: '800',
  },
  metricVal: {
    fontSize: 16,
    fontWeight: '900',
    marginTop: 3,
    fontVariant: ['tabular-nums'],
  },
  divider: {
    width: 1,
    height: 24,
  },
  exRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  exIdx: {
    width: 28,
    height: 28,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exIdxText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  exTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  exSub: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  setLogsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    marginTop: 6,
  },
  setLogChip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  setLogChipText: {
    fontSize: 10.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  statsBox: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 8,
  },
  rankHero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
  },
  rankBadge: {
    width: 54,
    height: 54,
    borderRadius: 16,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankBadgeText: {
    fontSize: 24,
    fontWeight: '900',
  },
  rankHeroTitle: {
    fontSize: 17,
    fontWeight: '900',
  },
  muscleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  muscleName: {
    fontSize: 13,
    fontWeight: '700',
  },
  muscleRank: {
    fontSize: 13,
    fontWeight: '800',
  },
});
