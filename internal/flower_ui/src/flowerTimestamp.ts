import type { FlowerThreadListCopy } from './copy';

function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}

function compactDate(date: Date, today: Date): string {
  const sameYear = date.getFullYear() === today.getFullYear();
  if (sameYear && date.getMonth() === today.getMonth() && date.getDate() === today.getDate()) return '';
  const monthDay = `${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;
  return sameYear ? monthDay : `${twoDigits(date.getFullYear() % 100)}-${monthDay}`;
}

export function flowerMessageDate(timestamp: number | string): Date | undefined {
  const date = new Date(timestamp);
  return date.getTime() > 0 ? date : undefined;
}

export function formatMessageTime(date: Date, today: Date): string {
  const day = compactDate(date, today);
  const time = `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
  return day ? `${day} ${time}` : time;
}

export function formatElapsedTime(since: number, copy: FlowerThreadListCopy): string {
  const minutes = Math.floor((Date.now() - since) / 60_000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days > 0) return copy.days(days);
  if (hours > 0) return copy.hours(hours);
  if (minutes > 0) return copy.minutes(minutes);
  return copy.now;
}

export function fmtFlowerShortTime(ms: number, copy: FlowerThreadListCopy, today = new Date()): string {
  const date = flowerMessageDate(ms);
  return date ? compactDate(date, today) || formatElapsedTime(ms, copy) : '';
}
