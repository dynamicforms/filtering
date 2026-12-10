import { filteringError } from '../errors';
import { compileRegex, isPortableRegex } from '../regex';
import type {
  Alternative,
  Collation,
  Condition,
  FieldDefinition,
  FilterNode,
  KindContext,
  OperandKind,
} from '../types';
import { fold, foldMarks } from '../unicode';

import { COMPARISONS, condition, invalidValue, rangeNode } from './common';

export const TEXT_SYNTAX = ['plain', 'eq', ...COMPARISONS, 'range', 'regex', 'empty'] as const;

/** Whether `contains` and `eq` on the field ignore diacritics (FLT-MCH-006): unless `foldDiacritics` is false. */
export function foldsDiacritics(field: FieldDefinition | undefined): boolean {
  return field?.options?.foldDiacritics !== false;
}

function comparable(text: string, locale: string, diacritics: boolean): string {
  return diacritics ? foldMarks(text, locale) : fold(text, locale);
}

/**
 * Whether the string `value` satisfies the text operator `op` with `operand` (FLT-MCH-006, FLT-MCH-007): `contains`
 * and `eq` on folded strings (the diacritic fold with `foldDiacritics`), `regex` on the NFC value, comparisons
 * by `collation`.
 */
export function matchText(
  op: string,
  value: string,
  operand: string,
  options: { locale: string; collation: Collation; foldDiacritics: boolean },
): boolean {
  const { locale, collation, foldDiacritics } = options;
  switch (op) {
    case 'contains':
      return comparable(value, locale, foldDiacritics).includes(comparable(operand, locale, foldDiacritics));
    case 'eq':
      return comparable(value, locale, foldDiacritics) === comparable(operand, locale, foldDiacritics);
    case 'regex': {
      const regex = compileRegex(operand);
      return regex !== null && regex.test(value.normalize('NFC'));
    }
    case 'gt':
      return collation.compare(value, operand) > 0;
    case 'gte':
      return collation.compare(value, operand) >= 0;
    case 'lt':
      return collation.compare(value, operand) < 0;
    case 'lte':
      return collation.compare(value, operand) <= 0;
    default:
      return false;
  }
}

/**
 * Whether the string `value` satisfies the syntax operator of `alternative` with text semantics: plain contains, `=`
 * equals, comparisons, range (inclusive) and regex; `empty` holds for the empty string.
 */
export function matchTextAlternative(
  value: string,
  alternative: Alternative,
  options: { locale: string; collation: Collation; foldDiacritics: boolean },
): boolean {
  const [first, second] = alternative.operands;
  switch (alternative.operator) {
    case 'plain':
      return matchText('contains', value, first!, options);
    case 'empty':
      return value === '';
    case 'range':
      return (
        (first === null || matchText('gte', value, first, options)) &&
        (second === null || matchText('lte', value, second, options))
      );
    default:
      return matchText(alternative.operator, value, first!, options);
  }
}

/** Text (§4.1). */
export const textKind: OperandKind<string> = {
  name: 'text',
  syntax: TEXT_SYNTAX,
  operators: ['contains', 'eq', ...COMPARISONS, 'regex', 'empty'],
  help: ['contains', 'order'],
  fieldHelp: (field) =>
    foldsDiacritics(field)
      ? null
      : { key: 'filtering.help.kinds.text.fieldDiacritics', params: { field: field.label } },
  resolve(alternative: Alternative, field: FieldDefinition): FilterNode | null {
    const [first, second] = alternative.operands;
    switch (alternative.operator) {
      case 'plain':
        return condition(field.name, 'text', 'contains', first);
      case 'empty':
        return condition(field.name, 'text', 'empty');
      case 'range':
        return rangeNode(field.name, 'text', first, second);
      default:
        return condition(field.name, 'text', alternative.operator, first);
    }
  },
  validate(cond: Condition, field: FieldDefinition, context: KindContext) {
    if (cond.op === 'empty') return null;
    if (typeof cond.value !== 'string') return invalidValue(cond.value, field);
    if (cond.op === 'regex' && !isPortableRegex(cond.value, context.filtering.limits.regexLength)) {
      return filteringError('invalid_regex');
    }
    return null;
  },
  format: (value: string) => value,
  match(cond, value, context) {
    if (typeof value !== 'string') return false;
    if (cond.op === 'empty') return value === '';
    return matchText(cond.op, value, cond.value as string, {
      locale: context.locale,
      collation: context.collation,
      foldDiacritics: foldsDiacritics(context.field),
    });
  },
};
