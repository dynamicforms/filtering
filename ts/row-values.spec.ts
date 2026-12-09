import { readDays, readDurationSeconds, readInstant, readTimeOfDay } from './row-values';

const ZONE = 'Europe/Ljubljana';
const utc = (iso: string) => Date.parse(`${iso}Z`);

describe('readInstant', () => {
  it.each([
    ['2026-10-21T09:00:00Z', utc('2026-10-21T09:00:00')],
    ['2026-10-21T09:00+02:00', utc('2026-10-21T07:00:00')],
    ['2026-10-21T09:00:00.123456-0130', utc('2026-10-21T10:30:00.123')],
    ['2026-10-21T09:00', utc('2026-10-21T07:00:00')],
    ['2026-10-21', utc('2026-10-20T22:00:00')],
  ])('reads %s', (value, expected) => {
    expect(readInstant(value, ZONE)).toBe(expected);
  });

  it('reads a Date', () => {
    expect(readInstant(new Date(utc('2026-10-21T09:00:00')), ZONE)).toBe(utc('2026-10-21T09:00:00'));
    expect(readInstant(new Date(Number.NaN), ZONE)).toBeNull();
  });

  it.each(['2026-02-30', '2026-10-21T24:00', '2026-10-21T10:60', '2026-10-21 09:00', '2026-10-21Z', '21.10.2026', 12])(
    'does not read %j',
    (value) => {
      expect(readInstant(value, ZONE)).toBeNull();
    },
  );
});

describe('readDays', () => {
  it('reads YYYY-MM-DD strings only', () => {
    expect(readDays('1970-01-11')).toBe(10);
    expect(readDays('2026-10-21T00:00')).toBeNull();
    expect(readDays(new Date(0))).toBeNull();
  });
});

describe('readTimeOfDay', () => {
  it.each([
    ['09:30', 34_200_000],
    ['09:30:15.5', 34_215_500],
    ['23:59:59.999', 86_399_999],
    ['2026-10-21T09:30', 34_200_000],
    ['2026-10-21T07:30:00Z', 34_200_000],
    ['2026-10-21', 0],
  ])('reads %s', (value, expected) => {
    expect(readTimeOfDay(value, ZONE)).toBe(expected);
  });

  it('reads a Date as its wall-clock time in the zone', () => {
    expect(readTimeOfDay(new Date(utc('2026-01-15T23:30:00')), ZONE)).toBe(1_800_000);
  });

  it.each(['9:30', '24:00', '09:60', 'noon', 930])('does not read %j', (value) => {
    expect(readTimeOfDay(value, ZONE)).toBeNull();
  });
});

describe('readDurationSeconds', () => {
  it('reads numbers in the value unit', () => {
    expect(readDurationSeconds(90, 's')).toBe(90);
    expect(readDurationSeconds(30, 'min')).toBe(1800);
    expect(readDurationSeconds(1.5, 'h')).toBe(5400);
    expect(readDurationSeconds(Infinity, 's')).toBeNull();
  });

  it.each([
    ['PT1H30M', 5400],
    ['P1D', 86_400],
    ['P1DT1S', 86_401],
    ['PT0.5S', 0.5],
  ])('reads the ISO duration %s', (value, expected) => {
    expect(readDurationSeconds(value, 's')).toBe(expected);
  });

  it.each(['P', 'PT', 'P1DT', '1h30min', 'PT1.5H'])('does not read %j', (value) => {
    expect(readDurationSeconds(value, 's')).toBeNull();
  });
});
