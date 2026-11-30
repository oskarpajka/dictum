import { describe, it, expect, vi } from 'vitest';
import { createElevationProbe, guardInject, ELEVATION_SCRIPT } from '../src/modules/elevation/index.js';
import { ElevatedTargetError } from '../src/contracts/elevation.js';
import type { ProcessRunner } from '../src/contracts/common.js';

function runner(result: { code?: number; stdout?: string } | Error) {
  const calls: { cmd: string; args: string[] }[] = [];
  const r: ProcessRunner = {
    run: async (cmd, args) => {
      calls.push({ cmd, args });
      if (result instanceof Error) throw result;
      return { code: result.code ?? 0, stdout: result.stdout ?? '', stderr: '' };
    },
  };
  return { r, calls };
}

describe('elevation probe', () => {
  it('runs the PowerShell script once on Windows and parses the answer', async () => {
    for (const [out, want] of [['blocked\r\n', 'blocked'], ['OK', 'ok'], ['unknown', 'unknown'], ['garbage', 'unknown']] as const) {
      const { r, calls } = runner({ stdout: out });
      expect(await createElevationProbe('win32', r).check()).toBe(want);
      expect(calls).toEqual([{ cmd: 'powershell', args: ['-NoProfile', '-NonInteractive', '-Command', ELEVATION_SCRIPT] }]);
    }
  });

  it('is "unknown" on failure and never throws', async () => {
    expect(await createElevationProbe('win32', runner({ code: 1, stdout: 'blocked' }).r).check()).toBe('unknown');
    expect(await createElevationProbe('win32', runner(new Error('ENOENT')).r).check()).toBe('unknown');
  });

  it('does nothing off Windows', async () => {
    for (const p of ['linux', 'darwin'] as const) {
      const { r, calls } = runner({ stdout: 'blocked' });
      expect(await createElevationProbe(p, r).check()).toBe('ok');
      expect(calls).toEqual([]);
    }
  });

  it('uses the documented Win32 calls', () => {
    for (const s of ['Add-Type', 'GetForegroundWindow', 'GetWindowThreadProcessId', 'OpenProcessToken', 'GetTokenInformation', '0x1000']) {
      expect(ELEVATION_SCRIPT).toContain(s);
    }
  });
});

describe('guardInject', () => {
  it('injects when allowed', async () => {
    for (const status of ['ok', 'unknown'] as const) {
      const inject = vi.fn(async () => {});
      const writeClipboard = vi.fn(async () => {});
      await guardInject({ probe: { check: async () => status }, inject, writeClipboard })('hello', 'paste');
      expect(inject).toHaveBeenCalledWith('hello', 'paste');
      expect(writeClipboard).not.toHaveBeenCalled();
    }
  });

  it('keeps the text on the clipboard and throws when blocked', async () => {
    const inject = vi.fn(async () => {});
    const writeClipboard = vi.fn(async () => {});
    const err = await guardInject({ probe: { check: async () => 'blocked' }, inject, writeClipboard })('secret plan', 'type').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ElevatedTargetError);
    expect((err as Error).message).toMatch(/administrator/);
    expect(writeClipboard).toHaveBeenCalledWith('secret plan');
    expect(inject).not.toHaveBeenCalled();
  });
});
