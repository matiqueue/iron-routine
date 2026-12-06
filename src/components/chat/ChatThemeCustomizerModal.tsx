import React, { useEffect, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { useAppTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ChatBubbleStyle } from '../../types/workout';
import { triggerNotificationHaptic, triggerSelectionHaptic } from '../../services/haptics';
import {
  CHAT_THEMES,
  CHAT_WALLPAPERS,
  ChatAppearance,
  resolveChatTheme,
} from './chatThemes';
import { ChatWallpaperLayer } from './ChatWallpaperLayer';

interface ChatThemeCustomizerModalProps {
  visible: boolean;
  currentAppearance: ChatAppearance;
  friendName: string;
  onDraftChange?: (draft: ChatAppearance | null) => void;
  onApply: (next: ChatAppearance) => void;
  onClose: () => void;
}

const DIM_OPTIONS = [
  { label: '25%', value: 0.25 },
  { label: '48%', value: 0.48 },
  { label: '68%', value: 0.68 },
  { label: '80%', value: 0.8 },
];

export const ChatThemeCustomizerModal: React.FC<ChatThemeCustomizerModalProps> = ({
  visible,
  currentAppearance,
  friendName,
  onDraftChange,
  onApply,
  onClose,
}) => {
  const { theme } = useAppTheme();
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();

  const [draft, setDraft] = useState<ChatAppearance>(currentAppearance);
  const [fullChatPreview, setFullChatPreview] = useState(false);

  useEffect(() => {
    if (visible) {
      setDraft({
        themeId: currentAppearance.themeId || 'monochrome',
        wallpaperId: currentAppearance.wallpaperId || 'none',
        customUri: currentAppearance.customUri || null,
        bubbleStyle: currentAppearance.bubbleStyle || 'solid',
        dimOpacity: currentAppearance.dimOpacity ?? 0.48,
        blurCustom: Boolean(currentAppearance.blurCustom),
      });
      setFullChatPreview(false);
    } else {
      onDraftChange?.(null);
    }
  }, [visible]);

  const updateDraft = (patch: Partial<ChatAppearance>) => {
    setDraft((prev) => {
      const next = { ...prev, ...patch };
      if (fullChatPreview) {
        onDraftChange?.(next);
      }
      return next;
    });
  };

  if (!visible) return null;

  const activeThemePreset = resolveChatTheme(draft.themeId);
  const bubbleStyle: ChatBubbleStyle = draft.bubbleStyle || 'solid';
  const outgoingBg =
    bubbleStyle === 'glass'
      ? `${activeThemePreset.accent}36`
      : bubbleStyle === 'neon'
      ? theme.isDark
        ? '#0D0E14'
        : '#FFFFFF'
      : theme.isDark
      ? activeThemePreset.outgoingDark
      : activeThemePreset.outgoingLight;
  const outgoingText =
    bubbleStyle === 'glass' || bubbleStyle === 'neon'
      ? theme.text
      : theme.isDark
      ? activeThemePreset.outgoingTextDark
      : activeThemePreset.outgoingTextLight;
  const outgoingBorder =
    bubbleStyle === 'neon'
      ? activeThemePreset.accent
      : bubbleStyle === 'glass'
      ? `${activeThemePreset.accent}88`
      : 'transparent';

  const handlePickCustomPhoto = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return;
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.9,
      });
      if (!res.canceled && res.assets && res.assets[0]?.uri) {
        const asset = res.assets[0];
        const ctx = ImageManipulator.manipulate(asset.uri);
        if ((asset.width || 0) > 900) {
          ctx.resize({ width: 900 });
        }
        const rendered = await ctx.renderAsync();
        const saved = await rendered.saveAsync({
          format: SaveFormat.JPEG,
          compress: 0.56,
          base64: true,
        });
        const dataUri = saved.base64
          ? `data:image/jpeg;base64,${saved.base64}`
          : saved.uri;
        triggerSelectionHaptic();
        updateDraft({ wallpaperId: 'custom', customUri: dataUri });
      }
    } catch {}
  };

  const handleCancel = () => {
    onDraftChange?.(null);
    setFullChatPreview(false);
    onClose();
  };

  const handleApply = () => {
    triggerNotificationHaptic('success');
    onDraftChange?.(null);
    setFullChatPreview(false);
    onApply(draft);
    onClose();
  };

  if (fullChatPreview) {
    return (
      <View
        style={[
          styles.fullPreviewDock,
          {
            paddingBottom: Math.max(insets.bottom + 10, 18),
            backgroundColor: theme.isDark ? 'rgba(14,14,18,0.92)' : 'rgba(255,255,255,0.94)',
            borderColor: theme.border,
          },
        ]}
      >
        <View style={styles.fullPreviewTop}>
          <View style={[styles.previewBadge, { backgroundColor: `${activeThemePreset.accent}24` }]}>
            <View style={[styles.previewDot, { backgroundColor: activeThemePreset.accent }]} />
            <Text style={[styles.previewBadgeText, { color: activeThemePreset.accent }]}>
              {t('chatThemePreviewBadge')}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => {
              triggerSelectionHaptic();
              setFullChatPreview(false);
              onDraftChange?.(null);
            }}
            style={[styles.miniPillBtn, { backgroundColor: theme.bgSecondary, borderColor: theme.border }]}
          >
            <Ionicons name="options-outline" size={14} color={theme.text} />
            <Text style={[styles.miniPillBtnText, { color: theme.text }]}>
              {t('chatThemeExitFullPreview')}
            </Text>
          </TouchableOpacity>
        </View>
        <View style={styles.actionsRow}>
          <TouchableOpacity
            style={[styles.cancelBtn, { backgroundColor: theme.bgSecondary, borderColor: theme.border }]}
            onPress={handleCancel}
            activeOpacity={0.8}
          >
            <Text style={[styles.cancelBtnText, { color: theme.textSecondary }]}>
              {t('chatThemeCancelBtn')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.applyBtn, { backgroundColor: activeThemePreset.accent }]}
            onPress={handleApply}
            activeOpacity={0.85}
          >
            <Ionicons name="checkmark" size={16} color="#FFFFFF" />
            <Text style={styles.applyBtnText}>{t('chatThemeApplyBtn')}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.overlayRoot}>
      <Pressable style={styles.overlayBackdrop} onPress={handleCancel} />
      <View
        style={[
          styles.sheet,
          {
            backgroundColor: theme.bg,
            borderColor: theme.border,
            paddingBottom: Math.max(insets.bottom + 12, 20),
          },
        ]}
      >
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: theme.text }]}>{t('chatThemeStudioTitle')}</Text>
            <Text style={[styles.subtitle, { color: theme.textMuted }]} numberOfLines={1}>
              {t('chatThemeSharedNote')}
            </Text>
          </View>
          <TouchableOpacity
            style={[
              styles.fullPreviewToggleBtn,
              { backgroundColor: `${activeThemePreset.accent}1C`, borderColor: `${activeThemePreset.accent}55` },
            ]}
            onPress={() => {
              triggerSelectionHaptic();
              setFullChatPreview(true);
              onDraftChange?.(draft);
            }}
            activeOpacity={0.8}
          >
            <Ionicons name="eye-outline" size={14} color={activeThemePreset.accent} />
            <Text style={[styles.fullPreviewToggleText, { color: activeThemePreset.accent }]}>
              {t('chatThemeFullPreviewBtn')}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Live Mini Chat Preview Box */}
        <View style={[styles.miniChatPreview, { borderColor: theme.border, backgroundColor: theme.bgSecondary }]}>
          <ChatWallpaperLayer
            appearance={draft}
            accentColor={activeThemePreset.accent}
            secondaryAccent={activeThemePreset.secondaryAccent}
            isDark={theme.isDark}
          />
          <View style={styles.miniPreviewContent}>
            <View
              style={[
                styles.miniBubbleIncoming,
                {
                  backgroundColor: theme.isDark ? '#141418' : '#FFFFFF',
                  borderColor: theme.isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.08)',
                },
              ]}
            >
              <Text style={[styles.miniBubbleText, { color: theme.text }]} numberOfLines={1}>
                {friendName.split(' ')[0]}: 100 kg × 5 poszło! 💪
              </Text>
              <View
                style={[
                  styles.miniReactionRight,
                  { backgroundColor: theme.isDark ? '#202026' : '#FFFFFF', borderColor: theme.border },
                ]}
              >
                <Text style={{ fontSize: 10 }}>🔥</Text>
              </View>
            </View>
            <View
              style={[
                styles.miniBubbleOutgoing,
                {
                  backgroundColor: outgoingBg,
                  borderColor: outgoingBorder,
                  borderWidth: bubbleStyle === 'solid' ? 0 : 1.4,
                },
              ]}
            >
              <Text style={[styles.miniBubbleText, { color: outgoingText }]} numberOfLines={1}>
                {t('crewCongratsDefaultMsg')}
              </Text>
              <View
                style={[
                  styles.miniReactionLeft,
                  { backgroundColor: theme.isDark ? '#202026' : '#FFFFFF', borderColor: theme.border },
                ]}
              >
                <Text style={{ fontSize: 10 }}>🙌</Text>
              </View>
            </View>
          </View>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 10 }}>
          {/* Bubble Colors */}
          <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
            {t('chatThemeColorSection')}
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hRow}>
            {CHAT_THEMES.map((ct) => {
              const selected = draft.themeId === ct.id;
              return (
                <TouchableOpacity
                  key={ct.id}
                  style={[
                    styles.swatchChip,
                    {
                      backgroundColor: theme.bgSecondary,
                      borderColor: selected ? ct.accent : theme.border,
                      borderWidth: selected ? 1.8 : StyleSheet.hairlineWidth,
                    },
                  ]}
                  onPress={() => {
                    triggerSelectionHaptic();
                    updateDraft({ themeId: ct.id });
                  }}
                  activeOpacity={0.8}
                >
                  <View style={[styles.swatchDot, { backgroundColor: ct.accent }]} />
                  <Text style={[styles.swatchText, { color: theme.text }]}>{ct.label}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* Bubble Style */}
          <Text style={[styles.sectionLabel, { color: theme.textMuted, marginTop: 14 }]}>
            {t('chatBubbleStyleLabel')}
          </Text>
          <View style={styles.styleRow}>
            {(
              [
                { id: 'solid', label: t('chatBubbleSolid'), icon: 'ellipse' },
                { id: 'glass', label: t('chatBubbleGlass'), icon: 'albums-outline' },
                { id: 'neon', label: t('chatBubbleNeon'), icon: 'flash-outline' },
              ] as const
            ).map((opt) => {
              const active = bubbleStyle === opt.id;
              return (
                <TouchableOpacity
                  key={opt.id}
                  style={[
                    styles.styleChip,
                    {
                      backgroundColor: active ? `${activeThemePreset.accent}20` : theme.bgSecondary,
                      borderColor: active ? activeThemePreset.accent : theme.border,
                    },
                  ]}
                  onPress={() => {
                    triggerSelectionHaptic();
                    updateDraft({ bubbleStyle: opt.id });
                  }}
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name={opt.icon}
                    size={13}
                    color={active ? activeThemePreset.accent : theme.textSecondary}
                  />
                  <Text style={[styles.styleChipText, { color: active ? theme.text : theme.textSecondary }]}>
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Graphic Wallpapers Grid (with live miniature previews) */}
          <Text style={[styles.sectionLabel, { color: theme.textMuted, marginTop: 14 }]}>
            {t('chatThemeWallpaperSection')}
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hRow}>
            {CHAT_WALLPAPERS.map((wp) => {
              const selected = draft.wallpaperId === wp.id;
              return (
                <TouchableOpacity
                  key={wp.id}
                  style={[
                    styles.wpCard,
                    {
                      backgroundColor: theme.bgSecondary,
                      borderColor: selected ? activeThemePreset.accent : theme.border,
                      borderWidth: selected ? 2 : StyleSheet.hairlineWidth,
                    },
                  ]}
                  onPress={() => {
                    triggerSelectionHaptic();
                    updateDraft({ wallpaperId: wp.id });
                  }}
                  activeOpacity={0.82}
                >
                  <View style={[styles.wpThumb, { backgroundColor: theme.isDark ? '#0B0B10' : '#F1F5F9' }]}>
                    <ChatWallpaperLayer
                      appearance={{ themeId: draft.themeId, wallpaperId: wp.id }}
                      accentColor={wp.previewTint}
                      secondaryAccent={wp.previewSecondary}
                      isDark={theme.isDark}
                    />
                    <Ionicons
                      name={wp.icon}
                      size={18}
                      color={selected ? activeThemePreset.accent : theme.textSecondary}
                    />
                  </View>
                  <Text style={[styles.wpLabel, { color: selected ? theme.text : theme.textSecondary }]} numberOfLines={1}>
                    {wp.label}
                  </Text>
                </TouchableOpacity>
              );
            })}

            <TouchableOpacity
              style={[
                styles.wpCard,
                {
                  backgroundColor: theme.bgSecondary,
                  borderColor:
                    draft.wallpaperId === 'custom' && draft.customUri
                      ? activeThemePreset.accent
                      : theme.border,
                  borderWidth:
                    draft.wallpaperId === 'custom' && draft.customUri ? 2 : StyleSheet.hairlineWidth,
                },
              ]}
              onPress={handlePickCustomPhoto}
              activeOpacity={0.82}
            >
              <View style={[styles.wpThumb, { backgroundColor: `${activeThemePreset.accent}18` }]}>
                <Ionicons name="image-outline" size={20} color={activeThemePreset.accent} />
              </View>
              <Text style={[styles.wpLabel, { color: theme.text }]} numberOfLines={1}>
                {t('chatWallpaperPickBtn')}
              </Text>
            </TouchableOpacity>
          </ScrollView>

          {draft.wallpaperId === 'custom' && draft.customUri && (
            <View style={[styles.customControlsBox, { backgroundColor: theme.bgSecondary, borderColor: theme.border }]}>
              <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
                {t('chatWallpaperDimLabel')}
              </Text>
              <View style={styles.styleRow}>
                {DIM_OPTIONS.map((opt) => {
                  const active = Math.abs((draft.dimOpacity ?? 0.48) - opt.value) < 0.06;
                  return (
                    <TouchableOpacity
                      key={opt.label}
                      style={[
                        styles.styleChip,
                        {
                          backgroundColor: active ? `${activeThemePreset.accent}22` : theme.bg,
                          borderColor: active ? activeThemePreset.accent : theme.border,
                        },
                      ]}
                      onPress={() => {
                        triggerSelectionHaptic();
                        updateDraft({ dimOpacity: opt.value });
                      }}
                    >
                      <Text style={[styles.styleChipText, { color: theme.text }]}>{opt.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <View style={styles.blurToggleRow}>
                <Text style={[styles.blurToggleText, { color: theme.text }]}>
                  {t('chatWallpaperBlurToggle')}
                </Text>
                <Switch
                  value={Boolean(draft.blurCustom)}
                  onValueChange={(val) => updateDraft({ blurCustom: val })}
                />
              </View>
            </View>
          )}
        </ScrollView>

        <View style={[styles.actionsRow, { borderTopColor: theme.hairline, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10 }]}>
          <TouchableOpacity
            style={[styles.cancelBtn, { backgroundColor: theme.bgSecondary, borderColor: theme.border }]}
            onPress={handleCancel}
            activeOpacity={0.8}
          >
            <Text style={[styles.cancelBtnText, { color: theme.textSecondary }]}>
              {t('chatThemeCancelBtn')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.applyBtn, { backgroundColor: activeThemePreset.accent }]}
            onPress={handleApply}
            activeOpacity={0.85}
          >
            <Ionicons name="checkmark" size={16} color="#FFFFFF" />
            <Text style={styles.applyBtnText}>{t('chatThemeApplyBtn')}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  overlayRoot: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'flex-end',
    zIndex: 80,
  },
  overlayBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.52)',
  },
  sheet: {
    maxHeight: '80%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  title: {
    fontSize: 17,
    fontWeight: '900',
  },
  subtitle: {
    fontSize: 11.5,
    fontWeight: '600',
    marginTop: 2,
  },
  fullPreviewToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  fullPreviewToggleText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  miniChatPreview: {
    height: 112,
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    marginBottom: 14,
    justifyContent: 'center',
  },
  miniPreviewContent: {
    paddingHorizontal: 14,
    gap: 12,
  },
  miniBubbleIncoming: {
    alignSelf: 'flex-start',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 7,
    position: 'relative',
  },
  miniBubbleOutgoing: {
    alignSelf: 'flex-end',
    borderRadius: 14,
    paddingHorizontal: 11,
    paddingVertical: 7,
    position: 'relative',
  },
  miniBubbleText: {
    fontSize: 12,
    fontWeight: '600',
  },
  miniReactionRight: {
    position: 'absolute',
    right: -6,
    bottom: -9,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  miniReactionLeft: {
    position: 'absolute',
    left: -6,
    bottom: -9,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  sectionLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 8,
  },
  hRow: {
    gap: 8,
    paddingRight: 8,
  },
  swatchChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
  },
  swatchDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  swatchText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  styleRow: {
    flexDirection: 'row',
    gap: 8,
  },
  styleChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  styleChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  wpCard: {
    width: 82,
    borderRadius: 14,
    padding: 6,
    alignItems: 'center',
    gap: 6,
  },
  wpThumb: {
    width: 68,
    height: 54,
    borderRadius: 10,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  wpLabel: {
    fontSize: 11,
    fontWeight: '700',
  },
  customControlsBox: {
    marginTop: 12,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  blurToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  blurToggleText: {
    fontSize: 13,
    fontWeight: '700',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  cancelBtn: {
    flex: 1,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  applyBtn: {
    flex: 1.5,
    height: 44,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  applyBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  fullPreviewDock: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingTop: 12,
    zIndex: 90,
    gap: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.35,
    shadowRadius: 18,
    elevation: 16,
  },
  fullPreviewTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  previewBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  previewDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  previewBadgeText: {
    fontSize: 10.5,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  miniPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  miniPillBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
});
