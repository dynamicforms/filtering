import { createTranslatable, type TranslateFunction } from '@dynamicforms/translatable';

import en from '../../../dynamicforms_filtering/data/locales/en.json';
import { ERROR_NAMESPACE } from '../../errors';
import type { Translate } from '../../types';

const PREFIX = `${ERROR_NAMESPACE}.`;

function flatten(messages: object, prefix = ''): Record<string, string> {
  const flat: Record<string, string> = {};
  for (const [key, value] of Object.entries(messages)) {
    if (typeof value === 'string') flat[`${prefix}${key}`] = value;
    else Object.assign(flat, flatten(value as object, `${prefix}${key}.`));
  }
  return flat;
}

/** The English catalogue, keyed by the path under `filtering` (`describe.and`, `errors.too_long`, …). */
const library = createTranslatable<Record<string, string>>(flatten(en.filtering));
/** Keys outside `filtering`: error codes and help sections of the application's namespace. */
const application = createTranslatable<Record<string, string>>({});

/**
 * Sets `t` as the translation source. A key of the catalogue (`filtering.<path>`) is looked up as
 * `${namespace}.<path>`, or as `<path>` without a namespace; any other key as it is. Each call re-evaluates all
 * translations.
 */
export function translateStrings(t: TranslateFunction, namespace?: string): void {
  library.translateStrings(t, namespace);
  application.translateStrings(t);
}

/**
 * The `t` of `describe`, `errorText` and `help`: the translation from the function set by `translateStrings`, then
 * the shipped English text, then the key. Reads the translation function on every call, so a computed that
 * describes a record tracks the locale.
 */
export const translate: Translate = (key, params = {}) =>
  key.startsWith(PREFIX)
    ? library.translate(key.slice(PREFIX.length), params, key)
    : application.translate(key, params);
