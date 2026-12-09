import localeTable from '../dynamicforms_filtering/data/locale-conventions.json';

import type { LocaleConventions } from './types';

interface LocaleTable {
  cldr: string;
  conventions: Record<string, LocaleConventions>;
}

const TABLE = localeTable as unknown as LocaleTable;

function tableEntry(tag: string): LocaleConventions | undefined {
  return Object.hasOwn(TABLE.conventions, tag) ? TABLE.conventions[tag] : undefined;
}

/** The CLDR release the shipped table comes from. */
export const CLDR_VERSION = TABLE.cldr;

const ALPHANUM = '[a-z0-9]';
const LANGTAG = new RegExp(
  '^(?:' +
    // language: 2-3 letters with up to three extlangs, or 4-8 letters
    '(?:[a-z]{2,3}(?:-[a-z]{3}){0,3}|[a-z]{4,8})' +
    '(?:-[a-z]{4})?' + // script
    '(?:-(?:[a-z]{2}|[0-9]{3}))?' + // region
    `(?:-(?:${ALPHANUM}{5,8}|[0-9]${ALPHANUM}{3}))*` + // variants
    `(?:-[a-wyz0-9](?:-${ALPHANUM}{2,8})+)*` + // extensions
    `(?:-x(?:-${ALPHANUM}{1,8})+)?` + // private use
    `|x(?:-${ALPHANUM}{1,8})+` +
    ')$',
  'u',
);

/** Whether `tag` is a well-formed BCP 47 language tag (RFC 5646 `langtag` or private use). */
export function isWellFormedTag(tag: string): boolean {
  return typeof tag === 'string' && LANGTAG.test(tag.toLowerCase());
}

/** `tag` in canonical case: language lower case, script title case, region upper case, the rest lower case. */
export function canonicalTag(tag: string): string {
  const subtags = tag.split('-');
  let singleton = false;
  return subtags
    .map((subtag, index) => {
      const lower = subtag.toLowerCase();
      if (index === 0) {
        singleton = lower === 'x';
        return lower;
      }
      if (singleton) return lower;
      if (subtag.length === 1) {
        singleton = true;
        return lower;
      }
      if (/^[a-z]{4}$/iu.test(subtag)) return lower.charAt(0).toUpperCase() + lower.slice(1);
      if (/^(?:[a-z]{2}|[0-9]{3})$/iu.test(subtag)) return subtag.toUpperCase();
      return lower;
    })
    .join('-');
}

/** Tags tried for `tag` in order (FLT-LOC-002): the canonical tag, then without its last subtag, …, then `root`. */
export function lookupChain(tag: string): string[] {
  const subtags = canonicalTag(tag).split('-');
  const chain: string[] = [];
  for (let length = subtags.length; length > 0; length--) chain.push(subtags.slice(0, length).join('-'));
  chain.push('root');
  return chain;
}

/** The shipped conventions of `tag` (FLT-LOC-001, FLT-LOC-002). */
export function builtInConventions(tag: string): LocaleConventions {
  for (const candidate of lookupChain(tag)) {
    const entry = tableEntry(candidate);
    if (entry) return entry;
  }
  return TABLE.conventions.root;
}

/** Conventions of `tag` with `overrides` (canonical tag → full conventions) taking precedence over the table. */
export function lookupConventions(tag: string, overrides: ReadonlyMap<string, LocaleConventions>): LocaleConventions {
  for (const candidate of lookupChain(tag)) {
    const entry = overrides.get(candidate) ?? tableEntry(candidate);
    if (entry) return entry;
  }
  return TABLE.conventions.root;
}
