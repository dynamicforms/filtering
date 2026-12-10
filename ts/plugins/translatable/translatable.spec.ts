import { interpolate } from '@dynamicforms/translatable';
import { computed, ref } from 'vue';

import en from '../../../dynamicforms_filtering/data/locales/en.json';
import sl from '../../../dynamicforms_filtering/data/locales/sl.json';
import { Filtering } from '../../filtering';
import type { FieldDefinition } from '../../types';
import { catalogueTranslator } from '../../vectors';

import { translate, translateStrings } from './translatable';

const FIELDS: FieldDefinition[] = [
  { name: 'walk', label: 'Walk', kind: 'duration', options: { unit: 'min' } },
  { name: 'line', label: 'Line', kind: 'text' },
];

const filtering = new Filtering();
const untranslated = (key: string) => key;

function flatten(messages: object, prefix = ''): Record<string, string> {
  const flat: Record<string, string> = {};
  for (const [key, value] of Object.entries(messages)) {
    if (typeof value === 'string') flat[`${prefix}${key}`] = value;
    else Object.assign(flat, flatten(value as object, `${prefix}${key}.`));
  }
  return flat;
}

function dictionaryFunction(dictionary: Record<string, string>) {
  return (key: string, named: Record<string, unknown>) =>
    key in dictionary ? interpolate(dictionary[key], named) : key;
}

function describeText(text: string): string {
  const { record, error } = filtering.parse(text, { fields: FIELDS, locale: 'en-GB', zone: null });
  expect(error).toBeNull();
  return filtering.describe(record!, FIELDS, translate);
}

describe('translatable', () => {
  afterEach(() => {
    translateStrings(untranslated);
  });

  it('gives the shipped English text of every catalogue key without a translation', () => {
    const english = catalogueTranslator('en');
    for (const [key, message] of Object.entries(flatten(en))) {
      const params = Object.fromEntries([...message.matchAll(/\{(\w+)\}/gu)].map(([, name]) => [name, `<${name}>`]));
      expect(translate(key, params), key).toBe(english(key, params));
    }
  });

  it('describes a record, an error and the help in English before translateStrings is called', () => {
    expect(describeText('walk:<30 line:bus')).toBe('Walk < 30 min and Line contains “bus”');
    const { error } = filtering.parse('walk:soon', { fields: FIELDS, locale: 'en-GB', zone: null });
    expect(filtering.errorText(error!, translate)).toBe('“soon” is not a valid value for Walk.');
    expect(filtering.help(FIELDS, translate)[2].items.at(-1)).toBe('Walk: a number without a unit is minutes.');
  });

  it('looks up the catalogue keys under the namespace', () => {
    translateStrings(dictionaryFunction(flatten(sl)), 'filtering');

    expect(describeText('walk:<30 line:bus')).toBe('Walk < 30 min in Line vsebuje »bus«');
    expect(filtering.help(FIELDS, translate)[2].items.at(-1)).toBe('Walk: število brez enote pomeni minute.');
  });

  it('looks up the catalogue keys without the filtering prefix when there is no namespace', () => {
    translateStrings(dictionaryFunction({ 'describe.and': ' & ' }));

    expect(describeText('walk:<30 line:bus')).toBe('Walk < 30 min & Line contains “bus”');
  });

  it('falls back to the English text for a key the translation function does not have', () => {
    translateStrings(dictionaryFunction({ 'filtering.describe.and': ' in ' }), 'filtering');

    expect(describeText('walk:<30 line:bus')).toBe('Walk < 30 min in Line contains “bus”');
  });

  it('looks up a key of another namespace as it is', () => {
    translateStrings(dictionaryFunction({ 'app.errors.too_far': 'Več kot {km} km' }), 'filtering');

    expect(filtering.errorText({ code: 'app.too_far', params: { km: 3 } }, translate)).toBe('Več kot 3 km');
    expect(filtering.errorText({ code: 'app.too_near', params: {} }, translate)).toBe('app.errors.too_near');
  });

  it('looks up an undeclared catalogue key under the namespace and gives the key without a translation', () => {
    translateStrings(dictionaryFunction({ 'filtering.help.kinds.app.daypart.heading': 'Deli dneva' }), 'filtering');

    expect(translate('filtering.help.kinds.app.daypart.heading')).toBe('Deli dneva');
    expect(translate('filtering.help.kinds.app.daypart.items.morning')).toBe(
      'filtering.help.kinds.app.daypart.items.morning',
    );
  });

  it('updates a computed when reactive state the translation function reads changes', () => {
    const locale = ref('en');
    const dictionaries: Record<string, Record<string, string>> = { en: {}, sl: flatten(sl) };
    translateStrings((key, named) => dictionaryFunction(dictionaries[locale.value])(key, named), 'filtering');
    const description = computed(() => describeText('walk:<30 line:bus'));
    expect(description.value).toBe('Walk < 30 min and Line contains “bus”');

    locale.value = 'sl';

    expect(description.value).toBe('Walk < 30 min in Line vsebuje »bus«');
  });
});
