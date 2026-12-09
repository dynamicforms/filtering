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
  return typeof value === 'string' ? value : stringify(value);
}

/** `JSON.stringify` without recursion, so a value of any depth is written. */
function stringify(value: unknown): string {
  const parts: string[] = [];
  const stack: unknown[] = [value];
  while (stack.length > 0) {
    const item = stack.pop();
    if (typeof item === 'symbol') {
      parts.push(String(item.description));
    } else if (Array.isArray(item)) {
      parts.push('[');
      stack.push(Symbol(']'));
      for (let index = item.length - 1; index >= 0; index--) {
        stack.push(item[index] === undefined ? null : item[index]);
        if (index > 0) stack.push(Symbol(','));
      }
    } else if (item !== null && typeof item === 'object') {
      const entries = Object.entries(item).filter(([, child]) => child !== undefined);
      parts.push('{');
      stack.push(Symbol('}'));
      for (let index = entries.length - 1; index >= 0; index--) {
        stack.push(entries[index][1]);
        stack.push(Symbol(`${JSON.stringify(entries[index][0])}:`));
        if (index > 0) stack.push(Symbol(','));
      }
    } else {
      parts.push(JSON.stringify(item) ?? String(item));
    }
  }
  return parts.join('');
}

export function invalidValue(value: unknown, field: FieldDefinition): FilteringErrorObject {
  return filteringError('invalid_value', { value: displayValue(value), field: field.label });
}
