import { helpSectionsHtml } from '../../describe';
import type { Filtering } from '../../filtering';
import { kindsOf } from '../../parse';
import type { FieldDefinition, HelpSection, Translate } from '../../types';

/** The name of `kind` in help: the heading of its help section, else the kind's name. */
function kindName(kind: string, filtering: Filtering, t: Translate): string {
  const operandKind = filtering.kind(kind);
  if (!operandKind?.help?.length) return kind;
  return t(`${operandKind.helpSection ?? `filtering.help.kinds.${kind}`}.heading`);
}

/**
 * The help section that lists `fields`: each field's label, its aliases and the names of its kinds, and whether plain
 * words search it (FLT-FLD-003).
 */
export function fieldsHelpSection(fields: readonly FieldDefinition[], t: Translate, filtering: Filtering): HelpSection {
  filtering.checkFields(fields);
  const items = fields.map((field) => {
    const kinds = [...new Set(kindsOf(field).map((kind) => kindName(kind, filtering, t)))].join(', ');
    const label = field.aliases?.length
      ? t('filtering.input.fields.aliases', { field: field.label, aliases: field.aliases.join(', ') })
      : field.label;
    const item = t('filtering.input.fields.item', { field: label, kinds });
    return field.search === false ? t('filtering.input.fields.prefixOnly', { item }) : item;
  });
  return { heading: t('filtering.input.fields.heading'), items };
}

/** The help of the search input as HTML: the syntax section, the fields section, then the sections of the kinds. */
export function filterInputHelpHtml(fields: readonly FieldDefinition[], t: Translate, filtering: Filtering): string {
  const [syntax, ...kinds] = filtering.help(fields, t);
  return helpSectionsHtml([syntax, fieldsHelpSection(fields, t, filtering), ...kinds]);
}
