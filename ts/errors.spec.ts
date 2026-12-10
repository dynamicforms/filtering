import { ERROR_CODES, ERROR_NAMESPACE, FilteringError, filteringError, locatedError } from './errors';

describe('errors', () => {
  it('names the namespace and the codes of FLT-ERR-004', () => {
    expect(ERROR_NAMESPACE).toBe('filtering');
    expect(ERROR_CODES).toHaveLength(17);
  });

  it('builds error objects with the keys in order', () => {
    const error = filteringError('invalid_value', { value: 'x', field: 'Age' }, { position: 4 });
    expect(error).toEqual({ code: 'filtering.invalid_value', position: 4, params: { value: 'x', field: 'Age' } });
    expect(Object.keys(error)).toEqual(['code', 'position', 'params']);
    expect(Object.keys(locatedError(filteringError('invalid_regex'), { path: '/where' }))).toEqual([
      'code',
      'path',
      'params',
    ]);
  });

  it('carries the error object in FilteringError', () => {
    const error = new FilteringError(filteringError('too_long', { limit: 1 }, { position: 1 }));
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('FilteringError');
    expect(error.message).toBe('filtering.too_long');
    expect(error.error.params).toEqual({ limit: 1 });
  });
});
