import { resolve } from 'node:path';

import { filteringError } from './errors';
import { createFiltering, Filtering } from './filtering';
import { scalarKind } from './kinds/scalar-kind';
import type { FieldDefinition, FilterRecord, Translate } from './types';
import { catalogueTranslator, loadVectors } from './vectors';

const FIELDS: FieldDefinition[] = [
  { name: 'name', label: 'Name', kind: 'text' },
  { name: 'surname', label: 'Surname', kind: 'text' },
  { name: 'age', label: 'Age', kind: 'number', search: false },
  { name: 'created', label: 'Created', kind: 'date', search: false },
  { name: 'walk', label: 'Walk', kind: 'duration', options: { unit: 'min' }, search: false },
  {
    name: 'status',
    label: 'Status',
    kind: 'choice',
    search: false,
    options: {
      choices: [
        { value: 'open', label: 'Open' },
        { value: 'closed', label: 'Closed' },
      ],
    },
  },
];

const filtering = new Filtering();
const en = catalogueTranslator('en');
const sl = catalogueTranslator('sl');

function describeText(text: string, locale = 'en', t: Translate = en): string {
  const { record, error } = filtering.parse(text, { fields: FIELDS, locale, zone: null });
  expect(error).toBeNull();
  return filtering.describe(record!, FIELDS, t);
}

describe('describe parsed terms', () => {
  it('is empty without terms', () => {
    expect(describeText('')).toBe('');
  });

  it.each([
    ['novak', 'Any field contains “novak”'],
    ['name:novak', 'Name or Surname contains “novak”'],
    ['"Name":novak;=Ana', 'Name contains “novak” or is Ana'],
    ['!name:novak', 'Not (Name or Surname contains “novak”)'],
    ['age:>12 age:10..20', 'Age > 12 and Age is between 10 and 20'],
    ['age:1.. age:..2', 'Age ≥ 1 and Age ≤ 2'],
    ['status:o', 'Status is Open or Closed'],
    ['status:=""', 'Status is empty'],
    ['name:/^nov/', 'Name or Surname matches /^nov/'],
    ['walk:<90', 'Walk < 1 h 30 min'],
    ['created:08.2026', 'Created is 8.2026'],
  ])('%s', (text, expected) => {
    const locale = text.startsWith('created') ? 'sl' : 'en';
    expect(describeText(text, locale)).toBe(expected);
  });

  it('lists distinct phrases in order of first appearance', () => {
    expect(describeText('name:x;x;>a')).toBe('Name or Surname contains “x” or > a');
  });

  it('merges the phrases of one operator in a term', () => {
    expect(describeText('status:open;closed')).toBe('Status is Open or Closed');
    expect(describeText('age:1;2;>5;3')).toBe('Age is 1 or 2 or 3 or > 5');
    expect(describeText('name:a;b;=c')).toBe('Name or Surname contains “a” or contains “b” or is c');
    expect(describeText('age:1;1..3;1')).toBe('Age is 1 or is between 1 and 3');
  });

  it('describes in the language of t with the locale forms of the record', () => {
    expect(describeText('age:12,5 status:closed', 'sl', sl)).toBe('Age je 12,5 in Status je Closed');
  });
});

