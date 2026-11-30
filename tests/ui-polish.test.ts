import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import type { ElectronApplication, Page } from 'playwright-core';
import { build, startXvfb, launchApp, windowByPage, openSettings, readConfig, eventually } from './helpers/electron.js';

let x: { display: string; stop: () => void };
let app: ElectronApplication;
let userData: string;

function luminance(rgb: string): number {
  const [r, g, b] = (rgb.match(/\d+/g) ?? ['0', '0', '0']).slice(0, 3).map(Number);
  return (0.2126 * r! + 0.7152 * g! + 0.0722 * b!) / 255;
}
const bg = (p: Page) => p.evaluate(() => getComputedStyle(document.body).backgroundColor);

describe('ui polish', () => {
  beforeAll(async () => {
    build();
    x = await startXvfb();
    ({ app, userData } = await launchApp(x.display));
  }, 120_000);
  afterAll(async () => { await app?.close(); x?.stop(); });

  it('pages share one stylesheet with light and dark themes', () => {
    for (const f of ['renderer/settings.html', 'renderer/first-run.html']) {
      expect(readFileSync(f, 'utf8')).toContain('href="style.css"');
    }
    expect(readFileSync('renderer/style.css', 'utf8')).toContain('prefers-color-scheme: dark');
  });

  it('first-run wizard shows a step indicator and advances', async () => {
    const w = await windowByPage(app, 'first-run.html');
    await w.getByRole('heading', { name: /welcome to dictum/i }).waitFor({ timeout: 10_000 });
    await expect(w.locator('[aria-current="step"]').count()).resolves.toBe(1);
    await w.getByRole('button', { name: /get started/i }).click();
    await w.getByRole('heading', { name: /model/i }).waitFor({ timeout: 10_000 });
    await expect(w.getByRole('radio').count()).resolves.toBeGreaterThanOrEqual(2);
  }, 30_000);

  it('settings loads current values', async () => {
    const s = await openSettings(app);
    await eventually(async () => (await s.locator('#language').inputValue()) === 'auto');
    await expect(s.locator('#hotkey')).toBeDefined();
    expect(await s.locator('#model option').count()).toBeGreaterThanOrEqual(5);
  }, 30_000);

  it('hotkey field records a key combo and saves it; Escape cancels', async () => {
    const s = await windowByPage(app, 'settings.html');
    await s.locator('#hotkey').click();
    await s.keyboard.press('Control+Alt+K');
    await eventually(async () => (await s.locator('#hotkey').inputValue()) === 'Ctrl+Alt+K');
    await eventually(() => readConfig(userData).hotkey === 'Ctrl+Alt+K');
    await s.locator('#hotkey').click();
    await s.keyboard.press('Escape');
    await new Promise((r) => setTimeout(r, 300));
    expect(await s.locator('#hotkey').inputValue()).toBe('Ctrl+Alt+K');
    expect(readConfig(userData).hotkey).toBe('Ctrl+Alt+K');
  }, 30_000);

  it('records physical keys, so AltGr/Option layouts work', async () => {
    const s = await windowByPage(app, 'settings.html');
    await s.locator('#hotkey').click();
    // Simulate a layout where Ctrl+Alt+A produces 'ą' (Polish AltGr): only event.code says 'KeyA'.
    await s.locator('#hotkey').dispatchEvent('keydown', { key: 'ą', code: 'KeyA', ctrlKey: true, altKey: true, bubbles: true });
    await eventually(async () => (await s.locator('#hotkey').inputValue()) === 'Ctrl+Alt+A');
    await eventually(() => readConfig(userData).hotkey === 'Ctrl+Alt+A');
  }, 30_000);

  it('rejects a hotkey the global hook cannot use', async () => {
    const s = await windowByPage(app, 'settings.html');
    const before = readConfig(userData).hotkey;
    const res = await s.evaluate(() => (window as unknown as { dictum: { updateSettings(p: object): Promise<unknown> } }).dictum
      .updateSettings({ hotkey: 'Ctrl+Shft+Space' }).then(() => 'saved', () => 'rejected'));
    expect(res).toBe('rejected');
    expect(readConfig(userData).hotkey).toBe(before);
  }, 30_000);

  it('changing language persists', async () => {
    const s = await windowByPage(app, 'settings.html');
    await s.locator('#language').selectOption('pl');
    await eventually(() => readConfig(userData).language === 'pl');
  }, 30_000);

  it('follows the system colour scheme', async () => {
    const s = await windowByPage(app, 'settings.html');
    await s.emulateMedia({ colorScheme: 'dark' });
    expect(luminance(await bg(s))).toBeLessThan(0.3);
    await s.emulateMedia({ colorScheme: 'light' });
    expect(luminance(await bg(s))).toBeGreaterThan(0.7);
  }, 30_000);
});
