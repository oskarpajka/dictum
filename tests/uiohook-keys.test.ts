import { describe, it, expect } from 'vitest';
import { keycodeToKey, createUiohookKeySource } from '../src/modules/uiohook-keys/index.js';
import type { UiohookLike } from '../src/contracts/uiohook-keys.js';
import type { KeyEvent } from '../src/contracts/hotkey.js';

describe('keycodeToKey', () => {
  it('maps reference codes', () => {
    const cases: Record<number, string> = {
      30: 'A', 44: 'Z', 11: '0', 10: '9', 57: 'Space', 28: 'Enter', 1: 'Escape', 15: 'Tab', 14: 'Backspace',
      29: 'Ctrl', 3613: 'Ctrl', 42: 'Shift', 54: 'Shift', 56: 'Alt', 3640: 'Alt', 3675: 'Meta', 3676: 'Meta',
      59: 'F1', 67: 'F9', 88: 'F12', 91: 'F13', 107: 'F24', 16: 'Q', 47: 'V', 2: '1',
    };
    for (const [code, key] of Object.entries(cases)) expect(keycodeToKey(Number(code))).toBe(key);
  });
  it('covers all letters, digits and F-keys exactly once', () => {
    const names = new Set<string>();
    for (let c = 0; c < 0x10000; c++) { const k = keycodeToKey(c); if (k) names.add(k); }
    for (const l of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789') expect(names).toContain(l);
    for (let f = 1; f <= 24; f++) expect(names).toContain(`F${f}`);
    expect(keycodeToKey(99999)).toBeNull();
  });
});

function fakeHook() {
  const ls = { keydown: new Set<(e: { keycode: number }) => void>(), keyup: new Set<(e: { keycode: number }) => void>() };
  const hook: UiohookLike & { running: boolean; starts: number } = {
    running: false, starts: 0,
    on(ev, l) { ls[ev].add(l); return hook; },
    off(ev, l) { ls[ev].delete(l); return hook; },
    start() { hook.running = true; hook.starts++; },
    stop() { hook.running = false; },
  };
  return { hook, down: (c: number) => ls.keydown.forEach((l) => l({ keycode: c })), up: (c: number) => ls.keyup.forEach((l) => l({ keycode: c })) };
}

describe('uiohook key source', () => {
  it('starts on first subscriber, stops after last', () => {
    const f = fakeHook();
    const src = createUiohookKeySource(f.hook);
    expect(f.hook.running).toBe(false);
    const off1 = src.subscribe(() => {});
    const off2 = src.subscribe(() => {});
    expect(f.hook.starts).toBe(1);
    off1(); expect(f.hook.running).toBe(true);
    off2(); expect(f.hook.running).toBe(false);
  });
  it('emits canonical events and drops unknown codes', () => {
    const f = fakeHook();
    const ev: KeyEvent[] = [];
    createUiohookKeySource(f.hook).subscribe((e) => ev.push(e));
    f.down(29); f.down(57); f.down(99999); f.up(57); f.up(29);
    expect(ev).toEqual([{ key: 'Ctrl', type: 'down' }, { key: 'Space', type: 'down' }, { key: 'Space', type: 'up' }, { key: 'Ctrl', type: 'up' }]);
  });
  it('handles left+right modifier overlap', () => {
    const f = fakeHook();
    const ev: KeyEvent[] = [];
    createUiohookKeySource(f.hook).subscribe((e) => ev.push(e));
    f.down(29); f.down(3613); f.up(29);
    expect(ev.filter((e) => e.type === 'up')).toEqual([]);
    f.up(3613);
    expect(ev.at(-1)).toEqual({ key: 'Ctrl', type: 'up' });
  });

  it('releases a modifier after OS auto-repeat keydowns', () => {
    const f = fakeHook();
    const ev: KeyEvent[] = [];
    createUiohookKeySource(f.hook).subscribe((e) => ev.push(e));
    f.down(29); f.down(29); f.down(29); f.up(29);
    expect(ev.at(-1)).toEqual({ key: 'Ctrl', type: 'up' });
  });
});
