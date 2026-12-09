import { WHITESPACE_RANGES } from './unicode';

/** Inclusive code point ranges, sorted and disjoint. */
type Ranges = readonly (readonly [number, number])[];

const MAX_REPEAT = 1000;
const MAX_SIZE = 1000;
const META = new Set('\\.^$|?*+()[]{}/-');

function normalise(ranges: Ranges): Ranges {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const result: [number, number][] = [];
  for (const [from, to] of sorted) {
    const last = result[result.length - 1];
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to);
    else result.push([from, to]);
  }
  return result;
}

const DIGIT: Ranges = [[0x30, 0x39]];
const WORD: Ranges = [
  [0x30, 0x39],
  [0x41, 0x5a],
  [0x5f, 0x5f],
  [0x61, 0x7a],
];
const SPACE: Ranges = WHITESPACE_RANGES;
const TERMINATORS: Ranges = [
  [0x0a, 0x0a],
  [0x0d, 0x0d],
  [0x2028, 0x2029],
];
const SETS: Record<string, Ranges> = { d: DIGIT, w: WORD, s: SPACE };

/** The code points of `ranges` and those outside any of `excluded`; the complement of these when `negated`. */
interface CharSet {
  negated: boolean;
  ranges: Ranges;
  excluded: Ranges[];
}

type Assertion = 'start' | 'end' | 'boundary' | 'notBoundary';

type Atom =
  | { type: 'literal'; cp: number }
  | { type: 'set'; set: CharSet }
  | { type: 'assertion'; kind: Assertion }
  | { type: 'group'; branches: Piece[][] };

interface Quantifier {
  min: number;
  max: number | null;
  lazy: boolean;
}

interface Piece {
  atom: Atom;
  quantifier: Quantifier | null;
}

const DOT: CharSet = { negated: true, ranges: TERMINATORS, excluded: [] };

class RegexRefused extends Error {}

class Parser {
  private index = 0;

  constructor(private readonly cps: number[]) {}

  parse(): Piece[][] {
    const result = this.pattern();
    if (this.index < this.cps.length) this.refuse();
    const [size] = measure(result);
    if (size > MAX_SIZE) this.refuse();
    return result;
  }

  private refuse(): never {
    throw new RegexRefused();
  }

  private peek(offset = 0): string | undefined {
    const cp = this.cps[this.index + offset];
    return cp === undefined ? undefined : String.fromCodePoint(cp);
  }

  private pattern(): Piece[][] {
    const branches = [this.branch()];
    while (this.peek() === '|') {
      this.index++;
      branches.push(this.branch());
    }
    return branches;
  }

  private branch(): Piece[] {
    const pieces: Piece[] = [];
    while (this.index < this.cps.length && this.peek() !== '|' && this.peek() !== ')') {
      const atom = this.atom();
      const quantifier = this.quantifier();
      if (quantifier && atom.type === 'assertion') this.refuse();
      pieces.push({ atom, quantifier });
    }
    return pieces;
  }

