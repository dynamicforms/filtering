import { filteringError, locatedError, type FilteringErrorObject } from './errors';
import type { Filtering } from './filtering';
import { needsRelativeZone } from './kinds/relative';
import { isWellFormedTag } from './locale';
import type { Condition, FieldDefinition, FilterNode, FilterRecord, KindContext, TermAnnotation } from './types';
import { isKnownZone } from './zone';

/** Built-in record operators other than `empty`: their conditions carry a value (FLT-FMT-005). */
const VALUE_OPERATORS = new Set(['contains', 'eq', 'gt', 'gte', 'lt', 'lte', 'regex', 'in']);

const ROOT_KEYS = ['version', 'locale', 'zone', 'where'];
const CONDITION_KEYS = ['field', 'kind', 'op', 'value'];
const TERM_KEYS = ['text', 'position', 'fields', 'negated'];
const TERM_REQUIRED = ['text', 'position', 'fields'];

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null;
}

/** Whether `value` is a JSON value; iterative, so the depth of `value` is not bounded by the call stack. */
function isJson(value: unknown): boolean {
  const pending = [value];
  while (pending.length) {
    const item = pending.pop();
    if (item === null || typeof item === 'string' || typeof item === 'boolean') continue;
    if (typeof item === 'number') {
      if (!Number.isFinite(item)) return false;
    } else if (Array.isArray(item) || isObject(item)) {
      for (const child of Object.values(item)) pending.push(child);
    } else return false;
  }
  return true;
}

const pointer = (path: string, key: string | number) =>
  `${path}/${String(key).replace(/~/gu, '~0').replace(/\//gu, '~1')}`;

const isNonEmptyString = (value: unknown) => typeof value === 'string' && value.length > 0;

/** Number of conditions in `node`. */
export function countConditions(node: FilterNode): number {
  if ('field' in node) return 1;
  if ('not' in node) return countConditions(node.not);
  return ('all' in node ? node.all : node.any).reduce((total, child) => total + countConditions(child), 0);
}

/** Group levels of `node`: 0 for a condition, 1 + the deepest child for a group. */
export function nodeDepth(node: FilterNode): number {
  if ('field' in node) return 0;
  if ('not' in node) return 1 + nodeDepth(node.not);
  return 1 + Math.max(0, ...('all' in node ? node.all : node.any).map(nodeDepth));
}

class Invalid extends Error {
  constructor(readonly path: string) {
    super('invalid_record');
  }
}

function checkKeys(object: JsonObject, allowed: readonly string[], required: readonly string[], path: string) {
  if (Object.keys(object).some((key) => !allowed.includes(key))) throw new Invalid(path);
  if (required.some((key) => !Object.hasOwn(object, key))) throw new Invalid(path);
}

/** Whether `term` is a term annotation of §2.2. */
function isTerm(term: unknown): boolean {
  if (!isObject(term)) return false;
  if (Object.keys(term).some((key) => !TERM_KEYS.includes(key))) return false;
  if (TERM_REQUIRED.some((key) => !Object.hasOwn(term, key))) return false;
  if (typeof term.text !== 'string') return false;
  if (!Number.isSafeInteger(term.position) || (term.position as number) < 0) return false;
  const fields = term.fields;
  if (fields !== null && !(Array.isArray(fields) && fields.every((name) => typeof name === 'string'))) return false;
  return !Object.hasOwn(term, 'negated') || term.negated === true;
}

/**
 * Checks the node at `path` and then its children in pre-order; a fault in a node's own keys or key types is reported
 * at its path. Iterative, so the depth of the record is not bounded by the call stack.
 */
function checkNode(root: unknown, rootPath: string) {
  const pending: [unknown, string][] = [[root, rootPath]];
  while (pending.length) {
    const [node, path] = pending.pop()!;
    if (!isObject(node)) throw new Invalid(path);
    const group = (['all', 'any'] as const).find((key) => Object.hasOwn(node, key));
    if (group) {
      checkKeys(node, [group, 'term'], [group], path);
      const children = node[group];
      if (!Array.isArray(children)) throw new Invalid(path);
      if (Object.hasOwn(node, 'term') && !isTerm(node.term)) throw new Invalid(path);
      for (let index = children.length - 1; index >= 0; index--) {
        pending.push([children[index], pointer(pointer(path, group), index)]);
      }
    } else if (Object.hasOwn(node, 'not')) {
      checkKeys(node, ['not'], ['not'], path);
      pending.push([node.not, pointer(path, 'not')]);
    } else {
      checkKeys(node, CONDITION_KEYS, ['field', 'kind', 'op'], path);
      if (!['field', 'kind', 'op'].every((key) => isNonEmptyString(node[key]))) throw new Invalid(path);
      if (Object.hasOwn(node, 'value') && !isJson(node.value)) throw new Invalid(path);
    }
  }
}

/** The `invalid_record` error of the first structural fault (§2.2, FLT-FMT-001, FLT-FMT-003, FLT-FMT-010). */
function checkStructure(record: JsonObject): FilteringErrorObject | null {
  try {
    checkKeys(record, ROOT_KEYS, ['version', 'locale', 'where'], '');
    if (record.version !== 1) throw new Invalid('/version');
    if (!isNonEmptyString(record.locale) || !isWellFormedTag(record.locale as string)) throw new Invalid('/locale');
    if (Object.hasOwn(record, 'zone') && !isNonEmptyString(record.zone)) throw new Invalid('/zone');
    if (record.where !== null) checkNode(record.where, '/where');
    return null;
  } catch (error) {
    if (error instanceof Invalid) return filteringError('invalid_record', {}, { path: error.path });
    throw error;
  }
}

