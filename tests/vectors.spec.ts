// Runs the shared test vectors in `vectors/`, which the Python suite runs too.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const VECTORS = resolve(import.meta.dirname, '../vectors');

function vectorFiles(): string[] {
  return readdirSync(VECTORS, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => join(VECTORS, name));
}

describe('vectors', () => {
  it('reads every vector file as a JSON object', () => {
    for (const file of vectorFiles()) {
      const vector: unknown = JSON.parse(readFileSync(file, 'utf8'));
      expect(vector, file).toBeTypeOf('object');
      expect(Array.isArray(vector), file).toBe(false);
      expect(vector, file).not.toBeNull();
    }
  });
});
