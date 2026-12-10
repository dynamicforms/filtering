import {
  datePeriodDays,
  daysFromCivil,
  formatDatePeriod,
  isoDateDays,
  isoWeeksInYear,
  parseDatePeriod,
} from './calendar';
import type { LocaleConventions } from './types';

const SL: LocaleConventions = { decimal: ',', dateOrder: 'DMY', dateSeparator: '.', hour12: false };
const EN: LocaleConventions = { decimal: '.', dateOrder: 'MDY', dateSeparator: '/', hour12: true };
const EN_GB: LocaleConventions = { decimal: '.', dateOrder: 'DMY', dateSeparator: '/', hour12: false };
const JA: LocaleConventions = { decimal: '.', dateOrder: 'YMD', dateSeparator: '/', hour12: false };
const ROOT: LocaleConventions = { decimal: '.', dateOrder: 'YMD', dateSeparator: '-', hour12: false };

/** `[start, end)` of a canonical period as ISO dates. */
function iso(value: string): [string, string] | null {
  const period = datePeriodDays(value);
  if (!period) return null;
  const day = (days: number) => new Date(days * 86_400_000).toISOString().slice(0, 10);
  return [day(period.start), day(period.end)];
}

describe('daysFromCivil', () => {
  it('counts days from 1970-01-01 in the proleptic Gregorian calendar', () => {
    expect(daysFromCivil(1970, 1, 1)).toBe(0);
    expect(daysFromCivil(2000, 3, 1)).toBe(11_017);
    expect(daysFromCivil(1, 1, 1)).toBe(-719_162);
  });

  it('knows the ISO weeks of a year', () => {
    expect(isoWeeksInYear(2026)).toBe(53);
    expect(isoWeeksInYear(2025)).toBe(52);
    expect(isoWeeksInYear(2020)).toBe(53);
  });
});

describe('parseDatePeriod', () => {
  it.each([
    ['2026', SL, '2026'],
    ['Q1.2026', SL, '2026-Q1'],
    ['q4.2026', SL, '2026-Q4'],
    ['W32.2026', SL, '2026-W32'],
    ['w5.2026', SL, '2026-W05'],
    ['W53.2026', SL, '2026-W53'],
    ['2026-08', SL, '2026-08'],
    ['2026-8', SL, '2026-08'],
    ['2026-10-21', SL, '2026-10-21'],
    ['21.10.2026', SL, '2026-10-21'],
    ['21/10/2026', SL, '2026-10-21'],
    ['21-10-2026', SL, '2026-10-21'],
    ['8.2026', SL, '2026-08'],
    ['08/2026', SL, '2026-08'],
    ['10/21/2026', EN, '2026-10-21'],
    ['8/2026', EN, '2026-08'],
    ['21/10/2026', EN_GB, '2026-10-21'],
    ['2026/10/21', JA, '2026-10-21'],
    ['2026/8', JA, '2026-08'],
    ['2026.8', JA, '2026-08'],
    ['29.2.2024', SL, '2024-02-29'],
    ['0001', SL, '0001'],
  ])('%s is %s', (text, conventions, expected) => {
    expect(parseDatePeriod(text, conventions)).toBe(expected);
  });

  it.each([
    ['31.02.2026', SL],
    ['29.2.2026', SL],
    ['W53.2025', SL],
    ['W0.2026', SL],
    ['Q5.2026', SL],
    ['13.2026', SL],
    ['0.2026', SL],
    ['0000', SL],
    ['26', SL],
    ['20261', SL],
    ['21.10/2026', SL],
    ['10/21/2026', SL],
    ['21/10/2026', EN],
    ['8/2026', JA],
    ['2026-13', SL],
    ['2026-02-30', SL],
    ['21.10.26', SL],
    ['٢٠٢٦', SL],
    ['', SL],
  ])('%j is not a date in %o', (text, conventions) => {
    expect(parseDatePeriod(text, conventions)).toBeNull();
  });
});

describe('datePeriodDays', () => {
  it.each([
    ['2026', ['2026-01-01', '2027-01-01']],
    ['2026-Q1', ['2026-01-01', '2026-04-01']],
    ['2026-Q4', ['2026-10-01', '2027-01-01']],
    ['2026-W01', ['2025-12-29', '2026-01-05']],
    ['2026-W53', ['2026-12-28', '2027-01-04']],
    ['2026-08', ['2026-08-01', '2026-09-01']],
    ['2024-02', ['2024-02-01', '2024-03-01']],
    ['2026-10-21', ['2026-10-21', '2026-10-22']],
  ])('%s is %o', (value, expected) => {
    expect(iso(value)).toEqual(expected);
  });

  it.each(['2026-W5', '2025-W53', '2026-8', '2026-02-30', '0000', '2026-Q0', 2026, null])(
    '%j is not canonical',
    (value) => {
      expect(datePeriodDays(value)).toBeNull();
    },
  );
});

describe('formatDatePeriod', () => {
  it.each([
    ['2026', SL, '2026'],
    ['2026-Q1', SL, 'Q1.2026'],
    ['2026-W05', SL, 'W5.2026'],
    ['2026-08', SL, '8.2026'],
    ['2026-10-01', SL, '1.10.2026'],
    ['2026-10-21', EN, '10/21/2026'],
    ['2026-08', EN, '8/2026'],
    ['2026-10-21', EN_GB, '21/10/2026'],
    ['2026-10-21', JA, '2026/10/21'],
    ['2026-08', JA, '2026/8'],
    ['2026-08', ROOT, '2026-8'],
  ])('%s in %o is %s and parses back', (value, conventions, text) => {
    expect(formatDatePeriod(value, conventions)).toBe(text);
    expect(parseDatePeriod(text, conventions)).toBe(value);
  });
});

describe('isoDateDays', () => {
  it('reads YYYY-MM-DD only', () => {
    expect(isoDateDays('1970-01-02')).toBe(1);
    expect(isoDateDays('2026-02-30')).toBeNull();
    expect(isoDateDays('2026-2-3')).toBeNull();
    expect(isoDateDays('2026-02-03T00:00')).toBeNull();
  });
});