describe('describe generic records', () => {
  const record = (where: FilterRecord['where']): FilterRecord => ({ version: 1, locale: 'en', where });
  const name = (value: string) => ({ field: 'name', kind: 'text', op: 'eq', value });

  it('describes conditions, groups and not without term annotations', () => {
    expect(filtering.describe(record(name('Ana')), FIELDS, en)).toBe('Name is Ana');
    expect(
      filtering.describe(
        record({ all: [{ any: [name('Ana'), name('Eva')] }, { not: { any: [name('Bor'), name('Jan')] } }] }),
        FIELDS,
        en,
      ),
    ).toBe('(Name is Ana or Name is Eva) and not (Name is Bor or Name is Jan)');
    expect(filtering.describe(record({ any: [name('Ana'), { all: [name('Eva')] }] }), FIELDS, en)).toBe(
      'Name is Ana or Name is Eva',
    );
    expect(filtering.describe(record({ all: [{ any: [name('Ana'), name('Eva')] }] }), FIELDS, en)).toBe(
      'Name is Ana or Name is Eva',
    );
    expect(
      filtering.describe(
        record({
          all: [
            { field: 'age', kind: 'number', op: 'gte', value: '1' },
            { field: 'age', kind: 'number', op: 'lte', value: '2' },
          ],
        }),
        FIELDS,
        en,
      ),
    ).toBe('Age is between 1 and 2');
  });

  it('describes a gte and lte pair in an all as a range', () => {
    const age = [
      { field: 'age', kind: 'number', op: 'gte', value: '1' },
      { field: 'age', kind: 'number', op: 'lte', value: '2' },
    ];
    expect(
      filtering.describe(
        record({ any: [name('a'), { all: [name('a'), ...age] }, { all: [age[1], age[0]] }] }),
        FIELDS,
        en,
      ),
    ).toBe('Name is a or (Name is a and Age is between 1 and 2) or (Age ≤ 2 and Age ≥ 1)');
  });

  it('uses the phrase of an extension kind', () => {
    const custom = createFiltering({
      kinds: [
        {
          ...scalarKind<string, string>({
            name: 'app.code',
            parse: (text) => text,
            isCanonical: () => true,
            point: (value) => value,
            read: (value) => (typeof value === 'string' ? value : null),
          }),
          describe: (condition) => ({ key: 'app.code', params: { value: condition.value } }),
        },
      ],
    });
    const fields: FieldDefinition[] = [{ name: 'c', label: 'Code', kind: 'app.code' }];
    const t: Translate = (key, params) => (key === 'app.code' ? `has code ${String(params?.value)}` : en(key, params));
    expect(custom.describe(record({ field: 'c', kind: 'app.code', op: 'eq', value: 'X1' }), fields, t)).toBe(
      'Code has code X1',
    );
  });
});

describe('describe vectors', () => {
  const cases = loadVectors(resolve(import.meta.dirname, '../tests/vectors'), { filtering }).filter(
    (vector) => vector.group === 'describe',
  );

  it.each(cases.map((vector) => [`${vector.file}: ${vector.name}`, vector] as const))('%s', (_name, vector) => {
    expect(vector.run()).toBeNull();
  });
});

describe('errorText', () => {
  it('adds the 1-based column to errors with a position', () => {
    expect(filtering.errorText(filteringError('empty_value', {}, { position: 4 }), en)).toBe(
      'The colon at character 5 is not followed by a value.',
    );
    expect(filtering.errorText(filteringError('empty_value', {}, { position: 4 }), sl)).toBe(
      'Za dvopičjem na mestu 5 ni vrednosti.',
    );
  });

  it('passes the params of the error', () => {
    const echo: Translate = (key, params) => `${key} ${JSON.stringify(params)}`;
    expect(filtering.errorText(filteringError('too_long', { limit: 10 }), echo)).toBe(
      'filtering.errors.too_long {"limit":10}',
    );
    expect(filtering.errorText({ code: 'app.far', path: '/where', params: { km: 3 } }, echo)).toBe(
      'app.errors.far {"km":3}',
    );
  });
});

