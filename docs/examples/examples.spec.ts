// The examples import the package by name; these mocks resolve the names to the sources.
vi.mock('@dynamicforms/filtering', () => import('../../ts/index'));
vi.mock('@dynamicforms/filtering/fastapi-viewsets', () => import('../../ts/plugins/fastapi-viewsets/index'));
vi.mock('@dynamicforms/filtering/memory', () => import('../../ts/plugins/memory/index'));
vi.mock('@dynamicforms/filtering/locales/en.json', () => import('../../dynamicforms_filtering/data/locales/en.json'));

import axios, { type AxiosAdapter } from 'axios';

import { search } from './extending';
import { searchJourneys } from './journeys-client';
import SCHEMA from './journeys-schema.json';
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

  it('fastapi-viewsets client: fields from the viewset schema', async () => {
    // The application serves the viewset under /api; the paths of its /schema have no prefix.
    const requests: { url?: string; filter?: unknown }[] = [];
    const adapter: AxiosAdapter = async (config) => {
      requests.push({ url: config.url, filter: config.params?.filter });
      const data = config.url === '/api/journeys/schema' ? SCHEMA : [{ id: 1, walk: 25, transfers: 0 }];
      return { data, status: 200, statusText: 'OK', headers: {}, config };
    };
    const journeys = await searchJourneys(axios.create({ adapter }), 'Hoja:<30 Prestopi:<=1');
    expect(journeys).toEqual([{ id: 1, walk: 25, transfers: 0 }]);
    const list = requests.find((request) => request.url === '/api/journeys');
    expect(JSON.parse(list?.filter as string).where).toMatchObject({
      all: [
        { any: [{ field: 'walk', kind: 'duration', op: 'lt', value: 1800 }] },
        { any: [{ field: 'transfers', kind: 'number', op: 'lte', value: '1' }] },
      ],
    });
  });
});
