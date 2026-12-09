import type { KindContext, OperandKind } from '../types';

import { scalarKind } from './scalar-kind';

const CANONICAL = /^-?(?:0|[1-9]\d*)(?:\.\d*[1-9])?$/u;

/** `text` as a canonical decimal (FLT-OPD-004) when it is a number in the locale's form (§5.2); else null. */
export function parseNumber(text: string, decimal: string): string | null {
  let integer: string;
  let fraction = '';
  const separator = text.indexOf(decimal);
  if (separator >= 0) {
    integer = text.slice(0, separator);
    fraction = text.slice(separator + decimal.length);
    if (!/^\d+$/u.test(fraction)) return null;
  } else {
    integer = text;
  }
  if (!/^-?\d+$/u.test(integer)) return null;
  const negative = integer.startsWith('-');
  const digits = (negative ? integer.slice(1) : integer).replace(/^0+(?=\d)/u, '');
  fraction = fraction.replace(/0+$/u, '');
  const value = fraction ? `${digits}.${fraction}` : digits;
  return negative && value !== '0' ? `-${value}` : value;
}

export function isCanonicalNumber(value: unknown): value is string {
  return typeof value === 'string' && CANONICAL.test(value) && value !== '-0';
}

/** Whether `value` is a number value of a record (FLT-OPD-004): a canonical decimal or a finite JSON number. */
export function isNumberValue(value: unknown): value is string | number {
  return isCanonicalNumber(value) || (typeof value === 'number' && Number.isFinite(value));
}

/**
 * A number value as a canonical decimal (FLT-OPD-004); a JSON number gives the digits of its shortest round-trip
 * form, without an exponent.
 */
export function decimalOf(value: string | number): string {
  if (typeof value === 'string') return value;
  const [mantissa, exponent = '0'] = String(Math.abs(value)).split('e');
  const [integer, fraction = ''] = mantissa.split('.');
  let digits = integer + fraction;
  let point = integer.length + Number(exponent);
  if (point <= 0) {
    digits = '0'.repeat(1 - point) + digits;
    point = 1;
  } else if (point > digits.length) {
    digits += '0'.repeat(point - digits.length);
  }
  const whole = digits.slice(0, point).replace(/^0+(?=\d)/u, '');
  const rest = digits.slice(point).replace(/0+$/u, '');
  const text = rest ? `${whole}.${rest}` : whole;
  return value < 0 && text !== '0' ? `-${text}` : text;
}

/** A number value in the locale's form. */
export function formatNumber(value: string | number, context: KindContext): string {
  return decimalOf(value).replace('.', context.conventions.decimal);
}

export const numberKind: OperandKind<string | number> = scalarKind<string | number, number>({
  name: 'number',
  help: ['format', 'compare'],
  parse: (text, context) => parseNumber(text, context.conventions.decimal),
  isCanonical: isNumberValue,
  format: formatNumber,
  point: (value) => Number(value),
  read: (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null),
});
