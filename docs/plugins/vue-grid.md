# vue-grid

`@dynamicforms/filtering/vue-grid` builds a field list from the column definitions of a
[vue-grid](https://docs.velis.si/dynamicforms/vue-grid/) table, so the search input of a grid accepts the column
labels as prefixes. It needs the optional peers `@dynamicforms/vue-grid` and `@dynamicforms/vuetify-inputs`.

```ts
import { fieldsFromColumns } from '@dynamicforms/filtering/vue-grid';

const fields = fieldsFromColumns(columns, {
  line: { kind: 'text' },
  walk: { kind: 'duration', aliases: ['walk'], options: { unit: 'min', valueUnit: 'min' } },
  arrival: { kind: ['datetime', 'time'] },
  status: { kind: 'choice', search: false, options: { choices } },
});
```

`fieldsFromColumns(columns, definitions)` returns one field per column that has a definition, in column order:

- `columns` is a flat list of column definitions or a responsive layout (a list of `{columns}` layouts); every column
  counts once per field name, and the first non-empty label wins.
- The label is the column's `label` as text: a function label is called, and `RenderContent` is reduced to its text.
  A column whose label is empty is left out.
- `definitions` maps a column's `fieldName` to the rest of a field definition. `name` defaults to the `fieldName`;
  set it when the record field differs from the column. Columns without a definition are left out.

The labels are those of the current locale; build the field list again when the locale changes.
`columnLabelText(column)` returns the label text of one column.

The plugin imports `@dynamicforms/vuetify-inputs` at runtime, which imports CSS: it runs in a Vite or other bundler
build, not in plain Node.