  private quantifier(): Quantifier | null {
    const ch = this.peek();
    let min: number;
    let max: number | null;
    if (ch === '*' || ch === '+' || ch === '?') {
      this.index++;
      min = ch === '+' ? 1 : 0;
      max = ch === '?' ? 1 : null;
    } else if (ch === '{') {
      this.index++;
      min = this.integer();
      max = min;
      if (this.peek() === ',') {
        this.index++;
        max = this.peek() === '}' ? null : this.integer();
      }
      if (this.peek() !== '}') this.refuse();
      this.index++;
      if (min > MAX_REPEAT || (max !== null && (max < min || max > MAX_REPEAT))) this.refuse();
    } else {
      return null;
    }
    const lazy = this.peek() === '?';
    if (lazy) this.index++;
    return { min, max, lazy };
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

  private escape(): string {
    const escaped = this.peek(1);
    if (escaped === undefined || !('dDwWsSbB'.includes(escaped) || META.has(escaped))) this.refuse();
    this.index += 2;
    return escaped;
  }

  private atom(): Atom {
    const ch = this.peek();
    if (ch === '(') {
      this.index++;
      if (this.peek() === '?') {
        if (this.peek(1) !== ':') this.refuse();
        this.index += 2;
      }
      const branches = this.pattern();
      if (this.peek() !== ')') this.refuse();
      this.index++;
      return { type: 'group', branches };
    }
    if (ch === '[') return { type: 'set', set: this.characterClass() };
    if (ch === '\\') {
      const escaped = this.escape();
      if (escaped === 'b') return { type: 'assertion', kind: 'boundary' };
      if (escaped === 'B') return { type: 'assertion', kind: 'notBoundary' };
      if ('dDwWsS'.includes(escaped)) {
        return {
          type: 'set',
          set: {
            negated: escaped !== escaped.toLowerCase(),
            ranges: SETS[escaped.toLowerCase()],
            excluded: [],
          },
        };
      }
      return { type: 'literal', cp: escaped.codePointAt(0)! };
    }
    if (ch === undefined || META.has(ch)) {
      if (ch === '.' || ch === '^' || ch === '$') {
        this.index++;
        if (ch === '.') return { type: 'set', set: DOT };
        return { type: 'assertion', kind: ch === '^' ? 'start' : 'end' };
      }
      this.refuse();
    }
    this.index++;
    return { type: 'literal', cp: ch.codePointAt(0)! };
  }

  private characterClass(): CharSet {
    this.index++;
    const negated = this.peek() === '^';
    if (negated) this.index++;
    const ranges: [number, number][] = [];
    const excluded: Ranges[] = [];
    let items = 0;
    for (;;) {
      const ch = this.peek();
      if (ch === undefined) this.refuse();
      if (ch === ']') {
        if (!items) this.refuse();
        this.index++;
        return { negated, ranges: normalise(ranges), excluded };
      }
      items++;
      if (ch === '\\') {
        const escaped = this.escape();
        if (escaped === 'b' || escaped === 'B') this.refuse();
        if ('dws'.includes(escaped)) ranges.push(...SETS[escaped].map(([from, to]): [number, number] => [from, to]));
        else if ('DWS'.includes(escaped)) excluded.push(SETS[escaped.toLowerCase()]);
        else ranges.push([escaped.codePointAt(0)!, escaped.codePointAt(0)!]);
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
  }
}

/** The size of a pattern and whether it contains an unbounded quantifier; throws for one nested under another. */
function measure(branches: Piece[][]): [number, boolean] {
  let size = 0;
  let found = false;
  for (const branch of branches) {
    for (const { atom, quantifier } of branch) {
      const [atomSize, inner] = atom.type === 'group' ? measure(atom.branches) : [1, false];
      const outer = quantifier !== null && quantifier.max === null;
      if (inner && outer) throw new RegexRefused();
      const copies = quantifier === null ? 1 : Math.max(1, quantifier.max ?? quantifier.min);
      size += atomSize * copies;
      found ||= inner || outer;
    }
  }
  return [size, found];
}

function parsePattern(pattern: string, maxLength: number): Piece[][] | null {
  const cps = Array.from(pattern, (ch) => ch.codePointAt(0)!);
  if (cps.length > maxLength) return null;
  try {
    return new Parser(cps).parse();
  } catch (error) {
    if (error instanceof RegexRefused) return null;
    throw error;
  }
}

/** Whether `pattern` belongs to the portable subset (FLT-OPR-005) and has at most `maxLength` code points. */
export function isPortableRegex(pattern: string, maxLength: number): boolean {
  return parsePattern(pattern, maxLength) !== null;
}

/** No code point from here on has a lower-case mapping. */
const CASED_END = 0x20000;

/** The default lower-case mapping of `cp` when it is one code point, else `cp`. */
function canon(cp: number): number {
  const lower = String.fromCodePoint(cp).toLowerCase();
  const first = lower.codePointAt(0)!;
  return lower.length === String.fromCodePoint(first).length ? first : cp;
}

let variantTable: Map<number, number[]> | null = null;

function variantsOf(): Map<number, number[]> {
  if (variantTable === null) {
    const classes = new Map<number, Set<number>>();
    for (let cp = 0; cp < CASED_END; cp++) {
      const folded = canon(cp);
      if (folded === cp) continue;
      let members = classes.get(folded);
      if (!members) classes.set(folded, (members = new Set()));
      members.add(cp);
    }
    variantTable = new Map();
    for (const [folded, members] of classes) {
      if (canon(folded) === folded) members.add(folded);
      variantTable.set(
        folded,
        [...members].sort((a, b) => a - b),
      );
    }
  }
  return variantTable;
}

/** The code points that match `cp` case-insensitively (FLT-OPR-005), `cp` included. */
function caseVariants(cp: number): readonly number[] {
  if (cp >= CASED_END) return [cp];
  return variantsOf().get(canon(cp)) ?? [cp];
}

const inRanges = (cp: number, ranges: Ranges) => ranges.some(([from, to]) => cp >= from && cp <= to);

/** Whether `cp` matches `set` case-insensitively (FLT-OPR-005). */
function setMatches(set: CharSet, cp: number): boolean {
  const variants = caseVariants(cp);
  const inside =
    variants.some((v) => inRanges(v, set.ranges)) ||
    set.excluded.some((base) => !variants.some((v) => inRanges(v, base)));
  return inside !== set.negated;
}

const WORD_SET: CharSet = { negated: false, ranges: WORD, excluded: [] };

type Instruction =
  | { op: 'char'; test: (cp: number) => boolean }
  | { op: 'split'; first: number; second: number }
  | { op: 'jump'; to: number }
  | { op: 'assert'; kind: Assertion }
  | { op: 'match' };

/** Instructions: consume one code point, split, jump, assert, match. */
class Program {
  readonly code: Instruction[] = [];

  private split(): { op: 'split'; first: number; second: number } {
    const instruction = {
      op: 'split' as const,
      first: this.code.length + 1,
      second: -1,
    };
    this.code.push(instruction);
    return instruction;
  }

  pattern(branches: Piece[][]): void {
    const exits: { op: 'jump'; to: number }[] = [];
    for (const branch of branches.slice(0, -1)) {
      const split = this.split();
      this.branch(branch);
      const exit = { op: 'jump' as const, to: -1 };
      this.code.push(exit);
      exits.push(exit);
      split.second = this.code.length;
    }
    this.branch(branches[branches.length - 1]);
    for (const exit of exits) exit.to = this.code.length;
  }

  private branch(pieces: Piece[]): void {
    for (const { atom, quantifier } of pieces) {
      if (!quantifier) {
        this.atom(atom);
        continue;
      }
      for (let i = 0; i < quantifier.min; i++) this.atom(atom);
      if (quantifier.max === null) {
        const start = this.code.length;
        const split = this.split();
        this.atom(atom);
        this.code.push({ op: 'jump', to: start });
        split.second = this.code.length;
      } else {
        for (let i = quantifier.min; i < quantifier.max; i++) {
          const split = this.split();
          this.atom(atom);
          split.second = this.code.length;
        }
      }
    }
  }

  private atom(atom: Atom): void {
    switch (atom.type) {
      case 'group':
        this.pattern(atom.branches);
        break;
      case 'literal': {
        const variants = new Set(caseVariants(atom.cp));
        this.code.push({ op: 'char', test: (cp) => variants.has(cp) });
        break;
      }
      case 'set': {
        const set = atom.set;
        this.code.push({ op: 'char', test: (cp) => setMatches(set, cp) });
        break;
      }
      case 'assertion':
        this.code.push({ op: 'assert', kind: atom.kind });
        break;
    }
  }
}

/** The program positions to enter before a code point, with the context of the assertions. */
interface State {
  entry: number[];
  atStart: boolean;
  prevWord: boolean;
  next: Map<number, State | true>;
  final?: boolean;
}

const MAX_STATES = 1000;

/** A compiled pattern of the portable subset. */
export interface RegexMatcher {
  /** Whether the pattern matches anywhere in `text`, case-insensitively (FLT-OPR-005). */
  test(text: string): boolean;
}

/**
 * A pattern of the subset (FLT-OPR-005) as a program whose positions advance together, one code point at a time: the
 * work is linear in the length of the text. Transitions are cached per state (a lazy automaton).
 */
class Matcher implements RegexMatcher {
  private readonly code: Instruction[];
  private states = new Map<string, State>();

  constructor(branches: Piece[][]) {
    const program = new Program();
    program.pattern(branches);
    program.code.push({ op: 'match' });
    this.code = program.code;
  }

  private state(entry: number[], atStart: boolean, prevWord: boolean): State {
    const key = `${entry.join(',')}|${atStart ? 1 : 0}${prevWord ? 1 : 0}`;
    let state = this.states.get(key);
    if (!state) {
      if (this.states.size >= MAX_STATES) this.states = new Map();
      state = { entry, atStart, prevWord, next: new Map() };
      this.states.set(key, state);
    }
    return state;
  }

  /** The consuming positions reachable from the state's entry, and whether the match is reachable. */
  private closure(state: State, atEnd: boolean, nextWord: boolean): [number[], boolean] {
    const seen = new Set<number>();
    const chars: number[] = [];
    const stack = [...state.entry].reverse();
    while (stack.length) {
      const pc = stack.pop()!;
      if (seen.has(pc)) continue;
      seen.add(pc);
      const instruction = this.code[pc];
      switch (instruction.op) {
        case 'char':
          chars.push(pc);
          break;
        case 'split':
          stack.push(instruction.second, instruction.first);
          break;
        case 'jump':
          stack.push(instruction.to);
          break;
        case 'assert': {
          const { kind } = instruction;
          if (
            (kind === 'start' && state.atStart) ||
            (kind === 'end' && atEnd) ||
            (kind === 'boundary' && state.prevWord !== nextWord) ||
            (kind === 'notBoundary' && state.prevWord === nextWord)
          ) {
            stack.push(pc + 1);
          }
          break;
        }
        case 'match':
          return [chars, true];
      }
    }
    return [chars, false];
  }

  private step(state: State, cp: number): State | true {
    const word = setMatches(WORD_SET, cp);
    const [chars, matched] = this.closure(state, false, word);
    let result: State | true;
    if (matched) {
      result = true;
    } else {
      const entry = new Set([0]);
      for (const pc of chars) {
        const instruction = this.code[pc] as {
          op: 'char';
          test: (cp: number) => boolean;
        };
        if (instruction.test(cp)) entry.add(pc + 1);
      }
      result = this.state(
        [...entry].sort((a, b) => a - b),
        false,
        word,
      );
    }
    state.next.set(cp, result);
    return result;
  }

  test(text: string): boolean {
    let state = this.state([0], true, false);
    for (const ch of text) {
      const cp = ch.codePointAt(0)!;
      const following = state.next.get(cp) ?? this.step(state, cp);
      if (following === true) return true;
      state = following;
    }
    state.final ??= this.closure(state, true, false)[1];
    return state.final;
  }
}

const hex = (cp: number) => `\\u{${cp.toString(16)}}`;

const rangesSource = (ranges: Ranges) =>
  ranges.map(([from, to]) => (from === to ? hex(from) : `${hex(from)}-${hex(to)}`)).join('');

/**
 * The source of a set. Every negation stays a negated class, never an explicit complement, which case-insensitive
 * matching would widen to the case variants of the excluded code points.
 */
function setSource(set: CharSet): string {
  const positive = set.ranges.length ? `[${rangesSource(set.ranges)}]` : '';
  const excluded = set.excluded.map(rangesSource);
  if (!set.negated) {
    const options = [...(positive ? [positive] : []), ...excluded.map((base) => `[^${base}]`)];
    return options.length === 1 ? options[0] : `(?:${options.join('|')})`;
  }
  if (!excluded.length) return `[^${rangesSource(set.ranges)}]`;
  const lookaheads =
    (positive ? `(?!${positive})` : '') +
    excluded
      .slice(1)
      .map((base) => `(?=[${base}])`)
      .join('');
  return `(?:${lookaheads}[${excluded[0]}])`;
}

const WORD_CLASS = `[${rangesSource(WORD)}]`;
const ASSERTIONS: Record<Assertion, string> = {
  start: '^',
  end: '$',
  boundary: `(?:(?<=${WORD_CLASS})(?!${WORD_CLASS})|(?<!${WORD_CLASS})(?=${WORD_CLASS}))`,
  notBoundary: `(?:(?<=${WORD_CLASS})(?=${WORD_CLASS})|(?<!${WORD_CLASS})(?!${WORD_CLASS}))`,
};

function quantifierSource({ min, max, lazy }: Quantifier): string {
  let source: string;
  if (min === 0 && max === null) source = '*';
  else if (min === 1 && max === null) source = '+';
  else if (min === 0 && max === 1) source = '?';
  else if (min === max) source = `{${min}}`;
  else source = `{${min},${max ?? ''}}`;
  return lazy ? `${source}?` : source;
}

function atomSource(atom: Atom): string {
  switch (atom.type) {
    case 'literal':
      return hex(atom.cp);
    case 'set':
      return setSource(atom.set);
    case 'assertion':
      return ASSERTIONS[atom.kind];
    case 'group':
      return `(?:${patternSource(atom.branches)})`;
  }
}

function patternSource(branches: Piece[][]): string {
  return branches
    .map((branch) =>
      branch
        .map((piece) => atomSource(piece.atom) + (piece.quantifier ? quantifierSource(piece.quantifier) : ''))
        .join(''),
    )
    .join('|');
}

/**
 * The JavaScript source of a pattern of the portable subset (FLT-OPR-006), for `RegExp` with flags `iu`; null for a
 * pattern outside the subset or longer than `maxLength` code points. `RegExp` folds case by Unicode simple case
 * folding and backtracks; `compileRegex` has the semantics of FLT-OPR-005 and linear matching.
 */
export function translateRegex(pattern: string, maxLength: number = Infinity): string | null {
  const branches = parsePattern(pattern, maxLength);
  return branches === null ? null : patternSource(branches);
}

const compiled = new Map<string, RegexMatcher | null>();

/** The matcher of `pattern` with the semantics of FLT-OPR-005 (case-insensitive); null outside the subset. */
export function compileRegex(pattern: string): RegexMatcher | null {
  let result = compiled.get(pattern);
  if (result === undefined) {
    const branches = parsePattern(pattern, Infinity);
    result = branches === null ? null : new Matcher(branches);
    if (compiled.size > 1000) compiled.clear();
    compiled.set(pattern, result);
  }
  return result;
}
