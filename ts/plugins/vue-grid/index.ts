import type { ResponsiveColumnDefinitions } from '@dynamicforms/vue-grid';
import { isCallableFunction, type RenderContent, renderContentText } from '@dynamicforms/vuetify-inputs';

import type { FieldDefinition } from '../../types';

/** The part of a vue-grid column definition the field list reads. */
export interface LabelledColumn {
  fieldName: string;
  label: RenderContent;
}

/** The part of a responsive vue-grid layout the field list reads. */
export interface ColumnLayout {
  columns: readonly LabelledColumn[];
}

/** Flat or responsive vue-grid column definitions. */
export type Columns = ResponsiveColumnDefinitions | readonly (LabelledColumn | ColumnLayout)[];

/**
 * A field definition without its label, which comes from the column. `name` defaults to the column's field name, the
 * key the definition is given under.
 */
export type ColumnFieldDefinition = Omit<FieldDefinition, 'label' | 'name'> & { name?: string };

function isLayout(entry: LabelledColumn | ColumnLayout): entry is ColumnLayout {
  return Array.isArray((entry as Partial<ColumnLayout>).columns);
}

/** The text of a column's label: a function label called, `RenderContent` reduced to its text. */
export function columnLabelText(column: LabelledColumn): string {
  const label = isCallableFunction(column.label) ? column.label() : column.label;
  return renderContentText(label ?? '');
}

/**
 * Field definitions from vue-grid columns (FLT-FLD-005): `definitions` by column field name, labelled with the
 * column's label. Columns of a flat list or of every responsive layout count once per field name, the first label
 * wins. Columns without a definition or with an empty label are left out. The fields are in column order.
 */
export function fieldsFromColumns(
  columns: Columns | null | undefined,
  definitions: Readonly<Record<string, ColumnFieldDefinition>>,
): FieldDefinition[] {
  const fields = new Map<string, FieldDefinition>();
  const add = (column: LabelledColumn) => {
    if (fields.has(column.fieldName) || !Object.hasOwn(definitions, column.fieldName)) return;
    const label = columnLabelText(column);
    if (!label) return;
    const { name = column.fieldName, ...definition } = definitions[column.fieldName];
    fields.set(column.fieldName, { name, label, ...definition });
  };
  for (const entry of (columns ?? []) as readonly (LabelledColumn | ColumnLayout)[]) {
    if (isLayout(entry)) entry.columns.forEach(add);
    else add(entry);
  }
  return [...fields.values()];
}
