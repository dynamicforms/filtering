import { createFiltering, Filtering } from './filtering';
import { canonicalRecord, countConditions, nodeDepth, stringifyRecord } from './record';
import type { FieldDefinition, FilterNode, FilterRecord } from './types';

const FIELDS: FieldDefinition[] = [
  { name: 'name', label: 'Name', kind: 'text' },
  { name: 'age', label: 'Age', kind: 'number' },
  { name: 'created', label: 'Created', kind: 'datetime' },
  {
    name: 'status',
    label: 'Status',
    kind: 'choice',
    options: { choices: [{ value: 'open', label: 'Open' }] },
  },
];

const filtering = new Filtering();
const validate = (record: unknown) => filtering.validate(record, FIELDS);
const record = (where: unknown, extra: Record<string, unknown> = {}) => ({ version: 1, locale: 'en', ...extra, where });
const name = (op: string, value?: unknown) =>
  value === undefined ? { field: 'name', kind: 'text', op } : { field: 'name', kind: 'text', op, value };

describe('validate: structure', () => {
  it('accepts a valid record', () => {
    expect(validate(record(null))).toBeNull();
    expect(
      validate(
        record(
          {
            all: [
              { not: { any: [name('contains', 'x')], term: { text: '!x', position: 0, fields: null, negated: true } } },
              { field: 'age', kind: 'number', op: 'gte', value: '12.5' },
              { field: 'status', kind: 'choice', op: 'in', value: ['open'] },
              { field: 'created', kind: 'datetime', op: 'lt', value: '2026-W05' },
            ],
          },
          { zone: 'Europe/Ljubljana' },
        ),
      ),
    ).toBeNull();
  });

  it.each([
    [null, ''],
    [[], ''],
    ['{}', ''],
    [{ version: 1, locale: 'en' }, ''],
    [{ ...record(null), extra: 1 }, ''],
    [record(null, { version: '1' }), '/version'],
    [record(null, { locale: '' }), '/locale'],
    [record(null, { locale: 'en_GB' }), '/locale'],
    [record(null, { zone: '' }), '/zone'],
    [record(null, { zone: null }), '/zone'],
    [record({ all: [name('contains', 'x'), { field: 'name' }] }), '/where/all/1'],
    [record({ all: [{ ...name('contains', 'x'), extra: 1 }] }), '/where/all/0'],
    [record({ all: {} }), '/where'],
    [record({ all: [], any: [] }), '/where'],
    [record({ not: [] }), '/where/not'],
    [record({ not: name('empty'), term: { text: '', position: 0, fields: null } }), '/where'],
    [record({ any: [], term: { text: '', position: -1, fields: null } }), '/where'],
    [record({ any: [], term: { text: '', position: 0, fields: null, negated: false } }), '/where'],
    [record({ any: [], term: { text: '', position: 0 } }), '/where'],
    [record({ any: [], term: { text: '', position: 0, fields: [1] } }), '/where'],
    [record({ field: '', kind: 'text', op: 'eq', value: 'x' }), '/where'],
    [record({ field: 'name', kind: 'text', op: 'eq', value: undefined }), '/where'],
    [record({ field: 'name', kind: 'text', op: 'eq', value: Number.NaN }), '/where'],
    [record(name('empty', 'x')), '/where'],
    [record(name('eq')), '/where'],
  ])('refuses %j as invalid_record at %j', (value, path) => {
    expect(validate(value)).toEqual({ code: 'filtering.invalid_record', path, params: {} });
  });

  it('refuses another version before the structure', () => {
    expect(validate({ version: 2, locale: 'en', where: null, other: true })).toEqual({
      code: 'filtering.unsupported_version',
      path: '/version',
      params: { version: 2 },
    });
  });
});

