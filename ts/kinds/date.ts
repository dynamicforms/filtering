import { DAY_MS, datePeriodDays, daysFromCivil, formatDatePeriod, parseDatePeriod } from '../calendar';
import { readDays, readInstant } from '../row-values';
import type { KindContext, OperandKind } from '../types';
import { wallClockToInstant } from '../zone';

import {
  formatRelative,
  isRelative,
  nowOf,
  parseRelative,
  relativeDayBounds,
  relativeInstantBounds,
  type RelativeValue,
} from './relative';
import { periodKind } from './scalar-kind';

const HELP = ['year', 'month', 'day', 'iso', 'quarter', 'week', 'period', 'relative'] as const;
const HELP_SECTION = 'filtering.help.kinds.date';

/** A date period, or a relative value (§2.3). */
type DateValue = string | RelativeValue;

const isCanonical = (value: unknown) => isRelative(value) || datePeriodDays(value) !== null;

const parse = (text: string, context: KindContext): DateValue | null =>
  parseRelative(text, context.conventions.decimal) ?? parseDatePeriod(text, context.conventions);

const format = (value: DateValue, context: KindContext): string =>
  isRelative(value) ? formatRelative(value) : formatDatePeriod(value, context.conventions);

const FIRST_DAY = daysFromCivil(1, 1, 1);
const PAST_LAST_DAY = daysFromCivil(10000, 1, 1);

/** The instant of 00:00 of `days` in `zone` (FLT-MCH-012): −∞ for 0001-01-01, +∞ for 10000-01-01. */
function dayStart(days: number, zone: string): number {
  if (days <= FIRST_DAY) return -Infinity;
  if (days >= PAST_LAST_DAY) return Infinity;
  return wallClockToInstant(days * DAY_MS, zone);
}

/** Calendar dates (§5.3, FLT-MCH-013): periods and row values are days; a relative value is a day in the zone. */
export const dateKind: OperandKind<DateValue> = periodKind<DateValue, number>({
  name: 'date',
  help: HELP,
  helpSection: HELP_SECTION,
  parse,
  isCanonical,
  format,
  bounds: (value, context) => {
    if (isRelative(value)) return relativeDayBounds(value, nowOf(context), context.zone!);
    const { start, end } = datePeriodDays(value)!;
    return [start, end];
  },
  read: readDays,
});

/** Instants (§5.3, FLT-MCH-012): a period is the instants of its days in the record zone. */
export const datetimeKind: OperandKind<DateValue> = periodKind<DateValue, number>({
  name: 'datetime',
  needsZone: true,
  help: HELP,
  helpSection: HELP_SECTION,
  parse,
  isCanonical,
  format,
  bounds: (value, context) => {
    if (isRelative(value)) return relativeInstantBounds(value, nowOf(context));
    const { start, end } = datePeriodDays(value)!;
    return [dayStart(start, context.zone!), dayStart(end, context.zone!)];
  },
  read: (value, context) => readInstant(value, context.zone),
});
