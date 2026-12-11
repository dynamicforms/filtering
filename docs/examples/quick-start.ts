import { describe, errorText, type FieldDefinition, parse, type Translate } from '@dynamicforms/filtering';
import en from '@dynamicforms/filtering/locales/en.json';
import { filterRows } from '@dynamicforms/filtering/memory';

const fields: FieldDefinition[] = [
  { name: 'walk', label: 'Walking time', kind: 'duration', options: { unit: 'min', valueUnit: 'min' } },
  { name: 'transfers', label: 'Transfers', kind: 'number' },
];

const journeys = [
  { id: 1, walk: 25, transfers: 0 },
  { id: 2, walk: 40, transfers: 0 },
  { id: 3, walk: 10, transfers: 2 },
  { id: 4, walk: 12, transfers: 1 },
];

// A translator over the shipped English catalogue; an application uses the `t` of its vue-i18n instead.
const t: Translate = (key, params = {}) => {
  const message = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], en);
  if (typeof message !== 'string') return key;
  return message.replace(/\{(\w+)\}/gu, (_match, name: string) => String(params[name]));
};

export function quickStart() {
  const { record, error } = parse('walk:<30min transfers:<=1', { fields, locale: 'en-GB' });
  if (error) throw new Error(errorText(error, t));

  const matching = filterRows(record, fields, journeys);
  return {
    ids: matching.map((journey) => journey.id), // [1, 4]
    description: describe(record, fields, t), // 'Walking time < 30 min and Transfers ≤ 1'
  };
}
