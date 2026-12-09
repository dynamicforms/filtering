import { DAY_MS, datePeriodDays, daysFromCivil, formatDatePeriod, parseDatePeriod } from '../calendar';
import { readDays, readInstant } from '../row-values';
import type { OperandKind } from '../types';
import { wallClockToInstant } from '../zone';

import { periodKind } from './scalar-kind';

const HELP = ['year', 'month', 'day', 'iso', 'quarter', 'week', 'period'] as const;
const HELP_SECTION = 'filtering.help.kinds.date';

const isCanonical = (value: unknown) => datePeriodDays(value) !== null;

const FIRST_DAY = daysFromCivil(1, 1, 1);
const PAST_LAST_DAY = daysFromCivil(10000, 1, 1);

/** The instant of 00:00 of `days` in `zone` (FLT-MCH-012): −∞ for 0001-01-01, +∞ for 10000-01-01. */
function dayStart(days: number, zone: string): number {
  if (days <= FIRST_DAY) return -Infinity;
  if (days >= PAST_LAST_DAY) return Infinity;
  return wallClockToInstant(days * DAY_MS, zone);
}

/** Calendar dates (§5.3, FLT-MCH-013): periods and row values are days, no zone is involved. */
export const dateKind: OperandKind<string> = periodKind<string, number>({
  name: 'date',
  help: HELP,
  helpSection: HELP_SECTION,
  parse: (text, context) => parseDatePeriod(text, context.conventions),
  isCanonical,
  format: (value, context) => formatDatePeriod(value, context.conventions),
  bounds: (value) => {
    const { start, end } = datePeriodDays(value)!;
    return [start, end];
  },
  read: readDays,
});

/** Instants (§5.3, FLT-MCH-012): a period is the instants of its days in the record zone. */
export const datetimeKind: OperandKind<string> = periodKind<string, number>({
  name: 'datetime',
  needsZone: true,
  help: HELP,
  helpSection: HELP_SECTION,
  parse: (text, context) => parseDatePeriod(text, context.conventions),
  isCanonical,
  format: (value, context) => formatDatePeriod(value, context.conventions),
  bounds: (value, context) => {
    const { start, end } = datePeriodDays(value)!;
    return [dayStart(start, context.zone!), dayStart(end, context.zone!)];
  },
  read: (value, context) => readInstant(value, context.zone),
});
