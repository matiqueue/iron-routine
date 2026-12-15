import { Ionicons } from '@expo/vector-icons';
import { AppLanguage } from '../../types/workout';

export interface GuideSlide {
  id: string;
  icon: keyof typeof Ionicons.glyphMap;
  accent: string;
  eyebrow: string;
  title: string;
  body: string;
  tips: string[];
}

export interface GuideCopy {
  headerTitle: string;
  stepCounter: (current: number, total: number) => string;
  prevBtn: string;
  nextBtn: string;
  doneBtn: string;
  slides: GuideSlide[];
}

const SLIDES_PL: GuideSlide[] = [
  {
    id: 'queue',
    icon: 'layers-outline',
    accent: '#10B981',
    eyebrow: '01 · TRENING BEZ SZTYWNYCH DNI',
    title: 'Kolejka treningów i szybka konfiguracja',
    body: 'Iron Routine nie blokuje Cię do konkretnego dnia tygodnia. Przesuwaj karty treningów w bok na ekranie Trening i odpalaj kolejną sesję wtedy, kiedy wchodzisz na siłownię.',
    tips: [
      'Dotknij „Konfiguruj”, aby przeciąganiem ułożyć kolejność ćwiczeń przed startem.',
      'Możesz zamieniać ćwiczenia, dodawać własne i zapisywać wiele planów (PPL, FBW, Upper/Lower).',
    ],
  },
  {
    id: 'active',
    icon: 'barbell-outline',
    accent: '#38BDF8',
    eyebrow: '02 · AKTYWNA SESJA I LIVE ACTIVITY',
    title: 'Serie, automatyczne 1RM i Dynamic Island',
    body: 'Wpisuj ciężar i powtórzenia w locie. Aplikacja sama liczy szacowany 1RM, wykrywa nowe rekordy PR, spalone kcal oraz prowadzi stoper przerwy na Dynamic Island.',
    tips: [
      'Przycisk wyjścia pozwala bezpiecznie Wstrzymać trening (z zapisem serii) lub go skasować.',
      'Każde ćwiczenie ma kartę techniczną z dwiema pozycjami ruchu i przelicznikiem ± kcal.',
    ],
  },
  {
    id: 'physique',
    icon: 'body-outline',
    accent: '#A855F7',
    eyebrow: '03 · OSIĄGI, ANATOMIA 2D I RANGI',
    title: '19 partii mięśniowych, rangi F–S+ i dziennik',
    body: 'Każda ukończona seria buduje Twój poziom na interaktywnej sylwetce 2D. Dotknij dowolnej partii, aby zobaczyć postęp do kolejnej rangi oraz wykresy PR.',
    tips: [
      'W zakładce Statystyki śledzisz trend wagi, BMI, 28-dniową mapę aktywności i suplementy.',
      'Oś ostatnich sesji zapisuje dokładne godziny treningu, czas trwania oraz spalone kalorie.',
    ],
  },
  {
    id: 'health',
    icon: 'heart-outline',
    accent: '#F43F5E',
    eyebrow: '04 · EKOSYSTEM SYSTEMOWY',
    title: 'Apple Health, Kalendarz i komendy głosowe',
    body: 'Połącz Biometrię, aby widzieć kroki, sen i aktywne kalorie. Ukończone treningi i spalone kcal automatycznie eksportują się do Apple Health / Health Connect.',
    tips: [
      'W zakładce Plan możesz jednym przyciskiem wrzucić harmonogram do Kalendarza bez duplikatów.',
      'Na iOS działają natywne skróty Siri (np. uruchomienie dzisiejszego treningu głosem).',
    ],
  },
  {
    id: 'friends',
    icon: 'people-outline',
    accent: '#F59E0B',
    eyebrow: '05 · EKIPA I SZYFROWANY CZAT E2EE',
    title: 'Kod QR, linki, Podium i czat Curve25519',
    body: 'Dodawaj znajomych w sekundę przez rotujący kod QR (ważny 30 s) albo link z auto-akceptacją. Czat jest szyfrowany end-to-end i ma własne studio tapet z podglądem na żywo.',
    tips: [
      'Passa ze znajomym rośnie od każdej wspólnej interakcji — rozmowy, reakcji i piątek.',
      'Przycisk „+” w czacie pozwala wysłać ukończony trening z podglądem ćwiczeń lub kartę rangi.',
    ],
  },
  {
    id: 'offline',
    icon: 'cloud-done-outline',
    accent: '#14B8A6',
    eyebrow: '06 · OFFLINE-FIRST I BEZPIECZEŃSTWO',
    title: '100% offline na siłowni + szyfrowana chmura',
    body: 'Wszystkie funkcje treningowe działają bez internetu i bez logowania. Jeśli połączysz konto Apple lub Google, kopia jest szyfrowana (AES-256-GCM) i synchronizuje się po powrocie sieci.',
    tips: [
      'Trening zrobiony w piwnicy bez zasięgu bezpiecznie wypchnie się do chmury po odzyskaniu LTE/Wi-Fi.',
      'W Ustawieniach zawsze możesz wyeksportować plik JSON, wylogować się lub trwale usunąć konto.',
    ],
  },
];

