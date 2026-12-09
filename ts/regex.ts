import { WHITESPACE_RANGES } from './unicode';

/** Inclusive code point ranges, sorted and disjoint. */
type Ranges = [number, number][];

const MAX_CODE_POINT = 0x10ffff;
const MAX_REPEAT = 1000;
const META = new Set('\\.^$|?*+()[]{}/-');

function normalise(ranges: Ranges): Ranges {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const result: Ranges = [];
  for (const [from, to] of sorted) {
    const last = result[result.length - 1];
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to);
    else result.push([from, to]);
  }
  return result;
}

function complement(ranges: Ranges): Ranges {
  const result: Ranges = [];
  let next = 0;
  for (const [from, to] of normalise(ranges)) {
    if (from > next) result.push([next, from - 1]);
    next = to + 1;
  }
  if (next <= MAX_CODE_POINT) result.push([next, MAX_CODE_POINT]);
  return result;
}

const DIGIT: Ranges = [[0x30, 0x39]];
const WORD: Ranges = [
  [0x30, 0x39],
  [0x41, 0x5a],
  [0x5f, 0x5f],
  [0x61, 0x7a],
];
const SPACE: Ranges = WHITESPACE_RANGES.map(([from, to]) => [from, to]);
const DOT: Ranges = complement([
  [0x0a, 0x0a],
  [0x0d, 0x0d],
  [0x2028, 0x2029],
]);

const CLASS_ESCAPES: Record<string, Ranges> = {
  d: DIGIT,
  D: complement(DIGIT),
  w: WORD,
  W: complement(WORD),
  s: SPACE,
  S: complement(SPACE),
};

const hex = (cp: number) => `\\u{${cp.toString(16)}}`;

function rangesSource(ranges: Ranges): string {
  return normalise(ranges)
    .map(([from, to]) => (from === to ? hex(from) : `${hex(from)}-${hex(to)}`))
    .join('');
}

const classSource = (ranges: Ranges, negated = false) => `[${negated ? '^' : ''}${rangesSource(ranges)}]`;

const WORD_CLASS = classSource(WORD);
const BOUNDARY = `(?:(?<=${WORD_CLASS})(?!${WORD_CLASS})|(?<!${WORD_CLASS})(?=${WORD_CLASS}))`;
const NOT_BOUNDARY = `(?:(?<=${WORD_CLASS})(?=${WORD_CLASS})|(?<!${WORD_CLASS})(?!${WORD_CLASS}))`;

class RegexRefused extends Error {}

interface Fragment {
  source: string;
  /** The fragment contains an unbounded quantifier. */
  unbounded: boolean;
}

interface Atom extends Fragment {
  group: boolean;
  /** The atom matches no code point (`^`, `$`, `\b`, `\B`) and takes no quantifier. */
  assertion: boolean;
}

class PatternTranslator {
  private index = 0;

  constructor(private readonly cps: number[]) {}

  translate(): string {
    const result = this.pattern();
    if (this.index < this.cps.length) this.refuse();
    return result.source;
  }

  private refuse(): never {
    throw new RegexRefused();
  }

  private peek(offset = 0): string | undefined {
    const cp = this.cps[this.index + offset];
    return cp === undefined ? undefined : String.fromCodePoint(cp);
  }

  private pattern(): Fragment {
    const branches = [this.branch()];
    while (this.peek() === '|') {
      this.index++;
      branches.push(this.branch());
    }
    return { source: branches.map((b) => b.source).join('|'), unbounded: branches.some((b) => b.unbounded) };
  }

  private branch(): Fragment {
    let source = '';
    let unbounded = false;
    while (this.index < this.cps.length && this.peek() !== '|' && this.peek() !== ')') {
      const piece = this.piece();
      source += piece.source;
      unbounded ||= piece.unbounded;
    }
    return { source, unbounded };
  }

  private piece(): Fragment {
    const atom = this.atom();
    const quantifier = this.quantifier();
    if (!quantifier) return atom;
    if (atom.assertion) this.refuse();
    if (atom.group && quantifier.unbounded && atom.unbounded) this.refuse();
    return { source: atom.source + quantifier.source, unbounded: atom.unbounded || quantifier.unbounded };
  }

  private quantifier(): Fragment | null {
    const ch = this.peek();
    let source: string;
    let unbounded: boolean;
    if (ch === '*' || ch === '+' || ch === '?') {
      this.index++;
      source = ch;
      unbounded = ch !== '?';
    } else if (ch === '{') {
      this.index++;
      const min = this.integer();
      let max: number | null = min;
      if (this.peek() === ',') {
        this.index++;
        max = this.peek() === '}' ? null : this.integer();
      }
      if (this.peek() !== '}') this.refuse();
      this.index++;
      if (min > MAX_REPEAT || (max !== null && (max < min || max > MAX_REPEAT))) this.refuse();
      source = max === min ? `{${min}}` : `{${min},${max ?? ''}}`;
      unbounded = max === null;
    } else {
      return null;
    }
    if (this.peek() === '?') {
      this.index++;
      source += '?';
    }
    return { source, unbounded };
  }

