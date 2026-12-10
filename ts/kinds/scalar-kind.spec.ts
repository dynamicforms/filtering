import { Filtering } from '../filtering';
import type { Alternative, FieldDefinition, MatchContext } from '../types';
import { foldCollation } from '../unicode';

import { periodKind, scalarKind } from './scalar-kind';

const filtering = new Filtering();
const alt = (operator: string, ...operands: (string | null)[]): Alternative => ({
  operator,
  operands,
  text: '',
  position: 0,
});

/** Distances in metres written as `<n>m` or `<n>km`. */
const distance = scalarKind<number, number>({
  name: 'app.distance',
  help: ['units'],
  parse: (text) => {
    const match = /^(\d+)(m|km)$/u.exec(text);
    if (!match) return null;
    return Number(match[1]) * (match[2] === 'km' ? 1000 : 1);
  },
  isCanonical: (value) => Number.isSafeInteger(value),
  format: (value) => `${value}m`,
  point: (value) => value,
  read: (value) => (typeof value === 'number' ? value : null),
});

const FIELD: FieldDefinition = { name: 'd', label: 'Distance', kind: 'app.distance' };
const context: MatchContext = { ...filtering.kindContext('en'), collation: foldCollation('en'), field: FIELD };

describe('scalarKind', () => {
  it('declares the plain, comparison, range and empty mappings', () => {
    expect(distance.syntax).toEqual(['plain', 'eq', 'gt', 'gte', 'lt', 'lte', 'range', 'empty']);
    expect(distance.operators).toEqual(['eq', 'gt', 'gte', 'lt', 'lte', 'empty']);
    expect(distance.needsZone).toBe(false);
  });

  it('resolves with the parse function', () => {
    expect(distance.resolve(alt('plain', '2km'), FIELD, context)).toEqual({
      field: 'd',
      kind: 'app.distance',
      op: 'eq',
      value: 2000,
    });
    expect(distance.resolve(alt('range', '1km', '2km'), FIELD, context)).toEqual({
      all: [
        { field: 'd', kind: 'app.distance', op: 'gte', value: 1000 },
        { field: 'd', kind: 'app.distance', op: 'lte', value: 2000 },
      ],
    });
    expect(distance.resolve(alt('gt', '2 km'), FIELD, context)).toBeNull();
    expect(distance.resolve(alt('empty'), FIELD, context)).toEqual({ field: 'd', kind: 'app.distance', op: 'empty' });
  });

  it('matches by the ordering', () => {
    const cond = (op: string) => ({ field: 'd', kind: 'app.distance', op, value: 1000 });
    expect([999, 1000, 1001].map((v) => distance.match(cond('eq'), v, context))).toEqual([false, true, false]);
    expect([999, 1000, 1001].map((v) => distance.match(cond('gt'), v, context))).toEqual([false, false, true]);
    expect([999, 1000, 1001].map((v) => distance.match(cond('lte'), v, context))).toEqual([true, true, false]);
    expect(distance.match(cond('eq'), '1000', context)).toBe(false);
  });

  it('validates and formats', () => {
    expect(distance.validate({ field: 'd', kind: 'app.distance', op: 'eq', value: 1.5 }, FIELD, context)?.code).toBe(
      'filtering.invalid_value',
    );
    expect(distance.format(1500, context)).toBe('1500m');
  });
});

describe('periodKind', () => {
  /** Whole hundreds as periods: `3` is [300, 400). */
  const hundreds = periodKind<number, number>({
    name: 'app.hundreds',
    parse: (text) => (/^\d$/u.test(text) ? Number(text) : null),
    isCanonical: (value) => Number.isInteger(value),
    bounds: (value) => [value * 100, value * 100 + 100],
    read: (value) => (typeof value === 'number' ? value : null),
  });
  const cond = (op: string) => ({ field: 'h', kind: 'app.hundreds', op, value: 3 });

  it('applies the period semantics of FLT-MCH-011', () => {
    const values = [299, 300, 399, 400];
    const results = (op: string) => values.map((v) => hundreds.match(cond(op), v, context));
    expect(results('eq')).toEqual([false, true, true, false]);
    expect(results('gt')).toEqual([false, false, false, true]);
    expect(results('gte')).toEqual([false, true, true, true]);
    expect(results('lt')).toEqual([true, false, false, false]);
    expect(results('lte')).toEqual([true, true, true, false]);
  });
});
