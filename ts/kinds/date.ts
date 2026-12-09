import { DAY_MS, datePeriodDays, formatDatePeriod, parseDatePeriod } from '../calendar';
import { readDays, readInstant } from '../row-values';
import { wallClockToInstant } from '../zone';

import { periodKind } from './scalar-kind';

const HELP = ['year', 'month', 'day', 'iso', 'quarter', 'week', 'period'] as const;
const HELP_SECTION = 'filtering.help.kinds.date';

const isCanonical = (value: unknown) => datePeriodDays(value) !== null;

/** Calendar dates (§5.3, FLT-MCH-013): periods and row values are days, no zone is involved. */
export const dateKind = periodKind<string, number>({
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
export const datetimeKind = periodKind<string, number>({
  name: 'datetime',
  needsZone: true,
  help: HELP,
  helpSection: HELP_SECTION,
  parse: (text, context) => parseDatePeriod(text, context.conventions),
  isCanonical,
  format: (value, context) => formatDatePeriod(value, context.conventions),
  bounds: (value, context) => {
    const { start, end } = datePeriodDays(value)!;
    return [wallClockToInstant(start * DAY_MS, context.zone!), wallClockToInstant(end * DAY_MS, context.zone!)];
  },
  read: (value, context) => readInstant(value, context.zone),
});
