import { createFiltering, DEFAULT_LIMITS, Filtering } from './filtering';
import { textKind } from './kinds/text';
import type { FieldDefinition } from './types';

describe('createFiltering', () => {
  it('registers the built-in kinds in help order and the default limits', () => {
    const filtering = createFiltering();
    expect(filtering).toBeInstanceOf(Filtering);
    expect([...filtering.kinds.keys()]).toEqual(['text', 'number', 'date', 'datetime', 'time', 'duration', 'choice']);
    expect(filtering.limits).toEqual({ textLength: 1000, conditions: 500, depth: 16, regexLength: 200 });
    expect(DEFAULT_LIMITS.conditions).toBe(500);
  });

  it('adds extension kinds after the built-in ones and refuses reserved or duplicate names', () => {
    const extension = { ...textKind, name: 'app.text' };
    expect([...createFiltering({ kinds: [extension] }).kinds.keys()].at(-1)).toBe('app.text');
    expect(() => createFiltering({ kinds: [{ ...textKind }] })).toThrow();
    expect(() => createFiltering({ kinds: [extension, extension] })).toThrow();
  });

  it.each([
    [[{ name: 'near', symbol: '~' }], false],
    [[{ name: 'near', symbol: '≈' }], false],
    [[{ name: 'near', symbol: '\u001c' }], false],
    [
      [
        { name: 'near', symbol: '~' },
        { name: 'veryNear', symbol: '~~' },
      ],
      false,
    ],
    [[{ name: 'near', symbol: '' }], true],
    [[{ name: 'near', symbol: '>>' }], true],
    [[{ name: 'near', symbol: '!~' }], true],
    [[{ name: 'near', symbol: '~a' }], true],
    [[{ name: 'near', symbol: '~1' }], true],
    [[{ name: 'near', symbol: '~ ' }], true],
    [[{ name: 'near', symbol: '~"' }], true],
    [[{ name: 'near', symbol: '~;' }], true],
    [[{ name: 'near', symbol: '..' }], true],
    [[{ name: 'near', symbol: '.' }], true],
    [[{ name: 'near', symbol: '-' }], true],
    [[{ name: 'near', symbol: '~:' }], true],
    [[{ name: 'near', symbol: ',' }], true],
    [[{ name: 'near', symbol: '~=' }], true],
    [[{ name: 'near', symbol: '~/' }], true],
    [[{ name: 'near', symbol: '”' }], true],
    [[{ name: 'near', symbol: '«' }], true],
    [[{ name: 'range', symbol: '~' }], true],
    [
      [
        { name: 'near', symbol: '~' },
        { name: 'far', symbol: '~' },
      ],
      true,
    ],
  ])('operators %j throw: %s', (operators, throws) => {
    const create = () => createFiltering({ operators });
    if (throws) expect(create).toThrow();
    else expect(create).not.toThrow();
  });

  it('merges locale conventions over the shipped table', () => {
    const filtering = createFiltering({ locales: { 'sl-IT': { decimal: '.' }, 'xx-YY': { dateOrder: 'DMY' } } });
    expect(filtering.conventions('sl-it')).toEqual({
      decimal: '.',
      dateOrder: 'DMY',
      dateSeparator: '.',
      hour12: false,
    });
    expect(filtering.conventions('sl')).toEqual({ decimal: ',', dateOrder: 'DMY', dateSeparator: '.', hour12: false });
    expect(filtering.conventions('xx-YY-z')).toEqual({
      decimal: '.',
      dateOrder: 'DMY',
      dateSeparator: '-',
      hour12: false,
    });
    expect(() => createFiltering({ locales: { en_GB: {} } })).toThrow();
  });

  it('refuses limits that are not positive integers', () => {
    expect(() => createFiltering({ limits: { depth: 0 } })).toThrow();
    expect(() => createFiltering({ limits: { textLength: 1.5 } })).toThrow();
    expect(createFiltering({ limits: { depth: 3 } }).limits.depth).toBe(3);
  });
});

describe('field lists', () => {
  const filtering = new Filtering();
  const check = (fields: FieldDefinition[]) => () => filtering.checkFields(fields);

  it('accepts a valid field list', () => {
    expect(
      check([
        { name: 'a', label: 'A', kind: ['datetime', 'time'] },
        { name: 'b', label: 'B', kind: 'choice', options: { choices: [{ value: 'x', label: 'X' }] } },
      ]),
    ).not.toThrow();
  });

  it.each([
    [
      'duplicate names',
      [
        { name: 'a', label: 'A', kind: 'text' },
        { name: 'a', label: 'B', kind: 'text' },
      ],
    ],
    ['an empty label', [{ name: 'a', label: '', kind: 'text' }]],
    ['an unregistered kind', [{ name: 'a', label: 'A', kind: 'app.x' }]],
    ['no kind', [{ name: 'a', label: 'A', kind: [] }]],
    ['a choice field without choices', [{ name: 'a', label: 'A', kind: 'choice' }]],
    [
      'duplicate choice codes',
      [
        {
          name: 'a',
          label: 'A',
          kind: 'choice',
          options: {
            choices: [
              { value: 'x', label: 'X' },
              { value: 'x', label: 'Y' },
            ],
          },
        },
      ],
    ],
  ])('refuses %s', (_reason, fields) => {
    expect(check(fields as FieldDefinition[])).toThrow();
  });
});

describe('format', () => {
  const filtering = new Filtering();

  it.each([
    ['number', '-0.5', 'sl', '-0,5'],
    ['date', '2026-10-21', 'en', '10/21/2026'],
    ['datetime', '2026-W05', 'sl', 'W5.2026'],
    ['time', '00:30', 'en', '12:30am'],
    ['time', '00:30', 'en-GB', '0:30'],
    ['duration', 5415, 'sl', '1h30min15s'],
    ['text', 'Ana', 'sl', 'Ana'],
  ])('%s %j in %s is %s', (kind, value, locale, text) => {
    expect(filtering.format(kind, value, locale)).toBe(text);
  });

  it('throws for an unregistered kind', () => {
    expect(() => filtering.format('app.x', 1, 'en')).toThrow();
  });
});
