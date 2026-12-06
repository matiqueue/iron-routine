import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Image,
  Keyboard,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLanguage } from '../../context/LanguageContext';
import { useKeyboardHeight } from '../../hooks/useKeyboardHeight';
import { ChatMessage } from '../../types/workout';
import { triggerSelectionHaptic } from '../../services/haptics';

interface ChatPhotoLightboxModalProps {
  message: ChatMessage | null;
  myUserId: string;
  senderName?: string;
  onClose: () => void;
  onReact: (messageId: string, emoji: string) => void;
  onSendReply: (message: ChatMessage, replyText: string) => Promise<void> | void;
}

const LIGHTBOX_REACTIONS = ['❤️', '🔥', '💪', '😂', '👏', '🏆'];

export const ChatPhotoLightboxModal: React.FC<ChatPhotoLightboxModalProps> = ({
  message,
  myUserId,
  senderName,
  onClose,
  onReact,
  onSendReply,
}) => {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);

  const dragY = useRef(new Animated.Value(0)).current;
  const openAnim = useRef(new Animated.Value(0)).current;
  const keyboardOpenRef = useRef(false);
  keyboardOpenRef.current = keyboardHeight > 0;

  const photoUri =
    message?.payload?.imageBase64
      ? `data:${message.payload.imageMime || 'image/jpeg'};base64,${message.payload.imageBase64}`
      : null;

  useEffect(() => {
    if (photoUri) {
      setReplyText('');
      dragY.setValue(0);
      openAnim.setValue(0);
      Animated.spring(openAnim, {
        toValue: 1,
        friction: 8,
        tension: 110,
        useNativeDriver: true,
      }).start();
    }
  }, [photoUri, dragY, openAnim]);

  const dismissSmoothly = (direction: 1 | -1 = 1) => {
    Keyboard.dismiss();
    triggerSelectionHaptic();
    Animated.timing(dragY, {
      toValue: direction * 520,
      duration: 170,
      useNativeDriver: true,
    }).start(() => {
      onClose();
    });
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, g) =>
          !keyboardOpenRef.current &&
          Math.abs(g.dy) > 9 &&
          Math.abs(g.dy) > Math.abs(g.dx) * 1.15,
        onPanResponderMove: (_, g) => {
          dragY.setValue(g.dy);
        },
        onPanResponderRelease: (_, g) => {
          if (Math.abs(g.dy) > 85 || g.vy > 0.6 || g.vy < -0.7) {
            dismissSmoothly(g.dy < 0 ? -1 : 1);
          } else {
            Animated.spring(dragY, {
              toValue: 0,
              friction: 7.5,
              tension: 120,
              useNativeDriver: true,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(dragY, {
            toValue: 0,
            friction: 7.5,
            tension: 120,
            useNativeDriver: true,
          }).start();
        },
      }),
    [dragY]
  );

  const reactionsList = useMemo(
    () =>
      Object.entries(message?.reactions || {}).filter(
        ([, users]) => Array.isArray(users) && users.length > 0
      ),
    [message?.reactions]
  );

  const handleReplySubmit = async () => {
    const clean = replyText.trim();
    if (!clean || !message || sending) return;
    setSending(true);
    try {
      await onSendReply(message, clean);
      setReplyText('');
      Keyboard.dismiss();
      dismissSmoothly(1);
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal
      visible={Boolean(photoUri && message)}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => dismissSmoothly(1)}
    >
      <View style={styles.root}>
        {/* Messenger-style Fullscreen Blurred Photo Backdrop (no X button!) */}
        {photoUri && (
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              {
                opacity: Animated.multiply(
                  openAnim,
                  dragY.interpolate({
                    inputRange: [-260, 0, 260],
                    outputRange: [0.18, 1, 0.14],
                    extrapolate: 'clamp',
                  })
                ),
              },
            ]}
          >
            <Image
              source={{ uri: photoUri }}
              style={StyleSheet.absoluteFill}
              resizeMode="cover"
              blurRadius={Platform.OS === 'ios' ? 42 : 24}
            />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(5, 6, 10, 0.72)' }]} />
          </Animated.View>
        )}

        {/* Top subtle swipe indicator pill (no X close icon) */}
        {senderName ? (
          <View style={[styles.topHeaderBar, { paddingTop: Math.max(insets.top + 8, 20) }]} pointerEvents="none">
            <View style={styles.dragIndicatorPill} />
            <Text style={styles.senderCaption} numberOfLines={1}>
              {senderName} · {t('chatSwipeDownHint')}
            </Text>
          </View>
        ) : null}

        {/* Photo Canvas with Swipe-Down-to-Dismiss */}
        {photoUri && (
          <View style={styles.canvasWrap} {...panResponder.panHandlers}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => {
                if (keyboardOpenRef.current) {
                  Keyboard.dismiss();
                } else {
                  dismissSmoothly(1);
                }
              }}
            />
            <Animated.View
              style={[
                styles.photoFrame,
                {
                  transform: [
                    {
                      scale: openAnim.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0.9, 1],
                      }),
                    },
                    { translateY: dragY },
                    {
                      scale: dragY.interpolate({
                        inputRange: [-260, 0, 260],
                        outputRange: [0.85, 1, 0.82],
                        extrapolate: 'clamp',
                      }),
                    },
                  ],
                },
              ]}
            >
              <Image source={{ uri: photoUri }} style={styles.photoImg} resizeMode="contain" />
              {reactionsList.length > 0 && (
                <View style={styles.photoReactionsPill}>
                  {reactionsList.map(([em, users]) => (
                    <Text key={em} style={styles.photoReactionText}>
                      {em}
                      {users.length > 1 ? ` ${users.length}` : ''}
                    </Text>
                  ))}
                </View>
              )}
            </Animated.View>
          </View>
        )}

        {/* Bottom Messenger Quick Reactions + Reply Input Dock */}
        {message && (
          <Animated.View
            style={[
              styles.bottomDock,
              {
                paddingBottom:
                  keyboardHeight > 0 ? keyboardHeight + 10 : Math.max(insets.bottom + 12, 20),
                opacity: dragY.interpolate({
                  inputRange: [-140, 0, 140],
                  outputRange: [0.15, 1, 0.15],
                  extrapolate: 'clamp',
                }),
              },
            ]}
          >
            <View style={styles.reactionRow}>
              {LIGHTBOX_REACTIONS.map((em) => {
                const reacted = Boolean(message.reactions?.[em]?.includes(myUserId));
                return (
                  <TouchableOpacity
                    key={em}
                    style={[
                      styles.reactionBtn,
                      reacted && styles.reactionBtnActive,
                    ]}
                    onPress={() => {
                      triggerSelectionHaptic();
                      onReact(message.id, em);
                    }}
                    activeOpacity={0.75}
                  >
                    <Text style={styles.reactionEmoji}>{em}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.replyPill}>
              <TextInput
                style={styles.replyInput}
                placeholder={t('chatReplyToPhotoPlaceholder')}
                placeholderTextColor="rgba(255,255,255,0.52)"
                value={replyText}
                onChangeText={setReplyText}
                maxLength={500}
                returnKeyType="send"
                onSubmitEditing={handleReplySubmit}
              />
              <TouchableOpacity
                style={[
                  styles.replySendBtn,
                  { opacity: replyText.trim().length > 0 && !sending ? 1 : 0.45 },
                ]}
                onPress={handleReplySubmit}
                disabled={replyText.trim().length === 0 || sending}
                activeOpacity={0.82}
              >
                <Ionicons name="arrow-up" size={18} color="#09090B" />
              </TouchableOpacity>
            </View>
          </Animated.View>
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  topHeaderBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
    alignItems: 'center',
    gap: 6,
  },
  dragIndicatorPill: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.45)',
  },
  senderCaption: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 12,
    fontWeight: '700',
  },
  canvasWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 14,
  },
  photoFrame: {
    width: '100%',
    height: '66%',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  photoImg: {
    width: '100%',
    height: '100%',
    borderRadius: 18,
  },
  photoReactionsPill: {
    position: 'absolute',
    right: 12,
    bottom: -10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(20,20,26,0.92)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  photoReactionText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  bottomDock: {
    paddingHorizontal: 16,
    paddingTop: 8,
    gap: 10,
    zIndex: 12,
  },
  reactionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(24,24,30,0.78)',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  reactionBtn: {
    width: 40,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reactionBtnActive: {
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  reactionEmoji: {
    fontSize: 22,
  },
  replyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(24,24,30,0.85)',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    paddingLeft: 16,
    paddingRight: 6,
    paddingVertical: 6,
  },
  replyInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '500',
    minHeight: 34,
  },
  replySendBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
