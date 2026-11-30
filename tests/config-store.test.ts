import { describe, it, expect, vi } from 'vitest';
import { createConfigStore } from '../src/modules/config-store/index.js';
import { DEFAULT_CONFIG, type ConfigFs } from '../src/contracts/config-store.js';

function memFs(initial: Record<string, string> = {}) {
  const files = new Map(Object.entries(initial));
  const ops: string[] = [];
  const fs: ConfigFs = {
    async readFile(p) {
      const v = files.get(p);
      if (v === undefined) throw Object.assign(new Error('nope'), { code: 'ENOENT' });
      return v;
    },
    async writeFile(p, d) { ops.push(`write:${p}`); files.set(p, d); },
    async rename(a, b) { ops.push(`rename:${a}->${b}`); files.set(b, files.get(a)!); files.delete(a); },
    async mkdir() {},
  };
  return { fs, files, ops };
}
const P = '/cfg/config.json';

describe('config-store', () => {
  it('returns defaults when the file is missing', async () => {
    const s = createConfigStore({ filePath: P, fs: memFs().fs });
    expect(await s.load()).toEqual(DEFAULT_CONFIG);
  });

  it('returns defaults for corrupt JSON without throwing', async () => {
    const s = createConfigStore({ filePath: P, fs: memFs({ [P]: '{not json' }).fs });
    expect(await s.load()).toEqual(DEFAULT_CONFIG);
  });

  it('keeps valid fields, replaces invalid ones, drops unknown keys', async () => {
    const raw = JSON.stringify({ hotkey: 'Alt+X', language: 'klingon', trimSilence: 'yes', extra: 1, injectMethod: 'type' });
    const s = createConfigStore({ filePath: P, fs: memFs({ [P]: raw }).fs });
    const c = await s.load();
    expect(c).toEqual({ ...DEFAULT_CONFIG, hotkey: 'Alt+X', injectMethod: 'type' });
    expect(c).not.toHaveProperty('extra');
  });

  it('get() throws before load()', () => {
    const s = createConfigStore({ filePath: P, fs: memFs().fs });
    expect(() => s.get()).toThrow();
  });

  it('get() returns a copy', async () => {
    const s = createConfigStore({ filePath: P, fs: memFs().fs });
    await s.load();
    s.get().hotkey = 'mutated';
    expect(s.get().hotkey).toBe(DEFAULT_CONFIG.hotkey);
  });

  it('update persists atomically via tmp + rename and notifies listeners', async () => {
    const m = memFs();
    const s = createConfigStore({ filePath: P, fs: m.fs });
    await s.load();
    const seen = vi.fn();
    s.onChange(seen);
    const c = await s.update({ language: 'pl' });
    expect(c.language).toBe('pl');
    expect(m.ops).toEqual([`write:${P}.tmp`, `rename:${P}.tmp->${P}`]);
    expect(JSON.parse(m.files.get(P)!)).toEqual({ ...DEFAULT_CONFIG, language: 'pl' });
    expect(seen).toHaveBeenCalledWith(c);
    const reloaded = createConfigStore({ filePath: P, fs: m.fs });
    expect((await reloaded.load()).language).toBe('pl');
  });

  it('rejects invalid patches and writes nothing', async () => {
    const m = memFs();
    const s = createConfigStore({ filePath: P, fs: m.fs });
    await s.load();
    await expect(s.update({ hotkey: '' })).rejects.toThrow();
    await expect(s.update({ language: 'de' as never })).rejects.toThrow();
    await expect(s.update({ injectMethod: 'telepathy' as never })).rejects.toThrow();
    expect(m.ops).toEqual([]);
    expect(s.get()).toEqual(DEFAULT_CONFIG);
  });

  it('unsubscribe stops notifications', async () => {
    const s = createConfigStore({ filePath: P, fs: memFs().fs });
    await s.load();
    const seen = vi.fn();
    const off = s.onChange(seen);
    off();
    await s.update({ trimSilence: false });
    expect(seen).not.toHaveBeenCalled();
  });
});
