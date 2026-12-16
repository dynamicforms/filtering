import { stringifyRecord } from '../../record';
import type { FieldDefinition, FilterRecord, ParseResult } from '../../types';

/**
 * The query parameter of a viewset list filtered by `filtering_params`: `filter` is the record as JSON. A type alias,
 * so it is assignable to the index signature of fastapi-viewsets' `ListParams`.
 */
export type FilterParams = { filter?: string };

function isParseResult(value: FilterRecord | ParseResult): value is ParseResult {
  return 'error' in value && 'record' in value;
}

/**
 * The `filter` query parameter of a parse result or record, to spread into the parameters of a
 * fastapi-viewsets list call. A parse result with an error, a record with `where: null`, `null` and `undefined` give
 * `{}`: the list is not filtered.
 */
export function filterParams(result: FilterRecord | ParseResult | null | undefined): FilterParams {
  if (result === null || result === undefined) return {};
  const record = isParseResult(result) ? result.record : result;
  if (record === null || record.where === null) return {};
  return { filter: stringifyRecord(record) };
}

/** One field of the `x-filtering-fields` extension that `filtering_params` writes on the schema of `filter`. */
export interface SchemaField {
  name: string;
  kind: string | readonly string[];
  search?: boolean;
  options?: Readonly<Record<string, unknown>>;
  /** The codes of a `choice` field. */
  choices?: readonly string[];
}

/** The schema of the `filter` parameter, or the parameter object that holds it as `schema`. */
export type FilterParamSchema =
  { 'x-filtering-fields'?: readonly SchemaField[] } | { schema?: { 'x-filtering-fields'?: readonly SchemaField[] } };

/** The parts of an OpenAPI document `filterParamOf` reads. */
export interface OpenApiDocument {
  paths?: Readonly<Record<string, unknown>>;
}

/** The texts `fieldsFromSchema` adds to the fields of the schema, in the language the fields are parsed in. */
export interface SchemaFieldTexts {
  /** The label of a field. */
  label: (name: string) => string;
  /** The label of a choice code; default the code. */
  choiceLabel?: (name: string, code: string) => string;
  /** Further prefixes of a field; default none. */
  aliases?: (name: string) => readonly string[] | null | undefined;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function schemaFieldsOf(schema: unknown): unknown[] | undefined {
  if (!isObject(schema)) return undefined;
  const holder = isObject(schema.schema) ? schema.schema : schema;
  const fields = holder['x-filtering-fields'];
  return Array.isArray(fields) ? fields : undefined;
}

/**
 * The `filter` query parameter of the GET operation in an OpenAPI document (a viewset's `/schema` or the
 * application's `openapi.json`) whose schema carries `x-filtering-fields`. The paths of the document are not read, so
 * a router prefix does not matter. Throws `Error` when no operation or more than one has such a parameter.
 */
export function filterParamOf(document: OpenApiDocument): FilterParamSchema {
  const found: { path: string; parameter: FilterParamSchema }[] = [];
  for (const [path, item] of Object.entries(document?.paths ?? {})) {
    const parameters = isObject(item) && isObject(item.get) ? item.get.parameters : undefined;
    if (!Array.isArray(parameters)) continue;
    for (const parameter of parameters as unknown[]) {
      if (isObject(parameter) && parameter.name === 'filter' && parameter.in === 'query' && schemaFieldsOf(parameter)) {
        found.push({ path, parameter: parameter as FilterParamSchema });
      }
    }
  }
  if (found.length === 1) return found[0].parameter;
  if (!found.length) throw new Error('The document has no GET operation with a filtering_params filter parameter');
  throw new Error(
    `The document has several filtering_params filter parameters: ${found.map((f) => f.path).join(', ')}`,
  );
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function checkedSchemaField(value: unknown, index: number): SchemaField {
  if (!isObject(value) || !isText(value.name)) {
    throw new Error(`x-filtering-fields: entry ${index} has no name`);
  }
  const { name, kind, search, options, choices } = value;
  const invalid = (member: string): Error => new Error(`x-filtering-fields: field ${name} has an invalid ${member}`);
  if (!isText(kind) && !(Array.isArray(kind) && kind.length && kind.every(isText))) throw invalid('kind');
  if (search !== undefined && typeof search !== 'boolean') throw invalid('search');
  if (options !== undefined && !isObject(options)) throw invalid('options');
  if (choices !== undefined && !(Array.isArray(choices) && choices.every((code) => typeof code === 'string'))) {
    throw invalid('choices');
  }
  return value as unknown as SchemaField;
}

/**
 * Field definitions from the `filter` parameter of a viewset built with `filtering_params`: name, kinds, `search`,
 * options and choice codes from its `x-filtering-fields`, labels, choice labels and aliases from `texts`. A key at its
 * default (`search: true`, no options, no aliases) is left out. Throws `Error` naming the field for a schema without
 * `x-filtering-fields`, an entry that is not a field of `filtering_params`, a label that is not a non-empty string, a
 * choice label that is not a string and aliases that are not an array of non-empty strings.
 */
export function fieldsFromSchema(schema: FilterParamSchema, texts: SchemaFieldTexts): FieldDefinition[] {
  const entries = schemaFieldsOf(schema);
  if (!entries) throw new Error('The schema has no x-filtering-fields: not a filtering_params filter');
  return entries.map((entry, index) => {
    const field = checkedSchemaField(entry, index);
    const label = texts.label(field.name);
    if (!isText(label)) throw new Error(`Field ${field.name}: label() did not return a non-empty string`);
    const definition: FieldDefinition = { name: field.name, label, kind: field.kind };
    const aliases = texts.aliases?.(field.name);
    if (aliases !== null && aliases !== undefined) {
      if (!Array.isArray(aliases) || !aliases.every(isText)) {
        throw new Error(`Field ${field.name}: aliases() did not return an array of non-empty strings`);
      }
      if (aliases.length > 0) definition.aliases = aliases;
    }
    if (field.search === false) definition.search = false;
    const options: Record<string, unknown> = { ...field.options };
    if (field.choices) {
      options.choices = field.choices.map((code) => {
        const choiceLabel = texts.choiceLabel ? texts.choiceLabel(field.name, code) : code;
        if (typeof choiceLabel !== 'string') {
          throw new Error(`Field ${field.name}: choiceLabel() did not return a string for ${JSON.stringify(code)}`);
        }
        return { value: code, label: choiceLabel };
      });
    }
    if (Object.keys(options).length > 0) definition.options = options;
    return definition;
  });
}
