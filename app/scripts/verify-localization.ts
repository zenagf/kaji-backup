import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
// @ts-ignore Playwright is installed in the web workspace.
import { chromium, expect, type Route } from '../../web/node_modules/@playwright/test/index';
// @ts-ignore Axe is installed in the web workspace.
import AxeBuilder from '../../web/node_modules/@axe-core/playwright/dist/index.mjs';
import { DEFAULT_SETTINGS } from '../src/gui/ipc';
import { SETTINGS_CATEGORIES } from '../src/gui/types';
import { id } from '../src/gui/locales/id';

const dist = resolve(import.meta.dir, '../dist');
const output = resolve(process.argv[2] ?? resolve(import.meta.dir, '../verification/localization'));
await mkdir(output, { recursive: true });
const server = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(request) {
  const pathname = new URL(request.url).pathname;
  const target = resolve(dist, pathname === '/' ? 'index.html' : pathname.slice(1));
  if (!target.startsWith(dist + sep)) return new Response(null, { status: 404 });
  const file = Bun.file(target);
  return await file.exists() ? new Response(file) : new Response(null, { status: 404 });
} });
const origin = `http://127.0.0.1:${server.port}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const checks: string[] = [], errors: string[] = [], externalRequests: string[] = [];
let passed = false;
try {
  for (const theme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width: 920, height: 680 }, reducedMotion: 'reduce', permissions: [] });
    await context.route('**/*', (route: Route) => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      externalRequests.push(route.request().url());
      return route.abort();
    });
    await context.addInitScript((settings: typeof DEFAULT_SETTINGS) => {
      if (!localStorage.getItem('kaji_settings')) localStorage.setItem('kaji_settings', JSON.stringify(settings));
      navigator.mediaDevices.getUserMedia = async () => { throw new Error('Unexpected device request'); };
    }, { ...DEFAULT_SETTINGS, theme, voice_activation: false, voice_feedback: false, enable_head_control: false });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', (error: Error) => errors.push(error.message));
    await page.goto(`${origin}/settings.html`);
    await expect(page.getByRole('heading', { name: 'General', exact: true })).toBeVisible();
    await page.getByRole('combobox', { name: 'App language', exact: true }).click();
    await page.getByRole('option', { name: 'Bahasa Indonesia', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'id');
    await expect(page.getByRole('combobox', { name: 'Bahasa aplikasi', exact: true })).toBeFocused();
    await expect(page.getByRole('heading', { name: 'Umum', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Simpan perubahan', exact: true }).click();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('kaji_settings')!).language)).toBe('Bahasa Indonesia');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Umum', exact: true })).toBeVisible();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('kaji_settings')!));
    assert.equal(saved.recognition_language, DEFAULT_SETTINGS.recognition_language);
    assert.equal(saved.response_language, DEFAULT_SETTINGS.response_language);
    checks.push(`${theme}: Indonesian selection persists; speech and response languages remain independent`);

    for (const category of SETTINGS_CATEGORIES) {
      const label = id[category.label] ?? category.label;
      await page.getByRole('button', { name: label, exact: true }).click();
      await expect(page.getByRole('heading', { name: label, exact: true })).toBeVisible();
      assert(!await page.evaluate(() => {
        const content = document.querySelector('.settings-page-wrapper')!;
        return document.documentElement.scrollWidth > innerWidth || content.scrollWidth > content.clientWidth;
      }), `${theme} ${label}: horizontal overflow`);
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
      const violations = results.violations.filter((issue: { impact: string | null }) => ['serious', 'critical'].includes(issue.impact ?? ''));
      assert.deepEqual(violations.map((issue: { id: string }) => issue.id), [], `${theme} ${label}: accessibility`);
      checks.push(`${theme} ${label}: localized heading, minimum width, accessibility`);
      if (category.id === 'appearance') {
        await page.getByRole('button', { name: 'Gelap', exact: true }).click();
        await expect(page.getByRole('button', { name: 'Terang', exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Gelap', exact: true })).toBeVisible();
        await page.getByRole('button', { name: 'Ringkas', exact: true }).click();
        await expect(page.getByRole('button', { name: 'Jelas', exact: true })).toBeVisible();
        await page.locator(`.theme-card[data-theme="${theme}"]`).click();
      }
    }
    await page.getByRole('button', { name: 'Umum', exact: true }).click();
    await page.screenshot({ path: resolve(output, `headless-settings-id-${theme}.png`) });
    await page.getByRole('combobox', { name: 'Bahasa aplikasi', exact: true }).click();
    await page.getByRole('option', { name: 'English (US)', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'General', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Pengaturan', exact: true })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'id');
    checks.push(`${theme}: Cancel restores saved Indonesian across same-window navigation`);

    await page.getByRole('button', { name: 'Riwayat', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Terbaru', exact: true })).toBeVisible();
    await expect(page.getByRole('searchbox', { name: 'Cari percakapan', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Coba lagi', exact: true })).toBeVisible();
    checks.push(`${theme}: history navigation, search, and runtime feedback are localized`);

    await page.goto(`${origin}/composer.html`);
    await page.setViewportSize({ width: 560, height: 390 });
    await expect(page.getByRole('button', { name: 'Mulai mendengarkan', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Mulai dwell', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Lihat detail masalah', exact: true }).click();
    await expect(page.getByText('Kaji tidak terhubung.', { exact: true })).toBeVisible();
    await page.locator('[data-collapse]').click();
    await page.screenshot({ path: resolve(output, `headless-composer-id-${theme}.png`) });
    checks.push(`${theme}: compact composer controls and offline state are localized`);

    await page.goto(`${origin}/history.html?view=conversation&new=1`);
    const request = 'Settings · Guide · Leave this request as typed';
    await page.getByRole('textbox', { name: 'Lanjutkan percakapan', exact: true }).fill(request);
    await expect(page.getByRole('textbox', { name: 'Lanjutkan percakapan', exact: true })).toHaveValue(request);
    checks.push(`${theme}: user-entered text is preserved`);

    await page.goto(`${origin}/settings.html`);
    await page.getByRole('combobox', { name: 'Bahasa aplikasi', exact: true }).click();
    await page.getByRole('option', { name: 'English (US)', exact: true }).click();
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('kaji_settings')!).language)).toBe('English (US)');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'General', exact: true })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    checks.push(`${theme}: switching back to English persists`);
    await context.close();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(externalRequests, []);
  passed = true;
  console.log(`PASS: ${checks.length} localization checks.`);
} finally {
  await browser.close();
  server.stop(true);
  await Bun.write(resolve(output, 'localization-headless.json'), JSON.stringify({ time: new Date().toISOString(), passed, checks, errors, externalRequests }, null, 2));
}
