import type { FilteringErrorObject } from './errors';
import type { Filtering } from './filtering';

/** A condition on one field's value (§2.1); `value` is absent for `op: "empty"`. */
export interface Condition {
  field: string;
  kind: string;
  op: string;
  value?: unknown;
}

/** Annotation of a group parsed from one term of the filter text. */
export interface TermAnnotation {
  text: string;
  position: number;
  fields: string[] | null;
  negated?: true;
}

export interface AllNode {
  all: FilterNode[];
  term?: TermAnnotation;
}

export interface AnyNode {
  any: FilterNode[];
  term?: TermAnnotation;
}

export interface NotNode {
  not: FilterNode;
}

export type GroupNode = AllNode | AnyNode | NotNode;

export type FilterNode = Condition | GroupNode;

/** A filter as JSON (§2). */
export interface FilterRecord {
  version: 1;
  locale: string;
  zone?: string;
  where: FilterNode | null;
}

export interface ChoiceOption {
  value: string;
  label: string;
}

/** What the parser and the executors know about one field (§3). */
export interface FieldDefinition {
  name: string;
  label: string;
  aliases?: readonly string[];
  kind: string | readonly string[];
  search?: boolean;
  options?: Readonly<Record<string, unknown>>;
}

export type DateOrder = 'DMY' | 'MDY' | 'YMD';

/** Decimal separator, numeric date order, date separator and clock format of a locale. */
export interface LocaleConventions {
  decimal: string;
  dateOrder: DateOrder;
  dateSeparator: string;
  hour12: boolean;
}

/** One alternative of a term: the syntax operator and its operands. */
export interface Alternative {
  operator: string;
  operands: readonly (string | null)[];
  /** The alternative as typed, quotes included. */
  text: string;
  position: number;
}

export interface KindContext {
  locale: string;
  conventions: LocaleConventions;
  zone: string | null;
  filtering: Filtering;
}

/** Order of two strings for `text` comparisons (FLT-MCH-008). */
export interface Collation {
  readonly name: string;
  compare(a: string, b: string): number;
}

export interface MatchContext extends KindContext {
  collation: Collation;
  /** The field the condition names. */
  field: FieldDefinition;
  /** The moment of filtering in epoch milliseconds, for relative values; default the current time. */
  now?: number;
}

export interface KindDescription {
  key: string;
  params: Record<string, unknown>;
}

/** An operand kind (docs/guide/extending.md). */
export interface OperandKind<V = unknown> {
  readonly name: string;
  /** Syntax operators the kind resolves. */
  readonly syntax: readonly string[];
  /** Record operators the kind accepts in a condition. */
  readonly operators: readonly string[];
  readonly needsZone?: boolean;
  /** Item keys of the kind's help section. */
  readonly help?: readonly string[];
  /** Catalogue key of the kind's help section; default `filtering.help.kinds.<name>`. */
  readonly helpSection?: string;
  /** A help item about one field of the kind, added after the kind's items; null for none. */
  fieldHelp?(field: FieldDefinition): KindDescription | null;
  resolve(alternative: Alternative, field: FieldDefinition, context: KindContext): FilterNode | null;
  validate(condition: Condition, field: FieldDefinition, context: KindContext): FilteringErrorObject | null;
  format(value: V, context: KindContext, field?: FieldDefinition): string;
  match(condition: Condition, value: unknown, context: MatchContext): boolean;
  describe?(condition: Condition, field: FieldDefinition, context: KindContext): KindDescription | null;
}

/** An extension syntax operator: a symbol typed before an operand. */
export interface OperatorDefinition {
  name: string;
  symbol: string;
}

/** Limits of SPEC §6. */
export interface Limits {
  textLength: number;
  conditions: number;
  depth: number;
  regexLength: number;
}

export type Translate = (key: string, params?: Record<string, unknown>) => string;

export interface HelpSection {
  heading: string;
  items: string[];
}

export type ParseResult = { record: FilterRecord; error: null } | { record: null; error: FilteringErrorObject };

export interface ParseOptions {
  fields: readonly FieldDefinition[];
  locale: string;
  /** IANA zone name; default the runtime zone, `null` for none. */
  zone?: string | null;
}
