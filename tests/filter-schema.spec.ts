// The other half of `tests/filter_schema_test.py`: the `x-filtering-fields` the Python suite reads from OpenAPI,
// with labels added on the client, equal the field list an application writes by hand.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { fieldsFromSchema, type FilterParamSchema } from '../ts/plugins/fastapi-viewsets';
import type { FieldDefinition } from '../ts/types';

const SCHEMA = JSON.parse(
  readFileSync(resolve(import.meta.dirname, 'filter-schema.json'), 'utf8'),
) as FilterParamSchema;

const LABELS: Record<string, string> = {
  subject: 'Zadeva',
  channels: 'Dostava',
  status: 'Stanje',
  created_at: 'Ustvarjeno',
  walk: 'Hoja',
  arrival: 'Prihod',
  tags: 'Oznake',
};
const CHANNELS: Record<string, string> = { EMail: 'E-pošta', SMS: 'SMS' };
const STATES: Record<string, string> = { sent: '✔', failed: '✘', pending: '…' };
const STATUSES: Record<string, string> = { sent: 'Poslano', failed: 'Neuspešno' };

function choiceLabel(name: string, code: string): string {
  if (name === 'status') return STATUSES[code];
  const [channel, state] = code.split(':');
  return `${CHANNELS[channel]} ${STATES[state]}`;
}

const HAND_WRITTEN: FieldDefinition[] = [
  { name: 'subject', label: 'Zadeva', kind: 'text' },
  {
    name: 'channels',
    label: 'Dostava',
    kind: 'choice',
    options: {
      choices: ['EMail', 'SMS'].flatMap((channel) =>
        ['sent', 'failed', 'pending'].map((state) => ({
          value: `${channel}:${state}`,
          label: `${CHANNELS[channel]} ${STATES[state]}`,
        })),
      ),
    },
  },
  {
    name: 'status',
    label: 'Stanje',
    kind: 'choice',
    search: false,
    options: {
      choices: [
        { value: 'sent', label: 'Poslano' },
        { value: 'failed', label: 'Neuspešno' },
      ],
    },
  },
  { name: 'created_at', label: 'Ustvarjeno', aliases: ['Časi'], kind: 'datetime' },
  { name: 'walk', label: 'Hoja', aliases: ['hoja'], kind: 'duration', options: { unit: 'min' } },
  { name: 'arrival', label: 'Prihod', kind: ['datetime', 'time'] },
  { name: 'tags', label: 'Oznake', kind: 'app.tag', options: { choices: ['red', 'blue'] } },
];

const ALIASES: Record<string, string[]> = { created_at: ['Časi'], walk: ['hoja'] };

describe('fieldsFromSchema of the schema filtering_params writes', () => {
  it('equals the field list written by hand', () => {
    const fields = fieldsFromSchema(SCHEMA, {
      label: (name) => LABELS[name],
      choiceLabel,
      aliases: (name) => ALIASES[name],
    });
    expect(fields).toEqual(HAND_WRITTEN);
  });
});
