import { ListMixin, restViewSet } from '@dynamicforms/fastapi-viewsets';
import { type FieldDefinition, parse } from '@dynamicforms/filtering';
import {
  fieldsFromSchema,
  filterParamOf,
  filterParams,
  type OpenApiDocument,
  type SchemaFieldTexts,
} from '@dynamicforms/filtering/fastapi-viewsets';
import type { AxiosInstance } from 'axios';

interface Journey {
  id: number;
  walk: number;
  transfers: number;
}

// #region client
class JourneyApi extends restViewSet<Journey>()('id', [ListMixin]) {
  /** The fields of the `filter` parameter, labelled by `texts`. */
  async filterFields(texts: SchemaFieldTexts): Promise<FieldDefinition[]> {
    const document = await this.request<OpenApiDocument>('GET', '/schema', { tracked: false });
    return fieldsFromSchema(filterParamOf(document), texts);
  }
}
// #endregion client

export async function searchJourneys(http: AxiosInstance, text: string): Promise<Journey[]> {
  const labels: Record<string, string> = { walk: 'Hoja', transfers: 'Prestopi' };
  // #region search
  const api = new JourneyApi({ basePath: '/api/journeys', axiosInstance: http });
  const fields = await api.filterFields({ label: (name) => labels[name] });
  const result = parse(text, { fields, locale: 'sl' });
  return api.list({ ...filterParams(result) });
  // #endregion search
}
