import { Filtering } from '../filtering';
import type { Alternative, Condition, FieldDefinition, MatchContext } from '../types';
import { foldCollation } from '../unicode';

import { choiceCode, choiceKind } from './choice';

const filtering = new Filtering();
const FIELD: FieldDefinition = {
  name: 'status',
  label: 'Status',
  kind: 'choice',
  options: {
    choices: [
      { value: 'open', label: 'Open' },
      { value: 'closed', label: 'Closed' },
      { value: 'draft', label: 'Osnutek' },
    ],
  },
};
const context: MatchContext = { ...filtering.kindContext('sl'), collation: foldCollation('sl'), field: FIELD };
const alt = (operator: string, ...operands: (string | null)[]): Alternative => ({
  operator,
  operands,
  text: '',
  position: 0,
});
const inCodes = (...codes: string[]): Condition => ({ field: 'status', kind: 'choice', op: 'in', value: codes });

describe('choiceKind resolve', () => {
  it.each([
    [alt('plain', 'o'), inCodes('open', 'closed', 'draft')],
    [alt('plain', 'OPEN'), inCodes('open')],
    [alt('eq', 'clos'), null],
    [alt('eq', 'closed'), inCodes('closed')],
    [alt('regex', '^o'), inCodes('open', 'draft')],
    [alt('lt', 'o'), inCodes('closed')],
    [alt('range', 'n', 'p'), inCodes('open', 'draft')],
    [alt('plain', 'x'), null],
    [alt('empty'), { field: 'status', kind: 'choice', op: 'empty' }],
  ])('resolves %o by label', (alternative, expected) => {
    expect(choiceKind.resolve(alternative, FIELD, context)).toEqual(expected);
  });
});

describe('choiceKind', () => {
  it('reads strings and integers as codes', () => {
    expect(choiceCode('open')).toBe('open');
    expect(choiceCode(3)).toBe('3');
    expect(choiceCode(1.5)).toBeNull();
    expect(choiceCode(true)).toBeNull();
  });

  it('matches in and empty', () => {
    expect(choiceKind.match(inCodes('open'), 'open', context)).toBe(true);
    expect(choiceKind.match(inCodes('open'), 'Open', context)).toBe(false);
    expect(choiceKind.match({ field: 'status', kind: 'choice', op: 'empty' }, '', context)).toBe(true);
  });

  it('validates codes against the choices', () => {
    expect(choiceKind.validate(inCodes('open'), FIELD, context)).toBeNull();
    expect(choiceKind.validate(inCodes('gone'), FIELD, context)).toEqual({
      code: 'filtering.invalid_value',
      params: { value: 'gone', field: 'Status' },
    });
    expect(choiceKind.validate(inCodes(), FIELD, context)?.code).toBe('filtering.invalid_value');
    expect(choiceKind.validate(inCodes('open', 'open'), FIELD, context)?.code).toBe('filtering.invalid_value');
  });

  it('formats labels with the field, codes without it', () => {
    expect(choiceKind.format(['open', 'draft'], context, FIELD)).toBe('Open;Osnutek');
    expect(choiceKind.format(['open', 'draft'], context)).toBe('open;draft');
  });
});
