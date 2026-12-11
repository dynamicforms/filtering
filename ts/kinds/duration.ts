import { readDurationSeconds, UNIT_SECONDS } from '../row-values';
import type { FieldDefinition, OperandKind } from '../types';

import { scalarKind } from './scalar-kind';

// Unit letters are ASCII in either case; `/iu` would also fold `ſ` to `s`.
const UNIT_SEQUENCE = /^(?:(\d+)[dD])?(?:(\d+)[hH])?(?:(\d+)[mM][iI][nN])?(?:(\d+)[sS])?$/u;
const HOURS_MINUTES = /^(\d+)[hH]([0-5]\d)$/u;
const DECIMAL_UNIT = /^(.+?)([dD]|[hH]|[mM][iI][nN]|[sS])$/u;
const CLOCK = /^(\d+):([0-5]\d)(?::([0-5]\d))?$/u;
const CARRY = [Infinity, 24, 60, 60];

const safe = (seconds: bigint) => (seconds <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(seconds) : null);

/** Whole seconds of `integer[decimal fraction]` units of `unitSeconds`; null when not a whole number of seconds. */
function decimalSeconds(text: string, decimal: string, unitSeconds: number): number | null {
  const separator = text.indexOf(decimal);
  const integer = separator < 0 ? text : text.slice(0, separator);
  const fraction = separator < 0 ? '' : text.slice(separator + decimal.length);
  if (!/^\d+$/u.test(integer) || (separator >= 0 && !/^\d+$/u.test(fraction))) return null;
  const scale = 10n ** BigInt(fraction.length);
  const total = (BigInt(integer) * scale + BigInt(fraction || '0')) * BigInt(unitSeconds);
  return total % scale === 0n ? safe(total / scale) : null;
}

/** Signed seconds of a duration text form, with an optional leading `-`; null for any other text. */
export function parseDuration(text: string, decimal: string, unit?: string): number | null {
  if (!text.startsWith('-')) return parseMagnitude(text, decimal, unit);
  const seconds = parseMagnitude(text.slice(1), decimal, unit);
  return seconds ? -seconds : seconds;
}

/** Seconds of an unsigned duration text form; null for any other text. */
export function parseMagnitude(text: string, decimal: string, unit?: string): number | null {
  let match = UNIT_SEQUENCE.exec(text);
  if (match && text) {
    const parts = match.slice(1, 5);
    const first = parts.findIndex((part) => part !== undefined);
    let total = 0n;
    for (let index = 0; index < 4; index++) {
      const part = parts[index];
      if (part === undefined) continue;
      if (index > first && Number(part) >= CARRY[index]) return null;
      total += BigInt(part) * BigInt([86_400, 3600, 60, 1][index]);
    }
    return safe(total);
  }
  match = HOURS_MINUTES.exec(text);
  if (match) return safe(BigInt(match[1]) * 3600n + BigInt(match[2]) * 60n);
  const unitMatch = DECIMAL_UNIT.exec(text);
  if (unitMatch && unitMatch[1].includes(decimal)) {
    return decimalSeconds(unitMatch[1], decimal, UNIT_SECONDS[unitMatch[2].toLowerCase()]);
  }
  match = CLOCK.exec(text);
  if (match) return safe(BigInt(match[1]) * 3600n + BigInt(match[2]) * 60n + BigInt(match[3] ?? 0));
  if (unit !== undefined && Object.hasOwn(UNIT_SECONDS, unit)) return decimalSeconds(text, decimal, UNIT_SECONDS[unit]);
  return null;
}

const UNITS = [
  ['d', 86_400],
  ['h', 3600],
  ['min', 60],
  ['s', 1],
] as const;

/** The non-zero `count unit` parts of `seconds`, largest unit first. */
function unitParts(seconds: number): string[][] {
  let rest = Math.abs(seconds);
  const parts: string[][] = [];
  for (const [unit, size] of UNITS) {
    const count = Math.floor(rest / size);
    rest -= count * size;
    if (count) parts.push([String(count), unit]);
  }
  return parts;
}

/** Seconds as `-` for a negative value and the shortest unit sequence (`1h30min`, `-2min`, `0s`). */
export function formatDuration(seconds: number): string {
  const text = unitParts(seconds)
    .map((part) => part.join(''))
    .join('');
  return `${seconds < 0 ? '-' : ''}${text || '0s'}`;
}

/**
 * Seconds as a description shows them: a space between each number and its unit (`1 h 30 min`, `-2 min`); zero in
 * `zeroUnit` (`0 min`).
 */
export function describeDuration(seconds: number, zeroUnit: string = 's'): string {
  const text = unitParts(seconds)
    .map((part) => part.join(' '))
    .join(' ');
  return `${seconds < 0 ? '-' : ''}${text || `0 ${zeroUnit}`}`;
}

const fieldUnit = (field: FieldDefinition | undefined, option: string) => {
  const value = field?.options?.[option];
  return typeof value === 'string' ? value : undefined;
};

/** Signed durations in whole seconds (§4.5, FLT-MCH-010). */
export const durationKind: OperandKind<number> = {
  ...scalarKind<number, number>({
    name: 'duration',
    help: ['units', 'short', 'clock', 'negative'],
    parse: (text, context, field) => parseDuration(text, context.conventions.decimal, fieldUnit(field, 'unit')),
    isCanonical: (value) => typeof value === 'number' && Number.isSafeInteger(value),
    format: (value) => formatDuration(value),
    point: (value) => value,
    read: (value, context) => readDurationSeconds(value, fieldUnit(context.field, 'valueUnit') ?? 's'),
  }),
  fieldHelp: (field) => {
    const unit = fieldUnit(field, 'unit');
    if (unit === undefined || !Object.hasOwn(UNIT_SECONDS, unit)) return null;
    return { key: `filtering.help.kinds.duration.fieldUnit.${unit}`, params: { field: field.label } };
  },
};
