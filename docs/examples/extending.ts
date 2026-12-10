import {
  type Condition,
  createFiltering,
  type FieldDefinition,
  type OperandKind,
  parseDuration,
  periodKind,
  rangeNode,
  readTimeOfDay,
} from '@dynamicforms/filtering';
import { filterRows } from '@dynamicforms/filtering/memory';

// #region daypart
const HOUR = 3_600_000;
const DAYPARTS: Readonly<Record<string, readonly [number, number]>> = {
  morning: [6 * HOUR, 12 * HOUR],
  afternoon: [12 * HOUR, 18 * HOUR],
  evening: [18 * HOUR, 22 * HOUR],
};

/** A part of the day as a period of the time of day: `morning` is [06:00, 12:00). */
export const daypartKind = periodKind<string, number>({
  name: 'app.daypart',
  needsZone: true,
  parse: (text) => {
    const name = text.toLowerCase();
    return Object.hasOwn(DAYPARTS, name) ? name : null;
  },
  isCanonical: (value) => typeof value === 'string' && Object.hasOwn(DAYPARTS, value),
  bounds: (value) => DAYPARTS[value],
  read: (value, context) => readTimeOfDay(value, context.zone),
});
// #endregion daypart

// #region about
/** `~30min`: a duration within 10 % of the operand, as a range of `duration` conditions. */
export const aboutKind: OperandKind = {
  name: 'app.about',
  syntax: ['about'],
  operators: [],
  resolve(alternative, field, context) {
    const unit = typeof field.options?.unit === 'string' ? field.options.unit : undefined;
    const seconds = parseDuration(alternative.operands[0] ?? '', context.conventions.decimal, unit);
    if (seconds === null) return null;
    const tolerance = Math.floor(Math.abs(seconds) / 10);
    return rangeNode(field.name, 'duration', seconds - tolerance, seconds + tolerance);
  },
  validate: () => null,
  format: (value) => String(value),
  match: (_condition: Condition) => false,
};
// #endregion about

// #region registering
export const filtering = createFiltering({
  kinds: [daypartKind, aboutKind],
  operators: [{ name: 'about', symbol: '~' }],
});

const fields: FieldDefinition[] = [
  { name: 'departure', label: 'Departure', kind: ['time', 'app.daypart'] },
  { name: 'walk', label: 'Walking time', kind: ['duration', 'app.about'], options: { unit: 'min', valueUnit: 'min' } },
];

const journeys = [
  { id: 1, departure: '07:40', walk: 31 },
  { id: 2, departure: '13:05', walk: 30 },
  { id: 3, departure: '08:15', walk: 45 },
];

export function search(text: string): number[] {
  const { record, error } = filtering.parse(text, { fields, locale: 'en-GB', zone: 'Europe/Ljubljana' });
  if (error) throw new Error(error.code);
  return filterRows(record, fields, journeys, { filtering }).map((journey) => journey.id);
}

// search('departure:morning')         → [1, 3]
// search('departure:morning walk:~30') → [1]
// search('departure:<8:00')           → [1]
// #endregion registering
