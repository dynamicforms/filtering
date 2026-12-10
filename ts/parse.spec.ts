import { createFiltering, Filtering } from './filtering';
import type { FieldDefinition, FilterNode, ParseResult } from './types';

const FIELDS: FieldDefinition[] = [
  { name: 'name', label: 'Name', kind: 'text' },
  { name: 'surname', label: 'Surname', kind: 'text' },
  { name: 'age', label: 'Age', kind: 'number' },
  { name: 'created', label: 'Date created', kind: 'datetime', search: false },
  { name: 'walk', label: 'Walk', aliases: ['hoja'], kind: 'duration', options: { unit: 'min' }, search: false },
  { name: 'arrival', label: 'Arrival', kind: ['datetime', 'time'], search: false },
  { name: 'city', label: 'Številka', kind: 'text', search: false },
];

const filtering = new Filtering();
const ZONE = 'Europe/Ljubljana';

function parse(text: string, locale = 'en', zone: string | null = ZONE, fields = FIELDS): ParseResult {
  return filtering.parse(text, { fields, locale, zone });
}

/** The `where` of a text that parses. */
function where(text: string, locale = 'en', zone: string | null = ZONE): FilterNode | null {
  const result = parse(text, locale, zone);
  expect(result.error).toBeNull();
  return result.record!.where;
}

/** The term nodes of a text that parses. */
function terms(text: string, locale = 'en'): FilterNode[] {
  const node = where(text, locale);
  return node && 'all' in node ? node.all : [];
}

const error = (text: string, locale = 'en', zone: string | null = ZONE) => parse(text, locale, zone).error;
const contains = (field: string, value: string) => ({ field, kind: 'text', op: 'contains', value });

describe('parse: records', () => {
  it('gives where null for text without terms', () => {
    expect(parse('')).toEqual({ record: { version: 1, locale: 'en', zone: ZONE, where: null }, error: null });
    expect(where(`   \t${String.fromCodePoint(0x3000)}`)).toBeNull();
    expect(where('"" ;;')).toBeNull();
  });

  it('writes no zone when there is none', () => {
    expect(parse('x', 'sl', null).record).toEqual({
      version: 1,
      locale: 'sl',
      where: {
        all: [
          {
            any: [contains('name', 'x'), contains('surname', 'x')],
            term: { text: 'x', position: 0, fields: null },
          },
        ],
      },
    });
  });

  it('records the text and code point position of every term', () => {
    expect(terms(' novak  😀12\tbled').map((node) => ('any' in node ? node.term : null))).toEqual([
      { text: 'novak', position: 1, fields: null },
      { text: '😀12', position: 8, fields: null },
      { text: 'bled', position: 12, fields: null },
    ]);
  });

  it('searches the fields with search: true for a term without a prefix, every kind', () => {
    expect(terms('12')).toEqual([
      {
        any: [
          contains('name', '12'),
          contains('surname', '12'),
          { field: 'age', kind: 'number', op: 'eq', value: '12' },
        ],
        term: { text: '12', position: 0, fields: null },
      },
    ]);
  });

  it('keeps quoted text together and quotes in the term text', () => {
    expect(terms('surname:"Ana Marija"')).toEqual([
      {
        any: [contains('surname', 'Ana Marija')],
        term: { text: 'surname:"Ana Marija"', position: 0, fields: ['surname'] },
      },
    ]);
    expect(terms('„Cesta svobode“')[0]).toMatchObject({
      any: [contains('name', 'Cesta svobode'), contains('surname', 'Cesta svobode')],
    });
  });

  it('negates a term with !', () => {
    expect(terms('!name:novak;>=m')).toEqual([
      {
        not: {
          any: [
            contains('name', 'novak'),
            { field: 'name', kind: 'text', op: 'gte', value: 'm' },
            contains('surname', 'novak'),
            { field: 'surname', kind: 'text', op: 'gte', value: 'm' },
          ],
          term: { text: '!name:novak;>=m', position: 0, fields: ['name', 'surname'], negated: true },
        },
      },
    ]);
    expect(terms('!!x')[0]).toMatchObject({ not: { any: [contains('name', '!x'), contains('surname', '!x')] } });
  });

  it('gives an empty any when no field resolves a free-text term', () => {
    const fields: FieldDefinition[] = [{ name: 'age', label: 'Age', kind: 'number' }];
    expect(parse('abc', 'en', null, fields).record!.where).toEqual({
      all: [{ any: [], term: { text: 'abc', position: 0, fields: null } }],
    });
  });
});

