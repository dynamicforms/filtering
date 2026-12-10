import { Filtering } from '../filtering';
import type { Alternative, Condition, FieldDefinition, MatchContext } from '../types';
import { foldCollation, localeCollation } from '../unicode';

import { matchText, matchTextAlternative, textKind } from './text';

const filtering = new Filtering();
const FIELD: FieldDefinition = { name: 'name', label: 'Name', kind: 'text' };
const MARKED: FieldDefinition = { ...FIELD, options: { foldDiacritics: false } };
const context = (field = FIELD, locale = 'sl'): MatchContext => ({
  ...filtering.kindContext(locale),
  collation: foldCollation(locale),
  field,
});
const cond = (op: string, value?: string): Condition =>
  op === 'empty' ? { field: 'name', kind: 'text', op } : { field: 'name', kind: 'text', op, value };
const alt = (operator: string, ...operands: (string | null)[]): Alternative => ({
  operator,
  operands,
  text: '',
  position: 0,
});

describe('textKind resolve', () => {
  it.each([
    [alt('plain', 'novak'), cond('contains', 'novak')],
    [alt('eq', 'Ana'), cond('eq', 'Ana')],
    [alt('gte', 'm'), cond('gte', 'm')],
    [alt('regex', '^nov'), cond('regex', '^nov')],
    [alt('empty'), cond('empty')],
    [alt('range', 'a', null), cond('gte', 'a')],
    [alt('range', 'a', 'm'), { all: [cond('gte', 'a'), cond('lte', 'm')] }],
  ])('resolves %o', (alternative, expected) => {
    expect(textKind.resolve(alternative, FIELD, context())).toEqual(expected);
  });
});

describe('textKind match', () => {
  it('folds case and diacritics for contains and eq', () => {
    expect(textKind.match(cond('contains', 'NOV'), 'Ana Novak', context())).toBe(true);
    expect(textKind.match(cond('eq', 'ana'), 'ANA', context())).toBe(true);
    expect(textKind.match(cond('contains', 'kovac'), 'Kovač', context())).toBe(true);
    expect(textKind.match(cond('eq', 'kovač'), 'Kovac', context())).toBe(true);
    expect(textKind.match(cond('contains', `C${String.fromCodePoint(0x30c)}`), 'Čuk', context())).toBe(true);
  });

  it('keeps diacritics significant with foldDiacritics false', () => {
    expect(textKind.match(cond('contains', 'kovac'), 'Kovač', context(MARKED))).toBe(false);
    expect(textKind.match(cond('eq', 'kovač'), 'Kovac', context(MARKED))).toBe(false);
    expect(textKind.match(cond('contains', 'KOVAČ'), 'Kovač', context(MARKED))).toBe(true);
  });

  it('matches a regex against the value with its diacritics', () => {
    expect(textKind.match(cond('regex', '^kovac$'), 'Kovač', context())).toBe(false);
    expect(textKind.match(cond('regex', 'č$'), 'Kovač', context())).toBe(true);
  });

  it('applies the tr fold', () => {
    expect(textKind.match(cond('contains', 'ı'), 'ISTANBUL', context(MARKED, 'tr'))).toBe(true);
    expect(textKind.match(cond('contains', 'ı'), 'ISTANBUL', context(MARKED, 'en'))).toBe(false);
  });

  it('folds diacritics by the unaccent rules', () => {
    expect(textKind.match(cond('contains', 'i'), 'ISTANBUL', context(FIELD, 'tr'))).toBe(true);
    expect(textKind.match(cond('contains', 'lodz'), 'Łódź', context())).toBe(true);
    expect(textKind.match(cond('eq', 'dorde'), 'Đorđe', context())).toBe(true);
    expect(textKind.match(cond('contains', 'strasse'), 'Straße', context())).toBe(true);
    expect(textKind.match(cond('contains', 'שלום'), 'שָׁלוֹם', context())).toBe(false);
  });

  it('compares by the collation', () => {
    expect(textKind.match(cond('gt', 'č'), 'Zupan', context())).toBe(false);
    expect(textKind.match(cond('gt', 'č'), 'Zupan', { ...context(), collation: localeCollation('sl') })).toBe(true);
    expect(textKind.match(cond('lte', 'm'), 'M', context())).toBe(true);
  });

  it('holds empty for the empty string only and reads strings only', () => {
    expect(textKind.match(cond('empty'), '', context())).toBe(true);
    expect(textKind.match(cond('empty'), ' ', context())).toBe(false);
    expect(textKind.match(cond('contains', '1'), 12, context())).toBe(false);
  });

  it('validates the regex subset and string values', () => {
    expect(textKind.validate(cond('regex', '(a+)+'), FIELD, context())).toEqual({
      code: 'filtering.invalid_regex',
      params: {},
    });
    expect(textKind.validate({ field: 'name', kind: 'text', op: 'eq', value: 1 }, FIELD, context())?.code).toBe(
      'filtering.invalid_value',
    );
  });
});

describe('text matching primitives', () => {
  const options = { locale: 'sl', collation: foldCollation('sl'), foldDiacritics: false };

  it('matches the operators of the record', () => {
    expect(matchText('contains', 'Novak', 'ova', options)).toBe(true);
    expect(matchText('regex', 'Novak', 'k$', options)).toBe(true);
    expect(matchText('in', 'Novak', 'x', options)).toBe(false);
  });

  it('matches the syntax operators of an alternative', () => {
    expect(matchTextAlternative('Open', alt('plain', 'pe'), options)).toBe(true);
    expect(matchTextAlternative('Open', alt('eq', 'open'), options)).toBe(true);
    expect(matchTextAlternative('Open', alt('range', 'a', 'o'), options)).toBe(false);
    expect(matchTextAlternative('Open', alt('range', 'o', null), options)).toBe(true);
    expect(matchTextAlternative('', alt('empty'), options)).toBe(true);
  });
});
