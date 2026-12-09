/**
 * Writes `dynamicforms_filtering/data/zones.json` (FLT-FMT-009) from the IANA time zone database source of the pinned
 * release.
 *
 *   node scripts/generate-zones.mjs
 *
 * The release is fetched into `node_modules/.cache/zones/`. `zones` are the `Zone` names of the main data files,
 * `links` map every `Link` name of the main data files and of `backward` to the zone it resolves to (the default build
 * of the database, without `backzone`). The zones of `backward` (`EST5EDT` …) and of `factory` are left out: system
 * databases that split off `backward` (Debian `tzdata-legacy`) do not have them.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const TZDATA_VERSION = '2026f';
const FILES = [
  'africa',
  'antarctica',
  'asia',
  'australasia',
  'europe',
  'northamerica',
  'southamerica',
  'etcetera',
  'backward',
];

const root = resolve(import.meta.dirname, '..');
const cache = join(root, 'node_modules', '.cache', 'zones', TZDATA_VERSION);
const output = join(root, 'dynamicforms_filtering', 'data', 'zones.json');

if (!existsSync(join(cache, 'version'))) {
  mkdirSync(cache, { recursive: true });
  const archive = join(cache, `tzdata${TZDATA_VERSION}.tar.gz`);
  const response = await fetch(`https://data.iana.org/time-zones/releases/tzdata${TZDATA_VERSION}.tar.gz`);
  if (!response.ok) throw new Error(`tzdata ${TZDATA_VERSION}: HTTP ${response.status}`);
  writeFileSync(archive, Buffer.from(await response.arrayBuffer()));
  execFileSync('tar', ['-xzf', archive, '-C', cache]);
}

const zones = new Set();
const links = new Map();
for (const file of FILES) {
  for (const line of readFileSync(join(cache, file), 'utf8').split('\n')) {
    const fields = line.replace(/#.*/u, '').trim().split(/\s+/u);
    if (fields[0] === 'Zone' && file !== 'backward') zones.add(fields[1]);
    else if (fields[0] === 'Link') links.set(fields[2], fields[1]);
  }
}

const target = (name, seen = new Set()) => {
  if (zones.has(name)) return name;
  if (seen.has(name) || !links.has(name)) throw new Error(`link ${name} does not resolve to a zone`);
  seen.add(name);
  return target(links.get(name), seen);
};

const sortedLinks = Object.fromEntries(
  [...links.keys()]
    .filter((name) => !zones.has(name))
    .sort()
    .map((name) => [name, target(name)]),
);
const table = { version: TZDATA_VERSION, zones: [...zones].sort(), links: sortedLinks };
writeFileSync(output, `${JSON.stringify(table, null, 2)}\n`);
console.log(`${output}: ${table.zones.length} zones, ${Object.keys(sortedLinks).length} links`);
