#!/usr/bin/env node
/**
 * The published type declarations, checked the way a consumer resolves them.
 *
 * Run it after `npm run build` with `npm run types:check`. It packs the package with `npm pack`, unpacks the
 * tarball into a temporary `node_modules/@dynamicforms/filtering`, and type-checks a consumer that imports every
 * subpath export under each `moduleResolution` a consumer may use:
 *
 *   bundler    an ES module, resolved through the `import` condition of `exports`.
 *   node16     an ES module (`import` condition, `.d.ts`) and a CommonJS module (`require` condition, `.d.cts`).
 *   nodenext   the same as node16; an ES module's relative imports must name their file under both.
 *
 * The CommonJS consumer under node16 leaves out `./vue-grid`, `./vuetify` and `./translatable`: their peers are ES
 * modules only, which node16 does not let a CommonJS module import; nodenext does.
 *
 * The check does not skip library files: an unresolved import inside a declaration is an error, not `any`. Only
 * errors in the consumer and in this package's declarations count; those of the peers' declarations are not this
 * package's. The optional peers and the `@types` packages are linked from the repository's `node_modules`, so the
 * check installs nothing.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const TSC = join(ROOT, 'node_modules', '.bin', 'tsc');
const NAME = '@dynamicforms/filtering';

/** Subpaths whose peers are ES modules only. */
const ESM_PEER_IMPORTS = `import { fieldsFromColumns } from '${NAME}/vue-grid';
import { DfFilterInput } from '${NAME}/vuetify';
import { translate } from '${NAME}/translatable';
`;

const CONSUMER = `import {
  createFiltering,
  dateKind,
  datetimeKind,
  durationKind,
  numberKind,
  timeKind,
  type FieldDefinition,
  type OperandKind,
} from '${NAME}';
import { filterParams } from '${NAME}/fastapi-viewsets';
import { filterRows } from '${NAME}/memory';
import { runVectors } from '${NAME}/vectors';
${ESM_PEER_IMPORTS}
const kinds: OperandKind<string>[] = [dateKind, datetimeKind, numberKind, timeKind];
const duration: OperandKind<number> = durationKind;
const fields: FieldDefinition[] = [{ name: 'name', label: 'Name', kind: 'text' }];
const result = createFiltering({ kinds: [] }).parse('ana', { fields, locale: 'en', zone: null });
export { duration, filterParams, filterRows, kinds, result, runVectors };
`;

/** `moduleResolution` and `module` of each run, and the consumer files it checks. */
const RUNS = [
  { resolution: 'bundler', module: 'esnext', files: ['consumer.mts'] },
  { resolution: 'node16', module: 'node16', files: ['consumer.mts', 'consumer-node16.cts'] },
  { resolution: 'nodenext', module: 'nodenext', files: ['consumer.mts', 'consumer.cts'] },
];

/** The diagnostics of `output` (one per line, continuations indented) in the consumer or in this package. */
function ownErrors(output) {
  const diagnostics = output.split(/\n(?! )/u).filter((block) => /^\S+\(\d+,\d+\): error /u.test(block));
  return diagnostics.filter((block) => block.startsWith('consumer.') || block.startsWith(`node_modules/${NAME}/`));
}

/** Packages of the repository's `node_modules` the consumer sees: everything but this package. */
function linkModules(modules) {
  for (const entry of readdirSync(join(ROOT, 'node_modules'))) {
    if (entry.startsWith('.')) continue;
    if (entry !== '@dynamicforms') {
      symlinkSync(join(ROOT, 'node_modules', entry), join(modules, entry), 'dir');
      continue;
    }
    for (const scoped of readdirSync(join(ROOT, 'node_modules', entry))) {
      const target = join(modules, entry, scoped);
      if (!existsSync(target)) symlinkSync(join(ROOT, 'node_modules', entry, scoped), target, 'dir');
    }
  }
}

const work = mkdtempSync(join(tmpdir(), 'filtering-types-'));
let failed = false;
try {
  const packed = execFileSync('npm', ['pack', '--silent', '--pack-destination', work], { cwd: ROOT, encoding: 'utf8' });
  const tarball = packed.trim().split('\n').at(-1);
  const modules = join(work, 'node_modules');
  mkdirSync(join(modules, NAME), { recursive: true });
  execFileSync('tar', ['-xzf', join(work, tarball), '-C', join(modules, NAME), '--strip-components=1']);
  linkModules(modules);
  writeFileSync(join(work, 'consumer.mts'), CONSUMER);
  writeFileSync(join(work, 'consumer.cts'), CONSUMER);
  writeFileSync(join(work, 'consumer-node16.cts'), CONSUMER.replace(ESM_PEER_IMPORTS, ''));

  for (const run of RUNS) {
    const args = ['--noEmit', '--strict', '--types', 'node', '--target', 'es2022', '--skipLibCheck', 'false'];
    args.push('--module', run.module, '--moduleResolution', run.resolution, ...run.files);
    let errors = [];
    try {
      execFileSync(TSC, args, { cwd: work, encoding: 'utf8', stdio: 'pipe' });
    } catch (error) {
      errors = ownErrors(`${error.stdout}${error.stderr}`);
      if (!errors.length && !error.stdout) errors = [`${error.message}`];
    }
    if (errors.length) {
      failed = true;
      console.log(`FAIL  ${run.resolution}  (${run.files.join(', ')})`);
      console.log(errors.join('\n').replace(/^/gmu, '      '));
    } else {
      console.log(`PASS  ${run.resolution}  (${run.files.join(', ')})`);
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

if (failed) {
  console.log('\nThe published declarations do not resolve for every consumer above.');
  process.exit(1);
}
console.log('\nThe published declarations resolve under every moduleResolution.');
