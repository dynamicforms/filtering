import { Filtering } from '../filtering';
import type { Condition, FieldDefinition, MatchContext } from '../types';
import { foldCollation } from '../unicode';

import { dateKind, datetimeKind } from './date';

const filtering = new Filtering();
const DATE: FieldDefinition = { name: 'born', label: 'Born', kind: 'date' };
const DATETIME: FieldDefinition = { name: 'created', label: 'Created', kind: 'datetime' };
const context = (field: FieldDefinition, zone: string | null = 'Europe/Ljubljana', locale = 'sl'): MatchContext => ({
  ...filtering.kindContext(locale, zone),
  collation: foldCollation(locale),
  field,
});
const plain = (text: string) => ({ operator: 'plain', operands: [text], text, position: 0 });
const cond = (kind: string, op: string, value: string): Condition => ({ field: 'x', kind, op, value });

describe('dateKind', () => {
  it('resolves the date forms of the locale', () => {
    expect(dateKind.resolve(plain('21.10.2026'), DATE, context(DATE))).toEqual({
      field: 'born',
      kind: 'date',
      op: 'eq',
      value: '2026-10-21',
    });
    expect(dateKind.resolve(plain('10/21/2026'), DATE, context(DATE, null, 'en'))).toMatchObject({
      value: '2026-10-21',
    });
    expect(dateKind.resolve(plain('31.02.2026'), DATE, context(DATE))).toBeNull();
  });

  it('needs no zone', () => {
    expect(dateKind.needsZone).toBe(false);
    expect(datetimeKind.needsZone).toBe(true);
  });

  it('applies the period semantics to calendar dates', () => {
    const ctx = context(DATE, null);
    expect(dateKind.match(cond('date', 'eq', '2026-10'), '2026-10-31', ctx)).toBe(true);
    expect(dateKind.match(cond('date', 'eq', '2026-10'), '2026-11-01', ctx)).toBe(false);
    expect(dateKind.match(cond('date', 'gt', '2026-10'), '2026-11-01', ctx)).toBe(true);
    expect(dateKind.match(cond('date', 'gt', '2026-10'), '2026-10-31', ctx)).toBe(false);
    expect(dateKind.match(cond('date', 'gte', '2026-10'), '2026-10-01', ctx)).toBe(true);
    expect(dateKind.match(cond('date', 'lt', '2026-10'), '2026-09-30', ctx)).toBe(true);
    expect(dateKind.match(cond('date', 'lt', '2026-10'), '2026-10-01', ctx)).toBe(false);
    expect(dateKind.match(cond('date', 'lte', '2026-10'), '2026-10-31', ctx)).toBe(true);
    expect(dateKind.match(cond('date', 'eq', '2026-W53'), '2027-01-03', ctx)).toBe(true);
  });

  it('reads only YYYY-MM-DD row values', () => {
    const ctx = context(DATE, null);
    expect(dateKind.match(cond('date', 'eq', '2026'), '2026-10-21T10:00', ctx)).toBe(false);
    expect(dateKind.match(cond('date', 'eq', '2026'), new Date(), ctx)).toBe(false);
  });

  it('formats in the locale order and validates canonical periods', () => {
    expect(dateKind.format('2026-10-21', context(DATE))).toBe('21.10.2026');
    expect(dateKind.validate(cond('date', 'eq', '2026-10-21'), DATE, context(DATE))).toBeNull();
    expect(dateKind.validate(cond('date', 'eq', '21.10.2026'), DATE, context(DATE))?.code).toBe(
      'filtering.invalid_value',
    );
  });
});

describe('datetimeKind', () => {
  it('evaluates a period in the record zone', () => {
    const ctx = context(DATETIME);
    const day = cond('datetime', 'eq', '2026-10-21');
    expect(datetimeKind.match(day, '2026-10-20T22:00:00Z', ctx)).toBe(true);
    expect(datetimeKind.match(day, '2026-10-20T21:59:59.999Z', ctx)).toBe(false);
    expect(datetimeKind.match(day, '2026-10-21T23:59', ctx)).toBe(true);
    expect(datetimeKind.match(day, '2026-10-22', ctx)).toBe(false);
    expect(datetimeKind.match(day, new Date(Date.parse('2026-10-21T12:00:00Z')), ctx)).toBe(true);
  });

  it('spans a day with a DST change', () => {
    const ctx = context(DATETIME);
    const day = cond('datetime', 'eq', '2026-10-25');
    expect(datetimeKind.match(day, '2026-10-24T22:00:00Z', ctx)).toBe(true);
    expect(datetimeKind.match(day, '2026-10-25T22:59:59Z', ctx)).toBe(true);
    expect(datetimeKind.match(day, '2026-10-25T23:00:00Z', ctx)).toBe(false);
  });

  it('starts a day at the first instant after a midnight gap', () => {
    const ctx = context(DATETIME, 'America/Santiago');
    const day = cond('datetime', 'gte', '2026-09-06');
    expect(datetimeKind.match(day, '2026-09-06T04:00:00Z', ctx)).toBe(true);
    expect(datetimeKind.match(day, '2026-09-06T03:59:59Z', ctx)).toBe(false);
  });

  it('matches nothing for an invalid row value', () => {
    const ctx = context(DATETIME);
    const year = cond('datetime', 'eq', '2026');
    expect(
      ['2026-02-30', '2026-10-21T24:00', '2026-10-21T10:60', 'x', 5].some((v) => datetimeKind.match(year, v, ctx)),
    ).toBe(false);
  });
});
