import { FilteringError } from './errors';
import type { Filtering } from './filtering';
import type { Collation, Condition, FieldDefinition, FilterNode, FilterRecord, MatchContext } from './types';
import { foldCollation, localeCollation } from './unicode';

/** Reads a field's row value; `undefined` means missing. */
export type ValueAccessor = (row: unknown, field: FieldDefinition) => unknown;

export interface EvaluatorOptions {
  /** Field accessor (FLT-MCH-002); default: the row's own property of the field's name. */
  value?: ValueAccessor;
  /** `locale` (default), `fold` or an own collation (FLT-MCH-008). */
  collation?: 'fold' | 'locale' | Collation;
  /** The moment relative values count from (§2.3); default the time the predicate is created. */
  now?: Date | number;
}

export type Predicate = (row: unknown) => boolean;

/** The row's own property `field.name`; `undefined` (missing) for anything else (FLT-MCH-002). */
export function ownProperty(row: unknown, field: FieldDefinition): unknown {
  if (typeof row !== 'object' || row === null || !Object.hasOwn(row, field.name)) return undefined;
  return (row as Record<string, unknown>)[field.name];
}

/** The collation named by `collation` for `locale`. */
export function resolveCollation(collation: EvaluatorOptions['collation'], locale: string): Collation {
  if (collation === undefined || collation === 'locale') return localeCollation(locale);
  if (collation === 'fold') return foldCollation(locale);
  return collation;
}

/** Whether a condition with `kind` holds for one row value that is not a list (FLT-MCH-003, FLT-MCH-016). */
function holdsForValue(condition: Condition, value: unknown, context: MatchContext, filtering: Filtering): boolean {
  if (value === null || value === undefined) return condition.op === 'empty';
  if (Array.isArray(value)) return false;
  return filtering.kind(condition.kind)!.match(condition, value, context);
}

/**
 * Whether `condition` holds for a row value (FLT-MCH-003, FLT-MCH-004, FLT-MCH-016): `empty` for a null, missing or
 * empty list value; a list element by element; otherwise the kind's `match`.
 */
export function matchCondition(
  condition: Condition,
  value: unknown,
  context: MatchContext,
  filtering: Filtering,
): boolean {
  if (Array.isArray(value)) {
    if (!value.length) return condition.op === 'empty';
    return value.some((element) => holdsForValue(condition, element, context, filtering));
  }
  return holdsForValue(condition, value, context, filtering);
}

/**
 * A predicate for the rows `record` selects (SPEC §5.4). The record is validated first; an invalid record throws
 * `FilteringError`.
 */
export function createEvaluator(
  record: FilterRecord | null,
  fields: readonly FieldDefinition[],
  filtering: Filtering,
  options: EvaluatorOptions = {},
): Predicate {
  if (record === null) return () => true;
  const error = filtering.validate(record, fields);
  if (error) throw new FilteringError(error);
  const { where } = record;
  if (where === null) return () => true;

  const accessor = options.value ?? ownProperty;
  const collation = resolveCollation(options.collation, record.locale);
  const byName = new Map(fields.map((field) => [field.name, field]));
  const base = {
    locale: record.locale,
    conventions: filtering.conventions(record.locale),
    zone: record.zone ?? null,
    filtering,
    collation,
    now: options.now === undefined ? Date.now() : Math.floor(Number(options.now)),
  };
  const contexts = new Map<string, MatchContext>();
  const contextOf = (field: FieldDefinition) => {
    let context = contexts.get(field.name);
    if (!context) {
      context = { ...base, field };
      contexts.set(field.name, context);
    }
    return context;
  };

  const compile = (node: FilterNode): Predicate => {
    if ('field' in node) {
      const field = byName.get(node.field)!;
      const context = contextOf(field);
      return (row) => matchCondition(node, accessor(row, field), context, filtering);
    }
    if ('not' in node) {
      const child = compile(node.not);
      return (row) => !child(row);
    }
    if ('all' in node) {
      const children = node.all.map(compile);
      return (row) => children.every((child) => child(row));
    }
    const children = node.any.map(compile);
    return (row) => children.some((child) => child(row));
  };
  return compile(where);
}