describe('validate: fields, kinds, operators and values', () => {
  it.each([
    [record({ field: 'x', kind: 'text', op: 'eq', value: 'a' }), 'unknown_field', '/where/field', { field: 'x' }],
    [
      record({ all: [{ field: 'name', kind: 'number', op: 'eq', value: '1' }] }),
      'unsupported_kind',
      '/where/all/0/kind',
      { kind: 'number', field: 'Name' },
    ],
    [record(name('in', ['a'])), 'unsupported_operator', '/where/op', { operator: 'in', field: 'Name' }],
    [
      record({ field: 'age', kind: 'number', op: 'contains', value: '1' }),
      'unsupported_operator',
      '/where/op',
      { operator: 'contains', field: 'Age' },
    ],
    [
      record({ field: 'age', kind: 'number', op: 'eq', value: true }),
      'invalid_value',
      '/where/value',
      { value: 'true', field: 'Age' },
    ],
    [
      record({ field: 'status', kind: 'choice', op: 'in', value: ['x'] }),
      'invalid_value',
      '/where/value',
      { value: 'x', field: 'Status' },
    ],
    [record(name('regex', '(a+)+')), 'invalid_regex', '/where/value', {}],
    [record({ field: 'created', kind: 'datetime', op: 'eq', value: '2026' }), 'zone_required', '/where/kind', {}],
    [record(null, { zone: 'Mars/Base' }), 'unknown_zone', '/zone', { zone: 'Mars/Base' }],
  ])('%j gives %s', (value, code, path, params) => {
    expect(validate(value)).toEqual({ code: `filtering.${code}`, path, params });
  });

  it('reports the first error in document order', () => {
    expect(
      validate(record({ any: [{ field: 'x', kind: 'text', op: 'eq', value: 'a' }, name('in', ['a'])] }))?.code,
    ).toBe('filtering.unknown_field');
  });

  it('applies the condition and depth limits', () => {
    const limited = createFiltering({ limits: { conditions: 2, depth: 2 } });
    const conditions = record({ all: [name('eq', 'a'), name('eq', 'b'), name('eq', 'c')] });
    expect(limited.validate(conditions, FIELDS)).toEqual({
      code: 'filtering.too_complex',
      path: '/where/all/2',
      params: { limit: 2 },
    });
    const deep = record({ all: [{ not: { any: [name('eq', 'a')] } }] });
    expect(limited.validate(deep, FIELDS)).toEqual({
      code: 'filtering.too_complex',
      path: '/where/all/0/not',
      params: { limit: 2 },
    });
  });

  it('gives too_complex for a record of any depth', () => {
    let where: unknown = name('eq', 'a');
    for (let level = 0; level < 200_000; level++) where = level % 2 ? { not: where } : { all: [where] };
    expect(validate(record(where))).toEqual({
      code: 'filtering.too_complex',
      path: `/where${'/not/all/0'.repeat(8)}`,
      params: { limit: 16 },
    });
  });

  it('checks the structure of a record of any depth', () => {
    let where: unknown = { field: 'name', kind: 'text' };
    for (let level = 0; level < 200_000; level++) where = { not: where };
    expect(validate(record(where))).toEqual({
      code: 'filtering.invalid_record',
      path: `/where${'/not'.repeat(200_000)}`,
      params: {},
    });
  });

  it('checks a value of any depth', () => {
    let value: unknown = Number.NaN;
    for (let level = 0; level < 200_000; level++) value = level % 2 ? [value] : { v: value };
    expect(validate(record(name('eq', value)))).toEqual({
      code: 'filtering.invalid_record',
      path: '/where',
      params: {},
    });
  });

  it('reports a JSON value of any depth as invalid_value', () => {
    let value: unknown = { v: null };
    for (let level = 0; level < 200_000; level++) value = [value];
    expect(validate(record(name('eq', value)))).toEqual({
      code: 'filtering.invalid_value',
      path: '/where/value',
      params: { value: `${'['.repeat(200_000)}{"v":null}${']'.repeat(200_000)}`, field: 'Name' },
    });
  });
});

describe('record helpers', () => {
  const node: FilterNode = {
    all: [{ not: { any: [name('eq', 'a'), { all: [name('gte', 'a'), name('lte', 'b')] }] } }],
  };

  it('counts conditions and group levels', () => {
    expect(countConditions(node)).toBe(3);
    expect(nodeDepth(node)).toBe(4);
    expect(nodeDepth(name('eq', 'a') as FilterNode)).toBe(0);
  });

  it('writes the key order of FLT-FMT-007', () => {
    const shuffled = {
      where: {
        term: { negated: true, fields: null, position: 0, text: 'x' },
        any: [{ value: 'x', op: 'contains', kind: 'text', field: 'name' }],
      },
      zone: 'UTC',
      locale: 'en',
      version: 1,
    } as unknown as FilterRecord;
    expect(stringifyRecord(shuffled)).toBe(
      '{"version":1,"locale":"en","zone":"UTC","where":{"any":' +
        '[{"field":"name","kind":"text","op":"contains","value":"x"}],' +
        '"term":{"text":"x","position":0,"fields":null,"negated":true}}}',
    );
    expect(canonicalRecord({ version: 1, locale: 'en', zone: null, where: null } as unknown as FilterRecord)).toEqual({
      version: 1,
      locale: 'en',
      where: null,
    });
  });
});
