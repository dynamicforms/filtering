import type { EvaluatorOptions, Predicate } from '../../evaluate';
import type { Filtering } from '../../filtering';
import { defaultFiltering } from '../../index';
import type { FieldDefinition, FilterRecord } from '../../types';

export type { Predicate, ValueAccessor } from '../../evaluate';

export interface MatcherOptions extends EvaluatorOptions {
  /** The instance whose kinds match the conditions; default `defaultFiltering`. */
  filtering?: Filtering;
}

/**
 * A predicate for the rows `record` selects (§7.7, FLT-PLG-002). The record is validated against `fields` first; an
 * invalid record throws `FilteringError`. A `null` record selects every row.
 */
export function createMatcher(
  record: FilterRecord | null,
  fields: readonly FieldDefinition[],
  options: MatcherOptions = {},
): Predicate {
  const { filtering = defaultFiltering, ...evaluatorOptions } = options;
  return filtering.createEvaluator(record, fields, evaluatorOptions);
}

/** The rows `record` selects, in their order (FLT-PLG-002). A `null` record returns every row. */
export function filterRows<R>(
  record: FilterRecord | null,
  fields: readonly FieldDefinition[],
  rows: Iterable<R>,
  options: MatcherOptions = {},
): R[] {
  const matches = createMatcher(record, fields, options);
  return Array.from(rows).filter((row) => matches(row));
}
