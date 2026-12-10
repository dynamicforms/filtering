/**
 * Writes `dynamicforms_filtering/data/unaccent.json` (FLT-MCH-006) from `contrib/unaccent/unaccent.rules` of the pinned
 * PostgreSQL release: the default rules of the extension `unaccent`.
 *
 *   npm run generate:unaccent
 *
 * The rules file is fetched into `node_modules/.cache/unaccent/`. It is parsed as `unaccent` parses it: the source
 * up to the first whitespace, then the optional target, in double quotes when it holds whitespace (`""` is a quote);
 * a line without a target deletes the source. Every source is one code point, so both implementations replace code
 * point by code point; a rules file with a longer source fails the generation.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const POSTGRESQL_VERSION = 'REL_17_12';

const root = resolve(import.meta.dirname, '..');
const cache = join(root, 'node_modules', '.cache', 'unaccent', POSTGRESQL_VERSION);
const source = join(cache, 'unaccent.rules');
const output = join(root, 'dynamicforms_filtering', 'data', 'unaccent.json');

if (!existsSync(source)) {
  mkdirSync(cache, { recursive: true });
  const url =
    `https://raw.githubusercontent.com/postgres/postgres/${POSTGRESQL_VERSION}/contrib/unaccent/unaccent.rules`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`unaccent.rules ${POSTGRESQL_VERSION}: HTTP ${response.status}`);
  writeFileSync(source, Buffer.from(await response.arrayBuffer()));
}

function target(rest, line) {
  if (!rest.startsWith('"')) {
    const [token, extra] = rest.split(/\s+/u);
    if (extra) throw new Error(`unexpected text after the target: ${line}`);
    return token;
  }
  let result = '';
  for (let i = 1; i < rest.length; i++) {
    if (rest[i] !== '"') result += rest[i];
    else if (rest[i + 1] === '"') result += rest[++i];
    else if (rest.slice(i + 1).trim()) throw new Error(`unexpected text after the target: ${line}`);
    else return result;
  }
  throw new Error(`unterminated quoted target: ${line}`);
}

const rules = new Map();
for (const line of readFileSync(source, 'utf8').split('\n')) {
  const trimmed = line.trim();
  if (!trimmed) continue;
  const [, key, rest] = /^(\S+)\s*(.*)$/u.exec(trimmed);
  if (Array.from(key).length !== 1) throw new Error(`a source of more than one code point: ${line}`);
  if (rules.has(key)) throw new Error(`a duplicate source: ${line}`);
  rules.set(key, rest ? target(rest, line) : '');
}

const sorted = [...rules].sort(([a], [b]) => a.codePointAt(0) - b.codePointAt(0));
const table = { version: POSTGRESQL_VERSION, rules: Object.fromEntries(sorted) };
writeFileSync(output, `${JSON.stringify(table, null, 2)}\n`);
console.log(`${output}: ${rules.size} rules`);
