import { describeRecord, errorText, helpSections, helpSectionsHtml } from './describe';
import { filteringError, type FilteringErrorObject } from './errors';
import { createEvaluator, type EvaluatorOptions, type Predicate } from './evaluate';
import { builtInKinds } from './kinds';
import { choicesOf } from './kinds/choice';
import { builtInConventions, canonicalTag, isWellFormedTag, lookupConventions } from './locale';
import { kindsOf, parseText } from './parse';
import { validateRecord } from './record';
import { QUOTES } from './tokenize';
import type {
  FieldDefinition,
  FilterRecord,
  HelpSection,
  KindContext,
  Limits,
  LocaleConventions,
  OperandKind,
  OperatorDefinition,
  ParseOptions,
  ParseResult,
  Translate,
} from './types';
import { codePoints, isWhitespace } from './unicode';
import { isKnownZone, runtimeZone } from './zone';

/** Defaults of §8. */
export const DEFAULT_LIMITS: Readonly<Limits> = Object.freeze({
  textLength: 1000,
  conditions: 500,
  depth: 16,
  regexLength: 200,
});

/** Syntax operators of FLT-OPR-001. */
export const BUILT_IN_SYNTAX = ['plain', 'eq', 'gt', 'gte', 'lt', 'lte', 'range', 'regex', 'empty'] as const;

export interface FilteringOptions {
  /** Extension operand kinds, added after the built-in ones (FLT-EXT-002). */
  kinds?: readonly OperandKind[];
  /** Extension syntax operators (FLT-EXT-010). */
  operators?: readonly OperatorDefinition[];
  /** Locale conventions by BCP 47 tag, merged over the shipped table (FLT-EXT-020). */
  locales?: Readonly<Record<string, Partial<LocaleConventions>>>;
  limits?: Partial<Limits>;
}

export interface FormatOptions {
  zone?: string | null;
  /** The field the value belongs to; `choice` formats the labels of its codes. */
  field?: FieldDefinition;
}

/** Code points of the built-in syntax (§4): an extension operator symbol contains none of them (FLT-EXT-010). */
const SYNTAX_CODE_POINTS = new Set([...'!:;/><=.,-', ...QUOTES.keys(), ...QUOTES.values()]);

function checkOperator(operator: OperatorDefinition, names: Set<string>, symbols: Set<string>) {
  const { name, symbol } = operator;
  if (typeof name !== 'string' || !name || names.has(name)) {
    throw new Error(`Operator name ${JSON.stringify(name)} is empty or already defined`);
  }
  const cps = typeof symbol === 'string' ? codePoints(symbol) : [];
  const invalid =
    !cps.length || cps.some((ch) => isWhitespace(ch) || SYNTAX_CODE_POINTS.has(ch) || /[\p{L}\p{Nd}]/u.test(ch));
  if (invalid || symbols.has(symbol)) {
    throw new Error(`Operator symbol ${JSON.stringify(symbol)} of ${name} is invalid or already defined`);
  }
  names.add(name);
  symbols.add(symbol);
}

function checkLimits(limits: Limits) {
  for (const [key, value] of Object.entries(limits)) {
    if (!Number.isSafeInteger(value) || value < 1) throw new Error(`Limit ${key} must be a positive integer`);
  }
}

/** The configuration of filtering: operand kinds, operators, locale conventions and limits (FLT-EXT-001). */
export class Filtering {
  readonly kinds: ReadonlyMap<string, OperandKind>;
  readonly operators: readonly OperatorDefinition[];
  /** Extension operators, longest symbol first. */
  readonly operatorsBySymbolLength: readonly OperatorDefinition[];
  readonly limits: Readonly<Limits>;
  private readonly locales: Map<string, LocaleConventions>;
  private readonly checkedFields = new WeakSet<readonly FieldDefinition[]>();

  constructor(options: FilteringOptions = {}) {
    const kinds = new Map<string, OperandKind>();
    for (const kind of builtInKinds) kinds.set(kind.name, kind);
    for (const kind of options.kinds ?? []) {
      if (!kind?.name || kinds.has(kind.name)) {
        throw new Error(`Operand kind ${JSON.stringify(kind?.name)} is empty, reserved or already registered`);
      }
      kinds.set(kind.name, kind);
    }
    this.kinds = kinds;

    const names = new Set<string>(BUILT_IN_SYNTAX);
    const symbols = new Set<string>();
    for (const operator of options.operators ?? []) checkOperator(operator, names, symbols);
    this.operators = [...(options.operators ?? [])];
    this.operatorsBySymbolLength = [...this.operators].sort(
      (a, b) => codePoints(b.symbol).length - codePoints(a.symbol).length,
    );

    this.locales = new Map();
    for (const [tag, conventions] of Object.entries(options.locales ?? {})) {
      if (!isWellFormedTag(tag)) throw new Error(`Locale ${JSON.stringify(tag)} is not a well-formed BCP 47 tag`);
      const canonical = canonicalTag(tag);
      this.locales.set(canonical, { ...builtInConventions(canonical), ...conventions });
    }

    const limits = { ...DEFAULT_LIMITS, ...options.limits };
    checkLimits(limits);
    this.limits = Object.freeze(limits);
  }

