// Checks the shared test vectors in `tests/vectors/` against the file schema of `tests/vectors/README.md`. The Python
// suite runs the same checks; executing the cases against the implementation goes through the vector runner
// (FLT-VEC-008).
import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

const VECTORS = resolve(import.meta.dirname, 'vectors');

const ERROR_CODE = /^filtering\.[a-z][a-z0-9_]*$/u;
const FIELD_KEYS = new Set(['name', 'label', 'aliases', 'kind', 'search', 'options']);
const SECTIONS = ['describe', 'errors', 'format', 'match', 'operands', 'parse', 'validate'];

type Json = null | boolean | number | string | Fraction | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

/** A JSON number written with a fraction or an exponent. */
class Fraction {
  constructor(readonly source: string) {}
}

function load(file: string): Json {
  const reviver = (_key: string, value: unknown, context?: { source?: string }): unknown =>
    typeof value === 'number' && /[.eE]/u.test(context?.source ?? '') ? new Fraction(context?.source ?? '') : value;
  return JSON.parse(readFileSync(file, 'utf8'), reviver) as Json;
}

function allFiles(): string[] {
  return readdirSync(VECTORS, { recursive: true, encoding: 'utf8', withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(VECTORS, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort();
}

const vectorFiles = (): string[] => allFiles().filter((name) => name.endsWith('.json'));

function ensure(condition: unknown, where: string): void {
  if (!condition) throw new Error(where);
}

const isObject = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Fraction);
const isInt = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value);
const isString = (value: unknown): value is string => typeof value === 'string';
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/u;

/**
 * JSON pointers of the numbers with a fraction or an exponent outside `rows`, the `value` of `number` and `duration`
 * conditions and the seconds of relative values.
 */
function fractions(value: Json, path = ''): string[] {
  const found: string[] = [];
  const stack: [Json, string][] = [[value, path]];
  while (stack.length > 0) {
    const [item, pointer] = stack.pop()!;
    if (item instanceof Fraction) found.push(pointer);
    else if (Array.isArray(item)) item.forEach((child, index) => stack.push([child, `${pointer}/${index}`]));
    else if (isObject(item)) {
      const numericValue = (item.kind === 'number' || item.kind === 'duration') && 'op' in item;
      const relative = Object.keys(item).length === 1 && 'relative' in item;
      for (const [key, child] of Object.entries(item)) {
        if (key === 'rows' || (numericValue && key === 'value') || relative) continue;
        stack.push([child, `${pointer}/${key}`]);
      }
    }
  }
  return found.sort();
}

const FIELD_LISTS = load(join(VECTORS, 'fields.json'));

function checkField(field: Json, where: string): void {
  ensure(isObject(field), where);
  const definition = field as JsonObject;
  for (const key of Object.keys(definition)) ensure(FIELD_KEYS.has(key), `${where}: ${key}`);
  for (const key of ['name', 'label']) ensure(isString(definition[key]) && definition[key] !== '', `${where}: ${key}`);
  const kinds = Array.isArray(definition.kind) ? definition.kind : [definition.kind];
  ensure(kinds.length > 0 && kinds.every((kind) => isString(kind) && kind !== ''), `${where}: kind`);
  ensure(((definition.aliases ?? []) as Json[]).every(isString), `${where}: aliases`);
  ensure(typeof (definition.search ?? true) === 'boolean', `${where}: search`);
  ensure(isObject(definition.options ?? {}), `${where}: options`);
}

function checkFieldList(fields: Json, where: string): void {
  ensure(Array.isArray(fields) && fields.length > 0, where);
  const list = fields as Json[];
  list.forEach((field, index) => checkField(field, `${where}[${index}]`));
  const names = list.map((field) => (field as JsonObject).name);
  ensure(new Set(names).size === names.length, `${where}: duplicate names`);
}

function checkFieldsRef(fields: Json, where: string): void {
  if (isString(fields)) ensure(isObject(FIELD_LISTS) && Object.hasOwn(FIELD_LISTS, fields), `${where}: ${fields}`);
  else checkFieldList(fields, where);
}

function checkKeys(item: JsonObject, required: string[], optional: string[], where: string): void {
  for (const key of required) ensure(Object.hasOwn(item, key), `${where}: missing ${key}`);
  for (const key of Object.keys(item)) {
    ensure(required.includes(key) || optional.includes(key), `${where}: unknown ${key}`);
  }
}

function oneOf(item: JsonObject, keys: [string, string], where: string): string {
  const present = keys.filter((key) => Object.hasOwn(item, key));
  ensure(present.length === 1, `${where}: exactly one of ${keys.join(', ')}`);
  return present[0];
}

function strings(item: JsonObject, keys: string[], where: string): void {
  for (const key of keys) ensure(isString(item[key]), `${where}: ${key}`);
}

function checkError(error: Json, where: string, required: { position?: boolean; path?: boolean } = {}): void {
  ensure(isObject(error), where);
  const object = error as JsonObject;
  checkKeys(object, ['code', 'params'], ['position', 'path'], where);
  ensure(isString(object.code) && ERROR_CODE.test(object.code), `${where}: code`);
  ensure(isObject(object.params), `${where}: params`);
  if (required.position || Object.hasOwn(object, 'position')) {
    ensure(isInt(object.position) && object.position >= 0, `${where}: position`);
  }
  if (required.path || Object.hasOwn(object, 'path')) {
    ensure(isString(object.path) && (object.path === '' || object.path.startsWith('/')), `${where}: path`);
  }
}

function checkTerm(term: Json, where: string): void {
  ensure(isObject(term), where);
  const object = term as JsonObject;
  checkKeys(object, ['text', 'position', 'fields'], ['negated'], where);
  ensure(isString(object.text), `${where}: text`);
  ensure(isInt(object.position) && object.position >= 0, `${where}: position`);
  ensure(object.fields === null || (Array.isArray(object.fields) && object.fields.every(isString)), `${where}: fields`);
  ensure(!Object.hasOwn(object, 'negated') || object.negated === true, `${where}: negated`);
}

function checkNode(root: Json, rootWhere: string): void {
  const stack: [Json, string][] = [[root, rootWhere]];
  while (stack.length > 0) {
    const [node, where] = stack.pop()!;
    checkOneNode(node, where, (child, childWhere) => stack.push([child, childWhere]));
  }
}

function checkOneNode(node: Json, where: string, visit: (child: Json, where: string) => void): void {
  ensure(isObject(node), where);
  const object = node as JsonObject;
  if (Object.hasOwn(object, 'field')) {
    checkKeys(object, ['field', 'kind', 'op'], ['value'], where);
    for (const key of ['field', 'kind', 'op']) ensure(isString(object[key]) && object[key] !== '', `${where}: ${key}`);
    ensure(Object.hasOwn(object, 'value') === (object.op !== 'empty'), `${where}: value`);
    return;
  }
  if (Object.hasOwn(object, 'not')) {
    checkKeys(object, ['not'], [], where);
    visit(object.not, `${where}/not`);
    return;
  }
  const group = Object.hasOwn(object, 'all') ? 'all' : 'any';
  checkKeys(object, [group], ['term'], where);
  ensure(Array.isArray(object[group]), `${where}/${group}`);
  (object[group] as Json[]).forEach((child, index) => visit(child, `${where}/${group}/${index}`));
  if (Object.hasOwn(object, 'term')) checkTerm(object.term, `${where}/term`);
}

function checkRecord(record: Json, where: string): void {
  ensure(isObject(record), where);
  const object = record as JsonObject;
  checkKeys(object, ['version', 'locale', 'where'], ['zone'], where);
  ensure(object.version === 1, `${where}: version`);
  for (const key of ['locale', 'zone']) {
    const value = object[key] ?? 'UTC';
    ensure(isString(value) && value !== '', `${where}: ${key}`);
  }
  if (object.where !== null) checkNode(object.where, `${where}/where`);
}

const CHECKS: Record<string, (item: JsonObject, where: string) => void> = {
  describe(item, where) {
    checkKeys(item, ['name', 'fields', 'locale', 'expect'], ['record', 'text'], where);
    checkFieldsRef(item.fields, where);
    strings(item, ['locale', 'expect'], where);
    if (oneOf(item, ['record', 'text'], where) === 'record') checkRecord(item.record, where);
    else strings(item, ['text'], where);
  },
  errors(item, where) {
    checkKeys(item, ['name', 'locale', 'error', 'expect'], [], where);
    strings(item, ['locale', 'expect'], where);
    checkError(item.error, where);
  },
  format(item, where) {
    checkKeys(item, ['name', 'kind', 'locale', 'value', 'text'], [], where);
    strings(item, ['kind', 'locale', 'text'], where);
    ensure(item.value !== null, `${where}: value`);
  },
  match(item, where) {
    const optional = ['record', 'text', 'locale', 'zone', 'collation', 'memoryOnly', 'now'];
    checkKeys(item, ['name', 'fields', 'rows', 'expect'], optional, where);
    checkFieldsRef(item.fields, where);
    if (oneOf(item, ['record', 'text'], where) === 'record') {
      ensure(!Object.hasOwn(item, 'locale') && !Object.hasOwn(item, 'zone'), `${where}: locale or zone with a record`);
      checkRecord(item.record, where);
    } else {
      strings(item, ['text', 'locale'], where);
      ensure(isString(item.zone ?? 'UTC'), `${where}: zone`);
    }
    ensure(Array.isArray(item.rows), `${where}: rows`);
    const expected = item.expect;
    ensure(Array.isArray(expected) && expected.every(isInt), `${where}: expect`);
    const indices = expected as number[];
    const rows = item.rows as Json[];
    ensure(
      indices.every(
        (index, position) => index >= 0 && index < rows.length && (position === 0 || index > indices[position - 1]),
      ),
      `${where}: expect must be ascending row indices`,
    );
    ensure(['fold', 'locale'].includes(String(item.collation ?? 'locale')), `${where}: collation`);
    ensure((item.memoryOnly ?? true) === true, `${where}: memoryOnly`);
    ensure(
      item.now === undefined || (isString(item.now) && INSTANT.test(item.now) && !Number.isNaN(Date.parse(item.now))),
      `${where}: now`,
    );
  },
  operands(item, where) {
    checkKeys(item, ['name', 'kind', 'locale', 'text', 'value'], ['options'], where);
    strings(item, ['kind', 'locale', 'text'], where);
    ensure(isObject(item.options ?? {}), `${where}: options`);
  },
  parse(item, where) {
    checkKeys(item, ['name', 'text', 'locale', 'fields'], ['zone', 'record', 'error'], where);
    strings(item, ['text', 'locale'], where);
    ensure(isString(item.zone ?? 'UTC'), `${where}: zone`);
    checkFieldsRef(item.fields, where);
    if (oneOf(item, ['record', 'error'], where) === 'record') {
      checkRecord(item.record, where);
    } else {
      // The zone is an option of parse, not text: its error has no position.
      checkError(item.error, where, { position: (item.error as JsonObject).code !== 'filtering.unknown_zone' });
      ensure(!Object.hasOwn(item.error as JsonObject, 'path'), `${where}: path in a parse error`);
    }
  },
  validate(item, where) {
    checkKeys(item, ['name', 'fields', 'record', 'error'], [], where);
    checkFieldsRef(item.fields, where);
    if (item.error !== null) {
      checkError(item.error, where, { path: true });
      ensure(!Object.hasOwn(item.error as JsonObject, 'position'), `${where}: position in a record error`);
    }
  },
};

describe('vectors', () => {
  it('holds only JSON files and their schema', () => {
    expect(allFiles().filter((name) => !name.endsWith('.json'))).toEqual(['README.md']);
    const sections = new Set(
      vectorFiles()
        .filter((name) => name.includes('/'))
        .map((name) => dirname(name)),
    );
    expect([...sections].sort()).toEqual(SECTIONS);
  });

  it('has named field lists in fields.json', () => {
    ensure(isObject(FIELD_LISTS), 'fields.json');
    for (const [name, fields] of Object.entries(FIELD_LISTS as JsonObject))
      checkFieldList(fields, `fields.json/${name}`);
  });

  it.each(vectorFiles())('%s has the schema of its section', (name) => {
    const data = load(join(VECTORS, name));
    expect(fractions(data)).toEqual([]);
    if (name === 'fields.json') return;
    ensure(isObject(data) && Object.keys(data).join() === 'cases', `${name}: an object with cases`);
    const cases = (data as JsonObject).cases;
    ensure(Array.isArray(cases) && cases.length > 0, `${name}: cases`);
    const names = (cases as Json[]).map((item) => (isObject(item) ? item.name : null));
    ensure(
      names.every((caseName) => isString(caseName) && caseName !== ''),
      `${name}: case names`,
    );
    expect(names.filter((caseName, index) => names.indexOf(caseName) !== index)).toEqual([]);
    const check = CHECKS[basename(dirname(name))];
    for (const item of cases as JsonObject[]) check(item, `${name}: ${String(item.name)}`);
  });
});
