import type { FilteringErrorObject } from '../errors';
import type {
  Alternative,
  Condition,
  FieldDefinition,
  FilterNode,
  KindContext,
  KindDescription,
  MatchContext,
  OperandKind,
} from '../types';

import { COMPARISONS, condition, invalidValue, rangeNode } from './common';

const SYNTAX = ['plain', 'eq', ...COMPARISONS, 'range', 'empty'] as const;
const OPERATORS = ['eq', ...COMPARISONS, 'empty'] as const;

interface KindBase<V> {
  name: string;
  /** The canonical value of a whole text form; null when `text` is not one (FLT-OPD-002). */
  parse(text: string, context: KindContext, field: FieldDefinition): V | null;
  /** Whether `value` is a canonical value of the kind. */
  isCanonical(value: unknown, field: FieldDefinition, context: KindContext): boolean;
  /** A canonical value as a text form that `parse` reads back; default `String(value)`. */
  format?(value: V, context: KindContext, field?: FieldDefinition): string;
  needsZone?: boolean;
  help?: readonly string[];
  helpSection?: string;
  describe?(condition: Condition, field: FieldDefinition, context: KindContext): KindDescription | null;
}

export interface ScalarKindOptions<V, T> extends KindBase<V> {
  /** The point of a canonical value, compared with row values. */
  point(value: V, context: MatchContext): T;
  /** The point of a row value; null for a value the kind does not read. */
  read(value: unknown, context: MatchContext): T | null;
  /** Order of two points; default `<` and `>`. */
  compare?(a: T, b: T): number;
}

export interface PeriodKindOptions<V, T> extends KindBase<V> {
  /** `[start, end)` of a canonical value. */
  bounds(value: V, context: MatchContext): readonly [T, T];
  /** The point of a row value; null for a value the kind does not read. */
  read(value: unknown, context: MatchContext): T | null;
  /** Order of two points; default `<` and `>`. */
  compare?(a: T, b: T): number;
}

function defaultCompare<T>(a: T, b: T): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

function resolver<V>(options: KindBase<V>) {
  return (alternative: Alternative, field: FieldDefinition, context: KindContext): FilterNode | null => {
    const read = (text: string | null) => (text === null ? null : options.parse(text, context, field));
    const [first, second] = alternative.operands;
    switch (alternative.operator) {
      case 'empty':
        return condition(field.name, options.name, 'empty');
      case 'range': {
        const from = read(first);
        const to = read(second ?? null);
        if ((first !== null && from === null) || (second !== null && to === null)) return null;
        return rangeNode(field.name, options.name, from, to);
      }
      default: {
        const value = read(first);
        if (value === null) return null;
        const op = alternative.operator === 'plain' ? 'eq' : alternative.operator;
        return condition(field.name, options.name, op, value);
      }
    }
  };
}

function validator<V>(options: KindBase<V>) {
  return (cond: Condition, field: FieldDefinition, context: KindContext): FilteringErrorObject | null => {
    if (cond.op === 'empty' || options.isCanonical(cond.value, field, context)) return null;
    return invalidValue(cond.value, field);
  };
}

function kindBase<V>(options: KindBase<V>) {
  const base = {
    name: options.name,
    syntax: SYNTAX,
    operators: OPERATORS,
    needsZone: options.needsZone ?? false,
    help: options.help ?? [],
    resolve: resolver(options),
    validate: validator(options),
    format: (value: V, context: KindContext, field?: FieldDefinition) =>
      options.format ? options.format(value, context, field) : String(value),
  };
  return {
    ...base,
    ...(options.helpSection === undefined ? {} : { helpSection: options.helpSection }),
    ...(options.describe ? { describe: options.describe } : {}),
  };
}

/**
 * An operand kind of points with an order (FLT-EXT-006): plain and `=` give `eq`, comparisons and ranges compare,
 * `=""` gives `empty`.
 */
export function scalarKind<V, T>(options: ScalarKindOptions<V, T>): OperandKind<V> {
  const compare = options.compare ?? defaultCompare;
  return {
    ...kindBase(options),
    match(cond: Condition, value: unknown, context: MatchContext): boolean {
      if (cond.op === 'empty') return false;
      const point = options.read(value, context);
      if (point === null) return false;
      const order = compare(point, options.point(cond.value as V, context));
      switch (cond.op) {
        case 'eq':
          return order === 0;
        case 'gt':
          return order > 0;
        case 'gte':
          return order >= 0;
        case 'lt':
          return order < 0;
        case 'lte':
          return order <= 0;
        default:
          return false;
      }
    },
  };
}

/**
 * An operand kind of periods `[start, end)` (FLT-EXT-006, FLT-MCH-011): `eq` holds inside the period, `gt` from its
 * end, `gte` from its start, `lt` before its start, `lte` before its end.
 */
export function periodKind<V, T>(options: PeriodKindOptions<V, T>): OperandKind<V> {
  const compare = options.compare ?? defaultCompare;
  const cache = new WeakMap<Condition, { zone: string | null; now?: number; bounds: readonly [T, T] }>();
  const boundsOf = (cond: Condition, context: MatchContext) => {
    let entry = cache.get(cond);
    if (!entry || entry.zone !== context.zone || entry.now !== context.now || context.now === undefined) {
      entry = { zone: context.zone, now: context.now, bounds: options.bounds(cond.value as V, context) };
      cache.set(cond, entry);
    }
    return entry.bounds;
  };
  return {
    ...kindBase(options),
    match(cond: Condition, value: unknown, context: MatchContext): boolean {
      if (cond.op === 'empty') return false;
      const point = options.read(value, context);
      if (point === null) return false;
      const [start, end] = boundsOf(cond, context);
      switch (cond.op) {
        case 'eq':
          return compare(point, start) >= 0 && compare(point, end) < 0;
        case 'gt':
          return compare(point, end) >= 0;
        case 'gte':
          return compare(point, start) >= 0;
        case 'lt':
          return compare(point, start) < 0;
        case 'lte':
          return compare(point, end) < 0;
        default:
          return false;
      }
    },
  };
}
