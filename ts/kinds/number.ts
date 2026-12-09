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

/** A canonical decimal in the locale's form. */
export function formatNumber(value: string, context: KindContext): string {
  return value.replace('.', context.conventions.decimal);
}

export const numberKind: OperandKind<string> = scalarKind<string, number>({
  name: 'number',
  help: ['format', 'compare'],
  parse: (text, context) => parseNumber(text, context.conventions.decimal),
  isCanonical: isCanonicalNumber,
  format: formatNumber,
  point: (value) => Number(value),
  read: (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null),
});
