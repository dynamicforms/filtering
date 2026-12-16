import { parse } from '../../index';
import { stringifyRecord } from '../../record';
import type { FieldDefinition, FilterRecord } from '../../types';

import { fieldsFromSchema, filterParamOf, filterParams } from './fastapi-viewsets';

/** The shape of `ListParams` of `@dynamicforms/fastapi-viewsets`. */
interface ListParams {
  sort?: string;
  [key: string]: string | number | boolean | null | undefined | Array<string | number>;
}

const FIELDS: FieldDefinition[] = [
  { name: 'title', label: 'Title', kind: 'text' },
  { name: 'year', label: 'Year', kind: 'number' },
];

describe('filterParams', () => {
  it('gives the record of a parse result as canonical JSON under filter', () => {
    const result = parse('year:>2000', { fields: FIELDS, locale: 'en', zone: null });
    expect(result.error).toBeNull();
    const params = filterParams(result);
    expect(Object.keys(params)).toEqual(['filter']);
    expect(params.filter).toBe(stringifyRecord(result.record!));
  });

  it('gives a record as canonical JSON, keys in format order and without a null zone', () => {
    const record = {
      where: { field: 'title', kind: 'text', op: 'contains', value: 'x' },
      zone: null,
      locale: 'en',
      version: 1,
    } as unknown as FilterRecord;
    expect(filterParams(record)).toEqual({
      filter: '{"version":1,"locale":"en","where":{"field":"title","kind":"text","op":"contains","value":"x"}}',
    });
  });

  it('gives no parameter without a record', () => {
    expect(filterParams(null)).toEqual({});
    expect(filterParams(undefined)).toEqual({});
  });

  it('gives no parameter for a parse result with an error', () => {
    const result = parse('"open', { fields: FIELDS, locale: 'en', zone: null });
    expect(result.error).not.toBeNull();
    expect(filterParams(result)).toEqual({});
  });

  it('gives no parameter for a record that selects every row', () => {
    expect(filterParams(parse('  ', { fields: FIELDS, locale: 'en', zone: null }))).toEqual({});
    expect(filterParams({ version: 1, locale: 'en', where: null })).toEqual({});
  });

  it('is assignable to the list parameters of fastapi-viewsets', () => {
    const result = parse('year:2001', { fields: FIELDS, locale: 'en', zone: null });
    const params: ListParams = filterParams(result);
    const sorted: ListParams = { sort: 'year:desc', ...filterParams(result) };
    expect(params.filter).toBe(sorted.filter);
    expect(typeof params.filter).toBe('string');
  });
});

describe('fieldsFromSchema', () => {
  const parameter = {
    name: 'filter',
    in: 'query',
    schema: {
      anyOf: [{ type: 'string' }, { type: 'null' }],
      'x-filtering-fields': [
        { name: 'title', kind: 'text', search: true, options: {} },
        { name: 'genre', kind: 'choice', search: true, options: { foldDiacritics: false }, choices: ['rock', 'jazz'] },
      ],
    },
  };

  it('reads the parameter object and labels choices with their codes without choiceLabel', () => {
    expect(fieldsFromSchema(parameter, { label: (name) => name.toUpperCase() })).toEqual([
      { name: 'title', label: 'TITLE', kind: 'text' },
      {
        name: 'genre',
        label: 'GENRE',
        kind: 'choice',
        options: {
          foldDiacritics: false,
          choices: [
            { value: 'rock', label: 'rock' },
            { value: 'jazz', label: 'jazz' },
          ],
        },
      },
    ]);
  });

  it('throws for a schema without x-filtering-fields', () => {
    expect(() => fieldsFromSchema({ schema: { type: 'string' } } as never, { label: String })).toThrow(
      /x-filtering-fields/u,
    );
  });

  it.each([
    ['an entry without a name', { kind: 'text' }, /entry 0 has no name/u],
    ['choices that are not codes', { name: 'genre', kind: 'choice', choices: 'rock' }, /field genre .*choices/u],
    ['a kind that is not a name', { name: 'genre', kind: [] }, /field genre .*kind/u],
    ['options that are not an object', { name: 'genre', kind: 'text', options: ['x'] }, /field genre .*options/u],
  ])('throws for %s', (_case, entry, message) => {
    expect(() => fieldsFromSchema({ 'x-filtering-fields': [entry] } as never, { label: String })).toThrow(message);
  });

  it('throws for texts that are not texts', () => {
    expect(() => fieldsFromSchema(parameter, { label: () => undefined as never })).toThrow(/Field title: label\(\)/u);
    expect(() => fieldsFromSchema(parameter, { label: String, choiceLabel: () => null as never })).toThrow(
      /Field genre: choiceLabel\(\)/u,
    );
    expect(() => fieldsFromSchema(parameter, { label: String, aliases: () => 'x' as never })).toThrow(
      /Field title: aliases\(\)/u,
    );
  });
});

describe('filterParamOf', () => {
  const filter = { name: 'filter', in: 'query', schema: { 'x-filtering-fields': [] } };
  const listOperation = (...parameters: unknown[]) => ({ get: { parameters } });

  it('finds the filter parameter of the list operation under any path', () => {
    const document = {
      paths: {
        '/journeys': listOperation({ name: 'sort', in: 'query' }, filter),
        '/journeys/{pk}': listOperation({ name: 'pk', in: 'path' }),
        '/journeys/schema': { get: {} },
      },
    };
    expect(filterParamOf(document)).toBe(filter);
  });

  it('throws without a filter parameter of filtering_params', () => {
    const document = { paths: { '/journeys': listOperation({ name: 'filter', in: 'query', schema: {} }) } };
    expect(() => filterParamOf(document)).toThrow(/no GET operation/u);
  });

  it('throws for several, naming their paths', () => {
    const document = { paths: { '/a': listOperation(filter), '/b': listOperation(filter) } };
    expect(() => filterParamOf(document)).toThrow(/several .*: \/a, \/b/u);
  });
});
