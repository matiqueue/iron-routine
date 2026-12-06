import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Modal,
  Pressable,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { CreatedInviteToken, createInviteToken } from '../../services/social';
import { triggerNotificationHaptic, triggerSelectionHaptic } from '../../services/haptics';
import { encodeQrMatrix } from '../../utils/qrCode';

interface FriendQrInviteModalProps {
  visible: boolean;
  myNickname: string;
  onClose: () => void;
}

export const FriendQrInviteModal: React.FC<FriendQrInviteModalProps> = ({
  visible,
  myNickname,
  onClose,
}) => {
  const { theme, isDark } = useAppTheme();
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();

  const [invite, setInvite] = useState<CreatedInviteToken | null>(null);
  const [remainingSec, setRemainingSec] = useState(30);
  const [isLoading, setIsLoading] = useState(false);
  const [isSharingLink, setIsSharingLink] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const rotatingRef = useRef(false);
  const seqRef = useRef(0);

  const fetchFreshQrToken = useCallback(async () => {
    if (rotatingRef.current) return;
    rotatingRef.current = true;
    const reqSeq = ++seqRef.current;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const res = await createInviteToken('qr');
      if (!visibleRef.current || reqSeq !== seqRef.current) return;
      if (res.ok && res.invite) {
        setInvite(res.invite);
        const expMs = new Date(res.invite.expiresAt).getTime();
        const secLeft = Number.isFinite(expMs)
          ? Math.max(1, Math.min(res.invite.ttlSeconds || 30, Math.ceil((expMs - Date.now()) / 1000)))
          : res.invite.ttlSeconds || 30;
        setRemainingSec(secLeft);
      } else {
        setErrorMsg(res.error || t('qrExpiredError'));
      }
    } finally {
      rotatingRef.current = false;
      if (visibleRef.current && reqSeq === seqRef.current) {
        setIsLoading(false);
      }
    }
  }, [t]);

  useEffect(() => {
    if (!visible) {
      seqRef.current += 1;
      setInvite(null);
      setRemainingSec(30);
      setErrorMsg(null);
      return;
    }
    void fetchFreshQrToken();
  }, [fetchFreshQrToken, visible]);

  useEffect(() => {
    if (!visible) return;
    let timer: ReturnType<typeof setInterval> | null = null;

    const startTicker = () => {
      if (timer) return;
      timer = setInterval(() => {
        if (!visibleRef.current || AppState.currentState !== 'active') return;
        setRemainingSec((prev) => {
          if (prev <= 1) {
            void fetchFreshQrToken();
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    };

    const stopTicker = () => {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    };

    if (AppState.currentState === 'active') {
      startTicker();
    }

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && visibleRef.current) {
        void fetchFreshQrToken();
        startTicker();
      } else {
        stopTicker();
      }
    });

    return () => {
      stopTicker();
      sub.remove();
    };
  }, [fetchFreshQrToken, visible]);

  const qrMatrix = useMemo(() => {
    if (!invite?.url) return null;
    return encodeQrMatrix(invite.url);
  }, [invite?.url]);

  const handleShareInstantLink = async () => {
    if (isSharingLink) return;
    triggerSelectionHaptic();
    setIsSharingLink(true);
    try {
      const res = await createInviteToken('link');
      const shareUrl =
        res.ok && res.invite?.url
          ? res.invite.url
          : `https://iron-routine-app.vercel.app/invite?nick=${encodeURIComponent(myNickname)}`;
      await Share.share({
        message: t('friendsInviteShareMsg', { nick: myNickname, url: shareUrl }),
        url: shareUrl,
      }).catch(() => {});
    } finally {
      setIsSharingLink(false);
    }
  };

  const progressRatio = invite?.ttlSeconds
    ? Math.max(0, Math.min(1, remainingSec / invite.ttlSeconds))
    : remainingSec / 30;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View
          style={[
            styles.card,
            {
              backgroundColor: isDark ? '#111114' : '#FFFFFF',
              borderColor: theme.border,
              marginBottom: Math.max(insets.bottom, 12),
            },
          ]}
        >
          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: theme.text }]}>{t('qrModalTitle')}</Text>
              <Text style={[styles.handleSub, { color: '#A855F7' }]}>@{myNickname}</Text>
            </View>
            <TouchableOpacity
              onPress={() => {
                triggerSelectionHaptic();
                onClose();
              }}
              style={[styles.closeBtn, { backgroundColor: theme.bgSecondary }]}
              activeOpacity={0.8}
            >
              <Ionicons name="close" size={18} color={theme.text} />
            </TouchableOpacity>
          </View>

          <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
            {t('qrModalSub')}
          </Text>

          <View style={styles.qrStage}>
            <View style={styles.qrQuietZone}>
              {qrMatrix ? (
                <Svg
                  width={216}
                  height={216}
                  viewBox={`0 0 ${qrMatrix.length} ${qrMatrix.length}`}
                >
                  <Rect x="0" y="0" width={qrMatrix.length} height={qrMatrix.length} fill="#FFFFFF" />
                  {qrMatrix.map((row, r) =>
                    row.map((dark, c) =>
                      dark ? (
                        <Rect
                          key={`${r}_${c}`}
                          x={c}
                          y={r}
                          width={1.02}
                          height={1.02}
                          fill="#09090B"
                        />
                      ) : null
                    )
                  )}
                </Svg>
              ) : (
                <View style={styles.qrPlaceholder}>
                  {isLoading ? (
                    <ActivityIndicator size="large" color="#A855F7" />
                  ) : (
                    <Text style={styles.qrErrorText}>{errorMsg || t('qrExpiredError')}</Text>
                  )}
                </View>
              )}
              {isLoading && qrMatrix && (
                <View style={styles.qrRefreshingOverlay}>
                  <ActivityIndicator size="small" color="#A855F7" />
                </View>
              )}
            </View>
          </View>

          {/* 30-second countdown track */}
          <View style={styles.metaBlock}>
            <View style={[styles.progressTrack, { backgroundColor: theme.border }]}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${Math.round(progressRatio * 100)}%`,
                    backgroundColor: remainingSec <= 7 ? '#F59E0B' : '#A855F7',
                  },
                ]}
              />
            </View>
            <View style={styles.metaBadgesRow}>
              <View style={styles.metaBadge}>
                <Ionicons
                  name="time-outline"
                  size={13}
                  color={remainingSec <= 7 ? '#F59E0B' : '#A855F7'}
                />
                <Text
                  style={[
                    styles.metaBadgeText,
                    { color: remainingSec <= 7 ? '#F59E0B' : theme.text },
                  ]}
                >
                  {t('qrExpiresInLabel', { sec: remainingSec })}
                </Text>
              </View>
              <Text style={[styles.metaUsesText, { color: theme.textSecondary }]}>
                {t('qrUsesLeftLabel', {
                  left: Math.max(0, (invite?.maxUses ?? 5) - (invite?.usesCount ?? 0)),
                  max: invite?.maxUses ?? 5,
                })}
              </Text>
            </View>
            <Text style={[styles.autoAcceptHint, { color: theme.textMuted }]}>
              {t('qrAutoAcceptHint')}
            </Text>
          </View>

          <View style={styles.actionsRow}>
            <TouchableOpacity
              onPress={() => {
                triggerNotificationHaptic('success');
                void fetchFreshQrToken();
              }}
              disabled={isLoading}
              style={[
                styles.secondaryActionBtn,
                { backgroundColor: theme.bgSecondary, borderColor: theme.border },
              ]}
              activeOpacity={0.82}
            >
              <Ionicons name="refresh" size={16} color={theme.text} />
              <Text style={[styles.secondaryActionText, { color: theme.text }]}>QR</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleShareInstantLink}
              disabled={isSharingLink}
              style={[styles.primaryActionBtn, { backgroundColor: '#A855F7' }]}
              activeOpacity={0.85}
            >
              {isSharingLink ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Ionicons name="link-outline" size={17} color="#FFFFFF" />
                  <Text style={styles.primaryActionText}>{t('shareInstantLinkBtn')}</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.68)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 28,
    borderWidth: 1,
    padding: 20,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  title: {
    fontSize: 19,
    fontWeight: '900',
    letterSpacing: -0.4,
  },
  handleSub: {
    fontSize: 12.5,
    fontWeight: '800',
    marginTop: 2,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subtitle: {
    fontSize: 12.5,
    lineHeight: 17,
    marginTop: 8,
    marginBottom: 16,
  },
  qrStage: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  qrQuietZone: {
    position: 'relative',
    backgroundColor: '#FFFFFF',
    padding: 16,
    borderRadius: 22,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 18,
    elevation: 8,
  },
  qrPlaceholder: {
    width: 216,
    height: 216,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  qrErrorText: {
    color: '#EF4444',
    fontSize: 12.5,
    fontWeight: '700',
    textAlign: 'center',
  },
  qrRefreshingOverlay: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaBlock: {
    gap: 8,
    marginBottom: 16,
  },
  progressTrack: {
    height: 5,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  metaBadgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  metaBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  metaBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  metaUsesText: {
    fontSize: 11.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  autoAcceptHint: {
    fontSize: 11,
    fontWeight: '600',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  secondaryActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 46,
    paddingHorizontal: 16,
    borderRadius: 15,
    borderWidth: StyleSheet.hairlineWidth,
  },
  secondaryActionText: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  primaryActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    height: 46,
    borderRadius: 15,
  },
  primaryActionText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
});
