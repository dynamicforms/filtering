// The examples import the package by name; these mocks resolve the names to the sources.
vi.mock('@dynamicforms/filtering', () => import('../../ts/index'));
vi.mock('@dynamicforms/filtering/memory', () => import('../../ts/plugins/memory/index'));
vi.mock('@dynamicforms/filtering/locales/en.json', () => import('../../dynamicforms_filtering/data/locales/en.json'));

import { search } from './extending';
import { quickStart } from './quick-start';

describe('documentation examples', () => {
  it('quick start', () => {
    expect(quickStart()).toEqual({ ids: [1, 4], description: 'Walking time < 30 min and Transfers ≤ 1' });
  });

  it.each([
    ['departure:morning', [1, 3]],
    ['departure:morning walk:~30', [1]],
    ['departure:<8:00', [1]],
  ])('extension kind and operator: %s', (text, ids) => {
    expect(search(text)).toEqual(ids);
  });
});
