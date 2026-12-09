import { Filtering } from '../filtering';
import type { Condition, FieldDefinition, MatchContext } from '../types';
import { foldCollation } from '../unicode';

import { formatTime, parseTime, timeBounds, timeKind } from './time';

const filtering = new Filtering();
const FIELD: FieldDefinition = { name: 'arrival', label: 'Arrival', kind: 'time' };
const context: MatchContext = {
  ...filtering.kindContext('sl', 'Europe/Ljubljana'),
  collation: foldCollation('sl'),
  field: FIELD,
};
const cond = (op: string, value: string): Condition => ({ field: 'arrival', kind: 'time', op, value });

describe('parseTime', () => {
  it.each([
    ['9:00', '09:00'],
    ['09:00', '09:00'],
    ['23:59', '23:59'],
    ['0:00:30', '00:00:30'],
    ['9am', '09:00'],
    ['9:30PM', '21:30'],
    ['12am', '00:00'],
    ['12pm', '12:00'],
    ['12:30:15am', '00:30:15'],
  ])('%s is %s', (text, expected) => {
    expect(parseTime(text)).toBe(expected);
  });

  it.each(['24:00', '9:60', '9:5', '9', '13pm', '0am', '9 am', '9:00:60', '٩:٠٠', ''])('%j is not a time', (text) => {
    expect(parseTime(text)).toBeNull();
  });
});

describe('formatTime', () => {
  it.each([
    ['09:00', false, '9:00'],
    ['09:00:30', false, '9:00:30'],
    ['00:30', true, '12:30am'],
    ['12:00', true, '12:00pm'],
    ['21:05', true, '9:05pm'],
  ])('%s (hour12 %s) is %s and parses back', (value, hour12, text) => {
    expect(formatTime(value, hour12)).toBe(text);
    expect(parseTime(text)).toBe(value);
  });
});

describe('timeKind', () => {
  it('denotes the minute or the second the text names', () => {
    expect(timeBounds('09:00')).toEqual([32_400_000, 32_460_000]);
    expect(timeBounds('09:00:30')).toEqual([32_430_000, 32_431_000]);
    expect(timeBounds('23:59')).toEqual([86_340_000, 86_400_000]);
  });

  it('applies the period semantics', () => {
    expect(timeKind.match(cond('lte', '09:00'), '09:00:59.999', context)).toBe(true);
    expect(timeKind.match(cond('lt', '09:00'), '09:00', context)).toBe(false);
    expect(timeKind.match(cond('eq', '23:59'), '23:59:59', context)).toBe(true);
    expect(timeKind.match(cond('gt', '23:59'), '23:59:59', context)).toBe(false);
  });

  it('reads date-times as their wall-clock time in the zone', () => {
    expect(timeKind.match(cond('lt', '09:00'), '2026-10-21T06:59:00Z', context)).toBe(true);
    expect(timeKind.match(cond('lt', '09:00'), '2026-10-21T08:59', context)).toBe(true);
    expect(timeKind.match(cond('lt', '09:00'), '2026-10-21T07:00:00Z', context)).toBe(false);
  });

  it('needs a zone and validates canonical times', () => {
    expect(timeKind.needsZone).toBe(true);
    expect(timeKind.validate(cond('eq', '9:00'), FIELD, context)?.code).toBe('filtering.invalid_value');
    expect(timeKind.validate(cond('eq', '09:00:00'), FIELD, context)).toBeNull();
  });
});
