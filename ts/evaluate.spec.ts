import { FilteringError } from './errors';
import { ownProperty } from './evaluate';
import { Filtering } from './filtering';
import type { FieldDefinition, FilterRecord } from './types';

const FIELDS: FieldDefinition[] = [
  { name: 'name', label: 'Name', kind: 'text' },
  { name: 'tags', label: 'Tags', kind: 'text' },
  { name: 'age', label: 'Age', kind: 'number' },
  { name: 'created', label: 'Created', kind: 'datetime', search: false },
];

const filtering = new Filtering();

function select(text: string, rows: unknown[], options = {}): number[] {
  const { record, error } = filtering.parse(text, { fields: FIELDS, locale: 'en', zone: 'Europe/Ljubljana' });
  expect(error).toBeNull();
  const predicate = filtering.createEvaluator(record, FIELDS, options);
  return rows.flatMap((row, index) => (predicate(row) ? [index] : []));
}

describe('createEvaluator', () => {
  it('selects every row for no record and for where null', () => {
    expect(filtering.createEvaluator(null, FIELDS)(undefined)).toBe(true);
    expect(select('', [{}, null])).toEqual([0, 1]);
  });

  it('holds when every term holds for one of its fields', () => {
    const rows = [
      { name: 'Ana Novak', age: 12 },
      { name: 'Ana', age: 9 },
      { name: 'Novak', age: 30 },
    ];
    expect(select('nov age:>10', rows)).toEqual([0, 2]);
    expect(select('nov;9', rows)).toEqual([0, 1, 2]);
  });

  it('reads own properties only', () => {
    const inherited = Object.create({ name: 'Novak' }) as object;
    expect(select('novak', [inherited, { name: 'Novak' }])).toEqual([1]);
  });

  it('accepts a custom accessor', () => {
    const rows = [{ person: { name: 'Novak' } }, { person: { name: 'Kos' } }];
    const value = (row: unknown, field: FieldDefinition) =>
      field.name === 'name' ? (row as { person: { name: string } }).person.name : undefined;
    expect(select('nov', rows, { value })).toEqual([0]);
  });

  it('never matches null or missing values except with empty', () => {
    const rows = [{ name: null }, {}, { name: '' }, { name: 'x' }, { name: [] }, { name: ' ' }];
    expect(select('name:x', rows)).toEqual([3]);
    expect(select('name:=""', rows)).toEqual([0, 1, 2, 4]);
    expect(select('!name:=""', rows)).toEqual([3, 5]);
  });

  it('tests list values element by element', () => {
    const rows = [{ tags: ['red', 'blue'] }, { tags: [['red']] }, { tags: ['green'] }, { tags: [null] }];
    expect(select('tags:red', rows)).toEqual([0]);
    expect(select('tags:red tags:blue', rows)).toEqual([0]);
    expect(select('!tags:red', rows)).toEqual([1, 2, 3]);
    expect(select('tags:=""', rows)).toEqual([3]);
  });

  it('does not match wrong row value types and does not throw', () => {
    const rows = [{ age: '12' }, { age: true }, { age: { value: 12 } }, { age: 12 }];
    expect(select('age:12', rows)).toEqual([3]);
  });

  it('evaluates date-time periods in the record zone', () => {
    const rows = [{ created: '2026-10-20T22:00:00Z' }, { created: '2026-10-20T21:59:59Z' }, { created: '2026-10-21' }];
    expect(select('created:2026-10-21', rows)).toEqual([0, 2]);
  });

  it('uses the requested collation', () => {
    const { record } = filtering.parse('name:>č', { fields: FIELDS, locale: 'sl', zone: null });
    const rows = [{ name: 'Zupan' }, { name: 'Ana' }];
    expect(rows.map(filtering.createEvaluator(record, FIELDS))).toEqual([false, false]);
    expect(rows.map(filtering.createEvaluator(record, FIELDS, { collation: 'locale' }))).toEqual([true, false]);
  });

  it('throws FilteringError for an invalid record', () => {
    const record = { version: 1, locale: 'en', where: { field: 'x', kind: 'text', op: 'eq', value: 'a' } };
    expect(() => filtering.createEvaluator(record as FilterRecord, FIELDS)).toThrow(FilteringError);
    try {
      filtering.createEvaluator(record as FilterRecord, FIELDS);
    } catch (error) {
      expect((error as FilteringError).error).toEqual({
        code: 'filtering.unknown_field',
        path: '/where/field',
        params: { field: 'x' },
      });
    }
  });
});

describe('ownProperty', () => {
  it('reads the own property of an object, else missing', () => {
    const field = FIELDS[0];
    expect(ownProperty({ name: 'a' }, field)).toBe('a');
    expect(ownProperty('name', field)).toBeUndefined();
    expect(ownProperty(null, field)).toBeUndefined();
  });
});
