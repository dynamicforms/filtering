import { DAY_MS, daysFromCivil, isValidDate, isoDateDays } from './calendar';
import { wallClock, wallClockToInstant } from './zone';

const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:?\d{2})?)?$/u;
const TIME = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?$/u;

const millis = (fraction: string | undefined) => (fraction ? Number(fraction.slice(0, 3).padEnd(3, '0')) : 0);

function timeOfDay(hours: string, minutes: string, seconds?: string, fraction?: string): number | null {
  const [h, m, s] = [Number(hours), Number(minutes), Number(seconds ?? 0)];
  if (h > 23 || m > 59 || s > 59) return null;
  return h * 3_600_000 + m * 60_000 + s * 1000 + millis(fraction);
}

interface DateTimeParts {
  /** Wall-clock milliseconds of the written date and time. */
  wall: number;
  /** Offset in milliseconds; null when the text has none. */
  offset: number | null;
}

function dateTimeParts(value: string): DateTimeParts | null {
  const match = DATE_TIME.exec(value);
  if (!match) return null;
  const [, y, mo, d, h, mi, s, fraction, offset] = match;
  if (!isValidDate(Number(y), Number(mo), Number(d))) return null;
  const time = h === undefined ? 0 : timeOfDay(h, mi, s, fraction);
  if (time === null) return null;
  const wall = daysFromCivil(Number(y), Number(mo), Number(d)) * DAY_MS + time;
  if (offset === undefined) return { wall, offset: null };
  if (offset === 'Z') return { wall, offset: 0 };
  const digits = offset.slice(1).replace(':', '');
  const [oh, om] = [Number(digits.slice(0, 2)), Number(digits.slice(2))];
  if (oh > 23 || om > 59) return null;
  return { wall, offset: (offset.startsWith('-') ? -1 : 1) * (oh * 3_600_000 + om * 60_000) };
}

/** A `datetime` row value as an instant in milliseconds (§5.3, FLT-MCH-012); null for a value it does not read. */
export function readInstant(value: unknown, zone: string | null): number | null {
  if (value instanceof Date) {
    const time = value.getTime();
    return Number.isNaN(time) ? null : time;
  }
  if (typeof value !== 'string') return null;
  const parts = dateTimeParts(value);
  if (!parts) return null;
  if (parts.offset !== null) return parts.wall - parts.offset;
  return zone === null ? null : wallClockToInstant(parts.wall, zone);
}

/** A `date` row value (`YYYY-MM-DD`) as days since 1970-01-01; null for a value it does not read. */
export function readDays(value: unknown): number | null {
  return typeof value === 'string' ? isoDateDays(value) : null;
}

/** A `time` row value as milliseconds since midnight (FLT-MCH-014); null for a value it does not read. */
export function readTimeOfDay(value: unknown, zone: string | null): number | null {
  if (typeof value === 'string') {
    const match = TIME.exec(value);
    if (match) return timeOfDay(match[1], match[2], match[3], match[4]);
    const parts = dateTimeParts(value);
    if (!parts) return null;
    if (parts.offset === null) return mod(parts.wall, DAY_MS);
    if (zone === null) return null;
    return mod(wallClock(parts.wall - parts.offset, zone), DAY_MS);
  }
  if (value instanceof Date) {
    const time = value.getTime();
    if (Number.isNaN(time) || zone === null) return null;
    return mod(wallClock(time, zone), DAY_MS);
  }
  return null;
}

function mod(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}

const ISO_DURATION = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)(?:\.(\d+))?S)?)?$/u;

export const UNIT_SECONDS: Readonly<Record<string, number>> = { d: 86_400, h: 3600, min: 60, s: 1 };

/** A `duration` row value in seconds (FLT-MCH-010); null for a value it does not read. */
export function readDurationSeconds(value: unknown, valueUnit: string): number | null {
  if (typeof value === 'number') {
    const seconds = value * (UNIT_SECONDS[valueUnit] ?? 1);
    return Number.isFinite(seconds) ? seconds : null;
  }
  if (typeof value !== 'string') return null;
  const match = ISO_DURATION.exec(value);
  if (!match || value === 'P' || value.endsWith('T')) return null;
  const [, d, h, m, s, fraction] = match;
  return (
    Number(d ?? 0) * 86_400 +
    Number(h ?? 0) * 3600 +
    Number(m ?? 0) * 60 +
    Number(s ?? 0) +
    (fraction ? Number(`0.${fraction}`) : 0)
  );
}
