import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
// @ts-ignore Playwright is installed in the web workspace.
import { chromium, expect, type Browser, type Page } from '../../web/node_modules/@playwright/test/index';
import { GATEWAY_MODEL } from '../shared/models';
import type { RuntimeSnapshot } from '../shared/runtime';
import { DEFAULT_SETTINGS } from '../src/gui/ipc';

const [, , executable, evidenceDirectory] = process.argv;
assert(executable, 'Usage: bun app/scripts/verify-demo-login.ts <kaji.exe> [evidence directory]');
const directory = await mkdtemp(join(tmpdir(), 'kaji-sign-in-check-'));

async function profile(name: string, model = DEFAULT_SETTINGS.model) {
  const root = join(directory, name);
  const settings = join(root, 'roaming/Kaji/settings.json');
  await mkdir(join(root, 'roaming/Kaji'), { recursive: true });
  await writeFile(settings, JSON.stringify({
    ...DEFAULT_SETTINGS, model, language: 'English (US)', startup_open: 'composer',
    enable_head_control: false, permission_input: false, voice_activation: false, voice_feedback: false,
  }));
  return { root, credential: join(root, 'device.dpapi') };
}

async function verifyApp(testProfile: Awaited<ReturnType<typeof profile>>, verify: (page: Page) => Promise<void>) {
  const probe = createServer();
  await new Promise<void>(done => probe.listen(0, '127.0.0.1', done));
  const address = probe.address();
  assert(address && typeof address === 'object');
  await new Promise<void>((done, reject) => probe.close(error => error ? reject(error) : done()));
  const child = Bun.spawn([resolve(executable!)], {
    env: {
      ...process.env, APPDATA: join(testProfile.root, 'roaming'), LOCALAPPDATA: join(testProfile.root, 'local'),
      KAJI_GATEWAY_TOKEN: undefined, KAJI_GATEWAY_CREDENTIAL_PATH: testProfile.credential,
      WEBVIEW2_USER_DATA_FOLDER: join(testProfile.root, 'webview'),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${address.port} --remote-debugging-address=127.0.0.1`,
    },
    stdin: 'ignore', stdout: 'ignore', stderr: 'pipe', windowsHide: true,
  });
  let browser: Browser | undefined;
  const diagnostics = new Response(child.stderr).text();
  try {
    const endpoint = `http://127.0.0.1:${address.port}`;
    await expect.poll(async () => {
      if (child.exitCode !== null) throw new Error(`Kaji exited ${child.exitCode}: ${(await diagnostics).slice(-500)}`);
      try { return (await fetch(`${endpoint}/json/version`, { signal: AbortSignal.timeout(1000) })).ok; }
      catch { return false; }
    }, { timeout: 30_000 }).toBe(true);
    browser = await chromium.connectOverCDP(endpoint);
    let page: Page | undefined;
    await expect.poll(() => {
      page = browser!.contexts().flatMap((context: { pages(): Page[] }) => context.pages())
        .find((view: Page) => /\/(login|composer)\.html$/.test(view.url()));
      return !!page;
    }, { timeout: 20_000 }).toBe(true);
    await verify(page!);
  } finally {
    if (child.exitCode === null) child.kill();
    await child.exited;
    await browser?.close().catch(() => {});
  }
}

async function login(page: Page) {
  await expect(page).toHaveURL(/\/login\.html$/);
  await expect(page.getByRole('heading', { name: 'Masuk untuk melanjutkan' })).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await page.getByRole('button', { name: 'Masuk Demo', exact: true }).click();
  await expect(page).toHaveURL(/\/composer\.html$/, { timeout: 25_000 });
}

async function liveReply(page: Page, marker: string) {
  await page.getByRole('button', { name: 'Type a request' }).click();
  const editor = page.getByRole('textbox', { name: 'Your request' });
  await editor.fill(`Reply with exactly ${marker}.`);
  await editor.press('Enter');
  await expect.poll(async () => {
    const snapshot = await page.evaluate(() => {
      const { invoke } = (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string): Promise<RuntimeSnapshot> } }).__TAURI_INTERNALS__;
      return invoke('gui_get_runtime');
    });
    const task = snapshot.task;
    if (task && ['error', 'blocked', 'stopped'].includes(task.phase)) throw new Error(task.message);
    return task?.phase === 'complete' && task.message.includes(marker);
  }, { timeout: 45_000 }).toBe(true);
  await expect(page.locator('.composer-notice-text')).toContainText(marker);
}

const fresh = await profile('fresh', 'ag/gemini-3.8-flash-high');
await verifyApp(fresh, async page => {
  await expect(page).toHaveURL(/\/login\.html$/);
  assert.equal(await Bun.file(fresh.credential).exists(), false);
  if (evidenceDirectory) {
    await mkdir(evidenceDirectory, { recursive: true });
    await page.screenshot({ path: join(evidenceDirectory, 'demo-login.png') });
  }
  await login(page);
  assert.match(await readFile(fresh.credential, 'utf8'), /^[a-f0-9]+$/);
  await liveReply(page, 'KAJI_DEMO_LOGIN_OK');
  await page.getByRole('button', { name: 'Open Kaji', exact: true }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'AI & Models', exact: true }).click();
  await expect(page.getByText(GATEWAY_MODEL.label, { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/Gemini/i)).toHaveCount(0);
});
console.log('PASS fresh sign-in, live AI reply and migrated model settings');

const savedLogin = await readFile(fresh.credential, 'utf8');
await verifyApp(fresh, async page => {
  await expect(page).toHaveURL(/\/composer\.html$/);
  await liveReply(page, 'KAJI_DEMO_RESTART_OK');
  assert.equal(await readFile(fresh.credential, 'utf8'), savedLogin);
});
console.log('PASS restart reuses the same private login');

const corrupt = await profile('corrupt');
await writeFile(corrupt.credential, 'not a DPAPI credential');
await verifyApp(corrupt, async page => {
  await login(page);
  assert.match(await readFile(corrupt.credential, 'utf8'), /^[a-f0-9]+$/);
});
console.log('PASS sign-in replaces an unreadable local login');

const stale = await profile('stale');
const encrypted = Bun.spawnSync(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command',
  '[Console]::Write((ConvertTo-SecureString ([Console]::ReadLine()) -AsPlainText -Force | ConvertFrom-SecureString))'], {
  env: { ...process.env, PSModulePath: undefined },
  stdin: new Blob([randomBytes(32).toString('hex'), '\n']), stdout: 'pipe', stderr: 'pipe', windowsHide: true,
});
assert.equal(encrypted.exitCode, 0);
const oldLogin = encrypted.stdout.toString();
assert.match(oldLogin, /^[a-f0-9]+$/i);
await writeFile(stale.credential, oldLogin);
await verifyApp(stale, async page => {
  await expect(page).toHaveURL(/\/composer\.html$/);
  await liveReply(page, 'KAJI_DEMO_RECOVERY_OK');
  assert.notEqual(await readFile(stale.credential, 'utf8'), oldLogin);
});
console.log('PASS rejected legacy login migrates and receives a live AI reply');
