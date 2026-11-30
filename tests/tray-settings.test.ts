import { describe, it, expect, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { createTrayController } from '../src/modules/tray-settings/index.js';
import type { AppState, ElectronLike, MenuItem, TrayLike, WindowLike } from '../src/contracts/tray-settings.js';
import { DEFAULT_CONFIG } from '../src/contracts/config-store.js';

const icons: Record<AppState, string> = { idle: 'i.png', recording: 'r.png', transcribing: 't.png', error: 'e.png', paused: 'p.png' };

function fakeElectron() {
  const tray = { image: '', tip: '', menu: [] as MenuItem[], destroyed: false };
  const windows: Array<WindowLike & { shown: number; focused: number; closed: boolean; fireClosed(): void }> = [];
  const handlers = new Map<string, (...a: unknown[]) => unknown>();
  const quit = vi.fn();
  const electron: ElectronLike = {
    createTray(icon) {
      tray.image = icon;
      const t: TrayLike = {
        setImage: (i) => { tray.image = i; },
        setToolTip: (s) => { tray.tip = s; },
        setContextMenu: (m) => { tray.menu = m; },
        destroy: () => { tray.destroyed = true; },
      };
      return t;
    },
    createSettingsWindow() {
      let onClosed: () => void = () => {};
      const w = {
        shown: 0, focused: 0, closed: false,
        show() { w.shown++; }, focus() { w.focused++; },
        close() { w.closed = true; onClosed(); },
        isDestroyed: () => w.closed,
        onClosed(l: () => void) { onClosed = l; },
        fireClosed() { w.closed = true; onClosed(); },
      };
      windows.push(w);
      return w;
    },
    handleIpc(ch, h) { handlers.set(ch, h); return () => handlers.delete(ch); },
    quit,
  };
  return { electron, tray, windows, handlers, quit };
}

function make() {
  const f = fakeElectron();
  const update = vi.fn(async (p: object) => ({ ...DEFAULT_CONFIG, ...p }));
  const onTogglePause = vi.fn();
  const listModels = vi.fn(() => []);
  const c = createTrayController({ electron: f.electron, icons, config: { get: () => ({ ...DEFAULT_CONFIG }), update }, listModels, onTogglePause });
  return { f, c, update, onTogglePause, listModels };
}
const labels = (m: MenuItem[]) => m.map((i) => (i.type === 'separator' ? '---' : i.label));

describe('tray-settings', () => {
  it('starts idle with icon, tooltip and menu', () => {
    const { f, c } = make();
    expect(c.getState()).toBe('idle');
    expect(f.tray.image).toBe('i.png');
    expect(f.tray.tip).toBe('Dictum — Idle');
    expect(labels(f.tray.menu)).toEqual(['Settings…', '---', 'Pause dictation', '---', 'Quit Dictum']);
  });

  it('setState updates icon, tooltip and pause label', () => {
    const { f, c } = make();
    c.setState('recording');
    expect([f.tray.image, f.tray.tip]).toEqual(['r.png', 'Dictum — Recording']);
    c.setState('paused');
    expect(f.tray.tip).toBe('Dictum — Paused');
    expect(labels(f.tray.menu)).toContain('Resume dictation');
  });

  it('menu actions call through', () => {
    const { f, onTogglePause } = make();
    const item = (l: string) => f.tray.menu.find((i) => i.label === l)!;
    item('Pause dictation').click!();
    expect(onTogglePause).toHaveBeenCalledTimes(1);
    item('Quit Dictum').click!();
    expect(f.quit).toHaveBeenCalledTimes(1);
    item('Settings…').click!();
    expect(f.windows).toHaveLength(1);
  });

  it('settings window is single-instance and recreated after close', () => {
    const { f, c } = make();
    c.openSettings(); c.openSettings();
    expect(f.windows).toHaveLength(1);
    expect(f.windows[0]!.focused).toBeGreaterThanOrEqual(1);
    f.windows[0]!.fireClosed();
    c.openSettings();
    expect(f.windows).toHaveLength(2);
  });

  it('registers IPC handlers', async () => {
    const { f, update, listModels } = make();
    expect(await f.handlers.get('settings:get')!()).toEqual(DEFAULT_CONFIG);
    expect(await f.handlers.get('settings:update')!({ language: 'pl' })).toMatchObject({ language: 'pl' });
    expect(update).toHaveBeenCalledWith({ language: 'pl' });
    await f.handlers.get('models:list')!();
    expect(listModels).toHaveBeenCalled();
  });

  it('dispose cleans up', () => {
    const { f, c } = make();
    c.openSettings();
    c.dispose();
    expect(f.tray.destroyed).toBe(true);
    expect(f.handlers.size).toBe(0);
    expect(f.windows[0]!.closed).toBe(true);
  });

  it('ships a settings page with the required fields', () => {
    expect(existsSync('renderer/settings.html')).toBe(true);
    const html = readFileSync('renderer/settings.html', 'utf8');
    for (const id of ['hotkey', 'language', 'model', 'injectMethod', 'trimSilence', 'launchAtLogin']) expect(html).toContain(`id="${id}"`);
  });
});
