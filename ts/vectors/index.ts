import { readdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';

import en from '../../dynamicforms_filtering/data/locales/en.json';
import sl from '../../dynamicforms_filtering/data/locales/sl.json';
import type { FilteringErrorObject } from '../errors';
import { createEvaluator, type EvaluatorOptions } from '../evaluate';
import { Filtering } from '../filtering';
import type { FieldDefinition, FilterRecord, Translate } from '../types';

/** One case of a vector file, ready to run. */
export interface VectorCase {
  /** Path of the file relative to the vectors directory, with `/` separators. */
  file: string;
  /** The directory of the file: `operands`, `format`, `parse`, `validate`, `match`, `describe` or `errors`. */
  group: string;
  name: string;
  /** The case is marked `memoryOnly` (FLT-VEC-006). */
  memoryOnly: boolean;
  /** Runs the case: null when it passes, else a message saying what differs. */
  run(): string | null;
}

export interface VectorFailure {
  file: string;
  name: string;
  message: string;
}

/** Executes a match case: the indices of the rows `record` selects. */
export type MatchExecutor = (
  record: FilterRecord,
  fields: readonly FieldDefinition[],
  rows: readonly unknown[],
  options: Pick<EvaluatorOptions, 'collation' | 'now'>,
) => number[];

export interface VectorOptions {
  /** The instance under test; default an instance with the built-in kinds only. */
  filtering?: Filtering;
  /** Messages merged over the shipped catalogues, by language (`{"en": {"app": {…}}}`). */
  messages?: Readonly<Record<string, object>>;
  /** The translator of a locale for `describe` and `errors` cases; default `catalogueTranslator`. */
  translator?: (locale: string) => Translate;
  /** Executes `match` cases; default the core evaluator. */
  match?: MatchExecutor;
  /** The moment relative values count from in `match` cases without `now`; default the current time. */
  now?: Date | number;
}

type Json = Record<string, unknown>;

const SHIPPED: Readonly<Record<string, object>> = { en, sl };

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function merge(target: Json, source: Json): Json {
  const result: Json = { ...target };
  for (const [key, value] of Object.entries(source)) {
    result[key] = isObject(value) && isObject(result[key]) ? merge(result[key] as Json, value) : value;
  }
  return result;
}

function lookup(messages: object | undefined, key: string): string | undefined {
  let node: unknown = messages;
  for (const part of key.split('.')) node = isObject(node) ? node[part] : undefined;
  return typeof node === 'string' ? node : undefined;
}

/**
 * A translator over the shipped catalogue merged with `messages`, for messages whose only syntax is `{name}`
 * interpolation: the message of the locale's language, else of `en`, else the key.
 */
export function catalogueTranslator(locale: string, messages: Readonly<Record<string, object>> = {}): Translate {
  const language = locale.split('-')[0].toLowerCase();
  const catalogue = (lang: string) => merge((SHIPPED[lang] ?? {}) as Json, (messages[lang] ?? {}) as Json);
  const primary = catalogue(language);
  const fallback = catalogue('en');
  return (key, params = {}) => {
    const message = lookup(primary, key) ?? lookup(fallback, key);
    if (message === undefined) return key;
    return message.replace(/\{\s*(\w+)\s*\}/gu, (_match, name: string) => String(params[name] ?? ''));
  };
}

/** Structural equality of JSON values (FLT-FMT-008). */
export function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((item, i) => jsonEqual(item, b[i]));
  if (isObject(a) && isObject(b)) {
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && jsonEqual(a[key], b[key]))
    );
  }
  return false;
}

const show = (value: unknown) => JSON.stringify(value);

function compare(label: string, actual: unknown, expected: unknown): string | null {
  return jsonEqual(actual, expected) ? null : `${label}: expected ${show(expected)}, got ${show(actual)}`;
}

