import { describe, expect, it } from 'vitest';
import { defaultLocale, getDictionary, locales } from '@/i18n/get-dictionary';

describe('getDictionary', () => {
  it('defaults to es-NI', () => {
    expect(defaultLocale).toBe('es-NI');
    expect(getDictionary()).toEqual(getDictionary('es-NI'));
  });

  it('returns a dictionary for every declared locale', () => {
    for (const locale of locales) {
      const dictionary = getDictionary(locale);
      expect(dictionary.home.title).toBe('Acceso');
      expect(dictionary.home.tagline.length).toBeGreaterThan(0);
    }
  });

  it('has distinct copy per locale', () => {
    expect(getDictionary('es-NI').home.tagline).not.toBe(getDictionary('en-US').home.tagline);
  });
});
