import { filteringError, type ErrorCode, type FilteringErrorObject } from './errors';
import type { Filtering } from './filtering';
import { needsRelativeZone } from './kinds/relative';
import { countConditions, nodeDepth } from './record';
import { isPortableRegex } from './regex';
import { content, type Entry, syntaxAt, type Token, textOf, tokenize } from './tokenize';
import type {
  Alternative,
  FieldDefinition,
  FilterNode,
  FilterRecord,
  KindContext,
  ParseResult,
  TermAnnotation,
} from './types';
import { codePoints, foldMarks } from './unicode';

/** Built-in syntax operators written as a prefix of the operand, longest first. */
const COMPARISON_OPERATORS: readonly [string, string][] = [
  ['>=', 'gte'],
  ['<=', 'lte'],
  ['>', 'gt'],
  ['<', 'lt'],
];

class TextError extends Error {
  constructor(readonly error: FilteringErrorObject) {
    super(error.code);
  }
}

function fail(code: ErrorCode, position: number, params: Record<string, unknown> = {}): never {
  throw new TextError(filteringError(code, params, { position }));
}

/** The kinds of a field, in definition order. */
export function kindsOf(field: FieldDefinition): readonly string[] {
  return typeof field.kind === 'string' ? [field.kind] : field.kind;
}

/** Folded text for prefix matching: the diacritic fold. */
function prefixFold(text: string, locale: string): string {
  return foldMarks(text, locale);
}

interface TermContext {
  cps: readonly string[];
  fields: readonly FieldDefinition[];
  kindContext: KindContext;
  filtering: Filtering;
}

function sourceText(cps: readonly string[], entries: readonly Entry[]): string {
  return cps.slice(entries[0].position, entries[entries.length - 1].position + 1).join('');
}

/**
 * One alternative, recognised in this order: regex, comparison, `=""`, `=`, extension operator, range, plain; throws
 * `TextError` for a syntax error.
 */
function parseAlternative(entries: Entry[], context: TermContext): Alternative {
  const chars = content(entries);
  const position = entries[0].position;
  const text = sourceText(context.cps, entries);
  const last = chars.length - 1;
  const alternative = (operator: string, operands: (string | null)[]): Alternative => ({
    operator,
    operands,
    text,
    position,
  });
  const rest = (length: number) => {
    const operand = chars.slice(length);
    if (!operand.length) fail('missing_operand', chars[0].position);
    return textOf(operand);
  };

  if (chars.length >= 3 && syntaxAt(chars, 0, '/') && syntaxAt(chars, last, '/')) {
    const pattern = textOf(chars.slice(1, last));
    if (!isPortableRegex(pattern, context.filtering.limits.regexLength)) fail('invalid_regex', chars[0].position);
    return alternative('regex', [pattern]);
  }

  for (const [symbol, operator] of COMPARISON_OPERATORS) {
    if ([...symbol].every((ch, index) => syntaxAt(chars, index, ch))) {
      return alternative(operator, [rest(symbol.length)]);
    }
  }

  if (entries.length === 3 && syntaxAt(entries, 0, '=') && entries[1].mark && entries[2].mark) {
    return alternative('empty', []);
  }
  if (syntaxAt(chars, 0, '=')) return alternative('eq', [rest(1)]);

  for (const { name, symbol } of context.filtering.operatorsBySymbolLength) {
    const symbolCps = codePoints(symbol);
    if (symbolCps.every((ch, index) => syntaxAt(chars, index, ch))) {
      return alternative(name, [rest(symbolCps.length)]);
    }
  }

  const dots = chars.findIndex((_, index) => syntaxAt(chars, index, '.') && syntaxAt(chars, index + 1, '.'));
  if (dots >= 0) {
    const from = chars.slice(0, dots);
    const to = chars.slice(dots + 2);
    if (!from.length && !to.length) fail('empty_range', chars[dots].position);
    return alternative('range', [from.length ? textOf(from) : null, to.length ? textOf(to) : null]);
  }

  return alternative('plain', [textOf(chars)]);
}

/** `entries` split at unquoted `;`, empty alternatives dropped. */
function splitAlternatives(entries: readonly Entry[]): Entry[][] {
  const parts: Entry[][] = [[]];
  entries.forEach((entry, index) => {
    if (syntaxAt(entries, index, ';')) parts.push([]);
    else parts[parts.length - 1].push(entry);
  });
  return parts.filter((part) => content(part).length > 0);
}

