import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { AppSettings, DayPlan, WorkoutPlan } from '../types/workout';
import { getAppSettings, getCurrentAppLanguage, updateAppSettings } from './settings';
import { DAYS_OF_WEEK } from '../data/planData';
import { translateText } from '../i18n/translations';

function getCalendarModule(): typeof import('expo-calendar') | null {
  if (Platform.OS === 'web') return null;
  return require('expo-calendar');
}

export interface CalendarSyncCapabilities {
  platform: 'ios' | 'android' | 'web';
  calendarSupported: boolean;
  calendarGranted: boolean;
  targetCalendarTitle: string | null;
  providerLabel: string;
}

export interface CalendarSyncResult {
  ok: boolean;
  eventsCreated: number;
  targetCalendarName?: string;
  error?: string;
}

const DAY_INDEX_BY_ID: Record<string, number> = {
  sun: 0,
  mon: 1,
  tue: 2,
  wed: 3,
  thu: 4,
  fri: 5,
  sat: 6,
};

const ANDROID_REMINDER_ID_PREFIX = 'ir_workout_rem_';
const DEFAULT_WORKOUT_HOUR = 18;
const DEFAULT_WORKOUT_MINUTE = 0;

let inFlightSync: Promise<CalendarSyncResult> | null = null;

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

function resolveDayDurationMinutes(day: DayPlan): number {
  const raw = String(day.time || '');
  const match = raw.match(/\d+/);
  if (match) {
    const parsed = parseInt(match[0], 10);
    if (!isNaN(parsed) && parsed >= 25 && parsed <= 180) {
      return parsed;
    }
  }
  return 60;
}

function buildUpcomingScheduleDates(
  plan: WorkoutPlan,
  hour: number,
  minute: number,
  daysAhead = 14
): Array<{ day: DayPlan; startDate: Date }> {
  const result: Array<{ day: DayPlan; startDate: Date }> = [];
  const now = new Date();
  const dayByDow = new Map<number, DayPlan>();

  for (const day of plan.days || []) {
    const dow = DAY_INDEX_BY_ID[day.id];
    if (dow !== undefined) {
      dayByDow.set(dow, day);
    }
  }

  for (let offset = 0; offset < daysAhead; offset++) {
    const candidate = new Date(now);
    candidate.setDate(now.getDate() + offset);
    candidate.setHours(hour, minute, 0, 0);

    // Skip slots earlier than 5 min from now on today
    if (offset === 0 && candidate.getTime() < now.getTime() - 5 * 60 * 1000) {
      continue;
    }

    const dayPlan = dayByDow.get(candidate.getDay());
    if (!dayPlan || dayPlan.type === 'rest') continue;
    result.push({ day: dayPlan, startDate: candidate });
  }

  return result;
}

async function resolveTargetEventCalendar(Cal: typeof import('expo-calendar')) {
  const calendars = await Cal.getCalendars(Cal.EntityTypes.EVENT);

  if (Platform.OS === 'ios') {
    const dedicated = calendars.find(
      (c) => c.allowsModifications && c.title === 'Iron Routine'
    );
    if (dedicated) return dedicated;

    let defaultCal: import('expo-calendar').ExpoCalendar | null = null;
    try {
      defaultCal = Cal.getDefaultCalendarSync();
    } catch {
      defaultCal = null;
    }

    const icloudCal = calendars.find(
      (c) =>
        c.allowsModifications &&
        (c.source?.type === Cal.SourceType.CALDAV ||
          String(c.source?.name || '').toLowerCase().includes('icloud'))
    );
    const writableCal =
      defaultCal?.allowsModifications
        ? defaultCal
        : icloudCal || calendars.find((c) => c.allowsModifications);

    if (writableCal?.source?.id || writableCal?.sourceId) {
      try {
        return await Cal.createCalendar({
          title: 'Iron Routine',
          color: '#10B981',
          entityType: Cal.EntityTypes.EVENT,
          sourceId: writableCal.source?.id || writableCal.sourceId,
          source: writableCal.source,
        });
      } catch {
        return writableCal;
      }
    }
    return writableCal || null;
  }

  // Android: prefer Google Account primary writable calendar
  const dedicatedAndroid = calendars.find(
    (c) => c.allowsModifications && c.title === 'Iron Routine'
  );
  if (dedicatedAndroid) return dedicatedAndroid;

  const googlePrimary = calendars.find(
    (c) =>
      c.allowsModifications &&
      c.isPrimary &&
      (String(c.source?.type || '').includes('google') ||
        String(c.ownerAccount || '').includes('@'))
  );
  if (googlePrimary) return googlePrimary;

  const anyGoogle = calendars.find(
    (c) =>
      c.allowsModifications &&
      (String(c.source?.type || '').includes('google') ||
        String(c.ownerAccount || '').includes('@'))
  );
  if (anyGoogle) return anyGoogle;

  const primaryAny = calendars.find((c) => c.allowsModifications && c.isPrimary);
  if (primaryAny) return primaryAny;

  const fallbackAny = calendars.find((c) => c.allowsModifications);
  if (fallbackAny) return fallbackAny;

  try {
    return await Cal.createCalendar({
      title: 'Iron Routine',
      name: 'IronRoutine',
      color: '#10B981',
      ownerAccount: 'personal',
      entityType: Cal.EntityTypes.EVENT,
      accessLevel: Cal.CalendarAccessLevel.OWNER,
      isVisible: true,
      isSynced: true,
      source: {
        isLocalAccount: true,
        name: 'Iron Routine',
        type: Cal.SourceType.LOCAL,
      },
    });
  } catch {
    return null;
  }
}

