/// <reference types="vitest" />
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { defineConfig } from 'vite';
import dts from 'vite-plugin-dts';

const OUT_DIR = resolve(import.meta.dirname, 'dist');

/**
 * A relative module specifier in a declaration: `from './x'`, `export * from '../x'`, `import('./x')`,
 * `import('..')`.
 */
const RELATIVE_SPECIFIER = /(\bfrom\s*|\bimport\s*\()(['"])(\.{1,2}(?:\/[^'"]*)?)\2/gu;

function declarationFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return declarationFiles(path);
    return entry.name.endsWith('.d.ts') ? [path] : [];
  });
}

/** `specifier` as a file path without extension: `./x` names `./x/index` when `./x` is a directory. */
function modulePath(fromDir: string, specifier: string): string {
  if (/\.c?js$/u.test(specifier)) return specifier.replace(/\.c?js$/u, '');
  if (existsSync(join(fromDir, `${specifier}.d.ts`))) return specifier;
  return `${specifier}/index`;
}

/**
 * Makes the emitted declarations resolve under `moduleResolution: node16` / `nodenext`: relative specifiers get
 * `.js`, and every `.d.ts` gets a `.d.cts` copy with `.cjs` specifiers for the `require` condition of `exports`.
 */
function finishDeclarations(): void {
  for (const file of declarationFiles(OUT_DIR)) {
    const source = readFileSync(file, 'utf8');
    const withExtension = (extension: string): string =>
      source.replace(
        RELATIVE_SPECIFIER,
        (_match, lead: string, quote: string, specifier: string) =>
          `${lead}${quote}${modulePath(dirname(file), specifier)}${extension}${quote}`,
      );
    writeFileSync(file, withExtension('.js'));
    writeFileSync(file.replace(/\.d\.ts$/u, '.d.cts'), withExtension('.cjs').replace(/^\/\/# sourceMappingURL=.*$/mu, ''));
  }
}

export default defineConfig({
  plugins: [dts({ tsconfigPath: './tsconfig.build.json', afterBuild: finishDeclarations })],
  build: {
    target: 'es2020',
    sourcemap: true,
    lib: {
      // One entry per subpath export in `package.json`.
      entry: {
        index: resolve(import.meta.dirname, 'ts/index.ts'),
        memory: resolve(import.meta.dirname, 'ts/plugins/memory/index.ts'),
        'vue-grid': resolve(import.meta.dirname, 'ts/plugins/vue-grid/index.ts'),
        vuetify: resolve(import.meta.dirname, 'ts/plugins/vuetify/index.ts'),
        translatable: resolve(import.meta.dirname, 'ts/plugins/translatable/index.ts'),
        'fastapi-viewsets': resolve(import.meta.dirname, 'ts/plugins/fastapi-viewsets/index.ts'),
        vectors: resolve(import.meta.dirname, 'ts/vectors/index.ts'),
      },
      formats: ['es', 'cjs'],
      fileName: (format, name) => (format === 'cjs' ? `${name}.cjs` : `${name}.js`),
    },
    // Node built-ins and the optional peers stay imports of the consumer.
    rollupOptions: { external: [/^node:/, /^@dynamicforms\//, 'vue', 'vue-cached-icon', /^vuetify(\/|$)/] },
  },
  test: {
    coverage: { provider: 'v8', include: ['ts/**/*'], exclude: ['**/index.ts'] },
    globals: true,
    environment: 'node',
    // Vuetify, which `@dynamicforms/vuetify-inputs` imports, imports CSS: Vite processes it instead of Node.
    server: { deps: { inline: [/vuetify/] } },
  },
});