describe('help', () => {
  const echo: Translate = (key) => key;

  it('lists the syntax, then a section per kind in use', () => {
    const sections = filtering.help(FIELDS, echo);
    expect(sections.map((section) => section.heading)).toEqual([
      'filtering.help.syntax.heading',
      'filtering.help.kinds.text.heading',
      'filtering.help.kinds.number.heading',
      'filtering.help.kinds.date.heading',
      'filtering.help.kinds.duration.heading',
      'filtering.help.kinds.choice.heading',
    ]);
    expect(sections[0].items).toHaveLength(10);
    expect(sections[3].items).toEqual([
      'filtering.help.kinds.date.items.year',
      'filtering.help.kinds.date.items.month',
      'filtering.help.kinds.date.items.day',
      'filtering.help.kinds.date.items.iso',
      'filtering.help.kinds.date.items.quarter',
      'filtering.help.kinds.date.items.week',
      'filtering.help.kinds.date.items.period',
      'filtering.help.kinds.date.items.relative',
    ]);
  });

  it('gives one date section for date and datetime', () => {
    const fields: FieldDefinition[] = [
      { name: 'a', label: 'A', kind: 'datetime' },
      { name: 'b', label: 'B', kind: ['date', 'time'] },
    ];
    expect(filtering.help(fields, echo).map((section) => section.heading)).toEqual([
      'filtering.help.syntax.heading',
      'filtering.help.kinds.date.heading',
      'filtering.help.kinds.time.heading',
    ]);
  });

  it('states the unit of a bare number for each duration field that has one', () => {
    const fields: FieldDefinition[] = [
      { name: 'walk', label: 'Walk', kind: 'duration', options: { unit: 'min' } },
      { name: 'stay', label: 'Stay', kind: 'duration' },
      { name: 'trip', label: 'Trip', kind: ['duration', 'number'], options: { unit: 'h' } },
    ];
    const durations = (t: Translate) => filtering.help(fields, t)[2];
    expect(durations(en)).toEqual({
      heading: 'Durations',
      items: [
        'Write a duration with the units d (days), h (hours), min (minutes) and s (seconds): 90min, 1h30min, 2d, ' +
          '1h30min15s. After a column name, spaces may separate the numbers and units: delay:>1 h 30 min.',
        '1h30 is 1 hour 30 minutes; 1.5h is the same duration with a decimal fraction.',
        '1:30 and 0:45:30: hours, minutes and seconds as on a clock.',
        'A negative value is earlier or less: delay:<-2min finds arrivals more than 2 minutes early.',
        'Walk: a number without a unit is minutes.',
        'Trip: a number without a unit is hours.',
      ],
    });
    expect(durations(sl).items.slice(4)).toEqual([
      'Walk: število brez enote pomeni minute.',
      'Trip: število brez enote pomeni ure.',
    ]);
  });

  it('adds no unit item for a duration field without a known unit', () => {
    const fields: FieldDefinition[] = [{ name: 'stay', label: 'Stay', kind: 'duration', options: { unit: 'week' } }];
    expect(filtering.help(fields, echo)[1].items).toEqual([
      'filtering.help.kinds.duration.items.units',
      'filtering.help.kinds.duration.items.short',
      'filtering.help.kinds.duration.items.clock',
      'filtering.help.kinds.duration.items.negative',
    ]);
  });

  it('states per text field that keeps diacritics significant', () => {
    const fields: FieldDefinition[] = [
      { name: 'name', label: 'Name', kind: 'text' },
      { name: 'code', label: 'Code', kind: 'text', options: { foldDiacritics: false } },
    ];
    expect(filtering.help(fields, en)[1]).toEqual({
      heading: 'Text',
      items: [
        "Text is found anywhere inside the column's text. Letters with and without diacritics are the same letter: " +
          'kovac finds Kovač, and kovač finds Kovac.',
        'Comparisons and ranges on text follow alphabetical order: name:a..m.',
        'Code: letters with diacritics are different letters: kovac does not find Kovač.',
      ],
    });
    expect(filtering.help(fields, sl)[1].items[2]).toBe(
      'Code: črke z diakritičnimi znaki so druge črke: kovac ne najde Kovač.',
    );
  });

  it('states per time field what a relative operand means on it', () => {
    const fields: FieldDefinition[] = [
      { name: 'planned', label: 'Planned', kind: 'time' },
      { name: 'arrival', label: 'Arrival', kind: ['time', 'datetime'] },
      { name: 'day', label: 'Day', kind: ['date', 'datetime', 'time'] },
    ];
    expect(filtering.help(fields, echo)[2].items).toEqual([
      'filtering.help.kinds.time.items.clock',
      'filtering.help.kinds.time.items.ampm',
      'filtering.help.kinds.time.items.period',
      'filtering.help.kinds.time.fieldRelative.timeOfDay',
      'filtering.help.kinds.time.fieldRelative.moment',
      'filtering.help.kinds.time.fieldRelative.day',
    ]);
    expect(filtering.help(fields.slice(1, 2), en)[2].items.slice(3)).toEqual([
      'Arrival: +30min, -1h: a moment counted from now, not a time of day: -10min..+1h finds the last 10 minutes ' +
        'and the next hour. After the column name, spaces may separate the numbers and units: >-1 h 30 min.',
    ]);
  });

  it('renders HTML with every text escaped', () => {
    const t: Translate = (key) => (key.endsWith('heading') ? 'A & B' : `<i>"x'</i>`);
    const html = filtering.helpHtml([{ name: 'a', label: 'A', kind: 'choice', options: { choices: [] } }], t);
    expect(html).toBe(
      `<p><strong>A &#38; B</strong></p><ul>${'<li>&#60;i&#62;&#34;x&#39;&#60;/i&#62;</li>'.repeat(10)}</ul>` +
        '<p><strong>A &#38; B</strong></p><ul><li>&#60;i&#62;&#34;x&#39;&#60;/i&#62;</li></ul>',
    );
  });
});
