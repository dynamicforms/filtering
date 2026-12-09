import { content, syntaxAt, textOf, tokenize } from './tokenize';
import { codePoints } from './unicode';

const tokens = (text: string) => tokenize(codePoints(text));

describe('tokenize', () => {
  it('splits at whitespace outside quotes and records positions in code points', () => {
    const { tokens: result, unterminated } = tokens(` 😀novak  12${String.fromCodePoint(0xa0)}bled`);
    expect(unterminated).toBeNull();
    expect(result.map((token) => [textOf(content(token.entries)), token.start, token.end])).toEqual([
      ['😀novak', 1, 7],
      ['12', 9, 11],
      ['bled', 12, 16],
    ]);
  });

  it('keeps quoted whitespace and marks quote characters', () => {
    const [token] = tokens('da"te cr"eated:2026').tokens;
    expect(textOf(content(token.entries))).toBe('date created:2026');
    expect(token.entries.filter((entry) => entry.mark).map((entry) => entry.position)).toEqual([2, 8]);
    expect(token.entries.find((entry) => entry.ch === ' ')?.quoted).toBe(true);
  });

  it('treats typographic quotes as quotes closed by their partner', () => {
    expect(tokens('„Cesta svobode“').tokens).toHaveLength(1);
    expect(tokens('“a b”').tokens).toHaveLength(1);
    expect(tokens('»a b«').tokens).toHaveLength(1);
    expect(tokens('«a b»').tokens).toHaveLength(1);
    expect(textOf(content(tokens('„a"b“').tokens[0].entries))).toBe('a"b');
  });

  it('reports the opening quote that is not closed', () => {
    expect(tokens('novak "Cesta').unterminated).toBe(6);
    expect(tokens('„a b”').unterminated).toBe(0);
  });

  it('tells quoted code points from syntax', () => {
    const [token] = tokens('a":"b:c').tokens;
    const chars = content(token.entries);
    expect(syntaxAt(chars, 1, ':')).toBe(false);
    expect(syntaxAt(chars, 3, ':')).toBe(true);
  });
});
