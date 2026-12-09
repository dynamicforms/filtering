import {
  builtInConventions,
  canonicalTag,
  CLDR_VERSION,
  isWellFormedTag,
  lookupChain,
  lookupConventions,
} from './locale';

describe('isWellFormedTag', () => {
  it.each([
    'sl',
    'en-GB',
    'en-gb',
    'sr-Latn-RS',
    'zh-Hant-TW',
    'de-CH-1996',
    'es-419',
    'ca-ES-valencia',
    'en-US-u-ca-gregory',
    'x-private',
    'und',
  ])('accepts %s', (tag) => {
    expect(isWellFormedTag(tag)).toBe(true);
  });

  it.each(['', 'e', 'en_GB', 'en-', '-en', 'en-toolongsubtag', 'en-GB-', '12'])('refuses %j', (tag) => {
    expect(isWellFormedTag(tag)).toBe(false);
  });
});

describe('canonicalTag', () => {
  it.each([
    ['EN-gb', 'en-GB'],
    ['sr-latn-rs', 'sr-Latn-RS'],
    ['es-419', 'es-419'],
    ['CA-es-VALENCIA', 'ca-ES-valencia'],
    ['en-u-CA-gregory', 'en-u-ca-gregory'],
  ])('%s is %s', (tag, expected) => {
    expect(canonicalTag(tag)).toBe(expected);
  });
});

describe('lookup', () => {
  it('drops subtags, then falls back to root', () => {
    expect(lookupChain('sr-latn-rs')).toEqual(['sr-Latn-RS', 'sr-Latn', 'sr', 'root']);
  });

  it('names the CLDR release', () => {
    expect(CLDR_VERSION).toMatch(/^\d+/u);
  });

  it.each([
    ['sl', { decimal: ',', dateOrder: 'DMY', dateSeparator: '.', hour12: false }],
    ['en', { decimal: '.', dateOrder: 'MDY', dateSeparator: '/', hour12: true }],
    ['en-gb', { decimal: '.', dateOrder: 'DMY', dateSeparator: '/', hour12: false }],
    ['de', { decimal: ',', dateOrder: 'DMY', dateSeparator: '.', hour12: false }],
    ['ja', { decimal: '.', dateOrder: 'YMD', dateSeparator: '/', hour12: false }],
    ['xx-YY', { decimal: '.', dateOrder: 'YMD', dateSeparator: '-', hour12: false }],
    ['constructor', { decimal: '.', dateOrder: 'YMD', dateSeparator: '-', hour12: false }],
  ])('%s has the conventions of the shipped table', (tag, expected) => {
    expect(builtInConventions(tag)).toEqual(expected);
  });

  it('prefers overrides over the table along the chain', () => {
    const overrides = new Map([['sl', { decimal: '.', dateOrder: 'DMY' as const, dateSeparator: '.', hour12: false }]]);
    expect(lookupConventions('sl-SI', overrides).decimal).toBe(',');
    expect(lookupConventions('sl-IT', overrides).decimal).toBe('.');
  });
});
