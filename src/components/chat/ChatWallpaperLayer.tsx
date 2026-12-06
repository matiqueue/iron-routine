import React, { useId } from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Pattern, RadialGradient, Rect, Stop } from 'react-native-svg';
import { MinimalistBackdrop } from '../MinimalistBackdrop';
import { ChatAppearance, CHAT_WALLPAPERS } from './chatThemes';

interface ChatWallpaperLayerProps {
  appearance: ChatAppearance;
  accentColor: string;
  secondaryAccent?: string;
  isDark: boolean;
}

export const ChatWallpaperLayer: React.FC<ChatWallpaperLayerProps> = React.memo(
  ({ appearance, accentColor, secondaryAccent, isDark }) => {
    const uid = useId().replace(/:/g, '_');
    const wpMeta = CHAT_WALLPAPERS.find((w) => w.id === appearance.wallpaperId);
    const secColor = secondaryAccent || wpMeta?.previewSecondary || accentColor;
    const strokeCol = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.16)';
    const dimOpacity =
      typeof appearance.dimOpacity === 'number'
        ? Math.max(0.12, Math.min(0.84, appearance.dimOpacity))
        : 0.48;

    if (appearance.wallpaperId === 'custom' && appearance.customUri) {
      return (
        <View style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
          <Image
            source={{ uri: appearance.customUri }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
            blurRadius={appearance.blurCustom ? (Platform.OS === 'ios' ? 16 : 9) : 0}
          />
          <View
            style={[
              StyleSheet.absoluteFill,
              {
                backgroundColor: isDark
                  ? `rgba(5,6,10,${dimOpacity})`
                  : `rgba(255,255,255,${Math.max(0.12, dimOpacity * 0.45)})`,
              },
            ]}
          />
        </View>
      );
    }

    if (appearance.wallpaperId === 'none') {
      return (
        <MinimalistBackdrop
          variant="diagonal"
          accentColor={accentColor}
          secondaryColor={secColor}
          showCornerGlows={appearance.themeId !== 'monochrome'}
        />
      );
    }

    const wpId = appearance.wallpaperId;

    return (
      <View style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
        <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
          <Defs>
            <RadialGradient id={`wp_glow_a_${uid}`} cx="86%" cy="10%" r="68%">
              <Stop offset="0%" stopColor={accentColor} stopOpacity={isDark ? 0.34 : 0.36} />
              <Stop offset="100%" stopColor={accentColor} stopOpacity={0} />
            </RadialGradient>
            <RadialGradient id={`wp_glow_b_${uid}`} cx="14%" cy="90%" r="64%">
              <Stop offset="0%" stopColor={secColor} stopOpacity={isDark ? 0.25 : 0.28} />
              <Stop offset="100%" stopColor={secColor} stopOpacity={0} />
            </RadialGradient>
            <LinearGradient id={`wp_forge_grad_${uid}`} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0%" stopColor={isDark ? '#1A0905' : '#FFF7ED'} stopOpacity={0.95} />
              <Stop offset="55%" stopColor={accentColor} stopOpacity={isDark ? 0.22 : 0.16} />
              <Stop offset="100%" stopColor={isDark ? '#050507' : '#FFFFFF'} stopOpacity={0.95} />
            </LinearGradient>

            {wpId === 'topography' && (
              <Pattern id={`wp_topo_${uid}`} width={140} height={140} patternUnits="userSpaceOnUse">
                <Path
                  d="M 0 36 Q 35 12 70 36 T 140 36 M 0 88 Q 35 64 70 88 T 140 88"
                  fill="none"
                  stroke={strokeCol}
                  strokeWidth={1.35}
                />
                <Path
                  d="M 0 116 Q 35 138 70 116 T 140 116"
                  fill="none"
                  stroke={strokeCol}
                  strokeWidth={0.95}
                  strokeDasharray="4 6"
                />
              </Pattern>
            )}

            {wpId === 'carbon_hex' && (
              <Pattern id={`wp_hex_${uid}`} width={40} height={40} patternUnits="userSpaceOnUse">
                <Path
                  d="M 20 2 L 38 11 L 38 29 L 20 38 L 2 29 L 2 11 Z"
                  fill="none"
                  stroke={strokeCol}
                  strokeWidth={1.15}
                />
              </Pattern>
            )}

            {wpId === 'iron_plates' && (
              <Pattern id={`wp_plates_${uid}`} width={76} height={76} patternUnits="userSpaceOnUse">
                <Circle cx={38} cy={38} r={26} fill="none" stroke={strokeCol} strokeWidth={1.3} />
                <Circle cx={38} cy={38} r={16} fill="none" stroke={strokeCol} strokeWidth={0.85} />
                <Circle cx={38} cy={38} r={5} fill={strokeCol} fillOpacity={0.35} />
              </Pattern>
            )}

            {wpId === 'cyber_grid' && (
              <Pattern id={`wp_cyber_${uid}`} width={44} height={44} patternUnits="userSpaceOnUse">
                <Line x1={0} y1={0} x2={44} y2={0} stroke={accentColor} strokeOpacity={isDark ? 0.16 : 0.2} strokeWidth={0.9} />
                <Line x1={0} y1={0} x2={0} y2={44} stroke={secColor} strokeOpacity={isDark ? 0.16 : 0.2} strokeWidth={0.9} />
                <Circle cx={0} cy={0} r={1.6} fill={accentColor} fillOpacity={0.4} />
              </Pattern>
            )}

            {wpId === 'nebula_cosmos' && (
              <Pattern id={`wp_cosmos_${uid}`} width={110} height={110} patternUnits="userSpaceOnUse">
                <Circle cx={18} cy={22} r={1.2} fill={isDark ? '#FFFFFF' : accentColor} fillOpacity={0.55} />
                <Circle cx={64} cy={14} r={0.9} fill={isDark ? '#FFFFFF' : accentColor} fillOpacity={0.35} />
                <Circle cx={92} cy={46} r={1.5} fill={accentColor} fillOpacity={0.6} />
                <Circle cx={38} cy={72} r={1.1} fill={secColor} fillOpacity={0.55} />
                <Circle cx={84} cy={90} r={1.0} fill={isDark ? '#FFFFFF' : accentColor} fillOpacity={0.4} />
                <Circle cx={12} cy={96} r={0.8} fill={isDark ? '#FFFFFF' : secColor} fillOpacity={0.45} />
              </Pattern>
            )}

            {wpId === 'tokyo_waves' && (
              <Pattern id={`wp_tokyo_${uid}`} width={60} height={30} patternUnits="userSpaceOnUse">
                <Circle cx={30} cy={30} r={28} fill="none" stroke={strokeCol} strokeWidth={1.1} />
                <Circle cx={30} cy={30} r={20} fill="none" stroke={strokeCol} strokeWidth={0.9} />
                <Circle cx={30} cy={30} r={12} fill="none" stroke={strokeCol} strokeWidth={0.8} />
                <Circle cx={0} cy={15} r={22} fill="none" stroke={strokeCol} strokeWidth={0.9} />
                <Circle cx={60} cy={15} r={22} fill="none" stroke={strokeCol} strokeWidth={0.9} />
              </Pattern>
            )}

            {wpId === 'molten_forge' && (
              <Pattern id={`wp_forge_${uid}`} width={84} height={84} patternUnits="userSpaceOnUse">
                <Path
                  d="M 0 24 L 30 6 L 56 32 L 84 14 M 0 68 L 42 44 L 84 72"
                  fill="none"
                  stroke="#F97316"
                  strokeOpacity={isDark ? 0.22 : 0.24}
                  strokeWidth={1.3}
                />
              </Pattern>
            )}

            {wpId === 'minimal_marble' && (
              <Pattern id={`wp_marble_${uid}`} width={160} height={160} patternUnits="userSpaceOnUse">
                <Path
                  d="M -10 40 C 30 10, 65 95, 115 55 S 155 20, 175 70"
                  fill="none"
                  stroke={strokeCol}
                  strokeWidth={1.2}
                />
                <Path
                  d="M 10 130 C 50 90, 95 145, 150 110"
                  fill="none"
                  stroke={strokeCol}
                  strokeWidth={0.8}
                  strokeDasharray="6 4"
                />
              </Pattern>
            )}
          </Defs>

          {!isDark && (
            <Rect x={0} y={0} width="100%" height="100%" fill={accentColor} fillOpacity={0.075} />
          )}

          {wpId === 'molten_forge' && (
            <Rect x={0} y={0} width="100%" height="100%" fill={`url(#wp_forge_grad_${uid})`} />
          )}

          {wpId === 'topography' && <Rect x={0} y={0} width="100%" height="100%" fill={`url(#wp_topo_${uid})`} />}
          {wpId === 'carbon_hex' && <Rect x={0} y={0} width="100%" height="100%" fill={`url(#wp_hex_${uid})`} />}
          {wpId === 'iron_plates' && <Rect x={0} y={0} width="100%" height="100%" fill={`url(#wp_plates_${uid})`} />}
          {wpId === 'cyber_grid' && <Rect x={0} y={0} width="100%" height="100%" fill={`url(#wp_cyber_${uid})`} />}
          {wpId === 'nebula_cosmos' && <Rect x={0} y={0} width="100%" height="100%" fill={`url(#wp_cosmos_${uid})`} />}
          {wpId === 'tokyo_waves' && <Rect x={0} y={0} width="100%" height="100%" fill={`url(#wp_tokyo_${uid})`} />}
          {wpId === 'molten_forge' && <Rect x={0} y={0} width="100%" height="100%" fill={`url(#wp_forge_${uid})`} />}
          {wpId === 'minimal_marble' && <Rect x={0} y={0} width="100%" height="100%" fill={`url(#wp_marble_${uid})`} />}

          <Rect x={0} y={0} width="100%" height="100%" fill={`url(#wp_glow_a_${uid})`} />
          <Rect x={0} y={0} width="100%" height="100%" fill={`url(#wp_glow_b_${uid})`} />
        </Svg>
      </View>
    );
  }
);
