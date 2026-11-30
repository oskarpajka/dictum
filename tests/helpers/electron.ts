/** Shared helpers for UI tests: a private Xvfb display and a Playwright-driven Electron app. */
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';

export const REPO = resolve('.');
export const FLAGS = ['--no-sandbox', '--disable-gpu', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];

export function build(): void {
  execFileSync('npm', ['run', 'build'], { stdio: 'pipe' });
}

export async function startXvfb(): Promise<{ display: string; stop: () => void }> {
  const n = 100 + Math.floor(Math.random() * 800);
  const proc: ChildProcess = spawn('Xvfb', [`:${n}`, '-screen', '0', '1280x900x24', '-nolisten', 'tcp'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 600));
  return { display: `:${n}`, stop: () => proc.kill() };
}

export async function launchApp(display: string, extraArgs: string[] = []): Promise<{ app: ElectronApplication; userData: string }> {
  const userData = mkdtempSync(join(tmpdir(), 'dictum-ui-'));
  const app = await _electron.launch({
    executablePath: join(REPO, 'node_modules/.bin/electron'),
    cwd: REPO,
    args: ['.', ...FLAGS, `--user-data-dir=${userData}`, ...extraArgs],
    env: { ...process.env, DISPLAY: display },
  });
  return { app, userData };
}

export async function windowByPage(app: ElectronApplication, page: string, timeoutMs = 10_000): Promise<Page> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const w = app.windows().find((p) => p.url().endsWith(`/${page}`));
    if (w) {
      await w.waitForLoadState('domcontentloaded');
      return w;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`window ${page} did not open`);
}

/** Opens renderer/settings.html in a new window with the app's real preload (same as the tray menu does). */
export async function openSettings(app: ElectronApplication): Promise<Page> {
  await app.evaluate(async ({ BrowserWindow }, repo) => {
    const w = new BrowserWindow({ width: 760, height: 640, webPreferences: { preload: `${repo}/dist/shell/preload.cjs`, contextIsolation: true } });
    await w.loadFile(`${repo}/renderer/settings.html`);
  }, REPO);
  return windowByPage(app, 'settings.html');
}

export function readConfig(userData: string): Record<string, unknown> {
  const p = join(userData, 'config.json');
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>) : {};
}

export async function eventually(fn: () => boolean | Promise<boolean>, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('condition not met in time');
}