function jsonFiles(directory: string): string[] {
  return readdirSync(directory, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.json'))
    .map((name) => name.split(sep).join('/'))
    .sort();
}

class CaseRunner {
  constructor(
    private readonly filtering: Filtering,
    private readonly namedFields: Readonly<Record<string, FieldDefinition[]>>,
    private readonly options: VectorOptions,
  ) {}

  fields(value: unknown): FieldDefinition[] {
    if (typeof value === 'string') {
      const fields = this.namedFields[value];
      if (!fields) throw new Error(`Field list ${value} is not in fields.json`);
      return fields;
    }
    if (Array.isArray(value)) return value as FieldDefinition[];
    throw new Error('The case has no field list');
  }

  translator(locale: string): Translate {
    return this.options.translator?.(locale) ?? catalogueTranslator(locale, this.options.messages);
  }

  /** The canonical value a kind reads from `text` as a plain operand; null when it declines. */
  operand(kind: string, locale: string, text: string, options: unknown, zone: string | null): unknown {
    const operandKind = this.filtering.kind(kind);
    if (!operandKind) throw new Error(`Operand kind ${kind} is not registered`);
    const field: FieldDefinition = { name: 'value', label: 'Value', kind, options: (options ?? {}) as Json };
    const node = operandKind.resolve(
      { operator: 'plain', operands: [text], text, position: 0 },
      field,
      this.filtering.kindContext(locale, zone),
    );
    return node && 'field' in node ? node.value : null;
  }

  record(entry: Json, fields: FieldDefinition[]): FilterRecord {
    if (entry.record !== undefined) return entry.record as FilterRecord;
    const result = this.filtering.parse(String(entry.text), {
      fields,
      locale: String(entry.locale),
      zone: (entry.zone as string | undefined) ?? null,
    });
    if (result.error) throw new Error(`parse failed: ${show(result.error)}`);
    return result.record;
  }

  run(group: string, entry: Json): string | null {
    const zone = (entry.zone as string | undefined) ?? null;
    const locale = String(entry.locale ?? 'en');
    switch (group) {
      case 'operands':
        return compare(
          'value',
          this.operand(String(entry.kind), locale, String(entry.text), entry.options, zone),
          entry.value,
        );
      case 'format': {
        const kind = String(entry.kind);
        const field: FieldDefinition = { name: 'value', label: 'Value', kind, options: (entry.options ?? {}) as Json };
        const text = this.filtering.format(kind, entry.value, locale, { zone, field });
        return (
          compare('format', text, entry.text) ??
          compare('parse', this.operand(kind, locale, String(entry.text), entry.options, zone), entry.value)
        );
      }
      case 'parse': {
        const result = this.filtering.parse(String(entry.text), { fields: this.fields(entry.fields), locale, zone });
        if (Object.hasOwn(entry, 'error')) return compare('error', result.error, entry.error);
        return compare('record', result.record, entry.record) ?? compare('error', result.error, null);
      }
      case 'validate':
        return compare('error', this.filtering.validate(entry.record, this.fields(entry.fields)), entry.error ?? null);
      case 'match': {
        const fields = this.fields(entry.fields);
        const record = this.record(entry, fields);
        const rows = entry.rows as unknown[];
        const collation = entry.collation as 'fold' | 'locale' | undefined;
        const now = typeof entry.now === 'string' ? Date.parse(entry.now) : this.options.now;
        const executor: MatchExecutor =
          this.options.match ??
          ((r, f, items, options) => {
            const predicate = createEvaluator(r, f, this.filtering, options);
            return items.flatMap((row, index) => (predicate(row) ? [index] : []));
          });
        return compare('rows', executor(record, fields, rows, { collation, now }), entry.expect);
      }
      case 'describe': {
        const fields = this.fields(entry.fields);
        const record = this.record(entry, fields);
        return compare('description', this.filtering.describe(record, fields, this.translator(locale)), entry.expect);
      }
      case 'errors':
        return compare(
          'text',
          this.filtering.errorText(entry.error as FilteringErrorObject, this.translator(locale)),
          entry.expect,
        );
      default:
        return `unknown vector group ${group}`;
    }
  }
}

/** The cases of every vector file under `directory` (FLT-VEC-008), against `options.filtering`. */
export function loadVectors(directory: string, options: VectorOptions = {}): VectorCase[] {
  const read = (file: string) => JSON.parse(readFileSync(join(directory, file), 'utf8')) as unknown;
  const files = jsonFiles(directory);
  const namedFields = files.includes('fields.json') ? (read('fields.json') as Record<string, FieldDefinition[]>) : {};
  const runner = new CaseRunner(options.filtering ?? new Filtering(), namedFields, options);
  return files
    .filter((file) => file.includes('/'))
    .flatMap((file) => {
      const group = file.split('/')[0];
      const content = read(file);
      const cases = isObject(content) && Array.isArray(content.cases) ? (content.cases as Json[]) : [];
      return cases.map((entry) => ({
        file,
        group,
        name: String(entry.name),
        memoryOnly: entry.memoryOnly === true,
        run: () => {
          try {
            return runner.run(group, entry);
          } catch (error) {
            return error instanceof Error ? error.message : String(error);
          }
        },
      }));
    });
}

/** Runs every case under `directory`; the failures, empty when all pass. */
export function runVectors(directory: string, options: VectorOptions = {}): VectorFailure[] {
  return loadVectors(directory, options).flatMap((vector) => {
    const message = vector.run();
    return message === null ? [] : [{ file: vector.file, name: vector.name, message }];
  });
}
