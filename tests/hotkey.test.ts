import { describe, it, expect, vi } from 'vitest';
import { createHotkeyListener, parseAccelerator } from '../src/modules/hotkey/index.js';
import type { KeyEvent, KeyEventSource } from '../src/contracts/hotkey.js';

function fakeSource() {
  let l: ((e: KeyEvent) => void) | null = null;
  const source: KeyEventSource = { subscribe(fn) { l = fn; return () => { l = null; }; } };
  return {
    source,
    down: (key: string) => l?.({ key, type: 'down' }),
    up: (key: string) => l?.({ key, type: 'up' }),
    subscribed: () => l !== null,
  };
}

describe('parseAccelerator', () => {
  it('canonicalizes, orders modifiers and handles aliases', () => {
    expect(parseAccelerator('shift+ctrl+space')).toEqual(['Ctrl', 'Shift', 'Space']);
    expect(parseAccelerator('Cmd+Option+k')).toEqual(['Alt', 'Meta', 'K']);
    expect(parseAccelerator('Control+Esc')).toEqual(['Ctrl', 'Escape']);
    expect(parseAccelerator('F9')).toEqual(['F9']);
    expect(parseAccelerator('Ctrl+Alt')).toEqual(['Ctrl', 'Alt']);
    expect(parseAccelerator('Ctrl+Ctrl+A')).toEqual(['Ctrl', 'A']);
  });
  it('rejects invalid accelerators', () => {
    expect(() => parseAccelerator('')).toThrow();
    expect(() => parseAccelerator('Ctrl+Banana')).toThrow();
    expect(() => parseAccelerator('Shift')).toThrow();
  });
});

describe('hotkey listener', () => {
  it('fires press once (ignores auto-repeat) and release once', () => {
    const f = fakeSource();
    const h = createHotkeyListener({ source: f.source, accelerator: 'Ctrl+Space' });
    const press = vi.fn(); const release = vi.fn();
    h.onPress(press); h.onRelease(release); h.start();
    f.down('Ctrl'); expect(press).not.toHaveBeenCalled();
    f.down('Space'); f.down('Space'); f.down('Space');
    expect(press).toHaveBeenCalledTimes(1);
    f.up('Ctrl');
    expect(release).toHaveBeenCalledTimes(1);
    f.up('Space');
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('press works regardless of key order and requires all keys', () => {
    const f = fakeSource();
    const h = createHotkeyListener({ source: f.source, accelerator: 'Ctrl+Shift+Space' });
    const press = vi.fn(); h.onPress(press); h.start();
    f.down('Space'); f.down('Shift'); expect(press).not.toHaveBeenCalled();
    f.down('Ctrl'); expect(press).toHaveBeenCalledTimes(1);
  });

  it('can press again after full release', () => {
    const f = fakeSource();
    const h = createHotkeyListener({ source: f.source, accelerator: 'F9' });
    const press = vi.fn(); h.onPress(press); h.start();
    f.down('F9'); f.up('F9'); f.down('F9');
    expect(press).toHaveBeenCalledTimes(2);
  });

  it('setHotkey switches combos and rejects invalid ones keeping the old', () => {
    const f = fakeSource();
    const h = createHotkeyListener({ source: f.source, accelerator: 'F9' });
    const press = vi.fn(); h.onPress(press); h.start();
    h.setHotkey('Alt+A');
    f.down('F9'); f.up('F9'); expect(press).not.toHaveBeenCalled();
    expect(() => h.setHotkey('Nope+Nope')).toThrow();
    f.down('Alt'); f.down('A'); expect(press).toHaveBeenCalledTimes(1);
  });

  it('stop unsubscribes, emits pending release, and silences events', () => {
    const f = fakeSource();
    const h = createHotkeyListener({ source: f.source, accelerator: 'F9' });
    const press = vi.fn(); const release = vi.fn();
    h.onPress(press); h.onRelease(release); h.start();
    expect(f.subscribed()).toBe(true);
    f.down('F9'); h.stop();
    expect(release).toHaveBeenCalledTimes(1);
    expect(f.subscribed()).toBe(false);
  });

  it('listener unsubscribe works', () => {
    const f = fakeSource();
    const h = createHotkeyListener({ source: f.source, accelerator: 'F9' });
    const press = vi.fn(); const off = h.onPress(press); h.start();
    off(); f.down('F9');
    expect(press).not.toHaveBeenCalled();
  });
});
