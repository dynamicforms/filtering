import {
  codePointLength,
  codePoints,
  compareCodePoints,
  fold,
  foldCollation,
  foldMarks,
  isWhitespace,
  localeCollation,
  unaccent,
} from './unicode';

describe('isWhitespace', () => {
  it.each([0x09, 0x0a, 0x0d, 0x20, 0x85, 0xa0, 0x1680, 0x2000, 0x200a, 0x2028, 0x202f, 0x3000])(
    'treats U+%s as whitespace',
    (code) => {
      expect(isWhitespace(String.fromCodePoint(code))).toBe(true);
    },
  );

  it.each([0x1c, 0x1f, 0xfeff, 0x200b, 0x61, 0x5f])('does not treat U+%s as whitespace', (code) => {
    expect(isWhitespace(String.fromCodePoint(code))).toBe(false);
  });
});

describe('code points', () => {
  it('splits and counts code points, not UTF-16 code units', () => {
    expect(codePoints('a😀b')).toEqual(['a', '😀', 'b']);
    expect(codePointLength('a😀b')).toBe(3);
  });
});

describe('fold', () => {
  it('normalises to NFC and lower-cases', () => {
    expect(fold(`C${String.fromCodePoint(0x30c)}ebela`, 'sl')).toBe('čebela');
    expect(fold('NOVAK', 'en')).toBe('novak');
  });

  it('applies the tr and az tailoring of I and İ', () => {
    expect(fold('ISTANBUL', 'tr')).toBe('ıstanbul');
    expect(fold('İstanbul', 'az-Latn')).toBe('istanbul');
    expect(fold('I', 'en')).toBe('i');
  });
});

describe('unaccent', () => {
  it('applies the PostgreSQL rules', () => {
    expect(unaccent('Kovač Šoštanj')).toBe('Kovac Sostanj');
    expect(unaccent('Đorđe Łódź Straße Æsop Œuvre ﬁx İ')).toBe('Dorde Lodz Strasse AEsop OEuvre fix I');
    expect(unaccent('“a” – © ½')).toBe('"a" - (C)  1/2');
    expect(unaccent('c\u030c')).toBe('c');
    expect(unaccent('plain ascii')).toBe('plain ascii');
  });

  it('keeps code points without a rule', () => {
    expect(unaccent('שָׁלוֹם')).toBe('שָׁלוֹם');
    expect(unaccent('й ӂ 😀')).toBe('й ӂ 😀');
  });
});

describe('foldMarks', () => {
  it('folds case around the rules', () => {
    expect(foldMarks('ČRKA', 'sl')).toBe('crka');
    expect(foldMarks('© ẞ', 'sl')).toBe('(c) ss');
    expect(foldMarks('İstanbul', 'tr')).toBe('istanbul');
    expect(foldMarks('istanbul', 'tr')).toBe('istanbul');
  });
});

describe('collations', () => {
  it('compares code points, not UTF-16 code units', () => {
    expect(compareCodePoints('￿', '😀')).toBeLessThan(0);
    expect(compareCodePoints('a', 'ab')).toBeLessThan(0);
    expect(compareCodePoints('b', 'b')).toBe(0);
  });

  it('fold compares folded text by code point', () => {
    const collation = foldCollation('sl');
    expect(collation.name).toBe('fold');
    expect(collation.compare('Novak', 'novak')).toBe(0);
    expect(collation.compare('zupan', 'čuk')).toBeLessThan(0);
  });

  it('locale compares at primary strength in the locale order', () => {
    const collation = localeCollation('sl');
    expect(collation.name).toBe('locale');
    expect(collation.compare('Novak', 'novak')).toBe(0);
    expect(collation.compare('zupan', 'čuk')).toBeGreaterThan(0);
  });
});
