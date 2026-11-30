import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { ElectronApplication } from 'playwright-core';
import { systemChecks } from '../src/shell/system-checks.js';
import type { SystemFacts } from '../src/contracts/system-checks.js';
import { build, startXvfb, launchApp, openSettings, eventually } from './helpers/electron.js';

const ok: SystemFacts = { platform: 'linux', sessionType: 'x11', hasXdotool: true, accessibilityTrusted: null, micStatus: 'granted' };
const ids = (f: Partial<SystemFacts>) => systemChecks({ ...ok, ...f }).map((c) => c.id);

describe('systemChecks rules', () => {
  it('is empty on a healthy machine (all platforms)', () => {
    expect(systemChecks(ok)).toEqual([]);
    expect(systemChecks({ ...ok, platform: 'win32', sessionType: undefined, hasXdotool: false })).toEqual([]);
    expect(systemChecks({ ...ok, platform: 'darwin', sessionType: undefined, hasXdotool: false, accessibilityTrusted: true })).toEqual([]);
  });

  it('linux: wayland and missing xdotool, in order', () => {
    expect(ids({ sessionType: 'wayland', hasXdotool: false })).toEqual(['wayland', 'xdotool-missing']);
    const [w, x] = systemChecks({ ...ok, sessionType: 'wayland', hasXdotool: false });
    expect(w!.severity).toBe('error');
    expect(w!.message).toMatch(/wayland/i);
    expect(w!.message).toMatch(/x11|xorg/i);
    expect(x!.message).toContain('sudo apt install xdotool');
  });

  it('darwin: accessibility with a settings link', () => {
    const [a] = systemChecks({ ...ok, platform: 'darwin', sessionType: undefined, accessibilityTrusted: false });
    expect(a!.id).toBe('mac-accessibility');
    expect(a!.message).toMatch(/accessibility/i);
    expect(a!.action?.url).toBe('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility');
  });

  it('mic denied: per-platform settings links', () => {
    const url = (platform: SystemFacts['platform']) =>
      systemChecks({ ...ok, platform, sessionType: undefined, accessibilityTrusted: platform === 'darwin' ? true : null, micStatus: 'denied' })
        .find((c) => c.id === 'mic-denied')?.action?.url;
    expect(url('win32')).toBe('ms-settings:privacy-microphone');
    expect(url('darwin')).toBe('x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone');
    expect(url('linux')).toBeUndefined();
    expect(ids({ micStatus: 'denied' })).toEqual(['mic-denied']);
  });

  it('ignores xdotool and session type off Linux', () => {
    expect(ids({ platform: 'win32', sessionType: 'wayland', hasXdotool: false })).toEqual([]);
  });
});

describe('system checks in the app', () => {
  let x: { display: string; stop: () => void };
  let app: ElectronApplication;
  beforeAll(async () => {
    build();
    process.env.XDG_SESSION_TYPE = 'wayland';
    process.env.PATH = '/nonexistent-bin';
    x = await startXvfb();
    ({ app } = await launchApp(x.display));
  }, 120_000);
  afterAll(async () => { await app?.close(); x?.stop(); });

  it('reports problems over IPC and shows them in settings', async () => {
    const s = await openSettings(app);
    const got = await s.evaluate(() => (window as unknown as { dictum: { systemChecks(): Promise<Array<{ id: string }>> } }).dictum.systemChecks());
    expect(got.map((c) => c.id)).toEqual(expect.arrayContaining(['wayland', 'xdotool-missing']));
    await eventually(async () => {
      const t = await s.locator('#systemCheck').innerText();
      return /wayland/i.test(t) && t.includes('sudo apt install xdotool');
    }, 10_000);
  }, 60_000);

  it('refuses to open URLs that are not a current check action', async () => {
    const s = await openSettings(app);
    const res = await s.evaluate(() => (window as unknown as { dictum: { openSystemSettings(u: string): Promise<unknown> } }).dictum
      .openSystemSettings('https://example.com').then(() => 'opened', () => 'refused'));
    expect(res).toBe('refused');
  }, 30_000);
});
