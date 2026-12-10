import unaccentTable from '../dynamicforms_filtering/data/unaccent.json';

import type { Collation } from './types';

/** Code points of the Unicode `White_Space` property: the whitespace of filter text and of `\s`. */
export const WHITESPACE_RANGES: readonly (readonly [number, number])[] = [
  [0x09, 0x0d],
  [0x20, 0x20],
  [0x85, 0x85],
  [0xa0, 0xa0],
  [0x1680, 0x1680],
  [0x2000, 0x200a],
  [0x2028, 0x2029],
  [0x202f, 0x202f],
  [0x205f, 0x205f],
  [0x3000, 0x3000],
];

export function isWhitespace(ch: string): boolean {
  const cp = ch.codePointAt(0)!;
  return WHITESPACE_RANGES.some(([from, to]) => cp >= from && cp <= to);
}

/** The code points of `text`. */
export function codePoints(text: string): string[] {
  return Array.from(text);
}

export function codePointLength(text: string): number {
  let length = 0;
  for (const _ of text) length++;
  return length;
}

function isTurkic(locale: string): boolean {
  const language = locale.split('-')[0].toLowerCase();
  return language === 'tr' || language === 'az';
}

/** Fold (FLT-MCH-005): NFC, the `tr`/`az` tailoring of `I` and `İ`, then the Unicode default lower-case mapping. */
export function fold(text: string, locale: string): string {
  let result = text.normalize('NFC');
  if (isTurkic(locale)) result = result.replace(/I/gu, 'ı').replace(/İ/gu, 'i');
  return result.toLowerCase();
}

const UNACCENT_RULES: Readonly<Record<string, string>> = unaccentTable.rules;

/**
 * `text` with every code point replaced by the default rules of the PostgreSQL extension `unaccent`
 * (`data/unaccent.json`); code points without a rule stay.
 */
export function unaccent(text: string): string {
  // Every rule replaces a non-ASCII code point.
  if (!/[^\0-\x7f]/u.test(text)) return text;
  let result = '';
  for (const ch of text) result += Object.hasOwn(UNACCENT_RULES, ch) ? UNACCENT_RULES[ch] : ch;
  return result;
}

/** The diacritic fold (FLT-MCH-006): `fold`, `unaccent`, then `fold` of the replacements. */
export function foldMarks(text: string, locale: string): string {
  return fold(unaccent(fold(text, locale)), locale);
}

/** Compares two strings code point by code point. */
export function compareCodePoints(a: string, b: string): number {
  const left = a[Symbol.iterator]();
  const right = b[Symbol.iterator]();
  for (;;) {
    const x = left.next();
    const y = right.next();
    if (x.done) return y.done ? 0 : -1;
    if (y.done) return 1;
    const difference = x.value.codePointAt(0)! - y.value.codePointAt(0)!;
    if (difference) return difference < 0 ? -1 : 1;
  }
}

/** The `fold` collation: folded strings compared code point by code point. */
export function foldCollation(locale: string): Collation {
  return { name: 'fold', compare: (a, b) => compareCodePoints(fold(a, locale), fold(b, locale)) };
}

/** The `locale` collation: the locale's collator at primary strength. */
export function localeCollation(locale: string): Collation {
  const collator = new Intl.Collator(locale, { sensitivity: 'base' });
  return { name: 'locale', compare: (a, b) => collator.compare(a, b) };
}
