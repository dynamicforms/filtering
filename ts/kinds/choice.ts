import type { ChoiceOption, Condition, FieldDefinition, FilterNode, KindContext, OperandKind } from '../types';
import { foldCollation } from '../unicode';

import { condition, invalidValue } from './common';
import { foldsDiacritics, matchTextAlternative, TEXT_SYNTAX } from './text';

/** The `choices` option of a field; empty when it has none. */
export function choicesOf(field: FieldDefinition | undefined): readonly ChoiceOption[] {
  const choices = field?.options?.choices;
  return Array.isArray(choices) ? (choices as ChoiceOption[]) : [];
}

/** A row value as a choice code (FLT-OPD-007): strings as they are, integers as their decimal string. */
export function choiceCode(value: unknown): string | null {
  if (typeof value === 'string') return value;
  return typeof value === 'number' && Number.isInteger(value) ? String(value) : null;
}

/** Codes chosen by label (§4.6): `in` with the codes whose label matches with `text` semantics, in `choices` order. */
export const choiceKind: OperandKind<string[]> = {
  name: 'choice',
  syntax: TEXT_SYNTAX,
  operators: ['in', 'empty'],
  help: ['labels'],
  resolve(alternative, field: FieldDefinition, context: KindContext): FilterNode | null {
    if (alternative.operator === 'empty') return condition(field.name, 'choice', 'empty');
    const options = {
      locale: context.locale,
      collation: foldCollation(context.locale),
      foldDiacritics: foldsDiacritics(field),
    };
    const codes = choicesOf(field)
      .filter((choice) => matchTextAlternative(choice.label, alternative, options))
      .map((choice) => choice.value);
    return codes.length ? condition(field.name, 'choice', 'in', codes) : null;
  },
  validate(cond: Condition, field: FieldDefinition) {
    if (cond.op === 'empty') return null;
    const value = cond.value;
    if (!Array.isArray(value) || !value.length || value.some((code) => typeof code !== 'string')) {
      return invalidValue(value, field);
    }
    const known = new Set(choicesOf(field).map((choice) => choice.value));
    const unknown = (value as string[]).find((code) => !known.has(code));
    if (unknown !== undefined) return invalidValue(unknown, field);
    if (new Set(value).size !== value.length) return invalidValue(value, field);
    return null;
  },
  format(value: string[], _context: KindContext, field?: FieldDefinition) {
    const labels = new Map(choicesOf(field).map((choice) => [choice.value, choice.label]));
    return value.map((code) => labels.get(code) ?? code).join(';');
  },
  match(cond, value) {
    const code = choiceCode(value);
    if (code === null) return false;
    if (cond.op === 'empty') return code === '';
    return cond.op === 'in' && (cond.value as string[]).includes(code);
  },
};
