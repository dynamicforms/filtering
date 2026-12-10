import type { LocaleConventions } from './types';

export const DAY_MS = 86_400_000;

/** Days since 1970-01-01 of a proleptic Gregorian date. */
export function daysFromCivil(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146_097 + doe - 719_468;
}

export function daysInMonth(year: number, month: number): number {
  return daysFromCivil(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1, 1) - daysFromCivil(year, month, 1);
}

export function isValidDate(year: number, month: number, day: number): boolean {
  return year >= 1 && year <= 9999 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

/** Day number of the Monday of ISO week 1 of `year`: the week that contains 4 January. */
function isoWeekOneMonday(year: number): number {
  const january4 = daysFromCivil(year, 1, 4);
  const weekday = (((january4 + 3) % 7) + 7) % 7; // Monday 0
  return january4 - weekday;
}

/** Number of ISO weeks (52 or 53) of the ISO week-year `year`. */
export function isoWeeksInYear(year: number): number {
  return (isoWeekOneMonday(year + 1) - isoWeekOneMonday(year)) / 7;
}

/** A date period as days: `[start, end)`. */
export interface DayPeriod {
  start: number;
  end: number;
}

const pad = (value: number, length = 2) => String(value).padStart(length, '0');

const CANONICAL = /^(\d{4})(?:-(?:Q([1-4])|W(\d{2})|(\d{2})(?:-(\d{2}))?))?$/u;

/** `[start, end)` in days of a canonical date period; null for a value that is not one. */
export function datePeriodDays(value: unknown): DayPeriod | null {
  if (typeof value !== 'string') return null;
  const match = CANONICAL.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  if (year < 1) return null;
  const [, , quarter, week, month, day] = match;
  if (quarter !== undefined) {
    const first = (Number(quarter) - 1) * 3 + 1;
    const next = first + 3;
    return {
      start: daysFromCivil(year, first, 1),
      end: next > 12 ? daysFromCivil(year + 1, 1, 1) : daysFromCivil(year, next, 1),
    };
  }
  if (week !== undefined) {
    const n = Number(week);
    if (n < 1 || n > isoWeeksInYear(year)) return null;
    const start = isoWeekOneMonday(year) + (n - 1) * 7;
    return { start, end: start + 7 };
  }
  if (month !== undefined) {
    const m = Number(month);
    if (day !== undefined) {
      const d = Number(day);
      if (!isValidDate(year, m, d)) return null;
      const start = daysFromCivil(year, m, d);
      return { start, end: start + 1 };
    }
    if (m < 1 || m > 12) return null;
    const start = daysFromCivil(year, m, 1);
    return { start, end: start + daysInMonth(year, m) };
  }
  return { start: daysFromCivil(year, 1, 1), end: daysFromCivil(year + 1, 1, 1) };
}

const YEAR = /^\d{4}$/u;

function year(text: string): number | null {
  if (!YEAR.test(text)) return null;
  const value = Number(text);
  return value >= 1 ? value : null;
}

function monthCanonical(y: number | null, m: number): string | null {
  return y !== null && m >= 1 && m <= 12 ? `${pad(y, 4)}-${pad(m)}` : null;
}

function dayCanonical(y: number | null, m: number, d: number): string | null {
  return y !== null && isValidDate(y, m, d) ? `${pad(y, 4)}-${pad(m)}-${pad(d)}` : null;
}

/** The canonical date period of a date text form in a locale with `conventions`; null for any other text. */
export function parseDatePeriod(text: string, conventions: LocaleConventions): string | null {
  if (YEAR.test(text)) return year(text) === null ? null : text;

  let match = /^[qQ]([1-4])\.(\d{4})$/u.exec(text);
  if (match) {
    const y = year(match[2]);
    return y === null ? null : `${match[2]}-Q${match[1]}`;
  }

  match = /^[wW](\d{1,2})\.(\d{4})$/u.exec(text);
  if (match) {
    const y = year(match[2]);
    const week = Number(match[1]);
    if (y === null || week < 1 || week > isoWeeksInYear(y)) return null;
    return `${match[2]}-W${pad(week)}`;
  }

  match = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/u.exec(text);
  if (match) {
    const y = year(match[1]);
    return match[3] === undefined
      ? monthCanonical(y, Number(match[2]))
      : dayCanonical(y, Number(match[2]), Number(match[3]));
  }

  const order = conventions.dateOrder;
  match = /^(\d{1,4})([./-])(\d{1,4})\2(\d{1,4})$/u.exec(text);
  if (match) {
    const parts: Record<string, string> = {};
    [match[1], match[3], match[4]].forEach((part, index) => {
      parts[order[index]] = part;
    });
    if (parts.Y.length !== 4 || parts.M.length > 2 || parts.D.length > 2) return null;
    return dayCanonical(year(parts.Y), Number(parts.M), Number(parts.D));
  }

  const yearFirst = order.indexOf('Y') < order.indexOf('M');
  match = (yearFirst ? /^(\d{4})[./-](\d{1,2})$/u : /^(\d{1,2})[./-](\d{4})$/u).exec(text);
  if (match) {
    return yearFirst
      ? monthCanonical(year(match[1]), Number(match[2]))
      : monthCanonical(year(match[2]), Number(match[1]));
  }
  return null;
}

/** A canonical date period as a text form in a locale with `conventions`, read back to the same period. */
export function formatDatePeriod(value: string, conventions: LocaleConventions): string {
  const match = CANONICAL.exec(value);
  if (!match) return value;
  const [, y, quarter, week, month, day] = match;
  if (quarter !== undefined) return `Q${quarter}.${y}`;
  if (week !== undefined) return `W${Number(week)}.${y}`;
  if (month === undefined) return y;
  const separator = conventions.dateSeparator;
  const parts: Record<string, string> = {
    Y: y,
    M: String(Number(month)),
    D: day === undefined ? '' : String(Number(day)),
  };
  const order = [...conventions.dateOrder].filter((part) => part !== 'D' || day !== undefined);
  return order.map((part) => parts[part]).join(separator);
}

/** Day number of a `YYYY-MM-DD` string; null for anything else or a day that does not exist. */
export function isoDateDays(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (!match) return null;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return isValidDate(y, m, d) ? daysFromCivil(y, m, d) : null;
}
