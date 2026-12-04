import { afterEach, expect, test } from 'bun:test';
import { getLocale, setLocale, t } from './i18n';
import { id } from './locales/id';

afterEach(() => setLocale('English (US)'));

test('English remains the default and unsupported languages fall back to English', () => {
  expect(t('Settings')).toBe('Settings');
  setLocale('unsupported');
  expect(getLocale()).toBe('en');
  expect(t('Settings')).toBe('Settings');
});

test('Indonesian localizes interface copy without changing unknown content', () => {
  setLocale('Bahasa Indonesia');
  expect(getLocale()).toBe('id');
  expect(t('Settings')).toBe('Pengaturan');
  expect(t('Start head control')).toBe('Mulai kontrol kepala');
  expect(t('an unrecognized user message')).toBe('an unrecognized user message');
  expect(t('assist')).toBe('assist');
  expect(t('7 days')).toBe('7 hari');
});

test('language selection is reversible and translated copy is nonempty', () => {
  setLocale('id-ID');
  expect(t('Cancel')).toBe('Batal');
  setLocale('English (US)');
  expect(t('Cancel')).toBe('Cancel');
  for (const [key, value] of Object.entries(id)) {
    expect(key.trim()).not.toBe('');
    expect(value.trim()).not.toBe('');
    expect(value).not.toContain('\uFFFD');
    const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();
    expect(placeholders(value)).toEqual(placeholders(key));
  }
});

test('translated messages preserve inserted titles and answers literally', () => {
  setLocale('Bahasa Indonesia');
  expect(t('Rename {title}', { title: 'Settings $& {title}' })).toBe('Ubah judul Settings $& {title}');
  expect(t('{step} of {total}', { step: 2, total: 3 })).toBe('2 dari 3');
  expect(t('Your answer: {answer}', { answer: 'Guide' })).toBe('Jawaban Anda: Guide');
});