export async function getCalendarSyncCapabilities(): Promise<CalendarSyncCapabilities> {
  const Cal = getCalendarModule();
  if (!Cal) {
    return {
      platform: 'web',
      calendarSupported: false,
      calendarGranted: false,
      targetCalendarTitle: null,
      providerLabel: 'Apple / Google Calendar',
    };
  }

  let calendarGranted = false;
  let targetCalendarTitle: string | null = null;

  try {
    const calPerm = await Cal.getCalendarPermissions(false);
    calendarGranted = calPerm.status === 'granted';
    if (calendarGranted) {
      const target = await resolveTargetEventCalendar(Cal);
      targetCalendarTitle = target?.title || null;
    }
  } catch {}

  return {
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    calendarSupported: true,
    calendarGranted,
    targetCalendarTitle,
    providerLabel: Platform.OS === 'ios' ? 'Apple Calendar' : 'Google Calendar',
  };
}

export async function requestCalendarAccess(): Promise<{ calendarGranted: boolean }> {
  const Cal = getCalendarModule();
  if (!Cal) return { calendarGranted: false };

  try {
    const res = await Cal.requestCalendarPermissions(false);
    return { calendarGranted: res.status === 'granted' };
  } catch {
    return { calendarGranted: false };
  }
}

/**
 * Purges ALL prior Iron Routine events using `cal.listEvents(...)` rather than `ExpoCalendarEvent.get(id)`,
 * because iOS `ExpoCalendarEvent.id` returns `EKCalendarItem.calendarItemIdentifier` while `get(id)`
 * queries `EKEventStore.event(withIdentifier:)` and throws `EventNotFoundException`, leaving duplicates.
 */
async function purgeExistingIronRoutineEvents(
  Cal: typeof import('expo-calendar') | null,
  settings: AppSettings,
  preferredCalId?: string
): Promise<void> {
  if (Cal) {
    try {
      const scanStart = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const scanEnd = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
      const calendars = await Cal.getCalendars(Cal.EntityTypes.EVENT);
      const targetCalendars = calendars.filter(
        (c) =>
          c.allowsModifications &&
          (c.title === 'Iron Routine' ||
            (preferredCalId && c.id === preferredCalId) ||
            c.isPrimary)
      );
      const calsToScan =
        targetCalendars.length > 0
          ? targetCalendars
          : calendars.filter((c) => c.allowsModifications);

      for (const cal of calsToScan) {
        try {
          const events = await cal.listEvents(scanStart, scanEnd);
          for (const ev of events) {
            const titleStr = String(ev.title || '');
            const notesStr = String(ev.notes || '');
            const urlStr = String(ev.url || '');
            const isIronRoutineEvent =
              cal.title === 'Iron Routine' ||
              titleStr.startsWith('Iron Routine:') ||
              notesStr.includes('ironroutine://') ||
              urlStr.startsWith('ironroutine://');
            if (isIronRoutineEvent) {
              try {
                await ev.delete();
              } catch {}
            }
          }
        } catch {}
      }
    } catch {}
  }

  // Also attempt legacy ID cleanup as fallback
  if (Cal && Array.isArray(settings.calendarSyncedIds) && settings.calendarSyncedIds.length > 0) {
    for (const id of settings.calendarSyncedIds) {
      try {
        const ev = await Cal.ExpoCalendarEvent.get(id);
        await ev.delete();
      } catch {}
    }
  }

  // Clean up any legacy Android reminder notifications left from older versions
  if (Platform.OS !== 'web') {
    try {
      const scheduled = await Notifications.getAllScheduledNotificationsAsync();
      for (const req of scheduled) {
        if (String(req.identifier || '').startsWith(ANDROID_REMINDER_ID_PREFIX)) {
          await Notifications.cancelScheduledNotificationAsync(req.identifier).catch(() => {});
        }
      }
    } catch {}
  }
}

