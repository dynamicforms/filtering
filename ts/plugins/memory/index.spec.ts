import { FilteringError } from '../../errors';
import { createFiltering } from '../../filtering';
import { parse } from '../../index';
import { scalarKind } from '../../kinds';
import type { FieldDefinition, FilterRecord } from '../../types';

import { createMatcher, filterRows } from './index';

const FIELDS: FieldDefinition[] = [
  { name: 'name', label: 'Name', kind: 'text' },
  { name: 'age', label: 'Age', kind: 'number' },
  { name: 'color', label: 'Colour', kind: 'text', search: false },
];

const ROWS = [
  { name: 'Tekmovalci', age: 18, color: '#ff0000' },
  { name: 'Mladinci', age: 14, color: '#0000ff' },
  { name: 'Veterani', age: 40, color: '#00ff00' },
];

function record(text: string, fields: readonly FieldDefinition[] = FIELDS, locale = 'sl'): FilterRecord {
  const result = parse(text, { fields, locale, zone: 'Europe/Ljubljana' });
  expect(result.error).toBeNull();
  return result.record!;
}

describe('filterRows', () => {
  it('returns every row for a null record and for where null', () => {
    expect(filterRows(null, FIELDS, ROWS)).toEqual(ROWS);
    expect(filterRows(record(''), FIELDS, ROWS)).toEqual(ROWS);
  });

  it('keeps the rows that match every term, in their order', () => {
    expect(filterRows(record('ci'), FIELDS, ROWS)).toEqual([ROWS[0], ROWS[1]]);
    expect(filterRows(record('ci age:<18'), FIELDS, ROWS)).toEqual([ROWS[1]]);
    expect(filterRows(record('name:/^v/;mla'), FIELDS, ROWS)).toEqual([ROWS[1], ROWS[2]]);
  });

  it('searches free text only in fields with search', () => {
    expect(filterRows(record('#0000'), FIELDS, ROWS)).toEqual([]);
    expect(filterRows(record('colour:#0000'), FIELDS, ROWS)).toEqual([ROWS[1]]);
  });

  it('reads own properties only', () => {
    const inherited = Object.create({ name: 'Veterani' }) as object;
    expect(filterRows(record('vet'), FIELDS, [inherited, ROWS[2]])).toEqual([ROWS[2]]);
  });

  it('accepts any iterable of rows', () => {
    const rows = new Set(ROWS);
    expect(filterRows(record('ci'), FIELDS, rows)).toEqual([ROWS[0], ROWS[1]]);
  });

  it('throws FilteringError for an invalid record', () => {
    const invalid = { version: 1, locale: 'sl', where: { field: 'nobody', kind: 'text', op: 'eq', value: 'x' } };
    expect(() => filterRows(invalid as FilterRecord, FIELDS, ROWS)).toThrow(FilteringError);
    try {
      filterRows(invalid as FilterRecord, FIELDS, ROWS);
    } catch (error) {
      expect((error as FilteringError).error.code).toBe('filtering.unknown_field');
    }
  });

  it('refuses an operator the kind does not accept', () => {
    const where = { field: 'age', kind: 'number', op: 'contains', value: '1' };
    expect(() => createMatcher({ version: 1, locale: 'sl', where }, FIELDS)).toThrow(FilteringError);
  });
});

describe('createMatcher', () => {
  it('reads values through a custom accessor', () => {
    const rows = [{ person: { name: 'Novak' } }, { person: { name: 'Kos' } }];
    const value = (row: unknown, field: FieldDefinition) =>
      field.name === 'name' ? (row as { person: { name: string } }).person.name : undefined;
    const matches = createMatcher(record('nov'), FIELDS, { value });
    expect(rows.map(matches)).toEqual([true, false]);
  });

  it('compares text by the fold collation unless locale is requested', () => {
    const surnames = ['Babnik', 'C', 'Car', 'Čeh', 'Zupan'].map((name) => ({ name }));
    const range = record('name:>c');
    const names = (collation?: 'fold' | 'locale') =>
      filterRows(range, FIELDS, surnames, collation ? { collation } : {}).map((row) => row.name);
    expect(names()).toEqual(['Car', 'Čeh', 'Zupan']);
    expect(names('locale')).toEqual(['Car', 'Čeh', 'Zupan']);
    expect(filterRows(record('name:>č'), FIELDS, surnames).map((row) => row.name)).toEqual(['Čeh']);
    expect(filterRows(record('name:>č'), FIELDS, surnames, { collation: 'locale' }).map((row) => row.name)).toEqual([
      'Čeh',
      'Zupan',
    ]);
  });

  it('matches with the kinds of the given instance', () => {
    const parity = scalarKind({
      name: 'app.parity',
      parse: (text) => (text === 'even' || text === 'odd' ? text : null),
      isCanonical: (value) => value === 'even' || value === 'odd',
      point: (value) => (value === 'even' ? 0 : 1),
      read: (value) => (typeof value === 'number' && Number.isInteger(value) ? Math.abs(value % 2) : null),
    });
    const filtering = createFiltering({ kinds: [parity] });
    const fields: FieldDefinition[] = [{ name: 'n', label: 'N', kind: 'app.parity' }];
    const result = filtering.parse('n:odd', { fields, locale: 'en', zone: null });
    expect(result.error).toBeNull();
    const rows = [{ n: 1 }, { n: 2 }, { n: 7 }];
    expect(filterRows(result.record, fields, rows, { filtering })).toEqual([rows[0], rows[2]]);
    expect(() => createMatcher(result.record, fields)).toThrow('unregistered kind app.parity');
    expect(() => createMatcher(result.record, fields)).not.toThrow(FilteringError);
  });
});