describe('parse: prefixes', () => {
  it('matches every field whose label contains the prefix, ignoring case and diacritics', () => {
    expect(terms('NAME:x')[0]).toMatchObject({ term: { fields: ['name', 'surname'] } });
    expect(terms('stevil:x')[0]).toMatchObject({ term: { fields: ['city'] } });
    expect(terms('hoja:5')[0]).toMatchObject({ term: { fields: ['walk'] } });
  });

  it('matches only the whole label for a prefix in quotes', () => {
    expect(terms('"Name":x')[0]).toMatchObject({ term: { fields: ['name'] } });
    expect(terms('"date created":2026')[0]).toMatchObject({ term: { fields: ['created'] } });
    expect(terms('"Nam":x')[0]).toMatchObject({
      term: { fields: null },
      any: [contains('name', 'Nam:x'), contains('surname', 'Nam:x')],
    });
  });

  it('treats an unknown prefix, a leading colon and later colons as part of the value', () => {
    expect(terms('12:30')[0]).toMatchObject({
      term: { fields: null },
      any: [contains('name', '12:30'), contains('surname', '12:30')],
    });
    expect(terms(':name')[0]).toMatchObject({ term: { fields: null } });
    expect(terms('name:a:b')[0]).toMatchObject({
      term: { fields: ['name', 'surname'] },
      any: [contains('name', 'a:b'), contains('surname', 'a:b')],
    });
    expect(terms('a":"b:c')[0]).toMatchObject({ term: { fields: null } });
  });

  it('reaches search: false fields only through a prefix', () => {
    expect(terms('2026')[0]).toMatchObject({
      any: [contains('name', '2026'), contains('surname', '2026'), { field: 'age' }],
    });
    expect(terms('created:2026')[0]).toMatchObject({
      any: [{ field: 'created', kind: 'datetime', op: 'eq', value: '2026' }],
    });
  });

  it('offers every alternative to each kind of a multi-kind field', () => {
    expect(terms('arrival:21.10.2026;<9:00', 'sl')[0]).toMatchObject({
      any: [
        { field: 'arrival', kind: 'datetime', op: 'eq', value: '2026-10-21' },
        { field: 'arrival', kind: 'time', op: 'lt', value: '09:00' },
      ],
    });
  });
});

describe('parse: alternatives', () => {
  const only = (text: string) => {
    const [node] = terms(`name:${text}`);
    return 'any' in node ? node.any[0] : null;
  };

  it.each([
    ['novak', contains('name', 'novak')],
    ['=Ana', { field: 'name', kind: 'text', op: 'eq', value: 'Ana' }],
    ['>m', { field: 'name', kind: 'text', op: 'gt', value: 'm' }],
    ['>=m', { field: 'name', kind: 'text', op: 'gte', value: 'm' }],
    ['<m', { field: 'name', kind: 'text', op: 'lt', value: 'm' }],
    ['<=m', { field: 'name', kind: 'text', op: 'lte', value: 'm' }],
    [
      'a..m',
      {
        all: [
          { field: 'name', kind: 'text', op: 'gte', value: 'a' },
          { field: 'name', kind: 'text', op: 'lte', value: 'm' },
        ],
      },
    ],
    ['a..', { field: 'name', kind: 'text', op: 'gte', value: 'a' }],
    ['..m', { field: 'name', kind: 'text', op: 'lte', value: 'm' }],
    [
      '1...5',
      {
        all: [
          { field: 'name', kind: 'text', op: 'gte', value: '1' },
          { field: 'name', kind: 'text', op: 'lte', value: '.5' },
        ],
      },
    ],
    ['/^nov/', { field: 'name', kind: 'text', op: 'regex', value: '^nov' }],
    ['/"a;b"/', { field: 'name', kind: 'text', op: 'regex', value: 'a;b' }],
    ['=""', { field: 'name', kind: 'text', op: 'empty' }],
    ['="="', { field: 'name', kind: 'text', op: 'eq', value: '=' }],
    ['=" "', { field: 'name', kind: 'text', op: 'eq', value: ' ' }],
    ['">"5', contains('name', '>5')],
    ['a>5', contains('name', 'a>5')],
    ['/', contains('name', '/')],
    ['//', contains('name', '//')],
    ['/abc', contains('name', '/abc')],
    ['"/a/"', contains('name', '/a/')],
    ['"a..b"', contains('name', 'a..b')],
  ])('name:%s', (text, expected) => {
    expect(only(text)).toEqual(expected);
  });

  it('splits at unquoted semicolons and drops empty alternatives', () => {
    const [node] = terms('name:a;;"b;c";');
    expect('any' in node && node.any.filter((c) => 'field' in c && c.field === 'name')).toEqual([
      contains('name', 'a'),
      contains('name', 'b;c'),
    ]);
  });

  it('reads the decimal comma of the locale, never as a separator', () => {
    expect(terms('age:12,5;3', 'sl')[0]).toMatchObject({
      any: [
        { field: 'age', op: 'eq', value: '12.5' },
        { field: 'age', op: 'eq', value: '3' },
      ],
    });
  });

  it('reads extension operators after the built-in prefix operators and before range', () => {
    const near = createFiltering({
      operators: [
        { name: 'near', symbol: '~' },
        { name: 'veryNear', symbol: '~~' },
      ],
      kinds: [
        {
          name: 'app.near',
          syntax: ['near', 'veryNear', 'range'],
          operators: ['near'],
          resolve: (alternative, field) => ({
            field: field.name,
            kind: 'app.near',
            op: alternative.operator,
            value: alternative.operands,
          }),
          validate: () => null,
          format: String,
          match: () => true,
        },
      ],
    });
    const fields: FieldDefinition[] = [{ name: 'p', label: 'Place', kind: 'app.near' }];
    const value = (text: string) => {
      const node = near.parse(text, { fields, locale: 'en', zone: null }).record!.where!;
      return 'all' in node && 'any' in node.all[0] ? node.all[0].any[0] : null;
    };
    expect(value('p:~bled')).toEqual({ field: 'p', kind: 'app.near', op: 'near', value: ['bled'] });
    expect(value('p:~~bled')).toEqual({ field: 'p', kind: 'app.near', op: 'veryNear', value: ['bled'] });
    expect(value('p:~a..b')).toEqual({ field: 'p', kind: 'app.near', op: 'near', value: ['a..b'] });
    expect(near.parse('p:~', { fields, locale: 'en', zone: null }).error).toEqual({
      code: 'filtering.missing_operand',
      position: 2,
      params: {},
    });
  });
});