/** The prefix: matched fields and the value's entries, or null for no prefix. */
function matchPrefix(
  body: Entry[],
  context: TermContext,
): { fields: FieldDefinition[]; colon: Entry; value: Entry[] } | null {
  let contentIndex = 0;
  let colon = -1;
  for (let index = 0; index < body.length; index++) {
    const entry = body[index];
    if (entry.mark) continue;
    if (contentIndex > 0 && syntaxAt(body, index, ':')) {
      colon = index;
      break;
    }
    contentIndex++;
  }
  if (colon < 0) return null;
  const prefixChars = content(body.slice(0, colon));
  const exact = prefixChars.every((entry) => entry.quoted);
  const { locale } = context.kindContext;
  const prefix = prefixFold(textOf(prefixChars), locale);
  const fields = context.fields.filter(
    (field) =>
      field.label !== '' &&
      [field.label, ...(field.aliases ?? [])].some((name) => {
        const folded = prefixFold(name, locale);
        return exact ? folded === prefix : folded.includes(prefix);
      }),
  );
  return fields.length ? { fields, colon: body[colon], value: body.slice(colon + 1) } : null;
}

function operandText(alternative: Alternative): string {
  if (alternative.operator === 'range') {
    const [from, to] = alternative.operands;
    return `${from ?? ''}..${to ?? ''}`;
  }
  return alternative.operands[0] ?? '';
}

function needsZone(node: FilterNode, filtering: Filtering): boolean {
  if ('field' in node) return filtering.kind(node.kind)?.needsZone === true || needsRelativeZone(node);
  if ('not' in node) return needsZone(node.not, filtering);
  return ('all' in node ? node.all : node.any).some((child) => needsZone(child, filtering));
}

/** Kinds whose operands are unit sequences: durations and relative offsets. */
const UNIT_KINDS: ReadonlySet<string> = new Set(['duration', 'date', 'datetime', 'time']);
const UNIT_LEAD = /^([mM][iI][nN]|[dDhHsS])(?![A-Za-z])/u;
const NUMBER_LEAD = /^\d+([mM][iI][nN]|[dDhHsS])(?![A-Za-z])/u;
const ENDS_WITH_UNIT = /\d([mM][iI][nN]|[dDhHsS])$/u;
const DIGITS = /^\d+$/u;
const UNIT_ORDER = ['d', 'h', 'min', 's'];

/** Whether unit `next` comes after unit `last` in a sequence (`h` after `d`); undefined units never do. */
function follows(last: string | undefined, next: string | undefined): boolean {
  if (last === undefined || next === undefined) return false;
  return UNIT_ORDER.indexOf(next.toLowerCase()) > UNIT_ORDER.indexOf(last.toLowerCase());
}

/** Whether the token has no quoted or quote characters. */
function isPlain(token: Token): boolean {
  return !token.entries.some((entry) => entry.quoted || entry.mark);
}

/** Whether the token is a term with a prefix that names a field of a kind in `UNIT_KINDS`. */
function hasUnitPrefix(token: Token, context: TermContext): boolean {
  const body = syntaxAt(token.entries, 0, '!') ? token.entries.slice(1) : token.entries;
  const prefix = matchPrefix(body, context);
  return prefix !== null && prefix.fields.some((field) => kindsOf(field).some((kind) => UNIT_KINDS.has(kind)));
}

/**
 * The tokens with the spaces inside a unit sequence of a prefixed duration or relative term removed: a number and its
 * unit (`walk:<5 min`), and the next number of a sequence after a larger unit (`walk:<1 h 30 min`).
 */
function joinUnits(tokens: readonly Token[], context: TermContext): Token[] {
  const joined: Token[] = [];
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (!hasUnitPrefix(token, context)) {
      joined.push(token);
      continue;
    }
    let entries = token.entries;
    let end = token.end;
    while (index + 1 < tokens.length) {
      const next = tokens[index + 1];
      if (!isPlain(next)) break;
      const last = entries[entries.length - 1];
      if (last.quoted || last.mark) break;
      const nextText = textOf(next.entries);
      const tail = textOf(entries.slice(-4));
      const afterNumber = /\d/u.test(last.ch) && UNIT_LEAD.test(nextText);
      const lastUnit = ENDS_WITH_UNIT.exec(tail)?.[1];
      const nextUnit = DIGITS.test(nextText)
        ? index + 2 < tokens.length && isPlain(tokens[index + 2])
          ? UNIT_LEAD.exec(textOf(tokens[index + 2].entries))?.[1]
          : undefined
        : NUMBER_LEAD.exec(nextText)?.[1];
      const afterUnit = follows(lastUnit, nextUnit);
      if (!afterNumber && !afterUnit) break;
      entries = [...entries, ...next.entries];
      end = next.end;
      index++;
    }
    joined.push({ entries, start: token.start, end });
  }
  return joined;
}

interface Candidate {
  error: FilteringErrorObject;
  position: number;
}

