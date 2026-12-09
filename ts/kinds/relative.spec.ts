import { daysFromCivil } from '../calendar';
import { createEvaluator } from '../evaluate';
import { Filtering } from '../filtering';
import type { FieldDefinition } from '../types';

import {
  formatRelative,
  isRelative,
  needsRelativeZone,
  parseRelative,
  relativeDayBounds,
  relativeInstantBounds,
  relativeTimeBounds,
} from './relative';

const NOW = Date.UTC(2026, 9, 21, 8);
const MAX = Number.MAX_SAFE_INTEGER;

describe('parseRelative', () => {
  it.each([
    ['+30min', 1800],
    ['-7d', -604800],
    ['-1h30', -5400],
    ['+1,5h', 5400],
    ['-0:45', -2700],
    ['-0s', 0],
  ])('reads %s', (text, seconds) => {
    expect(parseRelative(text, ',')).toEqual({ relative: seconds });
  });

  it('writes no negative zero', () => {
    expect(Object.is(parseRelative('-0s', ',')!.relative, 0)).toBe(true);
  });

  it.each(['', '+', '30min', '+30', '+-5min', '+ 5min', '+1.5h'])('declines %j', (text) => {
    expect(parseRelative(text, ',')).toBeNull();
  });

  it('formats the sign and the shortest unit sequence', () => {
    expect(formatRelative({ relative: 5400 })).toBe('+1h30min');
    expect(formatRelative({ relative: -604800 })).toBe('-7d');
    expect(formatRelative({ relative: 0 })).toBe('+0s');
  });
});

describe('isRelative', () => {
  it.each([{ relative: 0 }, { relative: -60 }, { relative: MAX }, { relative: -0 }, { relative: 1e3 }])(
    'accepts %j',
    (value) => {
      expect(isRelative(value)).toBe(true);
    },
  );

  it.each([
    { relative: MAX + 1 },
    { relative: 1.5 },
    { relative: Infinity },
    { relative: NaN },
    { relative: true },
    { relative: 1, x: 1 },
    '+1min',
    null,
    [1],
  ])('refuses %j', (value) => {
    expect(isRelative(value)).toBe(false);
  });

  it('needs a zone only for the kinds of dates and times', () => {
    expect(needsRelativeZone({ field: 'd', kind: 'date', op: 'eq', value: { relative: 1 } })).toBe(true);
    expect(needsRelativeZone({ field: 'd', kind: 'duration', op: 'eq', value: { relative: 1 } })).toBe(false);
    expect(needsRelativeZone({ field: 'd', kind: 'date', op: 'eq', value: '2026' })).toBe(false);
  });
});

describe('bounds', () => {
  it('an instant is its millisecond', () => {
    expect(relativeInstantBounds({ relative: 1800 }, NOW)).toEqual([NOW + 1_800_000, NOW + 1_800_001]);
  });

  it('instants past the years are unbounded', () => {
    expect(relativeInstantBounds({ relative: -MAX }, NOW)[0]).toBe(-Infinity);
    expect(relativeInstantBounds({ relative: MAX }, NOW)[1]).toBe(Infinity);
  });

  it('a day is the day in the zone', () => {
    const late = Date.UTC(2026, 9, 21, 23, 30);
    const day = daysFromCivil(2026, 10, 22);
    expect(relativeDayBounds({ relative: 0 }, late, 'Europe/Ljubljana')).toEqual([day, day + 1]);
    expect(relativeDayBounds({ relative: 0 }, late, 'America/New_York')[0]).toBe(day - 1);
  });

  it.each([
    [Date.UTC(2026, 2, 29, 22, 30), -86400, 'Europe/Ljubljana', [2026, 3, 29]],
    [Date.UTC(2026, 9, 24, 22, 30), 86400, 'Europe/Ljubljana', [2026, 10, 26]],
    [Date.UTC(2026, 3, 4, 22, 30), -604800, 'Europe/Ljubljana', [2026, 3, 29]],
    [Date.UTC(2026, 8, 7, 3, 30), -86400, 'America/Santiago', [2026, 9, 6]],
    [Date.UTC(2026, 3, 5, 3, 30), -86400, 'America/Santiago', [2026, 4, 3]],
    [Date.UTC(2026, 9, 24, 22, 30), 84600, 'Europe/Ljubljana', [2026, 10, 26]],
  ] as const)('a day counts wall-clock days across DST (%i, %i, %s)', (now, seconds, zone, [y, m, d]) => {
    const day = daysFromCivil(y, m, d);
    expect(relativeDayBounds({ relative: seconds }, now, zone)).toEqual([day, day + 1]);
  });

  it('a time of day counts elapsed time across DST', () => {
    const now = Date.UTC(2026, 9, 25, 0, 30);
    expect(relativeTimeBounds({ relative: 3600 }, now, 'Europe/Ljubljana')).toEqual([9_000_000, 9_000_001]);
  });

  it('days past the years are the first and the last day', () => {
    expect(relativeDayBounds({ relative: -MAX }, NOW, 'America/New_York')[0]).toBe(daysFromCivil(1, 1, 1));
    expect(relativeDayBounds({ relative: MAX }, NOW, 'Asia/Tokyo')[1]).toBe(daysFromCivil(10000, 1, 1));
  });

  it('a time of day is the wall-clock time in the zone', () => {
    expect(relativeTimeBounds({ relative: 1800 }, NOW, 'Europe/Ljubljana')).toEqual([37_800_000, 37_800_001]);
    expect(relativeTimeBounds({ relative: 50400 }, NOW, 'Europe/Ljubljana')).toEqual([0, 1]);
  });
});

describe('now of the evaluator', () => {
  const filtering = new Filtering();
  const fields: FieldDefinition[] = [{ name: 'at', label: 'At', kind: 'datetime' }];
  const { record } = filtering.parse('at:<+30min', { fields, locale: 'sl', zone: 'UTC' });
  const rows = [{ at: '2026-10-21T08:29Z' }, { at: '2026-10-21T08:30Z' }];
  const matching = (now?: Date | number) => {
    const predicate = createEvaluator(record, fields, filtering, now === undefined ? {} : { now });
    return rows.filter((row) => predicate(row));
  };

  it('counts relative values from now', () => {
    expect(matching(new Date(NOW))).toEqual(rows.slice(0, 1));
    expect(matching(NOW + 60_000)).toEqual(rows);
  });

  it('defaults to the current time', () => {
    expect(matching()).toEqual(rows);
  });
});