const SLIDES_EN: GuideSlide[] = [
  {
    id: 'queue',
    icon: 'layers-outline',
    accent: '#10B981',
    eyebrow: '01 · FLEXIBLE WORKOUT QUEUE',
    title: 'Train in sequence, not locked to weekdays',
    body: 'Iron Routine lets you swipe through your workout cards on the Today tab and launch your next logical session whenever you hit the gym.',
    tips: [
      'Tap Configure to drag-and-drop exercise order before starting your session.',
      'Swap exercises, create custom movements, and manage multiple plans (PPL, FBW, Upper/Lower).',
    ],
  },
  {
    id: 'active',
    icon: 'barbell-outline',
    accent: '#38BDF8',
    eyebrow: '02 · ACTIVE SESSION & LIVE ACTIVITY',
    title: 'Fast set logging, auto 1RM & Dynamic Island',
    body: 'Log weight and reps effortlessly. Iron Routine calculates estimated 1RM, flags new PRs, estimates kcal burned, and tracks rest timers live on Dynamic Island.',
    tips: [
      'Exiting offers a clear choice: Pause & Save progress or Discard the session.',
      'Every exercise includes a 2-position visual form guide and estimated ± kcal per set.',
    ],
  },
  {
    id: 'physique',
    icon: 'body-outline',
    accent: '#A855F7',
    eyebrow: '03 · 2D ANATOMY & F–S+ RANKS',
    title: '19 muscle groups, rank ladder & body journal',
    body: 'Every completed set levels up your interactive 2D silhouette. Tap any muscle group to inspect rank progress and PR progression charts.',
    tips: [
      'Track weight trends, BMI needle, 28-day heatmap, and daily supplement check-ins in Stats.',
      'The session timeline stores exact start/end clock times, duration, and calories burned.',
    ],
  },
  {
    id: 'health',
    icon: 'heart-outline',
    accent: '#F43F5E',
    eyebrow: '04 · HEALTH, CALENDAR & VOICE',
    title: 'Apple Health, Calendar & Siri Shortcuts',
    body: 'Connect Biometrics for daily steps, sleep, and active energy. Completed workouts and burned kcal sync directly to Apple Health / Health Connect.',
    tips: [
      'Export your training schedule cleanly to your Calendar from the Plan tab with zero duplicates.',
      'Use native Siri Shortcuts on iOS to launch today’s workout hands-free.',
    ],
  },
  {
    id: 'friends',
    icon: 'people-outline',
    accent: '#F59E0B',
    eyebrow: '05 · CREW & E2EE CHAT',
    title: 'QR invites, Podium & Curve25519 chat',
    body: 'Connect instantly with rotating 30s QR codes or auto-accept links. Chat is End-to-End Encrypted and includes a live-preview Theme & Wallpaper Studio.',
    tips: [
      'Friend streaks grow from any daily interaction — chatting, reacting, or sending cheers.',
      'Use the + tray in chat to share interactive workout summaries or your physique rank card.',
    ],
  },
  {
    id: 'offline',
    icon: 'cloud-done-outline',
    accent: '#14B8A6',
    eyebrow: '06 · OFFLINE-FIRST & PRIVACY',
    title: '100% offline in the gym + encrypted backup',
    body: 'Everything works offline with zero sign-in required. Optional Apple or Google Cloud Sync encrypts backups with AES-256-GCM and protects offline workouts until signal returns.',
    tips: [
      'Workouts completed with no cell reception automatically push once you are back online.',
      'Export JSON backups anytime or permanently delete your cloud account in Settings.',
    ],
  },
];

const GUIDE_MAP: Record<AppLanguage, GuideCopy> = {
  pl: {
    headerTitle: 'Poradnik Iron Routine',
    stepCounter: (c, t) => `${c} z ${t}`,
    prevBtn: 'Wstecz',
    nextBtn: 'Dalej',
    doneBtn: 'Zaczynamy!',
    slides: SLIDES_PL,
  },
  en: {
    headerTitle: 'Iron Routine Guide',
    stepCounter: (c, t) => `${c} of ${t}`,
    prevBtn: 'Back',
    nextBtn: 'Next',
    doneBtn: 'Got it!',
    slides: SLIDES_EN,
  },
  de: {
    headerTitle: 'Iron Routine Anleitung',
    stepCounter: (c, t) => `${c} von ${t}`,
    prevBtn: 'Zurück',
    nextBtn: 'Weiter',
    doneBtn: 'Los geht’s!',
    slides: SLIDES_EN,
  },
  fr: {
    headerTitle: 'Guide Iron Routine',
    stepCounter: (c, t) => `${c} sur ${t}`,
    prevBtn: 'Retour',
    nextBtn: 'Suivant',
    doneBtn: 'C’est parti !',
    slides: SLIDES_EN,
  },
  es: {
    headerTitle: 'Guía Iron Routine',
    stepCounter: (c, t) => `${c} de ${t}`,
    prevBtn: 'Atrás',
    nextBtn: 'Siguiente',
    doneBtn: '¡Listo!',
    slides: SLIDES_EN,
  },
};

export function getGuideCopy(language: AppLanguage): GuideCopy {
  return GUIDE_MAP[language] || GUIDE_MAP.en;
}
