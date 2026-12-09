import { compileRegex, isPortableRegex, translateRegex } from './regex';

describe('portable subset', () => {
  it.each([
    '^nov',
    'a|b',
    '(?:ab)*c',
    '(ab)+',
    'a{2}',
    'a{2,}',
    'a{2,3}?',
    '\\d+\\-\\d',
    '[a-z]+',
    '[^\\s]',
    '[a-]',
    '[-a]',
    '[\\d_]',
    '\\bnov\\B',
    '\\.\\/\\\\',
    'č$',
    '',
    '(a|b)*',
    '(a+){2}',
    '(a*)?',
    '(a|a)*b',
    'a{1000}',
    '(a{100}){10}',
  ])('accepts %j', (pattern) => {
    expect(isPortableRegex(pattern, 200)).toBe(true);
  });

  it.each([
    ['(a+)+', 'unbounded under unbounded'],
    ['(a*)*', 'unbounded under unbounded'],
    ['(a|b+)*', 'unbounded inside an alternative under unbounded'],
    ['(a{1,})+', 'open repetition under unbounded'],
    ['((a)+)*', 'nested group'],
    ['a{3,2}', 'max below min'],
    ['a{1001}', 'above 1000'],
    ['a{1,1001}', 'above 1000'],
    ['a{,2}', 'no minimum'],
    ['^*', 'quantified anchor'],
    ['\\b+', 'quantified boundary'],
    ['[]', 'empty class'],
    ['[z-a]', 'reversed range'],
    ['[\\b]', 'boundary in a class'],
    ['(?=a)', 'lookahead'],
    ['(?<n>a)', 'named group'],
    ['\\1', 'backreference'],
    ['\\p{L}', 'Unicode class'],
    ['a/b', 'unescaped slash'],
    ['a-b', 'unescaped hyphen'],
    ['a**', 'double quantifier'],
    ['(a', 'unclosed group'],
    ['a)', 'unopened group'],
    ['[a', 'unclosed class'],
    ['a{2', 'unclosed repetition'],
    ['\\', 'trailing backslash'],
    ['a{1000}b', 'size above 1000'],
    ['(a{100}){11}', 'size above 1000'],
  ])('refuses %j (%s)', (pattern) => {
    expect(isPortableRegex(pattern, 200)).toBe(false);
  });

  it('refuses a pattern longer than the limit in code points', () => {
    expect(isPortableRegex('😀😀😀', 3)).toBe(true);
    expect(isPortableRegex('😀😀😀😀', 3)).toBe(false);
  });

  it('never passes a pattern through unchanged', () => {
    expect(translateRegex('a')).not.toBe('a');
  });
});

describe('compiled semantics', () => {
  const test = (pattern: string, text: string) => compileRegex(pattern)!.test(text);

  it('is case-insensitive and finds a match anywhere', () => {
    expect(test('nov', 'Ana NOVAK')).toBe(true);
    expect(test('^č', 'Čebela')).toBe(true);
  });

  it('reads \\d, \\w and \\b as ASCII', () => {
    expect(test('\\d', '٣')).toBe(false);
    expect(test('^\\w+$', 'abc_1')).toBe(true);
    expect(test('\\w', 'č')).toBe(false);
    expect(test('\\bnov', 'Ananov')).toBe(false);
    expect(test('\\bnov', 'Ana Novak')).toBe(true);
  });

  it('reads \\s as the whitespace of the syntax', () => {
    expect(test('\\s', String.fromCodePoint(0x85))).toBe(true);
    expect(test('\\s', String.fromCodePoint(0xfeff))).toBe(false);
    expect(test('[\\s]', String.fromCodePoint(0x3000))).toBe(true);
    expect(test('^\\S$', String.fromCodePoint(0xfeff))).toBe(true);
  });

  it('does not match line terminators with a dot', () => {
    expect(test('a.c', 'a\nc')).toBe(false);
    expect(test('a.c', `a${String.fromCodePoint(0x2028)}c`)).toBe(false);
    expect(test('a.c', 'a😀c')).toBe(true);
  });

  it('is null outside the subset', () => {
    expect(compileRegex('(a+)+')).toBeNull();
  });

  it.each([
    ['a\\Wb', 'asb', false],
    ['a\\Wb', 'akb', false],
    ['a\\Wb', 'aib', false],
    ['a[\\W]b', 'aKb', false],
    ['a\\Wb', 'a\u017fb', true],
    ['k', '\u212a', true],
    ['s', '\u017f', false],
    ['i', '\u0131', false],
    ['i', '\u0130', false],
    ['\u0131', 'I', false],
    ['[^\\Wx]', 'y', true],
    ['[^\\Wx]', 'x', false],
    ['[^\\Wx]', '-', false],
    ['[\\Dx]', 'X', true],
    ['[\\Dx]', '5', false],
    ['(a?)*b', 'aab', true],
    ['^a{2,3}$', 'aaaa', false],
    ['', '', true],
  ])('matches %j against %j: %s', (pattern, text, found) => {
    expect(test(pattern, text)).toBe(found);
  });

  it.each([
    ['(a|a)*b', 'a'.repeat(30)],
    ['.*.*.*.*.*.*x', 'a'.repeat(200)],
    ['(a?){25}a{25}', 'a'.repeat(24)],
    ['.*.*x', 'a'.repeat(100_000)],
  ])('matches %j in linear time', (pattern, text) => {
    const start = performance.now();
    expect(test(pattern, text)).toBe(false);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe('translation', () => {
  it('keeps negations as negated classes', () => {
    const regex = new RegExp(translateRegex('a\\W[\\Dx]')!, 'iu');
    expect(regex.test('a-y')).toBe(true);
    expect(regex.test('asy')).toBe(false);
    expect(regex.test('a-5')).toBe(false);
  });
});
