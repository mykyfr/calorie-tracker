/**
 * Date helpers.
 *
 * Every "day" in the app is stored as an ISO date string, 'YYYY-MM-DD'.
 * Strings sort correctly, make good IndexedDB keys, and avoid time-zone surprises.
 * The UI shows dates in UK format (DD/MM/YYYY).
 *
 * Day arithmetic works on whole-day numbers computed in UTC, so the clocks
 * changing (BST <-> GMT) can never make a day 23 or 25 hours long.
 */

/** An ISO calendar date, 'YYYY-MM-DD'. */
export type ISODate = string;

const MS_PER_DAY = 86_400_000;

/** Converts 'YYYY-MM-DD' to a whole-day number (days since 1970-01-01). */
export function dayNumber(date: ISODate): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return Math.round(Date.UTC(y, m - 1, d) / MS_PER_DAY);
}

/** Converts a whole-day number back to 'YYYY-MM-DD'. */
export function fromDayNumber(n: number): ISODate {
  return new Date(n * MS_PER_DAY).toISOString().slice(0, 10);
}

/** Adds (or subtracts, if negative) whole days. */
export function addDays(date: ISODate, days: number): ISODate {
  return fromDayNumber(dayNumber(date) + days);
}

/** Number of days from `a` to `b` (positive if b is later). */
export function daysBetween(a: ISODate, b: ISODate): number {
  return dayNumber(b) - dayNumber(a);
}

/** The local calendar date of a JS Date, as 'YYYY-MM-DD'. */
export function toISODate(d: Date): ISODate {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * The diary day that a moment belongs to.
 *
 * Your day ends at `dayStartHour` (default 04:00), not midnight, so food eaten
 * at 02:30 counts towards the previous day.
 */
export function logicalDate(now: Date, dayStartHour = 4): ISODate {
  const calendar = toISODate(now);
  return now.getHours() < dayStartHour ? addDays(calendar, -1) : calendar;
}

/** 'DD/MM/YYYY' */
export function formatUK(date: ISODate): string {
  const [y, m, d] = date.split('-');
  return `${d}/${m}/${y}`;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Short label such as 'Mon 12/12'. */
export function formatShortUK(date: ISODate): string {
  const weekday = WEEKDAYS[new Date(dayNumber(date) * MS_PER_DAY).getUTCDay()];
  const [, m, d] = date.split('-');
  return `${weekday} ${d}/${m}`;
}

/** Parses 'DD/MM/YYYY' (or D/M/YYYY) into an ISODate, or returns null if it isn't a real date. */
export function parseUK(text: string): ISODate | null {
  const match = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*$/.exec(text);
  if (!match) return null;
  const [, d, m, y] = match;
  const iso = `${y}-${m!.padStart(2, '0')}-${d!.padStart(2, '0')}`;
  // Round-trip check rejects dates like 31/02/2026.
  return fromDayNumber(dayNumber(iso)) === iso ? iso : null;
}

/** The Monday on or before `date` (UK weeks start on Monday). */
export function startOfWeek(date: ISODate): ISODate {
  const weekday = new Date(dayNumber(date) * MS_PER_DAY).getUTCDay(); // 0 = Sunday
  const offset = (weekday + 6) % 7; // days since Monday
  return addDays(date, -offset);
}

/** Every date from `from` to `to`, inclusive. */
export function dateRange(from: ISODate, to: ISODate): ISODate[] {
  const out: ISODate[] = [];
  for (let n = dayNumber(from); n <= dayNumber(to); n++) out.push(fromDayNumber(n));
  return out;
}

/** Whole years between a birth date and `on`. */
export function ageOn(birthDate: ISODate, on: ISODate): number {
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [y, m, d] = on.split('-').map(Number) as [number, number, number];
  let age = y - by;
  if (m < bm || (m === bm && d < bd)) age--;
  return age;
}
