import type { Schedule } from './api';

export function weekdayChoices(locale: string) {
  const formatter = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' });
  return Array.from({ length: 7 }, (_, index) => ({
    id: String(index + 1), label: formatter.format(Date.UTC(2024, 0, index + 1)),
  }));
}

export function calendarCadence(kind: string, previous?: Schedule['cadence']): Schedule['cadence'] {
  return {
    kind, timezone: previous?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    hour: previous?.hour ?? (previous?.timezone ? 0 : 8), minute: previous?.minute ?? 0,
    ...(kind === 'weekly' ? {weekday: previous?.weekday ?? 1} : {}),
  };
}