/** The node of one term, or null for a term without alternatives; throws `TextError`. */
function parseTerm(token: Token, context: TermContext): FilterNode | null {
  let body = token.entries;
  const negated = syntaxAt(body, 0, '!');
  if (negated) body = body.slice(1);

  const prefix = matchPrefix(body, context);
  const alternativeEntries = splitAlternatives(prefix ? prefix.value : body);
  if (!alternativeEntries.length) {
    if (prefix) fail('empty_value', prefix.colon.position);
    if (negated) fail('empty_negation', token.start);
    return null;
  }

  const candidates: Candidate[] = [];
  const alternatives: Alternative[] = [];
  for (const entries of alternativeEntries) {
    try {
      alternatives.push(parseAlternative(entries, context));
    } catch (error) {
      if (!(error instanceof TextError)) throw error;
      candidates.push({ error: error.error, position: error.error.position! });
      break;
    }
  }

  // Every field of the set (list order), every kind of the field (definition order), every alternative (text order)
  // resolves to a node or declines; the term's `any` lists the nodes in that order.
  const fieldSet = prefix ? prefix.fields : context.fields.filter((field) => field.search !== false);
  const nodes: FilterNode[] = [];
  const resolved = alternatives.map(() => false);
  const accepted = alternatives.map(() => false);
  for (const field of fieldSet) {
    for (const kindName of kindsOf(field)) {
      const kind = context.filtering.kind(kindName)!;
      alternatives.forEach((alternative, index) => {
        if (!kind.syntax.includes(alternative.operator)) return;
        accepted[index] = true;
        const node = kind.resolve(alternative, field, context.kindContext);
        if (node) {
          nodes.push(node);
          resolved[index] = true;
        }
      });
    }
  }

  // Only a prefixed term reports an alternative no field resolves, with the first matched field's label.
  if (prefix) {
    const index = resolved.indexOf(false);
    if (index >= 0) {
      const alternative = alternatives[index];
      const field = prefix.fields[0].label;
      const error = accepted[index]
        ? filteringError(
            'invalid_value',
            { value: operandText(alternative), field },
            { position: alternative.position },
          )
        : filteringError(
            'unsupported_operator',
            { operator: alternative.operator, field },
            { position: alternative.position },
          );
      candidates.push({ error, position: alternative.position });
    }
  }

  const group = { any: nodes } as { any: FilterNode[]; term: TermAnnotation };
  if (context.kindContext.zone === null && needsZone(group, context.filtering)) {
    candidates.push({ error: filteringError('zone_required', {}, { position: token.start }), position: token.start });
  }
  if (candidates.length) {
    // The first error in text order.
    const first = candidates.reduce((best, candidate) => (candidate.position < best.position ? candidate : best));
    throw new TextError(first.error);
  }

  const term: TermAnnotation = {
    text: context.cps.slice(token.start, token.end).join(''),
    position: token.start,
    fields: prefix ? prefix.fields.map((field) => field.name) : null,
  };
  if (negated) term.negated = true;
  group.term = term;
  return negated ? { not: group } : group;
}

/**
 * The record of a filter text (docs/guide/syntax.md); never throws for any text. Positions count code points. The
 * record has `version`, `locale`, `zone` when given and `where`: an `all` of the term nodes in text order, null for a
 * text without terms.
 */
export function parseText(
  text: string,
  fields: readonly FieldDefinition[],
  locale: string,
  zone: string | null,
  filtering: Filtering,
): ParseResult {
  const cps = codePoints(text);
  const { limits } = filtering;
  if (cps.length > limits.textLength) {
    return {
      record: null,
      error: filteringError('too_long', { limit: limits.textLength }, { position: limits.textLength }),
    };
  }
  const context: TermContext = {
    cps,
    fields,
    filtering,
    kindContext: { locale, conventions: filtering.conventions(locale), zone, filtering },
  };
  const { tokens, unterminated } = tokenize(cps);
  const complete = joinUnits(unterminated === null ? tokens : tokens.slice(0, -1), context);
  const terms: FilterNode[] = [];
  let conditions = 0;
  try {
    for (const token of complete) {
      const node = parseTerm(token, context);
      if (!node) continue;
      conditions += countConditions(node);
      if (conditions > limits.conditions) fail('too_complex', token.start, { limit: limits.conditions });
      if (nodeDepth(node) + 1 > limits.depth) fail('too_complex', token.start, { limit: limits.depth });
      terms.push(node);
    }
  } catch (error) {
    if (error instanceof TextError) return { record: null, error: error.error };
    throw error;
  }
  if (unterminated !== null) {
    return { record: null, error: filteringError('unterminated_quote', {}, { position: unterminated }) };
  }
  const record = { version: 1, locale } as FilterRecord;
  if (zone !== null) record.zone = zone;
  record.where = terms.length ? { all: terms } : null;
  return { record, error: null };
}