export async function clearAllSyncedCalendarItems(): Promise<void> {
  const Cal = getCalendarModule();
  const settings = await getAppSettings();
  await purgeExistingIronRoutineEvents(Cal, settings);
  await updateAppSettings({
    calendarSyncedIds: [],
  });
}

async function runSyncWorkoutScheduleWithDevice(
  plan: WorkoutPlan,
  overrideSettings?: AppSettings
): Promise<CalendarSyncResult> {
  const Cal = getCalendarModule();
  if (!Cal) {
    return {
      ok: false,
      eventsCreated: 0,
      error: 'Calendar sync is available on iOS and Android devices.',
    };
  }

  const settings = overrideSettings || (await getAppSettings());
  if (!settings.calendarSyncEnabled) {
    await purgeExistingIronRoutineEvents(Cal, settings);
    await updateAppSettings({ calendarSyncedIds: [] });
    return { ok: true, eventsCreated: 0 };
  }

  const perm = await Cal.requestCalendarPermissions(false);
  if (perm.status !== 'granted') {
    return {
      ok: false,
      eventsCreated: 0,
      error: translateText(getCurrentAppLanguage(), 'calendarPermDeniedError'),
    };
  }

  const calObj = await resolveTargetEventCalendar(Cal);
  if (!calObj) {
    return {
      ok: false,
      eventsCreated: 0,
      error: translateText(getCurrentAppLanguage(), 'calendarNoWritableError'),
    };
  }

  // Always purge existing events BEFORE inserting the updated 14-day schedule
  await purgeExistingIronRoutineEvents(Cal, settings, calObj.id);

  const slots = buildUpcomingScheduleDates(plan, DEFAULT_WORKOUT_HOUR, DEFAULT_WORKOUT_MINUTE, 14);
  const nextEventIds: string[] = [];

  for (const { day, startDate } of slots) {
    const durationMin = resolveDayDurationMinutes(day);
    const endDate = new Date(startDate.getTime() + durationMin * 60 * 1000);
    const dayMeta = DAYS_OF_WEEK.find((d) => d.id === day.id);
    const exList = (day.exercises || [])
      .slice(0, 8)
      .map((ex, idx) => `${idx + 1}. ${ex.name} (${ex.sets}x${ex.reps})`)
      .join('\n');
    const deepLink = `ironroutine://workout/${day.id}`;

    try {
      const created = await calObj.createEvent({
        title: `Iron Routine: ${day.name}`,
        startDate,
        endDate,
        location: 'Gym · Iron Routine',
        url: Platform.OS === 'ios' ? deepLink : undefined,
        notes: `${dayMeta ? dayMeta.label : ''} (${pad2(DEFAULT_WORKOUT_HOUR)}:${pad2(DEFAULT_WORKOUT_MINUTE)})\n${exList}\n\n${deepLink}`,
        alarms: [{ relativeOffset: -30, method: Cal.AlarmMethod.ALERT }],
      });
      if (created?.id) nextEventIds.push(created.id);
    } catch (err) {
      console.warn('Create calendar event error:', err);
    }
  }

  await updateAppSettings({
    lastCalendarSyncAt: new Date().toISOString(),
    calendarSyncedIds: nextEventIds,
  });

  return {
    ok: true,
    eventsCreated: nextEventIds.length,
    targetCalendarName: calObj.title,
  };
}

export async function syncWorkoutScheduleWithDevice(
  plan: WorkoutPlan,
  overrideSettings?: AppSettings
): Promise<CalendarSyncResult> {
  if (inFlightSync) {
    try {
      await inFlightSync;
    } catch {}
  }
  const job = runSyncWorkoutScheduleWithDevice(plan, overrideSettings).finally(() => {
    if (inFlightSync === job) {
      inFlightSync = null;
    }
  });
  inFlightSync = job;
  return job;
}
