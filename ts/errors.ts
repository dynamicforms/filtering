export const ERROR_NAMESPACE = 'filtering';

/** The error codes of FLT-ERR-004, without the namespace. */
export const ERROR_CODES = [
  'unterminated_quote',
  'invalid_regex',
  'missing_operand',
  'empty_range',
  'empty_value',
  'empty_negation',
  'unsupported_operator',
  'invalid_value',
  'invalid_record',
  'unsupported_version',
  'unknown_field',
  'unsupported_kind',
  'zone_required',
  'unknown_zone',
  'too_long',
  'too_complex',
  'collation_unavailable',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** An error in filter text (`position`) or in a record (`path`, a JSON Pointer). */
export interface FilteringErrorObject {
  code: string;
  position?: number;
  path?: string;
  params: Record<string, unknown>;
}

export interface ErrorLocation {
  position?: number;
  path?: string;
}

/** The error object `filtering.<code>` with the keys in the order code, position, path, params. */
export function filteringError(
  code: ErrorCode,
  params: Record<string, unknown> = {},
  location: ErrorLocation = {},
): FilteringErrorObject {
  const error: FilteringErrorObject = { code: `${ERROR_NAMESPACE}.${code}` } as FilteringErrorObject;
  if (location.position !== undefined) error.position = location.position;
  if (location.path !== undefined) error.path = location.path;
  error.params = params;
  return error;
}

/** `error` with `location` added, keys kept in order. */
export function locatedError(error: FilteringErrorObject, location: ErrorLocation): FilteringErrorObject {
  const { code, params } = error;
  const result = { code } as FilteringErrorObject;
  const position = location.position ?? error.position;
  const path = location.path ?? error.path;
  if (position !== undefined) result.position = position;
  if (path !== undefined) result.path = path;
  result.params = params;
  return result;
}

/** Thrown by executors and evaluators for a record that does not validate. */
export class FilteringError extends Error {
  constructor(readonly error: FilteringErrorObject) {
    super(error.code);
    this.name = 'FilteringError';
  }
}
