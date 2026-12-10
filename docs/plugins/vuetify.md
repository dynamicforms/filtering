# Search input (Vuetify)

`@dynamicforms/filtering/vuetify` provides `DfFilterInput`, a Vue 3 + Vuetify 4 text input for filter text. It parses
the text against a field list, shows the description of the parsed filter or the parse error under the field, and
emits the record when the text is applied. The search button applies the text as Enter does; the help button opens
the search syntax and the searchable fields in a dialog.

It needs the optional peers `vue`, `vuetify`, `@dynamicforms/vuetify-inputs`, `@dynamicforms/vuetify-modal-form-kit`,
`@dynamicforms/translatable` and `vue-cached-icon`. The help dialog is a `modal.message()` of
[vuetify-modal-form-kit](https://docs.velis.si/dynamicforms/vuetify-modal-form-kit/): the application installs that
plugin and mounts `<modal-view/>` once.

```vue
<template>
  <df-filter-input v-model="record" v-model:text="text" :fields="fields" :locale="locale" />
</template>

<script setup lang="ts">
import type { FieldDefinition, FilterRecord } from '@dynamicforms/filtering';
import { DfFilterInput } from '@dynamicforms/filtering/vuetify';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

const { locale } = useI18n();
const text = ref('');
const record = ref<FilterRecord | null>(null);
const fields = computed((): FieldDefinition[] => [
  { name: 'line', label: 'Line', kind: 'text' },
  { name: 'walk', label: 'Walking time', kind: 'duration', options: { unit: 'min', valueUnit: 'min' } },
  { name: 'arrival', label: 'Arrival', kind: ['datetime', 'time'] },
]);
</script>
```

## Props

| Prop | Type | Default | Meaning |
| --- | --- | --- | --- |
| `fields` | `FieldDefinition[]` | required | The fields the text searches, in the language of `locale`. |
| `locale` | `string` | required | The BCP 47 locale the text is read in. |
| `zone` | `string \| null` | the runtime zone | The IANA zone of dates and times; `null` for none. |
| `modelValue` | `FilterRecord \| null` | — | The applied record (`v-model`). |
| `text` | `string` | — | The text (`v-model:text`); without it the input keeps its own text. |
| `t` | `Translate` | `translate` of `./translatable` | The translation function of descriptions, errors, help and the input's own strings. |
| `filtering` | `Filtering \| FilteringOptions` | the built-in kinds | The instance that parses, describes and builds the help, or the options of a new one. |
| `apply` | `'enter' \| 'live'` | `'enter'` | `enter`: Enter applies the text. `live`: the text also applies `debounce` ms after its last change. |
| `debounce` | `number` | `300` | Milliseconds of `live` apply. |
| `keepRecordOnError` | `boolean` | `true` | While the text has an error, the applied record stays; `false` applies `null`. |
| `label` | `string` | `filtering.input.label` | The field label. |
| `placeholder` | `string` | — | The placeholder of the empty input. |
| `hint` | `string` | `filtering.input.hint` | The message under the empty input. |
| `variant` | vuetify-inputs `FieldVariant` | the `defaultVariant` setting | The field variant; `inverted` is `solo-inverted`. |
| `density` | vuetify-inputs `FieldDensity` | the `defaultDensity` setting | The field density; `inline` is `compact`. |
| `clearable` | `boolean` | `true` | Shows the clear button. |
| `disabled` | `boolean` | `false` | Disables the input, the search button and the help button. |
| `helpHeadingLevel` | `1` … `6` | `3` | The heading level of the help sections in the help dialog. |

The `defaultVariant` and `defaultDensity` settings are those the application installed `DynamicFormsInputs` with.

## Applying the text

`update:modelValue` carries the record of the text when it is applied:

- Enter and the search button apply the text in both modes. The clear button empties the text and applies `null`.
- An empty or blank text applies `null`.
- A text with a parse error applies nothing while `keepRecordOnError` is `true`, and `null` otherwise.
- Enter and the search button emit the record also when it equals the applied one (`modelValue`, or the last record
  it emitted when `modelValue` is not bound): the application runs the search again, e.g. to resolve relative
  operands such as `arrival:<+30min` against the current time.
- The `live` debounce and the clear button emit only a record that differs from the applied one.

`update:text` carries every change of the text.

## Message row

The row under the field shows, in this order of precedence:

1. the error text of a parse error (`errorText`), with the field in its error state;
2. for an empty text, `hint`;
3. for a parsed text, its description (`describe`); in `enter` mode, while the text's record differs from the applied
   one, the description inside `filtering.input.pressEnter`.

## Help

The help button opens a dialog titled `filtering.input.helpTitle` with the sections of `help(fields, t)` and, after
the syntax section, a section of the fields: each field's label, its aliases, the names of its kinds (the headings of
their help sections, or the kind's name for a kind without help), and, for a field with `search: false`, that it is
searched only with the column name.

Each section is a heading (`<h3>`, or the level of `helpHeadingLevel`) followed by a list of its items.

`filterInputHelpHtml(fields, t, filtering, headingLevel = 3)` returns the dialog's HTML and
`fieldsHelpSection(fields, t, filtering)` the fields section, for an application that shows the help elsewhere.

## Accessibility and keyboard

- The input is labelled by `label` and described by the message row (`aria-describedby`); it has
  `aria-invalid="true"` while the text has an error. The message row is not a live region: its description changes
  with every keystroke, and a screen reader reads it with the input.
- Enter and the search button announce the applied text once through a polite status region (`role="status"`, visually
  hidden): the description of the applied record, or the error text of a text with an error. A repeated apply of an
  unchanged text announces it again. An empty text, the `live` debounce and the clear button announce nothing; a change
  of the text empties the status region.
- The search button and the help button follow the input in the tab order, in that order (the clear button is not in
  the tab order). The search button is named `filtering.input.search`; a click, Enter or Space on it applies the text
  as Enter in the input does. The help button is named `filtering.input.help`; Enter and Space on it open the help
  and do not apply the text.
- Enter in the input applies the text; Enter while an input method composes text does not.
- The help sections are headings, so a screen reader navigates the help dialog by them.

## Strings

The input's own strings are in the shipped catalogue under `filtering.input` (see
[Descriptions and translations](../guide/translations.md)): `label`, `hint`, `pressEnter {description}`, `search`, `help`,
`helpTitle`, `fields.heading`, `fields.item {field, kinds}`, `fields.aliases {field, aliases}` and
`fields.prefixOnly {item}`.

The root element carries the classes `df-component` and `df-filter-input`.
