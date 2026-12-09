import type { ColumnDefinition, ResponsiveColumnDefinitions } from '@dynamicforms/vue-grid';
import { HtmlString } from '@dynamicforms/vuetify-inputs';

import { parse } from '../../index';

import { type ColumnFieldDefinition, fieldsFromColumns } from './index';

const COLUMNS: ColumnDefinition[] = [
  { fieldName: 'name', label: 'Name' },
  { fieldName: 'surname', label: 'Surname' },
  { fieldName: 'age', label: 'Age' },
  { fieldName: 'created', label: 'Date created' },
  { fieldName: 'actions', label: '' },
];

const DEFINITIONS: Record<string, ColumnFieldDefinition> = {
  name: { kind: 'text' },
  surname: { kind: 'text', aliases: ['family'] },
  age: { kind: 'number' },
  created: { kind: 'datetime', search: false },
  actions: { kind: 'text' },
  city: { kind: 'text' },
};

describe('fieldsFromColumns', () => {
  it('labels the definitions of a flat list in column order', () => {
    expect(fieldsFromColumns(COLUMNS, DEFINITIONS)).toEqual([
      { name: 'name', label: 'Name', kind: 'text' },
      { name: 'surname', label: 'Surname', kind: 'text', aliases: ['family'] },
      { name: 'age', label: 'Age', kind: 'number' },
      { name: 'created', label: 'Date created', kind: 'datetime', search: false },
    ]);
  });

  it('collects the columns of every responsive layout, unique by field name, the first label winning', () => {
    const responsive: ResponsiveColumnDefinitions = [
      { cssClass: 'narrow', columns: [{ fieldName: 'name', label: 'Name' }] },
      {
        cssClass: 'wide',
        columns: [
          { fieldName: 'name', label: 'Full name' },
          { fieldName: 'city', label: 'City' },
        ],
      },
    ];
    expect(fieldsFromColumns(responsive, DEFINITIONS)).toEqual([
      { name: 'name', label: 'Name', kind: 'text' },
      { name: 'city', label: 'City', kind: 'text' },
    ]);
  });

  it('takes a later label of a field whose first column has an empty one', () => {
    const responsive = [
      { cssClass: 'narrow', columns: [{ fieldName: 'name', label: '' }] },
      { cssClass: 'wide', columns: [{ fieldName: 'name', label: 'Name' }] },
    ];
    expect(fieldsFromColumns(responsive, DEFINITIONS)).toEqual([{ name: 'name', label: 'Name', kind: 'text' }]);
  });

  it('reads the text of a function label and of an HTML label', () => {
    const columns = [
      { fieldName: 'name', label: () => 'Name' },
      { fieldName: 'city', label: new HtmlString('<b>City</b> &amp; post') },
    ];
    const fields = fieldsFromColumns(columns, DEFINITIONS);
    expect(fields).toEqual([
      { name: 'name', label: 'Name', kind: 'text' },
      { name: 'city', label: 'City & post', kind: 'text' },
    ]);
    expect(parse('post:x', { fields, locale: 'en', zone: null }).record?.where).toMatchObject({
      all: [{ term: { fields: ['city'] } }],
    });
  });

  it('leaves out columns without a definition', () => {
    const columns = [...COLUMNS, { fieldName: 'toString', label: 'Inherited' }, { fieldName: 'x', label: 'X' }];
    expect(fieldsFromColumns(columns, DEFINITIONS).map((field) => field.name)).toEqual([
      'name',
      'surname',
      'age',
      'created',
    ]);
  });

  it('names a field by its definition when it has a name', () => {
    const columns = [{ fieldName: 'owner_name', label: 'Owner' }];
    expect(fieldsFromColumns(columns, { owner_name: { name: 'owner', kind: 'text' } })).toEqual([
      { name: 'owner', label: 'Owner', kind: 'text' },
    ]);
  });

  it('is empty without columns', () => {
    expect(fieldsFromColumns(undefined, DEFINITIONS)).toEqual([]);
    expect(fieldsFromColumns(null, DEFINITIONS)).toEqual([]);
    expect(fieldsFromColumns([], DEFINITIONS)).toEqual([]);
  });
});
