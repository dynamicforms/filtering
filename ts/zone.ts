import { DAY_MS, daysFromCivil } from './calendar';

const formatters = new Map<string, Intl.DateTimeFormat | null>();

function formatter(zone: string): Intl.DateTimeFormat | null {
  let result = formatters.get(zone);
  if (result === undefined) {
    try {
      result = new Intl.DateTimeFormat('en-US', {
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
      result = null;
    }
    formatters.set(zone, result);
  }
  return result;
}

/** Whether `zone` is an IANA zone name the runtime's time zone database knows. */
export function isKnownZone(zone: unknown): boolean {
  if (typeof zone !== 'string' || !/^[A-Za-z]/u.test(zone)) return false;
  const resolved = formatter(zone)?.resolvedOptions().timeZone;
  if (resolved === undefined) return false;
  // Zone names are case-sensitive; the runtime accepts any case and returns the name in its own case.
  return resolved === zone || resolved.toLowerCase() !== zone.toLowerCase();
}

/** The zone of the runtime (`Intl.DateTimeFormat().resolvedOptions().timeZone`). */
export function runtimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** Offset of `zone` from UTC at the instant `ms`, in milliseconds. */
export function zoneOffset(ms: number, zone: string): number {
  const seconds = Math.floor(ms / 1000) * 1000;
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
