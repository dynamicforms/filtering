import { filteringError, type FilteringErrorObject } from '../errors';
import type { Condition, FieldDefinition, FilterNode } from '../types';

/** Syntax operators that map one-to-one to the record operator of the same name. */
export const COMPARISONS = ['gt', 'gte', 'lt', 'lte'] as const;

/** A condition with the keys in record order. */
export function condition(field: string, kind: string, op: string, value?: unknown): Condition {
  const result: Condition = { field, kind, op };
  if (op !== 'empty') result.value = value;
  return result;
}

/** A range of two values (`{"all": [gte, lte]}`), or the single condition of a one-sided range (FLT-OPR-003). */
export function rangeNode(field: string, kind: string, from: unknown, to: unknown): FilterNode {
  const parts: Condition[] = [];
  if (from !== null) parts.push(condition(field, kind, 'gte', from));
  if (to !== null) parts.push(condition(field, kind, 'lte', to));
  return parts.length === 1 ? parts[0] : { all: parts };
}

/** A value as the `value` parameter of an error: strings as they are, other values as JSON. */
export function displayValue(value: unknown): string {
  return typeof value === 'string' ? value : (JSON.stringify(value) ?? String(value));
}

export function invalidValue(value: unknown, field: FieldDefinition): FilteringErrorObject {
  return filteringError('invalid_value', { value: displayValue(value), field: field.label });
}
