import { displayValue } from './common';

describe('displayValue', () => {
  it.each([
    [1],
    [null],
    [true],
    [[]],
    [{}],
    [[1, 'a', null, [2, { b: [3] }]]],
    [{ a: 1, 'b"c': [true, { d: null }], e: 'x\n' }],
    [[undefined, 1]],
    [{ a: undefined, b: 2 }],
  ])('writes %j as JSON.stringify does', (value) => {
    expect(displayValue(value)).toBe(JSON.stringify(value));
  });

  it('writes strings as they are', () => {
    expect(displayValue('a"b')).toBe('a"b');
  });
});
