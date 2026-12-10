// Runs every case of `tests/vectors/` against the default instance; `match` cases go through the in-memory executor.
import { resolve } from 'node:path';

import { Filtering } from '../ts/filtering';
import { createMatcher } from '../ts/plugins/memory';
import { loadVectors } from '../ts/vectors';

const filtering = new Filtering();
const cases = loadVectors(resolve(import.meta.dirname, 'vectors'), {
  filtering,
  match: (record, fields, rows, options) => {
    const matches = createMatcher(record, fields, { ...options, filtering });
    return rows.flatMap((row, index) => (matches(row) ? [index] : []));
  },
});

describe('shipped vectors', () => {
  it.each(cases.map((vector) => [`${vector.file}: ${vector.name}`, vector] as const))('%s', (_name, vector) => {
    expect(vector.run()).toBeNull();
  });
});
