import { describe, it, expect, vi } from 'vitest';
import { createTextInjector, createNativeKeyboardDriver } from '../src/modules/text-injection/index.js';
import type { Clipboard, KeyboardDriver } from '../src/contracts/text-injection.js';
import type { ProcessRunner } from '../src/contracts/common.js';

function fakes(opts: { failCombo?: boolean } = {}) {
  const log: string[] = [];
  let clip = 'original';
  const keyboard: KeyboardDriver = {
    typeText: async (t) => { log.push(`type:${t}`); },
    pressCombo: async (k) => { log.push(`combo:${k.join('+')}:${clip}`); if (opts.failCombo) throw new Error('boom'); },
  };
  const clipboard: Clipboard = { read: async () => clip, write: async (t) => { clip = t; log.push(`clip:${t}`); } };
  const sleep = vi.fn(async (ms: number) => { log.push(`sleep:${ms}`); });
  return { log, keyboard, clipboard, sleep, clip: () => clip };
}

describe('text injector', () => {
  it('paste: saves, writes, presses Ctrl+V, waits, restores', async () => {
    const f = fakes();
    const inj = createTextInjector({ platform: 'win32', keyboard: f.keyboard, clipboard: f.clipboard, sleep: f.sleep });
    await inj.inject('hello', 'paste');
    expect(f.log).toEqual(['clip:hello', 'combo:Ctrl+V:hello', 'sleep:150', 'clip:original']);
  });

  it('paste uses Meta+V on macOS and custom delay', async () => {
    const f = fakes();
    const inj = createTextInjector({ platform: 'darwin', keyboard: f.keyboard, clipboard: f.clipboard, sleep: f.sleep, pasteRestoreDelayMs: 10 });
    await inj.inject('hi', 'paste');
    expect(f.log).toContain('combo:Meta+V:hi');
    expect(f.log).toContain('sleep:10');
  });

  it('paste restores clipboard even if the keypress fails', async () => {
    const f = fakes({ failCombo: true });
    const inj = createTextInjector({ platform: 'linux', keyboard: f.keyboard, clipboard: f.clipboard, sleep: f.sleep });
    await expect(inj.inject('x', 'paste')).rejects.toThrow('boom');
    expect(f.clip()).toBe('original');
  });

  it('paste uses snapshot/restore when the clipboard offers them', async () => {
    const f = fakes();
    const restored: unknown[] = [];
    const clipboard = { ...f.clipboard, snapshot: async () => ({ image: 'png-bytes', text: 'original' }), restore: async (s: unknown) => { restored.push(s); } };
    const inj = createTextInjector({ platform: 'win32', keyboard: f.keyboard, clipboard, sleep: f.sleep });
    await inj.inject('hello', 'paste');
    expect(f.log).toContain('combo:Ctrl+V:hello');
    expect(restored).toEqual([{ image: 'png-bytes', text: 'original' }]);
  });

  it('type: types lines and presses Enter between them', async () => {
    const f = fakes();
    const inj = createTextInjector({ platform: 'linux', keyboard: f.keyboard, clipboard: f.clipboard, sleep: f.sleep });
    await inj.inject('one\n\ntwo', 'type');
    expect(f.log).toEqual(['type:one', 'combo:Enter:original', 'combo:Enter:original', 'type:two']);
  });

  it('empty text is a no-op', async () => {
    const f = fakes();
    const inj = createTextInjector({ platform: 'linux', keyboard: f.keyboard, clipboard: f.clipboard, sleep: f.sleep });
    await inj.inject('', 'paste');
    await inj.inject('', 'type');
    expect(f.log).toEqual([]);
  });
});

function recRunner(code = 0) {
  const calls: { cmd: string; args: string[] }[] = [];
  const runner: ProcessRunner = { run: async (cmd, args) => { calls.push({ cmd, args }); return { code, stdout: '', stderr: code ? 'tool missing' : '' }; } };
  return { runner, calls };
}

describe('native keyboard driver', () => {
  it('linux uses xdotool', async () => {
    const r = recRunner();
    const d = createNativeKeyboardDriver('linux', r.runner);
    await d.typeText('-hi there');
    await d.pressCombo(['Ctrl', 'V']);
    await d.pressCombo(['Enter']);
    expect(r.calls).toEqual([
      { cmd: 'xdotool', args: ['type', '--delay', '0', '--', '-hi there'] },
      { cmd: 'xdotool', args: ['key', 'ctrl+v'] },
      { cmd: 'xdotool', args: ['key', 'Return'] },
    ]);
  });

  it('darwin uses osascript with escaping', async () => {
    const r = recRunner();
    const d = createNativeKeyboardDriver('darwin', r.runner);
    await d.typeText('say "hi" \\o/');
    await d.pressCombo(['Meta', 'V']);
    await d.pressCombo(['Enter']);
    expect(r.calls).toEqual([
      { cmd: 'osascript', args: ['-e', 'tell application "System Events" to keystroke "say \\"hi\\" \\\\o/"'] },
      { cmd: 'osascript', args: ['-e', 'tell application "System Events" to keystroke "v" using {command down}'] },
      { cmd: 'osascript', args: ['-e', 'tell application "System Events" to key code 36'] },
    ]);
  });

  it('win32 uses SendKeys with escaping', async () => {
    const r = recRunner();
    const d = createNativeKeyboardDriver('win32', r.runner);
    await d.typeText("a+b(c)'d%^~{x}[y]");
    await d.pressCombo(['Ctrl', 'V']);
    await d.pressCombo(['Enter']);
    const pre = 'Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait(';
    const ps = (k: string) => ({ cmd: 'powershell', args: ['-NoProfile', '-NonInteractive', '-Command', `${pre}'${k}')`] });
    expect(r.calls).toEqual([ps("a{+}b{(}c{)}''d{%}{^}{~}{{}x{}}{[}y{]}"), ps('^v'), ps('{ENTER}')]);
  });

  it('throws with stderr on tool failure', async () => {
    const r = recRunner(1);
    await expect(createNativeKeyboardDriver('linux', r.runner).typeText('x')).rejects.toThrow('tool missing');
  });
});