describe('parse: errors', () => {
  it.each([
    ['novak "Cesta svobode', 'unterminated_quote', 6, {}],
    ['„Cesta', 'unterminated_quote', 0, {}],
    ['name:/(/', 'invalid_regex', 5, {}],
    ['/(a+)+/', 'invalid_regex', 0, {}],
    ['name:>', 'missing_operand', 5, {}],
    ['name:x;<=', 'missing_operand', 7, {}],
    ['=', 'missing_operand', 0, {}],
    ['name:..', 'empty_range', 5, {}],
    ['a ..', 'empty_range', 2, {}],
    ['name:', 'empty_value', 4, {}],
    ['name:;;', 'empty_value', 4, {}],
    ['name:""', 'empty_value', 4, {}],
    ['!name:', 'empty_value', 5, {}],
    ['!', 'empty_negation', 0, {}],
    ['x !""', 'empty_negation', 2, {}],
    ['!;', 'empty_negation', 0, {}],
    ['age:/1/', 'unsupported_operator', 4, { operator: 'regex', field: 'Age' }],
    ['age:abc', 'invalid_value', 4, { value: 'abc', field: 'Age' }],
    ['age:1;x..2', 'invalid_value', 6, { value: 'x..2', field: 'Age' }],
    ['age:>x', 'invalid_value', 4, { value: 'x', field: 'Age' }],
    ['😀 age:"x"', 'invalid_value', 6, { value: 'x', field: 'Age' }],
    ['arrival:<9:', 'invalid_value', 8, { value: '9:', field: 'Arrival' }],
  ])('%j gives %s at %d', (text, code, position, params) => {
    expect(error(text)).toEqual({ code: `filtering.${code}`, position, params });
  });

  it('reports the first error in text order', () => {
    expect(error('age:x "abc')?.code).toBe('filtering.invalid_value');
    expect(error('name:> age:x')?.code).toBe('filtering.missing_operand');
  });

  it('reports no resolution errors for free-text terms', () => {
    expect(error('/x/ =abc')).toBeNull();
  });

  it('needs a zone for a condition whose kind needs one', () => {
    expect(error('x created:2026', 'en', null)).toEqual({ code: 'filtering.zone_required', position: 2, params: {} });
    expect(error('age:1', 'en', null)).toBeNull();
  });

  it('refuses an unknown zone', () => {
    expect(error('x', 'en', 'Mars/Base')).toEqual({ code: 'filtering.unknown_zone', params: { zone: 'Mars/Base' } });
  });

  it('applies the limits', () => {
    const limited = createFiltering({ limits: { textLength: 5, conditions: 3 } });
    const run = (text: string) => limited.parse(text, { fields: FIELDS, locale: 'en', zone: ZONE }).error;
    expect(run('😀😀😀😀😀')).toBeNull();
    expect(run('😀😀😀😀😀😀')).toEqual({ code: 'filtering.too_long', position: 5, params: { limit: 5 } });
    expect(run('a b')).toEqual({ code: 'filtering.too_complex', position: 2, params: { limit: 3 } });
    const regex = createFiltering({ limits: { regexLength: 3 } });
    const pattern = (text: string) => regex.parse(text, { fields: FIELDS, locale: 'en', zone: ZONE }).error;
    expect(pattern('/abc/')).toBeNull();
    expect(pattern('/abcd/')).toEqual({ code: 'filtering.invalid_regex', position: 0, params: {} });
  });

  it('is total over arbitrary text', () => {
    for (const text of ['"', '""""', '!:;', '::', '..', '/', '=', '>', '\u0000', '\ud800', 'a"b"c"', ';"', '!"']) {
      const result = parse(text);
      expect(result.record === null).toBe(result.error !== null);
    }
  });
});

describe('parse: options', () => {
  it('throws for an invalid field list or locale', () => {
    expect(() => parse('x', 'en', null, [{ name: 'a', label: '', kind: 'text' }])).toThrow();
    expect(() => parse('x', 'en_GB', null)).toThrow();
  });

  it('defaults to the runtime zone', () => {
    expect(filtering.parse('x', { fields: FIELDS, locale: 'en' }).record?.zone).toBe(
      Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
  });
});
