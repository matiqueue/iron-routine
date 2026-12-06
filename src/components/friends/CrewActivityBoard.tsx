import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import {
  FriendProfileSummary,
  SocialActivityItem,
  SocialActivityType,
  SocialHubData,
} from '../../types/workout';
import { triggerSelectionHaptic } from '../../services/haptics';
import { UserAvatarBadge } from '../UserAvatarBadge';
import { HighFiveSpamButton } from '../HighFiveSpamButton';

type ActivityFilter = 'all' | 'workout' | 'pr' | 'rank';

interface CrewActivityBoardProps {
  friends: SocialHubData['friends'];
  activities: SocialActivityItem[];
  myUserId: string;
  formatRelativeTime: (iso?: string | null) => string;
  onOpenFriendProfile: (profile: FriendProfileSummary) => void;
  onOpenChatWithFriend: (friend: FriendProfileSummary) => void;
  onNavigateAddFriends?: () => void;
}

function getActivityAccent(type: SocialActivityType): {
  color: string;
  icon: keyof typeof Ionicons.glyphMap;
} {
  if (type === 'pr') return { color: '#F59E0B', icon: 'trophy-outline' };
  if (type === 'rank') return { color: '#A855F7', icon: 'ribbon-outline' };
  if (type === 'cheer') return { color: '#F97316', icon: 'flame-outline' };
  return { color: '#10B981', icon: 'barbell-outline' };
}