class Refused extends Error {
  constructor(readonly error: FilteringErrorObject) {
    super(error.code);
  }
}

/** The first error of `record` against `fields` in document order (FLT-ERR-003), or null. */
export function validateRecord(
  record: unknown,
  fields: readonly FieldDefinition[],
  filtering: Filtering,
): FilteringErrorObject | null {
  if (!isObject(record)) return filteringError('invalid_record', {}, { path: '' });
  if (Number.isSafeInteger(record.version) && record.version !== 1) {
    return filteringError('unsupported_version', { version: record.version }, { path: '/version' });
  }
  const structural = checkStructure(record);
  if (structural) return structural;
  const valid = record as unknown as FilterRecord;
  if (valid.zone !== undefined && !isKnownZone(valid.zone)) {
    return filteringError('unknown_zone', { zone: valid.zone }, { path: '/zone' });
  }
  if (valid.where === null) return null;

  const byName = new Map(fields.map((field) => [field.name, field]));
  const context: KindContext = {
    locale: valid.locale,
    conventions: filtering.conventions(valid.locale),
    zone: valid.zone ?? null,
    filtering,
  };
  const { limits } = filtering;
  let conditions = 0;

  const refuse = (error: FilteringErrorObject, path: string): never => {
    throw new Refused(locatedError(error, { path }));
  };

  const visitCondition = (condition: Condition, path: string) => {
    conditions++;
    if (conditions > limits.conditions) refuse(filteringError('too_complex', { limit: limits.conditions }), path);
    const field = byName.get(condition.field);
    if (!field) return refuse(filteringError('unknown_field', { field: condition.field }), pointer(path, 'field'));
    const kindNames = typeof field.kind === 'string' ? [field.kind] : field.kind;
    const kind = kindNames.includes(condition.kind) ? filtering.kind(condition.kind) : undefined;
    if (!kind) {
      return refuse(
        filteringError('unsupported_kind', { kind: condition.kind, field: field.label }),
        pointer(path, 'kind'),
      );
    }
    if (!kind.operators.includes(condition.op)) {
      refuse(
        filteringError('unsupported_operator', { operator: condition.op, field: field.label }),
        pointer(path, 'op'),
      );
    }
    const hasValue = Object.hasOwn(condition, 'value');
    if ((condition.op === 'empty' && hasValue) || (VALUE_OPERATORS.has(condition.op) && !hasValue)) {
      refuse(filteringError('invalid_record'), path);
    }
    const error = kind.validate(condition, field, context);
    if (error) refuse(error, pointer(path, 'value'));
    if (context.zone === null && kind.needsZone) refuse(filteringError('zone_required'), pointer(path, 'kind'));
    if (context.zone === null && needsRelativeZone(condition)) {
      refuse(filteringError('zone_required'), pointer(path, 'value'));
    }
  };

  /** Visits the nodes in pre-order; a group deeper than `limits.depth` is refused before its children. */
  const visit = (root: FilterNode) => {
    const pending: [FilterNode, string, number][] = [[root, '/where', 0]];
    while (pending.length) {
      const [node, path, depth] = pending.pop()!;
      if ('field' in node) {
        visitCondition(node, path);
        continue;
      }
      if (depth + 1 > limits.depth) refuse(filteringError('too_complex', { limit: limits.depth }), path);
      if ('not' in node) {
        pending.push([node.not, pointer(path, 'not'), depth + 1]);
        continue;
      }
      const key = 'all' in node ? 'all' : 'any';
      const children = 'all' in node ? node.all : node.any;
      for (let index = children.length - 1; index >= 0; index--) {
        pending.push([children[index]!, pointer(pointer(path, key), index), depth + 1]);
      }
    }
  };

  try {
    visit(valid.where);
    return null;
  } catch (error) {
    if (error instanceof Refused) return error.error;
    throw error;
  }
}

function canonicalTerm(term: TermAnnotation): TermAnnotation {
  const result: TermAnnotation = { text: term.text, position: term.position, fields: term.fields };
  if (term.negated) result.negated = true;
  return result;
}

function canonicalNode(node: FilterNode): FilterNode {
  if ('field' in node) {
    const result: Condition = { field: node.field, kind: node.kind, op: node.op };
    if (Object.hasOwn(node, 'value')) result.value = node.value;
    return result;
  }
  if ('not' in node) return { not: canonicalNode(node.not) };
  const group = 'all' in node ? { all: node.all.map(canonicalNode) } : { any: node.any.map(canonicalNode) };
  return node.term ? { ...group, term: canonicalTerm(node.term) } : group;
}

/** `record` with the key order of FLT-FMT-007 and without a `null` zone. */
export function canonicalRecord(record: FilterRecord): FilterRecord {
  const result = { version: record.version, locale: record.locale } as FilterRecord;
  if (record.zone !== undefined && record.zone !== null) result.zone = record.zone;
  result.where = record.where === null ? null : canonicalNode(record.where);
  return result;
}

/** The byte form of FLT-FMT-007. */
export function stringifyRecord(record: FilterRecord): string {
  return JSON.stringify(canonicalRecord(record));
}
