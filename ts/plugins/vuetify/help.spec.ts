import { createFiltering, Filtering } from '../../filtering';
import { textKind } from '../../kinds';
import type { FieldDefinition } from '../../types';
import { catalogueTranslator } from '../../vectors';

import { fieldsHelpSection, filterInputHelpHtml } from './help';

const FIELDS: FieldDefinition[] = [
  { name: 'name', label: 'Name', kind: 'text', aliases: ['who', 'person'] },
  { name: 'arrival', label: 'Arrival', kind: ['datetime', 'date', 'time'], search: false },
  { name: 'age', label: 'Age', kind: 'number' },
];

const filtering = new Filtering();

describe('fieldsHelpSection', () => {
  it('lists every field with its aliases, its kinds and whether plain words search it', () => {
    expect(fieldsHelpSection(FIELDS, catalogueTranslator('en'), filtering)).toEqual({
      heading: 'Columns',
      items: [
        'Name (also who, person): Text',
        'Arrival: Dates, Times of day, only with the column name',
        'Age: Numbers',
      ],
    });
  });

  it('is in the language of t', () => {
    expect(fieldsHelpSection(FIELDS.slice(0, 2), catalogueTranslator('sl'), filtering)).toEqual({
      heading: 'Stolpci',
      items: ['Name (tudi who, person): Besedilo', 'Arrival: Datumi, Ure, samo z imenom stolpca'],
    });
  });

  it('names a kind without help by its name', () => {
    const extended = createFiltering({ kinds: [{ ...textKind, name: 'code', help: undefined }] });
    const fields: FieldDefinition[] = [{ name: 'code', label: 'Code', kind: 'code' }];

    expect(fieldsHelpSection(fields, catalogueTranslator('en'), extended).items).toEqual(['Code: code']);
  });

  it('throws for a field list that FLT-FLD-001 refuses', () => {
    expect(() =>
      fieldsHelpSection([{ name: 'x', label: '', kind: 'text' }], catalogueTranslator('en'), filtering),
    ).toThrow();
  });
});

describe('filterInputHelpHtml', () => {
  it('puts the fields section after the syntax section and before the kind sections', () => {
    const html = filterInputHelpHtml(FIELDS, catalogueTranslator('en'), filtering);
    const headings = [...html.matchAll(/<h3>(.*?)<\/h3><ul>/gu)].map((match) => match[1]);

    expect(headings).toEqual(['How to search', 'Columns', 'Text', 'Numbers', 'Dates', 'Times of day']);
  });

  it('escapes the field labels', () => {
    const html = filterInputHelpHtml([{ name: 'a', label: '<b>', kind: 'text' }], catalogueTranslator('en'), filtering);

    expect(html).toContain('<li>&#60;b&#62;: Text</li>');
  });

  it('writes the section headings at the given level', () => {
    const html = filterInputHelpHtml(FIELDS, catalogueTranslator('en'), filtering, 2);

    expect(html.startsWith('<h2>How to search</h2><ul><li>')).toBe(true);
    expect(html).toContain('<h2>Columns</h2>');
    expect(html).not.toMatch(/<h3>|<strong>/u);
  });
});
