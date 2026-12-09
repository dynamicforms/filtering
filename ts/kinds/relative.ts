import { DAY_MS, daysFromCivil } from '../calendar';
import type { Condition, MatchContext } from '../types';
import { wallClock } from '../zone';

import { formatDuration, parseMagnitude } from './duration';

/** A relative value of a `date`, `datetime` or `time` condition (§2.3): seconds from the moment of filtering. */
export interface RelativeValue {
  relative: number;
}

/** The kinds whose conditions take a relative value. */
export const RELATIVE_KINDS: ReadonlySet<string> = new Set(['date', 'datetime', 'time']);

const FIRST_DAY = daysFromCivil(1, 1, 1);
const LAST_DAY = daysFromCivil(9999, 12, 31);
const FIRST_MS = FIRST_DAY * DAY_MS;
const LAST_MS = (LAST_DAY + 1) * DAY_MS - 1;

/** Whether `value` is a relative value: `{"relative": n}` with an integral number `n`, |n| ≤ 2⁵³ − 1. */
export function isRelative(value: unknown): value is RelativeValue {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  return keys.length === 1 && keys[0] === 'relative' && Number.isSafeInteger((value as RelativeValue).relative);
}

/** Whether `condition` has a relative value of a kind that reads one, so the record needs a zone (FLT-FMT-009). */
export function needsRelativeZone(condition: Condition): boolean {
  return RELATIVE_KINDS.has(condition.kind) && isRelative(condition.value);
}

/** The relative value of `+` or `-` followed by a duration text form (§5.5, without a bare number); else null. */
export function parseRelative(text: string, decimal: string): RelativeValue | null {
  const sign = text[0];
  if (sign !== '+' && sign !== '-') return null;
  const seconds = parseMagnitude(text.slice(1), decimal);
  if (seconds === null) return null;
  return { relative: sign === '-' && seconds !== 0 ? -seconds : seconds };
}

/** A relative value as its sign and the shortest unit sequence (`+30min`, `-7d`, `+0s`). */
export function formatRelative(value: RelativeValue): string {
  return `${value.relative < 0 ? '-' : '+'}${formatDuration(Math.abs(value.relative))}`;
}

/** The moment of filtering of `context` in epoch milliseconds: the executor's `now`, else the current time. */
export function nowOf(context: MatchContext): number {
  return context.now ?? Date.now();
}

const clamp = (ms: number) => Math.min(Math.max(ms, FIRST_MS), LAST_MS);

/** The instant `now + value`, clamped to 0001-01-01T00:00Z … 9999-12-31T23:59:59.999Z. */
export function relativeInstant(value: RelativeValue, now: number): number {
  return clamp(now + value.relative * 1000);
}

/**
 * The wall-clock time of `now` in `zone` plus `value`, in wall-clock milliseconds, clamped to 0001-01-01T00:00 …
 * 9999-12-31T23:59:59.999. A day of wall-clock time is always 86 400 s, so `-1d` is the previous calendar day also
 * across a DST change.
 */
export function relativeWall(value: RelativeValue, now: number, zone: string): number {
  return clamp(wallClock(now, zone) + value.relative * 1000);
}

/**
 * `[start, end)` of a relative `datetime` value: the millisecond of `now + value`; −∞ for a start at
 * 0001-01-01T00:00Z, +∞ for an end after 9999-12-31T23:59:59.999Z.
 */
export function relativeInstantBounds(value: RelativeValue, now: number): readonly [number, number] {
  const instant = relativeInstant(value, now);
  return [instant <= FIRST_MS ? -Infinity : instant, instant >= LAST_MS ? Infinity : instant + 1];
}

/** `[start, end)` in days since 1970-01-01 of a relative `date` value: the day of `relativeWall`. */
export function relativeDayBounds(value: RelativeValue, now: number, zone: string): readonly [number, number] {
  const day = Math.floor(relativeWall(value, now, zone) / DAY_MS);
  return [day, day + 1];
}

/** `[start, end)` in milliseconds since midnight of a relative `time` value: the time of day of `now + value`. */
export function relativeTimeBounds(value: RelativeValue, now: number, zone: string): readonly [number, number] {
  const wall = wallClock(relativeInstant(value, now), zone);
  const time = ((wall % DAY_MS) + DAY_MS) % DAY_MS;
  return [time, time + 1];
}
