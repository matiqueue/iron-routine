import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { triggerSelectionHaptic } from '../../services/haptics';
import { getGuideCopy } from './guideContent';

interface AppGuideModalProps {
  visible: boolean;
  onClose: () => void;
}

export const AppGuideModal: React.FC<AppGuideModalProps> = ({ visible, onClose }) => {
  const { theme, isDark } = useAppTheme();
  const { language } = useLanguage();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  const copy = getGuideCopy(language);
  const slides = copy.slides;
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [pageIdx, setPageIdx] = useState(0);

  useEffect(() => {
    if (visible) {
      setPageIdx(0);
      setTimeout(() => {
        scrollRef.current?.scrollTo({ x: 0, animated: false });
      }, 20);
    }
  }, [visible]);

  const cardWidth = Math.min(width, 480);

  const handleMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const nextIdx = Math.round(e.nativeEvent.contentOffset.x / cardWidth);
    if (nextIdx >= 0 && nextIdx < slides.length) {
      setPageIdx(nextIdx);
    }
  };

  const goToPage = (idx: number) => {
    const clamped = Math.max(0, Math.min(slides.length - 1, idx));
    triggerSelectionHaptic();
    setPageIdx(clamped);
    scrollRef.current?.scrollTo({ x: clamped * cardWidth, animated: true });
  };

  const currentSlide = slides[pageIdx] || slides[0];
  const isLast = pageIdx >= slides.length - 1;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View
        style={[
          styles.root,
          {
            backgroundColor: theme.bg,
            paddingTop: Math.max(insets.top + 8, 18),
            paddingBottom: Math.max(insets.bottom + 14, 24),
          },
        ]}
      >
        {/* Top Bar */}
        <View style={[styles.header, { borderBottomColor: theme.hairline }]}>
          <View>
            <Text style={[styles.headerTitle, { color: theme.text }]}>{copy.headerTitle}</Text>
            <Text style={[styles.headerStep, { color: currentSlide.accent }]}>
              {copy.stepCounter(pageIdx + 1, slides.length)}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => {
              triggerSelectionHaptic();
              onClose();
            }}
            style={[styles.closeBtn, { backgroundColor: theme.bgSecondary }]}
            activeOpacity={0.8}
          >
            <Ionicons name="close" size={20} color={theme.text} />
          </TouchableOpacity>
        </View>

        {/* Native 120 FPS Paged Slides */}
        <ScrollView
          ref={scrollRef}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={handleMomentumEnd}
          style={{ flex: 1 }}
          contentContainerStyle={{ alignItems: 'center' }}
        >
          {slides.map((slide) => (
            <View key={slide.id} style={[styles.slidePage, { width: cardWidth }]}>
              <View
                style={[
                  styles.iconStage,
                  {
                    backgroundColor: `${slide.accent}18`,
                    borderColor: `${slide.accent}44`,
                  },
                ]}
              >
                <Ionicons name={slide.icon} size={38} color={slide.accent} />
              </View>

              <Text style={[styles.eyebrow, { color: slide.accent }]}>{slide.eyebrow}</Text>
              <Text style={[styles.slideTitle, { color: theme.text }]}>{slide.title}</Text>
              <Text style={[styles.slideBody, { color: theme.textSecondary }]}>{slide.body}</Text>

              <View
                style={[
                  styles.tipsBox,
                  {
                    backgroundColor: isDark ? 'rgba(24,24,28,0.85)' : theme.bgSecondary,
                    borderColor: theme.border,
                  },
                ]}
              >
                {slide.tips.map((tip, i) => (
                  <View key={i} style={styles.tipRow}>
                    <Ionicons
                      name="checkmark-circle"
                      size={16}
                      color={slide.accent}
                      style={{ marginTop: 1 }}
                    />
                    <Text style={[styles.tipText, { color: theme.text }]}>{tip}</Text>
                  </View>
                ))}
              </View>
            </View>
          ))}
        </ScrollView>

        {/* Pagination Dots + Controls */}
        <View style={styles.footer}>
          <View style={styles.dotsRow}>
            {slides.map((s, idx) => {
              const active = idx === pageIdx;
              return (
                <TouchableOpacity
                  key={s.id}
                  onPress={() => goToPage(idx)}
                  hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
                >
                  <View
                    style={[
                      styles.dot,
                      {
                        width: active ? 22 : 7,
                        backgroundColor: active ? currentSlide.accent : theme.border,
                      },
                    ]}
                  />
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.buttonsRow}>
            {pageIdx > 0 ? (
              <TouchableOpacity
                onPress={() => goToPage(pageIdx - 1)}
                style={[
                  styles.secondaryBtn,
                  { backgroundColor: theme.bgSecondary, borderColor: theme.border },
                ]}
                activeOpacity={0.82}
              >
                <Text style={[styles.secondaryBtnText, { color: theme.text }]}>{copy.prevBtn}</Text>
              </TouchableOpacity>
            ) : (
              <View style={{ width: 92 }} />
            )}

            <TouchableOpacity
              onPress={() => {
                if (isLast) {
                  triggerSelectionHaptic();
                  onClose();
                } else {
                  goToPage(pageIdx + 1);
                }
              }}
              style={[styles.primaryBtn, { backgroundColor: currentSlide.accent }]}
              activeOpacity={0.86}
            >
              <Text style={styles.primaryBtnText}>{isLast ? copy.doneBtn : copy.nextBtn}</Text>
              {!isLast && <Ionicons name="arrow-forward" size={16} color="#04120B" />}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: -0.3,
  },
  headerStep: {
    fontSize: 11.5,
    fontWeight: '800',
    marginTop: 2,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slidePage: {
    paddingHorizontal: 24,
    paddingVertical: 20,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  iconStage: {
    width: 78,
    height: 78,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 22,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 1.3,
    marginBottom: 8,
  },
  slideTitle: {
    fontSize: 25,
    fontWeight: '900',
    letterSpacing: -0.6,
    lineHeight: 30,
    marginBottom: 12,
  },
  slideBody: {
    fontSize: 14.5,
    lineHeight: 21,
    marginBottom: 22,
  },
  tipsBox: {
    width: '100%',
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    gap: 12,
  },
  tipRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  tipText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18.5,
    fontWeight: '600',
  },
  footer: {
    paddingHorizontal: 24,
    gap: 18,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  dot: {
    height: 7,
    borderRadius: 999,
  },
  buttonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  secondaryBtn: {
    height: 48,
    minWidth: 92,
    paddingHorizontal: 18,
    borderRadius: 15,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: '800',
  },
  primaryBtn: {
    flex: 1,
    height: 48,
    borderRadius: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  primaryBtnText: {
    color: '#04120B',
    fontSize: 14.5,
    fontWeight: '900',
  },
});
