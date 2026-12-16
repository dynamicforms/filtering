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

/** The texts `fieldsFromSchema` adds to the fields of the schema, in the language the fields are parsed in. */
export interface SchemaFieldTexts {
  /** The label of a field. */
  label: (name: string) => string;
  /** The label of a choice code; default the code. */
  choiceLabel?: (name: string, code: string) => string;
  /** Further prefixes of a field; default none. */
  aliases?: (name: string) => readonly string[] | null | undefined;
}

function schemaFieldsOf(schema: FilterParamSchema): readonly SchemaField[] {
  const holder = 'schema' in schema && schema.schema ? schema.schema : schema;
  const fields = (holder as { 'x-filtering-fields'?: unknown })['x-filtering-fields'];
  if (!Array.isArray(fields)) throw new Error('The schema has no x-filtering-fields: not a filtering_params filter');
  return fields as readonly SchemaField[];
}

/**
 * Field definitions from the `filter` parameter of a viewset built with `filtering_params`: name, kinds, `search`,
 * options and choice codes from its `x-filtering-fields`, labels, choice labels and aliases from `texts`. A key at its
 * default (`search: true`, no options, no aliases) is left out. Throws `Error` for a schema without
 * `x-filtering-fields`.
 */
export function fieldsFromSchema(schema: FilterParamSchema, texts: SchemaFieldTexts): FieldDefinition[] {
  return schemaFieldsOf(schema).map((field) => {
    const definition: FieldDefinition = { name: field.name, label: texts.label(field.name), kind: field.kind };
    const aliases = texts.aliases?.(field.name);
    if (aliases && aliases.length > 0) definition.aliases = aliases;
    if (field.search === false) definition.search = false;
    const options: Record<string, unknown> = { ...field.options };
    if (field.choices) {
      options.choices = field.choices.map((code) => ({
        value: code,
        label: texts.choiceLabel ? texts.choiceLabel(field.name, code) : code,
      }));
    }
    if (Object.keys(options).length > 0) definition.options = options;
    return definition;
  });
}
