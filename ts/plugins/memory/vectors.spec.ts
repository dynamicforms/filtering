// Runs the `match` vectors of `tests/vectors/` through the in-memory executor (FLT-PLG-002).
import { resolve } from 'node:path';

import { Filtering } from '../../filtering';
import { loadVectors } from '../../vectors';

import { createMatcher } from './index';

const filtering = new Filtering();
const cases = loadVectors(resolve(import.meta.dirname, '../../../tests/vectors'), {
  filtering,
  match: (record, fields, rows, options) => {
    const matches = createMatcher(record, fields, { ...options, filtering });
    return rows.flatMap((row, index) => (matches(row) ? [index] : []));
  },
}).filter((vector) => vector.group === 'match');

describe('match vectors through the in-memory executor', () => {
  it('has match cases', () => {
    expect(cases.length).toBeGreaterThan(0);
  });

  it.each(cases.map((vector) => [`${vector.file}: ${vector.name}`, vector] as const))('%s', (_name, vector) => {
    expect(vector.run()).toBeNull();
  });
});
