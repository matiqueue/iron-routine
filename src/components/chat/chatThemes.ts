import { Ionicons } from '@expo/vector-icons';
import { ChatBubbleStyle } from '../../types/workout';

export type ChatThemeId =
  | 'monochrome'
  | 'emerald'
  | 'royal'
  | 'ocean'
  | 'gold'
  | 'crimson'
  | 'cyberpunk'
  | 'sunset'
  | 'arctic'
  | 'obsidian_rose';

export type ChatWallpaperId =
  | 'none'
  | 'topography'
  | 'carbon_hex'
  | 'aurora'
  | 'iron_plates'
  | 'cyber_grid'
  | 'nebula_cosmos'
  | 'tokyo_waves'
  | 'molten_forge'
  | 'minimal_marble'
  | 'custom';

export interface ChatAppearance {
  themeId: ChatThemeId;
  wallpaperId: ChatWallpaperId;
  customUri?: string | null;
  bubbleStyle?: ChatBubbleStyle;
  dimOpacity?: number;
  blurCustom?: boolean;
}

export interface ChatThemePreset {
  id: ChatThemeId;
  label: string;
  accent: string;
  secondaryAccent: string;
  outgoingDark: string;
  outgoingLight: string;
  outgoingTextDark: string;
  outgoingTextLight: string;
}

export interface ChatWallpaperPreset {
  id: Exclude<ChatWallpaperId, 'custom'>;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  previewTint: string;
  previewSecondary: string;
}

export const DEFAULT_CHAT_APPEARANCE: ChatAppearance = {
  themeId: 'monochrome',
  wallpaperId: 'none',
  customUri: null,
  bubbleStyle: 'solid',
  dimOpacity: 0.48,
  blurCustom: false,
};

export const CHAT_THEMES: ChatThemePreset[] = [
  {
    id: 'monochrome',
    label: 'Mono',
    accent: '#94A3B8',
    secondaryAccent: '#64748B',
    outgoingDark: '#F4F4F5',
    outgoingLight: '#18181B',
    outgoingTextDark: '#09090B',
    outgoingTextLight: '#FFFFFF',
  },
  {
    id: 'emerald',
    label: 'Szmaragd',
    accent: '#10B981',
    secondaryAccent: '#059669',
    outgoingDark: '#059669',
    outgoingLight: '#059669',
    outgoingTextDark: '#FFFFFF',
    outgoingTextLight: '#FFFFFF',
  },
  {
    id: 'royal',
    label: 'Fiolet',
    accent: '#A855F7',
    secondaryAccent: '#7C3AED',
    outgoingDark: '#7C3AED',
    outgoingLight: '#7C3AED',
    outgoingTextDark: '#FFFFFF',
    outgoingTextLight: '#FFFFFF',
  },
  {
    id: 'ocean',
    label: 'Błękit',
    accent: '#38BDF8',
    secondaryAccent: '#0284C7',
    outgoingDark: '#0284C7',
    outgoingLight: '#0284C7',
    outgoingTextDark: '#FFFFFF',
    outgoingTextLight: '#FFFFFF',
  },
  {
    id: 'gold',
    label: 'Złoto',
    accent: '#F59E0B',
    secondaryAccent: '#D97706',
    outgoingDark: '#F59E0B',
    outgoingLight: '#D97706',
    outgoingTextDark: '#09090B',
    outgoingTextLight: '#FFFFFF',
  },
  {
    id: 'crimson',
    label: 'Ogień',
    accent: '#EF4444',
    secondaryAccent: '#DC2626',
    outgoingDark: '#DC2626',
    outgoingLight: '#DC2626',
    outgoingTextDark: '#FFFFFF',
    outgoingTextLight: '#FFFFFF',
  },
  {
    id: 'cyberpunk',
    label: 'Cyber',
    accent: '#EC4899',
    secondaryAccent: '#06B6D4',
    outgoingDark: '#DB2777',
    outgoingLight: '#DB2777',
    outgoingTextDark: '#FFFFFF',
    outgoingTextLight: '#FFFFFF',
  },
  {
    id: 'sunset',
    label: 'Zachód',
    accent: '#F97316',
    secondaryAccent: '#FB7185',
    outgoingDark: '#EA580C',
    outgoingLight: '#EA580C',
    outgoingTextDark: '#FFFFFF',
    outgoingTextLight: '#FFFFFF',
  },
  {
    id: 'arctic',
    label: 'Arktyka',
    accent: '#22D3EE',
    secondaryAccent: '#818CF8',
    outgoingDark: '#0891B2',
    outgoingLight: '#0E7490',
    outgoingTextDark: '#FFFFFF',
    outgoingTextLight: '#FFFFFF',
  },
  {
    id: 'obsidian_rose',
    label: 'Rosa',
    accent: '#F43F5E',
    secondaryAccent: '#A855F7',
    outgoingDark: '#BE123C',
    outgoingLight: '#E11D48',
    outgoingTextDark: '#FFFFFF',
    outgoingTextLight: '#FFFFFF',
  },
];

export const CHAT_WALLPAPERS: ChatWallpaperPreset[] = [
  { id: 'none', label: 'Czyste', icon: 'layers-outline', previewTint: '#3F3F46', previewSecondary: '#18181B' },
  { id: 'topography', label: 'Fale', icon: 'pulse-outline', previewTint: '#38BDF8', previewSecondary: '#0F172A' },
  { id: 'carbon_hex', label: 'Karbon', icon: 'grid-outline', previewTint: '#10B981', previewSecondary: '#091510' },
  { id: 'aurora', label: 'Poświata', icon: 'sparkles-outline', previewTint: '#A855F7', previewSecondary: '#06B6D4' },
  { id: 'iron_plates', label: 'Żeliwo', icon: 'barbell-outline', previewTint: '#94A3B8', previewSecondary: '#1E293B' },
  { id: 'cyber_grid', label: 'Siatka 3D', icon: 'planet-outline', previewTint: '#EC4899', previewSecondary: '#22D3EE' },
  { id: 'nebula_cosmos', label: 'Kosmos', icon: 'star-outline', previewTint: '#818CF8', previewSecondary: '#C084FC' },
  { id: 'tokyo_waves', label: 'Seigaiha', icon: 'water-outline', previewTint: '#0EA5E9', previewSecondary: '#312E81' },
  { id: 'molten_forge', label: 'Kuźnia', icon: 'flame-outline', previewTint: '#F97316', previewSecondary: '#EF4444' },
  { id: 'minimal_marble', label: 'Marmur', icon: 'diamond-outline', previewTint: '#E2E8F0', previewSecondary: '#64748B' },
];

export function resolveChatTheme(themeId?: string): ChatThemePreset {
  return CHAT_THEMES.find((t) => t.id === themeId) || CHAT_THEMES[0];
}

export function appearanceSignature(app: ChatAppearance): string {
  return `${app.themeId}|${app.wallpaperId}|${app.bubbleStyle || 'solid'}|${app.customUri ? '1' : '0'}|${Math.round((app.dimOpacity ?? 0.48) * 100)}|${app.blurCustom ? 'b1' : 'b0'}`;
}