export const CrewActivityBoard: React.FC<CrewActivityBoardProps> = ({
  friends,
  activities,
  myUserId,
  formatRelativeTime,
  onOpenFriendProfile,
  onOpenChatWithFriend,
  onNavigateAddFriends,
}) => {
  const { theme, isDark } = useAppTheme();
  const { t } = useLanguage();
  const [filter, setFilter] = useState<ActivityFilter>('all');

  const friendProfileMap = useMemo(() => {
    const map = new Map<string, FriendProfileSummary>();
    for (const item of friends) {
      map.set(item.friend.userId, item.friend);
    }
    return map;
  }, [friends]);

  const pulseMembers = useMemo(() => {
    return [...friends]
      .sort((a, b) => {
        const diffW = (b.friend.weeklyWorkouts || 0) - (a.friend.weeklyWorkouts || 0);
        if (diffW !== 0) return diffW;
        return (b.friend.streak || 0) - (a.friend.streak || 0);
      })
      .map((f) => f.friend);
  }, [friends]);

  const mergedItems = useMemo(() => {
    const base: SocialActivityItem[] = (activities || []).filter((act) => act.userId !== myUserId);
    const seenKeys = new Set(
      base.map((a) => `${a.userId}:${a.type}:${(a.title || '').toLowerCase()}`)
    );

    // Enrich board with friends' recent PRs & workouts so Crew Activity stays informative
    for (const item of friends) {
      const f = item.friend;
      if (f.lastWorkoutAt && f.weeklyWorkouts > 0) {
        const key = `${f.userId}:workout:${f.lastWorkoutAt}`.toLowerCase();
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          base.push({
            id: `synth_wo_${f.userId}`,
            userId: f.userId,
            nickname: f.nickname,
            displayName: f.displayName,
            avatarColor: f.avatarColor,
            avatarUrl: f.avatarUrl,
            type: 'workout',
            title: `${t('crewTrainedThisWeek', { count: f.weeklyWorkouts })}`,
            subtitle: f.statusNote || undefined,
            rankTier: f.overallRank,
            cheersCount: f.cheersCount || 0,
            cheeredByMe: f.cheeredByMe,
            createdAt: f.lastWorkoutAt,
            metadata: {
              sets: f.totalSets > 0 ? f.totalSets : undefined,
            },
          });
        }
      }
      for (const pr of f.recentPrs || []) {
        const key = `${f.userId}:pr:${pr.exerciseName.toLowerCase()}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        const est1Rm = pr.reps > 1 ? Math.round(pr.weight * (1 + pr.reps / 30)) : undefined;
        base.push({
          id: `synth_pr_${f.userId}_${pr.exerciseId}`,
          userId: f.userId,
          nickname: f.nickname,
          displayName: f.displayName,
          avatarColor: f.avatarColor,
          avatarUrl: f.avatarUrl,
          type: 'pr',
          title: `${pr.exerciseName} · ${pr.weight} kg × ${pr.reps}`,
          subtitle: est1Rm ? `1RM ~${est1Rm} kg` : undefined,
          rankTier: f.overallRank,
          cheersCount: 0,
          cheeredByMe: false,
          createdAt: pr.date || f.lastActiveAt || new Date().toISOString(),
          metadata: {
            exerciseName: pr.exerciseName,
            weightKg: pr.weight,
            reps: pr.reps,
          },
        });
      }
    }

    return base.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, [activities, friends, myUserId, t]);

  const filteredItems = useMemo(() => {
    if (filter === 'all') return mergedItems;
    if (filter === 'workout') {
      return mergedItems.filter((i) => i.type === 'workout');
    }
    return mergedItems.filter((i) => i.type === filter);
  }, [filter, mergedItems]);

  const resolveFriendProfile = (act: SocialActivityItem): FriendProfileSummary => {
    return (
      friendProfileMap.get(act.userId) || {
        userId: act.userId,
        nickname: act.nickname,
        displayName: act.displayName,
        avatarColor: act.avatarColor,
        avatarUrl: act.avatarUrl,
        overallRank: act.rankTier || 'F',
        overallProgressPct: 0,
        balanceScorePct: 100,
        streak: 0,
        totalWorkouts: 0,
        totalSets: 0,
        weeklyWorkouts: 0,
        topMuscles: [],
        recentPrs: [],
        cheersCount: act.cheersCount || 0,
        cheeredByMe: act.cheeredByMe,
        lastActiveAt: act.createdAt,
      }
    );
  };

  const weeklyCrewWorkouts = useMemo(
    () => friends.reduce((sum, f) => sum + (f.friend.weeklyWorkouts || 0), 0),
    [friends]
  );

  return (
    <View style={styles.root}>
      {/* Weekly Crew Pulse Strip */}
      {pulseMembers.length > 0 && (
        <View
          style={[
            styles.pulseCard,
            {
              backgroundColor: isDark ? 'rgba(24,24,28,0.78)' : 'rgba(255,255,255,0.9)',
              borderColor: theme.border,
            },
          ]}
        >
          <View style={styles.pulseHeaderRow}>
            <Text style={[styles.pulseEyebrow, { color: '#F59E0B' }]}>{t('crewPulseTitle')}</Text>
            <View style={[styles.pulseSummaryChip, { backgroundColor: 'rgba(16,185,129,0.14)' }]}>
              <Ionicons name="barbell-outline" size={12} color="#10B981" />
              <Text style={styles.pulseSummaryText}>
                {t('crewTrainedThisWeek', { count: weeklyCrewWorkouts })}
              </Text>
            </View>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.pulseScroll}
          >
            {pulseMembers.map((member) => (
              <TouchableOpacity
                key={member.userId}
                onPress={() => {
                  triggerSelectionHaptic();
                  onOpenFriendProfile(member);
                }}
                style={[
                  styles.pulseMemberTile,
                  {
                    backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.04)',
                    borderColor: member.weeklyWorkouts > 0 ? 'rgba(16,185,129,0.35)' : theme.border,
                  },
                ]}
                activeOpacity={0.82}
              >
                <UserAvatarBadge
                  avatarUrl={member.avatarUrl}
                  displayName={member.displayName}
                  avatarColor={member.avatarColor}
                  rank={member.overallRank || 'F'}
                  size={34}
                  showRankDot
                />
                <View style={{ minWidth: 0 }}>
                  <Text style={[styles.pulseName, { color: theme.text }]} numberOfLines={1}>
                    {member.displayName.split(' ')[0]}
                  </Text>
                  <Text style={[styles.pulseStat, { color: member.weeklyWorkouts > 0 ? '#10B981' : theme.textMuted }]}>
                    {t('crewTrainedThisWeek', { count: member.weeklyWorkouts || 0 })}
                  </Text>
                </View>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      {/* Filter Pills */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filtersRow}
      >
        {(
          [
            { key: 'all', label: t('crewFilterAll') },
            { key: 'workout', label: t('crewFilterWorkouts') },
            { key: 'pr', label: t('crewFilterPrs') },
            { key: 'rank', label: t('crewFilterRanks') },
          ] as const
        ).map((pill) => {
          const active = filter === pill.key;
          return (
            <TouchableOpacity
              key={pill.key}
              onPress={() => {
                triggerSelectionHaptic();
                setFilter(pill.key);
              }}
              style={[
                styles.filterChip,
                {
                  backgroundColor: active ? theme.text : theme.bgSecondary,
                  borderColor: active ? theme.text : theme.border,
                },
              ]}
              activeOpacity={0.82}
            >
              <Text
                style={[
                  styles.filterChipText,
                  { color: active ? theme.bg : theme.textSecondary },
                ]}
              >
                {pill.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Activity Feed */}
      {filteredItems.length === 0 ? (
        <View
          style={[
            styles.emptyCard,
            {
              backgroundColor: isDark ? 'rgba(24,24,28,0.72)' : 'rgba(255,255,255,0.85)',
              borderColor: theme.border,
            },
          ]}
        >
          <Ionicons name="flame-outline" size={30} color="#F59E0B" />
          <Text style={[styles.emptyTitle, { color: theme.text }]}>
            {t('friendsFeedEmptyTitle')}
          </Text>
          <Text style={[styles.emptyBody, { color: theme.textSecondary }]}>
            {t('friendsFeedEmptyBody')}
          </Text>
          {friends.length === 0 && onNavigateAddFriends && (
            <TouchableOpacity
              onPress={() => {
                triggerSelectionHaptic();
                onNavigateAddFriends();
              }}
              style={[styles.emptyCtaBtn, { backgroundColor: theme.primary }]}
              activeOpacity={0.85}
            >
              <Ionicons name="person-add-outline" size={15} color={theme.primaryText} />
              <Text style={[styles.emptyCtaText, { color: theme.primaryText }]}>
                {t('friendsSegAdd')}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        filteredItems.map((act) => {
          const accent = getActivityAccent(act.type);
          const profile = resolveFriendProfile(act);
          const meta = act.metadata;
          const hasMetaChips = Boolean(
            meta &&
              ((meta.sets && meta.sets > 0) ||
                (meta.volumeKg && meta.volumeKg > 0) ||
                (meta.durationMinutes && meta.durationMinutes > 0) ||
                (meta.caloriesBurned && meta.caloriesBurned > 0) ||
                (meta.weightKg && meta.weightKg > 0))
          );
          const canSendServerCheer = !act.id.startsWith('synth_');

          return (
            <View
              key={act.id}
              style={[
                styles.feedCard,
                {
                  backgroundColor: isDark ? 'rgba(24,24,28,0.82)' : 'rgba(255,255,255,0.92)',
                  borderColor: theme.border,
                },
              ]}
            >
              <TouchableOpacity
                style={styles.cardTopRow}
                onPress={() => {
                  triggerSelectionHaptic();
                  onOpenFriendProfile(profile);
                }}
                activeOpacity={0.78}
              >
                <UserAvatarBadge
                  avatarUrl={act.avatarUrl}
                  displayName={act.displayName}
                  avatarColor={act.avatarColor}
                  rank={act.rankTier || 'F'}
                  size={40}
                  showRankDot
                />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={styles.authorMetaRow}>
                    <Text style={[styles.authorName, { color: theme.text }]} numberOfLines={1}>
                      {act.displayName}
                    </Text>
                    <Text style={styles.authorHandle} numberOfLines={1}>
                      @{act.nickname}
                    </Text>
                    <Text style={[styles.timeText, { color: theme.textMuted }]}>
                      {formatRelativeTime(act.createdAt)}
                    </Text>
                  </View>

                  <View style={styles.eventTitleRow}>
                    <View
                      style={[styles.eventTypeDot, { backgroundColor: `${accent.color}20` }]}
                    >
                      <Ionicons name={accent.icon} size={13} color={accent.color} />
                    </View>
                    <Text style={[styles.eventTitle, { color: theme.text }]} numberOfLines={2}>
                      {act.title}
                    </Text>
                  </View>
                  {act.subtitle ? (
                    <Text style={[styles.eventSubtitle, { color: theme.textSecondary }]}>
                      {act.subtitle}
                    </Text>
                  ) : null}
                </View>
              </TouchableOpacity>

              {hasMetaChips && meta ? (
                <View style={styles.metaChipsRow}>
                  {meta.sets && meta.sets > 0 ? (
                    <View style={[styles.metricChip, { borderColor: theme.border }]}>
                      <Text style={[styles.metricChipText, { color: theme.text }]}>
                        {meta.sets}s
                      </Text>
                    </View>
                  ) : null}
                  {meta.volumeKg && meta.volumeKg > 0 ? (
                    <View style={[styles.metricChip, { borderColor: theme.border }]}>
                      <Text style={[styles.metricChipText, { color: theme.text }]}>
                        {Math.round(meta.volumeKg)} kg
                      </Text>
                    </View>
                  ) : null}
                  {meta.durationMinutes && meta.durationMinutes > 0 ? (
                    <View style={[styles.metricChip, { borderColor: theme.border }]}>
                      <Text style={[styles.metricChipText, { color: theme.text }]}>
                        {meta.durationMinutes} min
                      </Text>
                    </View>
                  ) : null}
                  {meta.caloriesBurned && meta.caloriesBurned > 0 ? (
                    <View style={[styles.metricChip, { borderColor: 'rgba(249,115,22,0.38)' }]}>
                      <Text style={[styles.metricChipText, { color: '#FB923C' }]}>
                        🔥 {Math.round(meta.caloriesBurned)} kcal
                      </Text>
                    </View>
                  ) : null}
                  {meta.weightKg && meta.weightKg > 0 ? (
                    <View style={[styles.metricChip, { borderColor: 'rgba(245,158,11,0.4)' }]}>
                      <Text style={[styles.metricChipText, { color: '#F59E0B' }]}>
                        {meta.weightKg} kg{meta.reps ? ` × ${meta.reps}` : ''}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}

              <View style={[styles.cardActionsRow, { borderTopColor: theme.hairline }]}>
                <HighFiveSpamButton
                  targetUserId={act.userId}
                  activityId={canSendServerCheer ? act.id : undefined}
                  initialCount={act.cheersCount || 0}
                  cheeredByMe={act.cheeredByMe}
                  compact
                />
                <TouchableOpacity
                  onPress={() => {
                    triggerSelectionHaptic();
                    onOpenChatWithFriend(profile);
                  }}
                  style={[
                    styles.congratsBtn,
                    {
                      backgroundColor: isDark ? 'rgba(56,189,248,0.12)' : 'rgba(56,189,248,0.1)',
                      borderColor: 'rgba(56,189,248,0.3)',
                    },
                  ]}
                  activeOpacity={0.8}
                >
                  <Ionicons name="chatbubble-ellipses-outline" size={14} color="#38BDF8" />
                  <Text style={styles.congratsBtnText}>{t('crewCongratsBtn')}</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    gap: 12,
  },
  pulseCard: {
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 12,
    gap: 10,
  },
  pulseHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
  },
  pulseEyebrow: {
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 1.1,
  },
  pulseSummaryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  pulseSummaryText: {
    color: '#10B981',
    fontSize: 11,
    fontWeight: '800',
  },
  pulseScroll: {
    paddingHorizontal: 14,
    gap: 8,
  },
  pulseMemberTile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 15,
    borderWidth: StyleSheet.hairlineWidth,
    minWidth: 132,
    maxWidth: 170,
  },
  pulseName: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  pulseStat: {
    fontSize: 10.5,
    fontWeight: '700',
    marginTop: 1,
  },
  filtersRow: {
    gap: 8,
    paddingVertical: 2,
  },
  filterChip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '800',
  },
  feedCard: {
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 10,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  authorMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  authorName: {
    fontSize: 13.5,
    fontWeight: '800',
    flexShrink: 1,
  },
  authorHandle: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#10B981',
  },
  timeText: {
    fontSize: 11,
    fontWeight: '600',
    marginLeft: 'auto',
  },
  eventTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 5,
  },
  eventTypeDot: {
    width: 24,
    height: 24,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eventTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  eventSubtitle: {
    fontSize: 12,
    marginTop: 4,
    lineHeight: 16,
  },
  metaChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingLeft: 50,
  },
  metricChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  metricChipText: {
    fontSize: 11,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  cardActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  congratsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  congratsBtnText: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '800',
  },
  emptyCard: {
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 24,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    textAlign: 'center',
  },
  emptyBody: {
    fontSize: 12.5,
    lineHeight: 17,
    textAlign: 'center',
  },
  emptyCtaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    marginTop: 6,
  },
  emptyCtaText: {
    fontSize: 12.5,
    fontWeight: '800',
  },
});
