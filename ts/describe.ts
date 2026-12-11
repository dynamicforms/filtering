import { ERROR_NAMESPACE, type FilteringErrorObject } from './errors';
import type { Filtering } from './filtering';
import { choicesOf } from './kinds/choice';
import { describeDuration, durationKind } from './kinds/duration';
import { isRelative, RELATIVE_KINDS } from './kinds/relative';
import { kindsOf } from './parse';
import { UNIT_SECONDS } from './row-values';
import type {
  Condition,
  FieldDefinition,
  FilterNode,
  FilterRecord,
  HelpSection,
  KindContext,
  TermAnnotation,
  Translate,
} from './types';

const KEY = 'filtering.describe';

/** Operators whose phrases in one term group merge into one phrase of all their values. */
const MERGED_OPS = new Set(['eq', 'in', 'gt', 'gte', 'lt', 'lte']);

const isCondition = (node: FilterNode): node is Condition => 'field' in node;

/** The first code point of `text` in upper case (Unicode default mapping). */
function upperFirst(text: string): string {
  const first = text.codePointAt(0);
  if (first === undefined) return text;
  const ch = String.fromCodePoint(first);
  return ch.toUpperCase() + text.slice(ch.length);
}

class Describer {
  private readonly fields: Map<string, FieldDefinition>;

  constructor(
    private readonly record: FilterRecord,
    fields: readonly FieldDefinition[],
    private readonly t: Translate,
    private readonly filtering: Filtering,
    private readonly context: KindContext,
  ) {
    this.fields = new Map(fields.map((field) => [field.name, field]));
  }

  describe(): string {
    const { where } = this.record;
    if (where === null) return '';
    if ('all' in where) return upperFirst(this.join(this.allParts(where.all), 'and'));
    return this.node(where, false);
  }

  private join(parts: string[], separator: 'and' | 'or'): string {
    return parts.join(this.t(`${KEY}.${separator}`));
  }

  private label(name: string): string {
    return this.fields.get(name)?.label ?? name;
  }

  /** `value` of `condition` as its kind formats it; a relative value as words. */
  private formatValue(condition: Condition, value: unknown): string {
    if (RELATIVE_KINDS.has(condition.kind) && isRelative(value)) {
      if (value.relative === 0) return this.t(`${KEY}.relative.now`);
      const offset = describeDuration(Math.abs(value.relative));
      return this.t(`${KEY}.relative.${value.relative > 0 ? 'future' : 'past'}`, { offset });
    }
    const kind = this.filtering.kind(condition.kind);
    if (!kind) return String(value);
    const field = this.fields.get(condition.field);
    if (kind === durationKind && typeof value === 'number') {
      const unit = field?.options?.unit;
      return describeDuration(value, typeof unit === 'string' && Object.hasOwn(UNIT_SECONDS, unit) ? unit : 's');
    }
    return kind.format(value, this.context, field);
  }

  /** The phrase a kind supplies for `condition`, else null. */
  private ownPhrase(condition: Condition): string | null {
    const field = this.fields.get(condition.field);
    const kind = this.filtering.kind(condition.kind);
    const own = field && kind?.describe ? kind.describe(condition, field, this.context) : null;
    return own ? this.t(own.key, own.params) : null;
  }

  /** The formatted values of `condition`: the labels of its codes for `in`, else its value. */
  private values(condition: Condition): string[] {
    if (condition.op === 'in' && Array.isArray(condition.value)) {
      const labels = new Map(choicesOf(this.fields.get(condition.field)).map((c) => [c.value, c.label]));
      return (condition.value as unknown[]).map((code) => labels.get(String(code)) ?? String(code));
    }
    return [this.formatValue(condition, condition.value)];
  }

  /** The condition phrase of a condition: the kind's own phrase, else `filtering.describe.op.<op>`. */
  private phrase(condition: Condition): string {
    const own = this.ownPhrase(condition);
    if (own !== null) return own;
    const key = `${KEY}.op.${condition.op}`;
    if (condition.op === 'empty') return this.t(key);
    return this.t(key, { value: this.join(this.values(condition), 'or') });
  }

  /** The `between` phrase of `gte` `from` and `lte` `to` on one field and kind, else null. */
  private between(from: FilterNode | undefined, to: FilterNode | undefined): string | null {
    if (!from || !to || !isCondition(from) || !isCondition(to) || from.op !== 'gte' || to.op !== 'lte') return null;
    if (from.field !== to.field || from.kind !== to.kind) return null;
    return this.t(`${KEY}.op.between`, {
      from: this.formatValue(from, from.value),
      to: this.formatValue(to, to.value),
    });
  }

  /** The descriptions of the children of an `all`, a `gte` and `lte` pair as one range. */
  private allParts(children: readonly FilterNode[]): string[] {
    const parts: string[] = [];
    for (let index = 0; index < children.length; index++) {
      const child = children[index];
      const range = this.between(child, children[index + 1]);
      if (range !== null && isCondition(child)) {
        parts.push(this.t(`${KEY}.condition`, { field: this.label(child.field), condition: range }));
        index++;
      } else parts.push(this.node(child, children.length > 1));
    }
    return parts;
  }