  private integer(): number {
    let digits = '';
    while (/^[0-9]$/u.test(this.peek() ?? '')) {
      digits += this.peek();
      this.index++;
    }
    if (!digits) this.refuse();
    return digits.length > 4 ? MAX_REPEAT + 1 : Number(digits);
  }

  private atom(): Atom {
    const ch = this.peek();
    const simple = (source: string, assertion = false): Atom => ({ source, unbounded: false, group: false, assertion });
    if (ch === '(') {
      this.index++;
      if (this.peek() === '?') {
        if (this.peek(1) !== ':') this.refuse();
        this.index += 2;
      }
      const inner = this.pattern();
      if (this.peek() !== ')') this.refuse();
      this.index++;
      return { source: `(?:${inner.source})`, unbounded: inner.unbounded, group: true, assertion: false };
    }
    if (ch === '[') return simple(this.characterClass());
    if (ch === '\\') {
      this.index++;
      const escaped = this.peek();
      if (escaped === undefined) this.refuse();
      this.index++;
      if (escaped === 'b') return simple(BOUNDARY, true);
      if (escaped === 'B') return simple(NOT_BOUNDARY, true);
      if (Object.hasOwn(CLASS_ESCAPES, escaped)) return simple(classSource(CLASS_ESCAPES[escaped]));
      if (META.has(escaped)) return simple(hex(escaped.codePointAt(0)!));
      return this.refuse();
    }
    this.index++;
    if (ch === '.') return simple(classSource(DOT));
    if (ch === '^') return simple('^', true);
    if (ch === '$') return simple('$', true);
    if (META.has(ch!)) this.refuse();
    return simple(hex(ch!.codePointAt(0)!));
  }

  private characterClass(): string {
    this.index++;
    let negated = false;
    if (this.peek() === '^') {
      negated = true;
      this.index++;
    }
    const ranges: Ranges = [];
    let items = 0;
    for (;;) {
      const ch = this.peek();
      if (ch === undefined) this.refuse();
      if (ch === ']') {
        if (!items) this.refuse();
        this.index++;
        break;
      }
      items++;
      if (ch === '\\') {
        this.index++;
        const escaped = this.peek();
        if (escaped === undefined) this.refuse();
        this.index++;
        if (Object.hasOwn(CLASS_ESCAPES, escaped)) ranges.push(...CLASS_ESCAPES[escaped]);
        else if (META.has(escaped)) ranges.push([escaped.codePointAt(0)!, escaped.codePointAt(0)!]);
        else this.refuse();
        continue;
      }
      const from = ch.codePointAt(0)!;
      this.index++;
      const to = this.peek(1);
      if (this.peek() === '-' && to !== undefined && to !== ']' && to !== '\\') {
        this.index += 2;
        const end = to.codePointAt(0)!;
        if (end < from) this.refuse();
        ranges.push([from, end]);
      } else {
        ranges.push([from, from]);
      }
    }
    return classSource(ranges, negated);
  }
}

/** Whether `pattern` belongs to the portable subset (FLT-OPR-005) and has at most `maxLength` code points. */
export function isPortableRegex(pattern: string, maxLength: number): boolean {
  return translateRegex(pattern, maxLength) !== null;
}

/**
 * The JavaScript source of a pattern of the portable subset (FLT-OPR-006), for `RegExp` with flags `iu`; null for a
 * pattern outside the subset or longer than `maxLength` code points.
 */
export function translateRegex(pattern: string, maxLength: number = Infinity): string | null {
  const cps = Array.from(pattern, (ch) => ch.codePointAt(0)!);
  if (cps.length > maxLength) return null;
  try {
    const source = new PatternTranslator(cps).translate();
    new RegExp(source, 'iu');
    return source;
  } catch (_error) {
    return null;
  }
}

const compiled = new Map<string, RegExp | null>();

/** `pattern` compiled with the semantics of FLT-OPR-005 (case-insensitive); null outside the subset. */
export function compileRegex(pattern: string): RegExp | null {
  let result = compiled.get(pattern);
  if (result === undefined) {
    const source = translateRegex(pattern);
    result = source === null ? null : new RegExp(source, 'iu');
    if (compiled.size > 1000) compiled.clear();
    compiled.set(pattern, result);
  }
  return result;
}
