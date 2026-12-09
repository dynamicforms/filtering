import { DAY_MS } from '../calendar';
import { readTimeOfDay } from '../row-values';
import type { FieldDefinition, OperandKind } from '../types';

import { formatRelative, isRelative, nowOf, parseRelative, relativeTimeBounds, type RelativeValue } from './relative';
import { periodKind } from './scalar-kind';

const CLOCK = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/u;
const TWELVE_HOUR = /^(\d{1,2})(?::(\d{2})(?::(\d{2}))?)?([ap]m)$/iu;
const CANONICAL = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/u;

const pad = (value: number) => String(value).padStart(2, '0');

function canonical(hours: number, minutes: string | undefined, seconds: string | undefined): string | null {
  const m = Number(minutes ?? 0);
  if (m > 59 || (seconds !== undefined && Number(seconds) > 59)) return null;
  return seconds === undefined ? `${pad(hours)}:${pad(m)}` : `${pad(hours)}:${pad(m)}:${seconds}`;
}

/** The canonical time of day of a text form of §5.4; null for any other text. */
export function parseTime(text: string): string | null {
  let match = CLOCK.exec(text);
  if (match) {
    const hours = Number(match[1]);
    return hours > 23 ? null : canonical(hours, match[2], match[3]);
  }
  match = TWELVE_HOUR.exec(text);
  if (match) {
    const hours = Number(match[1]);
    if (hours < 1 || hours > 12) return null;
    const pm = match[4].toLowerCase() === 'pm';
    return canonical((hours % 12) + (pm ? 12 : 0), match[2], match[3]);
  }
  return null;
}

/** A canonical time of day as `H:MM[:SS]`, with `am`/`pm` when `hour12` (FLT-DSC-006). */
export function formatTime(value: string, hour12: boolean): string {
  const match = CANONICAL.exec(value);
  if (!match) return value;
  const hours = Number(match[1]);
  const rest = `${match[2]}${match[3] === undefined ? '' : `:${match[3]}`}`;
  if (!hour12) return `${hours}:${rest}`;
  return `${hours % 12 || 12}:${rest}${hours < 12 ? 'am' : 'pm'}`;
}

/** `[start, end)` in milliseconds since midnight of a canonical time of day. */
export function timeBounds(value: string): readonly [number, number] {
  const match = CANONICAL.exec(value)!;
  const start = Number(match[1]) * 3_600_000 + Number(match[2]) * 60_000 + Number(match[3] ?? 0) * 1000;
  return [start, Math.min(start + (match[3] === undefined ? 60_000 : 1000), DAY_MS)];
}

/**
 * The field's first kind of dates, which reads a relative operand: as a day for `date`, as a moment for `datetime`;
 * undefined when the field has none and a relative operand is a time of day.
 */
function datesKind(field: FieldDefinition): string | undefined {
  const kinds = typeof field.kind === 'string' ? [field.kind] : field.kind;
  return kinds.find((kind) => kind === 'date' || kind === 'datetime');
}

const RELATIVE_HELP: Record<string, string> = { date: 'day', datetime: 'moment' };

/** Time of day (§5.4, FLT-MCH-014); a relative value is the time of day of the moment it names. */
export const timeKind: OperandKind<string | RelativeValue> = {
  ...periodKind<string | RelativeValue, number>({
    name: 'time',
    needsZone: true,
    help: ['clock', 'ampm', 'period'],
    parse: (text, context, field) =>
      (datesKind(field) !== undefined ? null : parseRelative(text, context.conventions.decimal)) ?? parseTime(text),
    isCanonical: (value) => isRelative(value) || (typeof value === 'string' && CANONICAL.test(value)),
    format: (value, context) =>
      isRelative(value) ? formatRelative(value) : formatTime(value, context.conventions.hour12),
    bounds: (value, context) =>
      isRelative(value) ? relativeTimeBounds(value, nowOf(context), context.zone!) : timeBounds(value),
    read: (value, context) => readTimeOfDay(value, context.zone),
  }),
  fieldHelp: (field) => ({
    key: `filtering.help.kinds.time.fieldRelative.${RELATIVE_HELP[datesKind(field) ?? ''] ?? 'timeOfDay'}`,
    params: { field: field.label },
  }),
};
