import esNI from './dictionaries/es-NI.json';
import enUS from './dictionaries/en-US.json';

export const locales = ['es-NI', 'en-US'] as const;
export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = 'es-NI';

const dictionaries = {
  'es-NI': esNI,
  'en-US': enUS,
} as const satisfies Record<Locale, unknown>;

export type Dictionary = (typeof dictionaries)[Locale];

/**
 * Spanish (es-NI) is the default UI locale (Nicaragua launch market), but
 * every string is architected to flow through this lookup rather than
 * being hard-coded in components, per docs/product.md internationalization
 * requirements.
 */
export function getDictionary(locale: Locale = defaultLocale): Dictionary {
  return dictionaries[locale];
}
