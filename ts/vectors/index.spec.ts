import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createFiltering } from '../filtering';
import { scalarKind } from '../kinds/scalar-kind';

import { catalogueTranslator, jsonEqual, loadVectors, runVectors } from './index';

let directory: string;

function write(file: string, content: unknown) {
  const path = join(directory, file);
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, JSON.stringify(content));
}

const PEOPLE = [
  { name: 'name', label: 'Name', kind: 'text' },
  { name: 'age', label: 'Age', kind: 'number' },
];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'filtering-vectors-'));
  write('fields.json', { people: PEOPLE });
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

describe('runVectors', () => {
  it('runs every group and passes correct cases', () => {
    write('operands/number.json', {
      cases: [
        { name: 'comma', kind: 'number', locale: 'sl', text: '12,50', value: '12.5' },
        { name: 'declines', kind: 'number', locale: 'en', text: '12,5', value: null },
      ],
    });
    write('format/number.json', {
      cases: [{ name: 'comma', kind: 'number', locale: 'sl', value: '-0.5', text: '-0,5' }],
    });
    write('parse/basic.json', {
      cases: [
        {
          name: 'age',
          text: 'age:1',
          locale: 'en',
          fields: 'people',
          record: {
            version: 1,
            locale: 'en',
            where: {
              all: [
                {
                  term: { fields: ['age'], position: 0, text: 'age:1' },
                  any: [{ field: 'age', kind: 'number', op: 'eq', value: '1' }],
                },
              ],
            },
          },
        },
        {
          name: 'error',
          text: 'age:x',
          locale: 'en',
          fields: 'people',
          error: { code: 'filtering.invalid_value', position: 4, params: { value: 'x', field: 'Age' } },
        },
      ],
    });
    write('validate/basic.json', {
      cases: [{ name: 'null', fields: PEOPLE, record: { version: 1, locale: 'en', where: null }, error: null }],
    });
    write('match/basic.json', {
      cases: [
        { name: 'text', fields: 'people', text: 'age:>1', locale: 'en', rows: [{ age: 1 }, { age: 2.5 }], expect: [1] },
      ],
    });
    write('describe/basic.json', {
      cases: [{ name: 'sl', fields: 'people', locale: 'sl', text: 'age:1,5', expect: 'Age je 1,5' }],
    });
    write('errors/basic.json', {
      cases: [
        {
          name: 'column',
          locale: 'en',
          error: { code: 'filtering.empty_value', position: 0, params: {} },
          expect: 'The colon at character 1 is not followed by a value.',
        },
      ],
    });
    const vectors = loadVectors(directory);
    expect(vectors.map((vector) => `${vector.group}:${vector.name}`)).toEqual([
      'describe:sl',
      'errors:column',
      'format:comma',
      'match:text',
      'operands:comma',
      'operands:declines',
      'parse:age',
      'parse:error',
      'validate:null',
    ]);
    expect(runVectors(directory)).toEqual([]);
  });

  it('reports what differs', () => {
    write('operands/number.json', {
      cases: [{ name: 'wrong', kind: 'number', locale: 'en', text: '1.50', value: '1.50' }],
    });
    write('match/basic.json', {
      cases: [{ name: 'unknown', fields: 'nobody', text: 'x', locale: 'en', rows: [], expect: [] }],
    });
    expect(runVectors(directory)).toEqual([
      { file: 'match/basic.json', name: 'unknown', message: 'Field list nobody is not in fields.json' },
      { file: 'operands/number.json', name: 'wrong', message: 'value: expected "1.50", got "1.5"' },
    ]);
  });

  it('runs against an application instance with its messages and executor', () => {
    const filtering = createFiltering({
      kinds: [
        scalarKind<string, string>({
          name: 'app.code',
          parse: (text) => (/^[A-Z]\d$/u.test(text) ? text : null),
          isCanonical: (value) => typeof value === 'string',
          point: (value) => value,
          read: (value) => (typeof value === 'string' ? value : null),
        }),
      ],
    });
    write('operands/code.json', {
      cases: [
        { name: 'code', kind: 'app.code', locale: 'en', text: 'A1', value: 'A1' },
        { name: 'declines', kind: 'app.code', locale: 'en', text: 'a1', value: null },
      ],
    });
    write('errors/app.json', {
      cases: [{ name: 'app', locale: 'sl', error: { code: 'app.far', params: { km: 3 } }, expect: 'Predaleč: 3 km' }],
    });
    write('match/app.json', {
      cases: [{ name: 'executor', fields: 'people', text: 'x', locale: 'en', rows: [{}, {}], expect: [1] }],
    });
    expect(
      runVectors(directory, {
        filtering,
        messages: { sl: { app: { errors: { far: 'Predaleč: {km} km' } } } },
        match: (_record, _fields, rows) => [rows.length - 1],
      }),
    ).toEqual([]);
  });
});

describe('helpers', () => {
  it('compares JSON structurally', () => {
    expect(jsonEqual({ a: [1, { b: 2 }], c: null }, { c: null, a: [1, { b: 2 }] })).toBe(true);
    expect(jsonEqual({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(jsonEqual([1, 2], [2, 1])).toBe(false);
  });

  it('translates over the shipped catalogue with an en fallback', () => {
    expect(catalogueTranslator('sl-SI')('filtering.describe.and')).toBe(' in ');
    expect(catalogueTranslator('de')('filtering.describe.and')).toBe(' and ');
    expect(catalogueTranslator('en')('filtering.unknown')).toBe('filtering.unknown');
    expect(catalogueTranslator('en')('filtering.errors.too_long', { limit: 5 })).toBe(
      'The search text is longer than 5 characters.',
    );
  });
});
