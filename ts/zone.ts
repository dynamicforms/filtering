import zoneTable from '../dynamicforms_filtering/data/zones.json';

import { DAY_MS, daysFromCivil } from './calendar';

const ZONES = new Set<string>(zoneTable.zones);
const LINKS: Readonly<Record<string, string>> = zoneTable.links;

const formatters = new Map<string, Intl.DateTimeFormat | null>();

/** The zone a name of the shipped IANA table (FLT-FMT-009) resolves to: the name itself or a link's target. */
export function canonicalZone(zone: unknown): string | null {
  if (typeof zone !== 'string') return null;
  if (ZONES.has(zone)) return zone;
  return Object.hasOwn(LINKS, zone) ? LINKS[zone] : null;
}

function createFormatter(zone: string): Intl.DateTimeFormat | null {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      era: 'short',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
  } catch (_error) {
    return null;
  }
}

function formatter(zone: string): Intl.DateTimeFormat | null {
  let result = formatters.get(zone);
  if (result === undefined) {
    const canonical = canonicalZone(zone);
    result = canonical === null ? null : createFormatter(canonical);
    formatters.set(zone, result);
  }
  return result;
}

/** Whether `zone` is a name of the shipped IANA table whose zone the runtime knows (FLT-FMT-009). */
export function isKnownZone(zone: unknown): boolean {
  return typeof zone === 'string' && formatter(zone) !== null;
}

/** The zone of the runtime (`Intl.DateTimeFormat().resolvedOptions().timeZone`). */
export function runtimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

// Instants whose offset is read from the zone; others take the offset of the nearest one (FLT-MCH-012).
const OFFSET_RANGE = [daysFromCivil(1, 1, 2) * DAY_MS, daysFromCivil(9999, 12, 30) * DAY_MS] as const;

/**
 * Offset of `zone` from UTC at the instant `ms`, in milliseconds; an instant in the first day of year 1 or the last two
 * days of 9999 (UTC) or outside them has the offset of the nearest instant inside.
 */
export function zoneOffset(ms: number, zone: string): number {
  const seconds = Math.floor(Math.min(Math.max(ms, OFFSET_RANGE[0]), OFFSET_RANGE[1]) / 1000) * 1000;
  const parts: Record<string, string> = {};
  for (const part of formatter(zone)!.formatToParts(new Date(seconds))) parts[part.type] = part.value;
  let year = Number(parts.year);
  if (parts.era === 'BC' || parts.era === 'B') year = 1 - year;
  const wall =
    daysFromCivil(year, Number(parts.month), Number(parts.day)) * DAY_MS +
    Number(parts.hour) * 3_600_000 +
    Number(parts.minute) * 60_000 +
    Number(parts.second) * 1000;
  return wall - seconds;
}

/** Wall-clock milliseconds (days since 1970-01-01 × day + time of day) of the instant `ms` in `zone`. */
export function wallClock(ms: number, zone: string): number {
  return ms + zoneOffset(ms, zone);
}

/**
 * The instant of the wall-clock time `wall` in `zone` (FLT-MCH-012): the first occurrence of a time in an overlap,
 * the first instant after the gap for a time in a gap.
 */
export function wallClockToInstant(wall: number, zone: string): number {
  const before = zoneOffset(wall - DAY_MS, zone);
  const after = zoneOffset(wall + DAY_MS, zone);
  const candidates = [...new Set([wall - before, wall - after])]
    .filter((instant) => instant + zoneOffset(instant, zone) === wall)
    .sort((a, b) => a - b);
  if (candidates.length) return candidates[0];
  // In a gap: the transition lies between the two candidates; find its first instant.
  let low = Math.min(wall - before, wall - after);
  let high = Math.max(wall - before, wall - after);
  const lowOffset = zoneOffset(low, zone);
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (zoneOffset(middle, zone) === lowOffset) low = middle;
    else high = middle;
  }
  return high;
}