  /** The condition phrases of the nodes of a term group, same-op phrases merged. */
  private termPhrases(nodes: readonly FilterNode[]): string[] {
    const entries: (string | { op: string; values: string[] })[] = [];
    const merged = new Map<string, { op: string; values: string[] }>();
    for (const node of nodes) {
      if (!isCondition(node)) {
        const range = 'all' in node && node.all.length === 2 ? this.between(node.all[0], node.all[1]) : null;
        entries.push(range ?? this.node(node, true));
        continue;
      }
      const own = this.ownPhrase(node);
      if (own !== null || !MERGED_OPS.has(node.op)) {
        entries.push(own ?? this.phrase(node));
        continue;
      }
      let entry = merged.get(node.op);
      if (!entry) {
        entry = { op: node.op, values: [] };
        merged.set(node.op, entry);
        entries.push(entry);
      }
      entry.values.push(...this.values(node));
    }
    const phrases = entries.map((entry) =>
      typeof entry === 'string'
        ? entry
        : this.t(`${KEY}.op.${entry.op}`, { value: this.join([...new Set(entry.values)], 'or') }),
    );
    return [...new Set(phrases)];
  }

  private term(term: TermAnnotation, nodes: readonly FilterNode[], key: 'term' | 'notTerm'): string {
    if (nodes.length === 0) {
      const text = term.negated && term.text.startsWith('!') ? term.text.slice(1) : term.text;
      const noMatch = this.t(`${KEY}.noMatch`, { text });
      return key === 'term' ? noMatch : this.t(`${KEY}.not`, { content: this.t(`${KEY}.group`, { content: noMatch }) });
    }
    const field =
      term.fields === null
        ? this.t(`${KEY}.anyField`)
        : this.join(
            term.fields.map((n) => this.label(n)),
            'or',
          );
    return this.t(`${KEY}.${key}`, { field, condition: this.join(this.termPhrases(nodes), 'or') });
  }

  /**
   * A node. `wrap`: the node is the operand of a `not` or a child of a group with more than
   * one child; a group described in more than one part is then wrapped.
   */
  private node(node: FilterNode, wrap: boolean): string {
    if (isCondition(node)) {
      return this.t(`${KEY}.condition`, { field: this.label(node.field), condition: this.phrase(node) });
    }
    if ('not' in node) {
      const child = node.not;
      if (!isCondition(child) && !('not' in child) && child.term?.negated) {
        return this.term(child.term, 'all' in child ? child.all : child.any, 'notTerm');
      }
      return this.t(`${KEY}.not`, { content: this.node(child, true) });
    }
    if (node.term) return this.term(node.term, 'all' in node ? node.all : node.any, 'term');
    if ('all' in node ? node.all.length === 0 : node.any.length === 0) {
      return this.t(`${KEY}.${'all' in node ? 'everyRow' : 'noRow'}`);
    }
    const parts =
      'all' in node ? this.allParts(node.all) : node.any.map((child) => this.node(child, node.any.length > 1));
    const content = this.join(parts, 'all' in node ? 'and' : 'or');
    return wrap && parts.length > 1 ? this.t(`${KEY}.group`, { content }) : content;
  }
}

/** The description of `record` in the language of `t` (docs/guide/translations.md). */
export function describeRecord(
  record: FilterRecord,
  fields: readonly FieldDefinition[],
  t: Translate,
  filtering: Filtering,
): string {
  const context: KindContext = {
    locale: record.locale,
    conventions: filtering.conventions(record.locale),
    zone: record.zone ?? null,
    filtering,
  };
  return new Describer(record, fields, t, filtering, context).describe();
}

/** The text of an error (FLT-DSC-007): `<namespace>.errors.<code>` with the params and the 1-based `column`. */
export function errorText(error: FilteringErrorObject, t: Translate): string {
  const separator = error.code.lastIndexOf('.');
  const namespace = separator < 0 ? ERROR_NAMESPACE : error.code.slice(0, separator);
  const code = error.code.slice(separator + 1);
  const params = error.position === undefined ? error.params : { ...error.params, column: error.position + 1 };
  return t(`${namespace}.errors.${code}`, params);
}

const SYNTAX_ITEMS = [
  'words',
  'phrase',
  'field',
  'alternatives',
  'comparison',
  'equality',
  'range',
  'negation',
  'empty',
  'regex',
] as const;

/** Help sections for `fields`. */
export function helpSections(fields: readonly FieldDefinition[], t: Translate, filtering: Filtering): HelpSection[] {
  const sections: HelpSection[] = [
    {
      heading: t('filtering.help.syntax.heading'),
      items: SYNTAX_ITEMS.map((item) => t(`filtering.help.syntax.items.${item}`)),
    },
  ];
  const used = new Set(fields.flatMap((field) => kindsOf(field)));
  const seen = new Set<string>();
  for (const kind of filtering.kinds.values()) {
    if (!used.has(kind.name) || !kind.help?.length) continue;
    const section = kind.helpSection ?? `filtering.help.kinds.${kind.name}`;
    if (seen.has(section)) continue;
    seen.add(section);
    const fieldItems = fields
      .filter((field) => kindsOf(field).includes(kind.name))
      .map((field) => kind.fieldHelp?.(field))
      .filter((item) => item != null)
      .map((item) => t(item.key, item.params));
    sections.push({
      heading: t(`${section}.heading`),
      items: [...kind.help.map((item) => t(`${section}.items.${item}`)), ...fieldItems],
    });
  }
  return sections;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/gu, (ch) => `&#${ch.charCodeAt(0)};`);
}

/** Help sections as HTML: a heading and a bulleted list per section, every text HTML-escaped. */
export function helpSectionsHtml(sections: readonly HelpSection[]): string {
  return sections
    .map(
      (section) =>
        `<p><strong>${escapeHtml(section.heading)}</strong></p><ul>${section.items
          .map((item) => `<li>${escapeHtml(item)}</li>`)
          .join('')}</ul>`,
    )
    .join('');
}
