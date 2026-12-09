// Dates are local calendar days stored as YYYY-MM-DD strings.
// Months are YYYY-MM strings. Neither carries a time zone.

const pad = (n: number) => String(n).padStart(2, '0');

export function toISO(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Noon avoids a day shift when daylight saving time changes at midnight. */
export function fromISO(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}

export function todayISO(): string {
  return toISO(new Date());
}

export function isValidISO(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return toISO(fromISO(value)) === value;
}

export function addDays(iso: string, n: number): string {
  const d = fromISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}

export function monthOf(iso: string): string {
  return iso.slice(0, 7);
}

export function yearOf(iso: string): string {
  return iso.slice(0, 4);
}

export function daysInMonth(ym: string): number {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

/** Moves a date by whole months. A day past the end of the target month becomes its last day. */
export function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const first = new Date(y, m - 1 + n, 1, 12);
  const ym = `${first.getFullYear()}-${pad(first.getMonth() + 1)}`;
  return `${ym}-${pad(Math.min(d, daysInMonth(ym)))}`;
}

/** Puts a date into another month, keeping the day where the month allows it. */
export function withMonth(iso: string, ym: string): string {
  const day = Math.min(Number(iso.slice(8, 10)), daysInMonth(ym));
  return `${ym}-${pad(day)}`;
}

export function daysOfMonth(ym: string): string[] {
  return Array.from({ length: daysInMonth(ym) }, (_, i) => `${ym}-${pad(i + 1)}`);
}

/** Calendar cells for a month, Monday first, padded with null to whole weeks. */
export function monthGrid(ym: string): (string | null)[] {
  const days = daysOfMonth(ym);
  const lead = (fromISO(days[0]).getDay() + 6) % 7;
  const cells: (string | null)[] = [...Array<null>(lead).fill(null), ...days];
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

export function monthsOfYear(year: string): string[] {
  return Array.from({ length: 12 }, (_, i) => `${year}-${pad(i + 1)}`);
}

const fmt = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, options);

const dayLong = fmt({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const dayShort = fmt({ weekday: 'short', day: 'numeric', month: 'short' });
const monthLong = fmt({ month: 'long', year: 'numeric' });
const monthShort = fmt({ month: 'short' });
const monthYearShort = fmt({ month: 'short', year: 'numeric' });
const weekday = fmt({ weekday: 'short' });

export const formatWeekday = (iso: string) => weekday.format(fromISO(iso));
export const formatDay = (iso: string) => dayLong.format(fromISO(iso));
export const formatDayShort = (iso: string) => dayShort.format(fromISO(iso));
export const formatMonth = (ym: string) => monthLong.format(fromISO(`${ym}-01`));
export const formatMonthShort = (ym: string) => monthShort.format(fromISO(`${ym}-01`));
/** A month that fits a narrow header, for example "Dec 2026". */
export const formatMonthCompact = (ym: string) => monthYearShort.format(fromISO(`${ym}-01`));

/** Short weekday names, Monday first. 2024-01-01 was a Monday. */
export function weekdayLabels(): string[] {
  return Array.from({ length: 7 }, (_, i) => weekday.format(new Date(2024, 0, 1 + i, 12)));
}
