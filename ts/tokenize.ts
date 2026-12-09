import { isWhitespace } from './unicode';

/** Opening quote characters and the character that closes each (§4.1). */
export const QUOTES: ReadonlyMap<string, string> = new Map([
  ['"', '"'],
  ['„', '“'],
  ['“', '”'],
  ['»', '«'],
  ['«', '»'],
]);

/** One code point of a token. */
export interface Entry {
  ch: string;
  /** Position of the code point in the filter text. */
  position: number;
  /** The code point is between quotes: it is literal. */
  quoted: boolean;
  /** The code point is a quote character: it belongs to no operand. */
  mark: boolean;
}

export interface Token {
  entries: Entry[];
  start: number;
  /** Position after the token's last code point. */
  end: number;
}

export interface Tokens {
  tokens: Token[];
  /** Position of a quote that is not closed; null when every quote is. */
  unterminated: number | null;
}

/** Splits the code points of a filter text into tokens (§4.1). */
export function tokenize(cps: readonly string[]): Tokens {
  const tokens: Token[] = [];
  let current: Token | null = null;
  let closing: string | null = null;
  let quoteStart = -1;
  for (let position = 0; position < cps.length; position++) {
    const ch = cps[position];
    if (closing === null && isWhitespace(ch)) {
      if (current) tokens.push(current);
      current = null;
      continue;
    }
    current ??= { entries: [], start: position, end: position };
    current.end = position + 1;
    if (closing === null && QUOTES.has(ch)) {
      closing = QUOTES.get(ch)!;
      quoteStart = position;
      current.entries.push({ ch, position, quoted: false, mark: true });
    } else if (closing !== null && ch === closing) {
      closing = null;
      current.entries.push({ ch, position, quoted: false, mark: true });
    } else {
      current.entries.push({ ch, position, quoted: closing !== null, mark: false });
    }
  }
  if (current) tokens.push(current);
  return { tokens, unterminated: closing === null ? null : quoteStart };
}

/** The code points of `entries` that are not quote characters. */
export function content(entries: readonly Entry[]): Entry[] {
  return entries.filter((entry) => !entry.mark);
}

/** Whether `entries[index]` is the unquoted code point `ch`. */
export function syntaxAt(entries: readonly Entry[], index: number, ch: string): boolean {
  const entry = entries[index];
  return entry !== undefined && !entry.quoted && !entry.mark && entry.ch === ch;
}

export const textOf = (entries: readonly Entry[]) => entries.map((entry) => entry.ch).join('');
