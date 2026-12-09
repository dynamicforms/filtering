import { Filtering } from '../filtering';
import type { FieldDefinition, MatchContext } from '../types';
import { foldCollation } from '../unicode';

import { decimalOf, isCanonicalNumber, isNumberValue, numberKind, parseNumber } from './number';

const filtering = new Filtering();
const FIELD: FieldDefinition = { name: 'age', label: 'Age', kind: 'number' };
const context = (locale: string): MatchContext => ({
  ...filtering.kindContext(locale),
  collation: foldCollation(locale),
  field: FIELD,
});
const plain = (text: string) => ({ operator: 'plain', operands: [text], text, position: 0 });

describe('parseNumber', () => {
  it.each([
    ['12', ',', '12'],
    ['-12', ',', '-12'],
    ['12,5', ',', '12.5'],
    ['-0,25', ',', '-0.25'],
    ['-0,50', ',', '-0.5'],
    ['12.5', '.', '12.5'],
    ['007', '.', '7'],
    ['-0', '.', '0'],
    ['0.000', '.', '0'],
    ['10.10', '.', '10.1'],
  ])('%s with decimal %s is %s', (text, decimal, expected) => {
    expect(parseNumber(text, decimal)).toBe(expected);
  });

  it.each([
    ['12.5', ','],
    ['12,5', '.'],
    ['1.000', ','],
    ['1 000', ','],
    ['+5', '.'],
    ['5-', '.'],
    ['.5', '.'],
    ['5.', '.'],
    ['', '.'],
    ['abc', '.'],
    ['1e5', '.'],
    ['--1', '.'],
    ['١٢', '.'],
  ])('%j with decimal %s is not a number', (text, decimal) => {
    expect(parseNumber(text, decimal)).toBeNull();
  });
});

describe('numberKind', () => {
  it('recognises canonical decimals only', () => {
    expect(['0', '-3', '12.5', '1000'].every(isCanonicalNumber)).toBe(true);
    expect(['-0', '007', '1.0', '1.', '.5', '1e3', 12].some(isCanonicalNumber)).toBe(false);
  });

  it('resolves plain to eq and declines text that is no number', () => {
    expect(numberKind.resolve(plain('12,5'), FIELD, context('sl'))).toEqual({
      field: 'age',
      kind: 'number',
      op: 'eq',
      value: '12.5',
    });
    expect(numberKind.resolve(plain('12,5'), FIELD, context('en'))).toBeNull();
  });

  it('resolves a range to gte and lte, and declines a range with an unreadable end', () => {
    const range = (from: string | null, to: string | null) => ({
      operator: 'range',
      operands: [from, to],
      text: '',
      position: 0,
    });
    expect(numberKind.resolve(range('1', '2'), FIELD, context('en'))).toEqual({
      all: [
        { field: 'age', kind: 'number', op: 'gte', value: '1' },
        { field: 'age', kind: 'number', op: 'lte', value: '2' },
      ],
    });
    expect(numberKind.resolve(range(null, '2'), FIELD, context('en'))).toEqual({
      field: 'age',
      kind: 'number',
      op: 'lte',
      value: '2',
    });
    expect(numberKind.resolve(range('x', '2'), FIELD, context('en'))).toBeNull();
  });

  it('formats with the locale decimal', () => {
    expect(numberKind.format('-0.5', context('sl'))).toBe('-0,5');
    expect(numberKind.format('12', context('de'))).toBe('12');
  });

  it('matches finite numbers only', () => {
    const condition = (op: string, value: string) => ({ field: 'age', kind: 'number', op, value });
    expect(numberKind.match(condition('eq', '12.5'), 12.5, context('en'))).toBe(true);
    expect(numberKind.match(condition('gt', '12'), 12.5, context('en'))).toBe(true);
    expect(numberKind.match(condition('lte', '12'), 12.5, context('en'))).toBe(false);
    expect(numberKind.match(condition('eq', '12'), '12', context('en'))).toBe(false);
    expect(numberKind.match(condition('eq', '1'), true, context('en'))).toBe(false);
    expect(numberKind.match(condition('gt', '1'), Number.NaN, context('en'))).toBe(false);
    expect(numberKind.match(condition('gt', '1'), Infinity, context('en'))).toBe(false);
  });

  it('validates the canonical form', () => {
    const ctx = context('en');
    expect(numberKind.validate({ field: 'age', kind: 'number', op: 'eq', value: '1.50' }, FIELD, ctx)).toEqual({
      code: 'filtering.invalid_value',
      params: { value: '1.50', field: 'Age' },
    });
    expect(numberKind.validate({ field: 'age', kind: 'number', op: 'eq', value: true }, FIELD, ctx)?.params).toEqual({
      value: 'true',
      field: 'Age',
    });
    expect(numberKind.validate({ field: 'age', kind: 'number', op: 'empty' }, FIELD, ctx)).toBeNull();
  });

  it('reads a JSON number like its decimal string', () => {
    const ctx = context('sl');
    expect([1, 12.5, -0.25, 0, 1e21].every(isNumberValue)).toBe(true);
    expect([Number.NaN, Infinity, '1.50', true, null].some(isNumberValue)).toBe(false);
    expect(numberKind.validate({ field: 'age', kind: 'number', op: 'eq', value: 12.5 }, FIELD, ctx)).toBeNull();
    expect(numberKind.match({ field: 'age', kind: 'number', op: 'eq', value: 0.1 }, 0.1, ctx)).toBe(true);
    expect(numberKind.match({ field: 'age', kind: 'number', op: 'gt', value: 12 }, 12.5, ctx)).toBe(true);
    expect(numberKind.format(-0.5, ctx)).toBe('-0,5');
  });

  it.each([
    [12, '12'],
    [12.5, '12.5'],
    [-0.25, '-0.25'],
    [-0, '0'],
    [0.1, '0.1'],
    [1e21, '1000000000000000000000'],
    [1.5e-7, '0.00000015'],
    [123456789.125, '123456789.125'],
    ['7', '7'],
  ])('decimalOf(%s) is %s', (value, expected) => {
    expect(decimalOf(value)).toBe(expected);
  });
});