  /** The registered kind `name`. */
  kind(name: string): OperandKind | undefined {
    return this.kinds.get(name);
  }

  /** Conventions of `locale` (FLT-LOC-002, FLT-EXT-020). */
  conventions(locale: string): LocaleConventions {
    return lookupConventions(locale, this.locales);
  }

  /** Throws for a field list that FLT-FLD-001 refuses. */
  checkFields(fields: readonly FieldDefinition[]): void {
    if (this.checkedFields.has(fields)) return;
    const names = new Set<string>();
    for (const field of fields) {
      if (typeof field.name !== 'string' || !field.name || names.has(field.name)) {
        throw new Error(`Field name ${JSON.stringify(field.name)} is empty or not unique`);
      }
      names.add(field.name);
      if (typeof field.label !== 'string' || !field.label) throw new Error(`Field ${field.name} has an empty label`);
      const kinds = kindsOf(field);
      if (!kinds.length) throw new Error(`Field ${field.name} has no kind`);
      for (const kind of kinds) {
        if (!this.kinds.has(kind)) throw new Error(`Field ${field.name} has the unregistered kind ${kind}`);
      }
      if (kinds.includes('choice')) {
        const raw = field.options?.choices;
        const choices = choicesOf(field);
        if (!Array.isArray(raw)) throw new Error(`Choice field ${field.name} has no choices`);
        const codes = new Set<string>();
        for (const choice of choices) {
          if (typeof choice?.value !== 'string' || typeof choice.label !== 'string' || codes.has(choice.value)) {
            throw new Error(`Choice field ${field.name} has an invalid or duplicate choice code`);
          }
          codes.add(choice.value);
        }
      }
    }
    this.checkedFields.add(fields);
  }

  /** The record of a filter text (FLT-TXT-001); never throws for any text. */
  parse(text: string, options: ParseOptions): ParseResult {
    const { fields, locale } = options;
    this.checkFields(fields);
    if (!isWellFormedTag(locale)) throw new Error(`Locale ${JSON.stringify(locale)} is not a well-formed BCP 47 tag`);
    const zone = options.zone === undefined ? runtimeZone() : options.zone;
    if (zone !== null && !isKnownZone(zone)) {
      return { record: null, error: filteringError('unknown_zone', { zone }) };
    }
    return parseText(typeof text === 'string' ? text : '', fields, locale, zone, this);
  }

  /** The first error of `record` against `fields`, or null (FLT-ERR-003). */
  validate(record: unknown, fields: readonly FieldDefinition[]): FilteringErrorObject | null {
    this.checkFields(fields);
    return validateRecord(record, fields, this);
  }

  /** The description of `record` in the language of `t` (FLT-DSC-001). */
  describe(record: FilterRecord, fields: readonly FieldDefinition[], t: Translate): string {
    this.checkFields(fields);
    return describeRecord(record, fields, t, this);
  }

  /** The text of an error (FLT-DSC-007). */
  errorText(error: FilteringErrorObject, t: Translate): string {
    return errorText(error, t);
  }

  /** Help sections for `fields` (FLT-DSC-009). */
  help(fields: readonly FieldDefinition[], t: Translate): HelpSection[] {
    this.checkFields(fields);
    return helpSections(fields, t, this);
  }

  /** `help()` as HTML (FLT-DSC-009). */
  helpHtml(fields: readonly FieldDefinition[], t: Translate): string {
    return helpSectionsHtml(this.help(fields, t));
  }

  /** A canonical value of `kind` as a text form of `locale` (FLT-DSC-006). */
  format(kind: string, value: unknown, locale: string, options: FormatOptions = {}): string {
    const operandKind = this.kind(kind);
    if (!operandKind) throw new Error(`Operand kind ${kind} is not registered`);
    return operandKind.format(value, this.kindContext(locale, options.zone ?? null), options.field);
  }

  /** The kind context of `locale` and `zone`. */
  kindContext(locale: string, zone: string | null = null): KindContext {
    return { locale, conventions: this.conventions(locale), zone, filtering: this };
  }

  /** A predicate for the rows `record` selects; throws `FilteringError` for an invalid record (§7.7). */
  createEvaluator(
    record: FilterRecord | null,
    fields: readonly FieldDefinition[],
    options: EvaluatorOptions = {},
  ): Predicate {
    return createEvaluator(record, fields, this, options);
  }
}

/** A `Filtering` instance with the built-in kinds and the given extensions (FLT-EXT-001). */
export function createFiltering(options: FilteringOptions = {}): Filtering {
  return new Filtering(options);
}
