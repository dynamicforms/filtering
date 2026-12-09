import type { FilteringErrorObject } from './errors';
import type { EvaluatorOptions, Predicate } from './evaluate';
import { Filtering, type FormatOptions } from './filtering';
import type {
  FieldDefinition,
  FilterRecord,
  HelpSection,
  LocaleConventions,
  ParseOptions,
  ParseResult,
  Translate,
} from './types';

export { VERSION } from './version';

export { datePeriodDays, formatDatePeriod, parseDatePeriod } from './calendar';
export type { DayPeriod } from './calendar';
export { ERROR_CODES, ERROR_NAMESPACE, FilteringError, filteringError } from './errors';
export type { ErrorCode, ErrorLocation, FilteringErrorObject } from './errors';
export { matchCondition, ownProperty, resolveCollation } from './evaluate';
export type { EvaluatorOptions, Predicate, ValueAccessor } from './evaluate';
export { BUILT_IN_SYNTAX, createFiltering, DEFAULT_LIMITS, Filtering } from './filtering';
export type { FilteringOptions, FormatOptions } from './filtering';
export {
  builtInKinds,
  choiceCode,
  choiceKind,
  choicesOf,
  condition,
  dateKind,
  datetimeKind,
  decimalOf,
  durationKind,
  foldsDiacritics,
  formatDuration,
  formatNumber,
  formatRelative,
  formatTime,
  isCanonicalNumber,
  isNumberValue,
  isRelative,
  matchText,
  matchTextAlternative,
  numberKind,
  parseDuration,
  parseNumber,
  parseRelative,
  parseTime,
  periodKind,
  rangeNode,
  scalarKind,
  textKind,
  timeBounds,
  timeKind,
} from './kinds';
export type { PeriodKindOptions, RelativeValue, ScalarKindOptions } from './kinds';
export { canonicalTag, CLDR_VERSION, isWellFormedTag } from './locale';
export { kindsOf } from './parse';
export { canonicalRecord, countConditions, nodeDepth, stringifyRecord } from './record';
export { compileRegex, isPortableRegex, translateRegex } from './regex';
export { readDays, readDurationSeconds, readInstant, readTimeOfDay } from './row-values';
export type * from './types';
export { compareCodePoints, fold, foldCollation, foldMarks, localeCollation, unaccent } from './unicode';
export { isKnownZone, runtimeZone, wallClock, wallClockToInstant, zoneOffset } from './zone';

/** The instance with the built-in kinds that the module-level functions use (FLT-EXT-001). */
export const defaultFiltering = new Filtering();

/** The record of a filter text (FLT-TXT-001). */
export function parse(text: string, options: ParseOptions): ParseResult {
  return defaultFiltering.parse(text, options);
}

/** The first error of `record` against `fields`, or null (FLT-ERR-003). */
export function validate(record: unknown, fields: readonly FieldDefinition[]): FilteringErrorObject | null {
  return defaultFiltering.validate(record, fields);
}

/** The description of `record` in the language of `t` (FLT-DSC-001). */
export function describe(record: FilterRecord, fields: readonly FieldDefinition[], t: Translate): string {
  return defaultFiltering.describe(record, fields, t);
}

/** The text of an error (FLT-DSC-007). */
export function errorText(error: FilteringErrorObject, t: Translate): string {
  return defaultFiltering.errorText(error, t);
}

/** Help sections for `fields` (FLT-DSC-009). */
export function help(fields: readonly FieldDefinition[], t: Translate): HelpSection[] {
  return defaultFiltering.help(fields, t);
}

/** Help for `fields` as HTML (FLT-DSC-009). */
export function helpHtml(fields: readonly FieldDefinition[], t: Translate): string {
  return defaultFiltering.helpHtml(fields, t);
}

/** A canonical value of `kind` as a text form of `locale` (FLT-DSC-006). */
export function format(kind: string, value: unknown, locale: string, options?: FormatOptions): string {
  return defaultFiltering.format(kind, value, locale, options);
}

/** Conventions of `locale` (FLT-LOC-002). */
export function conventions(locale: string): LocaleConventions {
  return defaultFiltering.conventions(locale);
}

/** A predicate for the rows `record` selects, with the default instance (§7.7). */
export function createEvaluator(
  record: FilterRecord | null,
  fields: readonly FieldDefinition[],
  options?: EvaluatorOptions,
): Predicate {
  return defaultFiltering.createEvaluator(record, fields, options);
}
