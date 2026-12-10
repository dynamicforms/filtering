/**
 * Writes `dynamicforms_filtering/data/locale-conventions.json` (docs/guide/extending.md#locale-conventions) from the CLDR JSON packages of the
 * pinned release.
 *
 *   node scripts/generate-locale-conventions.mjs
 *
 * The packages are fetched with `npm pack` into `node_modules/.cache/locale-conventions/`. The table has an entry for
 * every locale of `availableLocales.full` and of `defaultContent` (a default content locale copies the entry of the
 * tag without its last subtag), and `root` from CLDR `und`.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const CLDR_JSON_VERSION = '49.0.0';
const PACKAGES = ['cldr-core', 'cldr-numbers-full', 'cldr-dates-full'];

const root = resolve(import.meta.dirname, '..');
const cache = join(root, 'node_modules', '.cache', 'locale-conventions', CLDR_JSON_VERSION);
const output = join(root, 'dynamicforms_filtering', 'data', 'locale-conventions.json');

function fetchPackage(name) {
  const dir = join(cache, name);
  if (existsSync(join(dir, 'package.json'))) return dir;
  mkdirSync(dir, { recursive: true });
  const archive = execFileSync('npm', ['pack', `${name}@${CLDR_JSON_VERSION}`, '--pack-destination', cache], {
    encoding: 'utf8',
  }).trim().split('\n').at(-1);
  execFileSync('tar', ['-xzf', join(cache, archive), '-C', dir, '--strip-components=1']);
  return dir;
}

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

/** A pattern value: a string, or an object with the pattern in `_value` (pattern with a numbering override). */
const patternOf = (value) => (typeof value === 'string' ? value : value._value);

/** The pattern without its quoted literals (`'г'`, `''`). */
const unquoted = (pattern) => pattern.replace(/'[^']*'/gu, '');

function dateOrder(pattern) {
  const fields = unquoted(pattern);
  const positions = [
    ['Y', fields.search(/[yY]/u)],
    ['M', fields.search(/[ML]/u)],
    ['D', fields.search(/d/u)],
  ];
  if (positions.some(([, index]) => index < 0)) throw new Error(`Short date pattern without y, M, d: ${pattern}`);
  return positions.sort((a, b) => a[1] - b[1]).map(([letter]) => letter).join('');
}

function dateSeparator(pattern) {
  const match = /[./-]/u.exec(unquoted(pattern));
  return match ? match[0] : '.';
}

const hour12 = (pattern) => /[hK]/u.test(unquoted(pattern));

function conventionsOf(numbersDir, datesDir, locale) {
  const numbers = readJson(join(numbersDir, 'main', locale, 'numbers.json')).main[locale].numbers;
  const gregorian = readJson(join(datesDir, 'main', locale, 'ca-gregorian.json')).main[locale].dates.calendars
    .gregorian;
  const shortDate = patternOf(gregorian.dateFormats.short);
  const shortTime = patternOf(gregorian.timeFormats.short);
  return {
    decimal: numbers['symbols-numberSystem-latn'].decimal,
    dateOrder: dateOrder(shortDate),
    dateSeparator: dateSeparator(shortDate),
    hour12: hour12(shortTime),
  };
}

const [coreDir, numbersDir, datesDir] = PACKAGES.map(fetchPackage);
const { cldrVersion } = readJson(join(coreDir, 'package.json'));
const available = readJson(join(coreDir, 'availableLocales.json')).availableLocales.full;
const defaultContent = readJson(join(coreDir, 'defaultContent.json')).defaultContent;

const table = new Map();
for (const locale of available) {
  table.set(locale === 'und' ? 'root' : locale, conventionsOf(numbersDir, datesDir, locale));
}

/** Entry of the tag without its last subtags, as the lookup tries it. */
function parentEntry(tag) {
  const subtags = tag.split('-');
  while (subtags.length > 1) {
    subtags.pop();
    const entry = table.get(subtags.join('-'));
    if (entry) return entry;
  }
  return table.get('root');
}

for (const locale of [...defaultContent].sort((a, b) => a.split('-').length - b.split('-').length)) {
  if (!table.has(locale)) table.set(locale, parentEntry(locale));
}

const keys = [...table.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
const lines = keys.map((key) => `    ${JSON.stringify(key)}: ${JSON.stringify(table.get(key))}`);
const text = `{\n  "cldr": ${JSON.stringify(cldrVersion)},\n  "conventions": {\n${lines.join(',\n')}\n  }\n}\n`;
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, text);
console.log(`${keys.length} locales, CLDR ${cldrVersion} → ${output}`);
