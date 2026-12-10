import { Filtering } from '../filtering';
import type { Condition, FieldDefinition, MatchContext } from '../types';
import { foldCollation } from '../unicode';

import { describeDuration, durationKind, formatDuration, parseDuration } from './duration';

const filtering = new Filtering();

describe('parseDuration', () => {
  it.each([
    ['90min', '.', undefined, 5400],
    ['1h30min', '.', undefined, 5400],
    ['2d', '.', undefined, 172_800],
    ['1h30min15s', '.', undefined, 5415],
    ['1H30MIN', '.', undefined, 5400],
    ['36h', '.', undefined, 129_600],
    ['0s', '.', undefined, 0],
    ['1h30', '.', undefined, 5400],
    ['1h05', '.', undefined, 3900],
    ['1,5h', ',', undefined, 5400],
    ['1.5h', '.', undefined, 5400],
    ['0.5min', '.', undefined, 30],
    ['1:30', '.', undefined, 5400],
    ['0:45:30', '.', undefined, 2730],
    ['100:00', '.', undefined, 360_000],
    ['30', '.', 'min', 1800],
    ['1.5', '.', 'h', 5400],
    ['-5min', '.', undefined, -300],
    ['-1h30min', '.', undefined, -5400],
    ['-1,5h', ',', undefined, -5400],
    ['-1:30', '.', undefined, -5400],
    ['-5', '.', 'min', -300],
    ['-0s', '.', undefined, 0],
  ])('%s (decimal %s, unit %s) is %d s', (text, decimal, unit, expected) => {
    expect(parseDuration(text, decimal, unit)).toBe(expected);
  });

  it.each([
    ['30', '.', undefined],
    ['1h90min', '.', undefined],
    ['1d24h', '.', undefined],
    ['1min60s', '.', undefined],
    ['30min1h', '.', undefined],
    ['1h1h', '.', undefined],
    ['1h60', '.', undefined],
    ['1h5', '.', undefined],
    ['1.5h', ',', undefined],
    ['0.1s', '.', undefined],
    ['1.0000001h', '.', undefined],
    ['1:60', '.', undefined],
    ['30m', '.', undefined],
    ['+5min', '.', undefined],
    ['--5min', '.', undefined],
    ['-', '.', 'min'],
    ['- 5min', '.', undefined],
    ['', '.', 'min'],
    ['x', '.', 'min'],
  ])('%j (decimal %s, unit %s) is not a duration', (text, decimal, unit) => {
    expect(parseDuration(text, decimal, unit)).toBeNull();
  });
});

describe('formatDuration', () => {
  it.each([
    [5400, '1h30min'],
    [172_800, '2d'],
    [5415, '1h30min15s'],
    [90, '1min30s'],
    [0, '0s'],
    [86_401, '1d1s'],
    [-120, '-2min'],
    [-5400, '-1h30min'],
  ])('%d s is %s and parses back', (seconds, text) => {
    expect(formatDuration(seconds)).toBe(text);
    expect(parseDuration(text, '.')).toBe(seconds);
  });
});

describe('describeDuration', () => {
  it.each([
    [5400, undefined, '1 h 30 min'],
    [90_061, undefined, '1 d 1 h 1 min 1 s'],
    [-120, undefined, '-2 min'],
    [0, undefined, '0 s'],
    [0, 'min', '0 min'],
  ])('%d s is %s', (seconds, zeroUnit, text) => {
    expect(describeDuration(seconds, zeroUnit)).toBe(text);
  });
});

describe('durationKind', () => {
  const field: FieldDefinition = {
    name: 'walk',
    label: 'Walk',
    kind: 'duration',
    options: { unit: 'min', valueUnit: 'min' },
  };
  const context: MatchContext = { ...filtering.kindContext('sl'), collation: foldCollation('sl'), field };
  const cond = (op: string, value: number): Condition => ({ field: 'walk', kind: 'duration', op, value });

  it('reads a bare number in the field unit', () => {
    const alternative = { operator: 'lt', operands: ['30'], text: '<30', position: 0 };
    expect(durationKind.resolve(alternative, field, context)).toEqual(cond('lt', 1800));
  });

  it('compares row values in the value unit, ISO durations and seconds', () => {
    expect(durationKind.match(cond('lt', 1800), 29, context)).toBe(true);
    expect(durationKind.match(cond('lt', 1800), 30, context)).toBe(false);
    expect(durationKind.match(cond('eq', 5400), 'PT1H30M', context)).toBe(true);
    expect(durationKind.match(cond('eq', 5400), '1h30min', context)).toBe(false);
  });

  it('validates whole signed seconds', () => {
    expect(durationKind.validate(cond('eq', 1800), field, context)).toBeNull();
    expect(durationKind.validate(cond('eq', -1), field, context)).toBeNull();
    expect(durationKind.validate(cond('eq', -0), field, context)).toBeNull();
    expect(durationKind.validate(cond('eq', 1.5), field, context)?.code).toBe('filtering.invalid_value');
    expect(durationKind.validate(cond('eq', -(2 ** 53)), field, context)?.code).toBe('filtering.invalid_value');
  });

  it('reads a negative bare number in the field unit and compares negative row values', () => {
    const alternative = { operator: 'lt', operands: ['-2'], text: '<-2', position: 0 };
    expect(durationKind.resolve(alternative, field, context)).toEqual(cond('lt', -120));
    expect(durationKind.match(cond('lt', -120), -3, context)).toBe(true);
    expect(durationKind.match(cond('lt', -120), -2, context)).toBe(false);
  });
});
