import { id } from './locales/id';

export type UiLocale = 'en' | 'id';
let locale: UiLocale = 'en';

export function setLocale(language: string): void {
  locale = /^(Bahasa Indonesia|id(?:-ID)?)$/i.test(language) ? 'id' : 'en';
  if (typeof document !== 'undefined') document.documentElement.lang = locale;
}

export function getLocale(): UiLocale { return locale; }

export function t(english: string, values: Record<string, string | number> = {}): string {
  const text = locale === 'id' ? id[english] ?? english : english;
  return text.replace(/\{(\w+)\}/g, (placeholder, key: string) => values[key] === undefined ? placeholder : String(values[key]));
}
