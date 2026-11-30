import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer, type Server } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ElectronApplication } from 'playwright-core';
import { build, startXvfb, launchApp, openSettings, readConfig, eventually } from './helpers/electron.js';

const SIZE = 3_000_000;
let server: Server;
let mirror = '';
let x: { display: string; stop: () => void };
let app: ElectronApplication;
let userData: string;
const xdg = mkdtempSync(join(tmpdir(), 'dictum-xdg-'));

describe('runtime settings', () => {
  beforeAll(async () => {
    build();
    server = createServer((req, res) => {
      if (req.url === '/ggml-tiny.bin') {
        res.writeHead(200, { 'content-length': SIZE });
        let sent = 0;
        const tick = () => { // ~1.5 s download so progress is observable
          if (sent >= SIZE) { res.end(); return; }
          const n = Math.min(100_000, SIZE - sent); sent += n; res.write(Buffer.alloc(n, 1)); setTimeout(tick, 50);
        };
        tick();
        return;
      }
      res.writeHead(404); res.end();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const a = server.address();
    mirror = `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}`;
    process.env.DICTUM_MODEL_MIRROR = mirror;
    process.env.XDG_CONFIG_HOME = xdg;
    x = await startXvfb();
    ({ app, userData } = await launchApp(x.display));
  }, 120_000);
  afterAll(async () => { await app?.close(); x?.stop(); server?.closeAllConnections(); server?.close(); });

  it('reports model status over IPC', async () => {
    const s = await openSettings(app);
    const status = await s.evaluate(() => (window as unknown as { dictum: { modelStatus(): Promise<Record<string, string>> } }).dictum.modelStatus());
    expect(status.tiny).toBe('missing');
    expect(Object.keys(status).length).toBeGreaterThanOrEqual(5);
  }, 30_000);

  it('downloads a newly selected model in the background with visible progress', async () => {
    const s = await openSettings(app);
    await s.locator('#model').selectOption('tiny');
    await eventually(() => readConfig(userData).modelId === 'tiny');
    await s.locator('#modelProgress').waitFor({ state: 'visible', timeout: 10_000 });
    const file = join(userData, 'models', 'ggml-tiny.bin');
    await eventually(() => existsSync(file) && statSync(file).size === SIZE, 20_000);
    await eventually(async () => (await s.evaluate(() => (window as unknown as { dictum: { modelStatus(): Promise<Record<string, string>> } }).dictum.modelStatus())).tiny === 'downloaded', 10_000);
    await eventually(async () => /downloaded/i.test(await s.locator('body').innerText()), 5000);
    const label = await s.locator('#model option[value="tiny"]').innerText();
    expect(label).toContain('✓');
  }, 60_000);

  it('toggles launch at login via an XDG autostart entry on Linux', async () => {
    const s = await openSettings(app);
    const entry = join(xdg, 'autostart', 'dictum.desktop');
    await s.locator('#launchAtLogin').check();
    await eventually(() => existsSync(entry), 10_000);
    const desktop = readFileSync(entry, 'utf8');
    expect(desktop).toContain('[Desktop Entry]');
    expect(desktop).toContain('Name=Dictum');
    expect(desktop).toMatch(/^Exec=.+/m);
    await s.locator('#launchAtLogin').uncheck();
    await eventually(() => !existsSync(entry), 10_000);
  }, 30_000);
});
