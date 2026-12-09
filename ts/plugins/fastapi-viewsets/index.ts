import { stringifyRecord } from '../../record';
import type { FilterRecord, ParseResult } from '../../types';

/**
 * The query parameter of a viewset list filtered by `filtering_params`: `filter` is the record as JSON. A type alias,
 * so it is assignable to the index signature of fastapi-viewsets' `ListParams`.
 */
export type FilterParams = { filter?: string };

function isParseResult(value: FilterRecord | ParseResult): value is ParseResult {
  return 'error' in value && 'record' in value;
}

/**
 * The `filter` query parameter of a parse result or record (FLT-PLG-022), to spread into the parameters of a
 * fastapi-viewsets list call. A parse result with an error, a record with `where: null`, `null` and `undefined` give
 * `{}`: the list is not filtered.
 */
export function filterParams(result: FilterRecord | ParseResult | null | undefined): FilterParams {
  if (result === null || result === undefined) return {};
  const record = isParseResult(result) ? result.record : result;
  if (record === null || record.where === null) return {};
  return { filter: stringifyRecord(record) };
}
