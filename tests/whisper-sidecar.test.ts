import { describe, it, expect, vi } from 'vitest';
import { createWhisperSidecar } from '../src/modules/whisper-sidecar/index.js';
import { WhisperError, type Downloader, type SidecarFs } from '../src/contracts/whisper-sidecar.js';
import type { ProcessRunner } from '../src/contracts/common.js';
import type { ModelInfo } from '../src/contracts/model-picker.js';

const model: ModelInfo = { id: 'base', fileName: 'ggml-base.bin', url: 'https://x/ggml-base.bin', sizeBytes: 1e8, sha256: null, multilingual: true };
const GOOD = 'a'.repeat(64);

function env(opts: { stdout?: string[]; code?: number; stderr?: string; files?: Record<string, string>; hang?: boolean } = {}) {
  const files = new Map<string, string>(Object.entries(opts.files ?? {}));
  const calls: { cmd: string; args: string[] }[] = [];
  const fs: SidecarFs = {
    exists: async (p) => files.has(p),
    writeFile: async (p) => { files.set(p, 'data'); },
    rename: async (a, b) => { files.set(b, files.get(a)!); files.delete(a); },
    unlink: async (p) => { files.delete(p); },
    sha256: async (p) => files.get(p) ?? '',
  };
  const runner: ProcessRunner = {
    run: (cmd, args, o) => {
      calls.push({ cmd, args });
      if (opts.hang) {
        return new Promise((_, rej) => o?.signal?.addEventListener('abort', () => rej(new Error('killed'))));
      }
      for (const l of opts.stdout ?? []) o?.onStdoutLine?.(l);
      return Promise.resolve({ code: opts.code ?? 0, stdout: (opts.stdout ?? []).join('\n'), stderr: opts.stderr ?? '' });
    },
  };
  const downloader: Downloader & { download: ReturnType<typeof vi.fn> } = {
    download: vi.fn(async (_u: string, dest: string, onProgress: (r: number, t: number) => void) => {
      onProgress(50, 100); onProgress(100, 100); files.set(dest, GOOD);
    }),
  };
  const sc = createWhisperSidecar({ binaryPath: '/bin/whisper-cli', modelsDir: '/models', tempDir: '/tmp', runner, fs, downloader });
  return { sc, files, calls, downloader };
}

describe('whisper-sidecar transcribe', () => {
  it('runs whisper-cli with the documented args and joins segments', async () => {
    const e = env({ stdout: ['  Hello there.', '', ' General Kenobi. '] });
    const segs: string[] = [];
    const text = await e.sc.transcribe(new Uint8Array([1]), { modelPath: '/models/ggml-base.bin', language: 'pl', threads: 2, onSegment: (s) => segs.push(s) });
    expect(text).toBe('Hello there. General Kenobi.');
    expect(segs).toEqual(['Hello there.', 'General Kenobi.']);
    const { cmd, args } = e.calls[0]!;
    expect(cmd).toBe('/bin/whisper-cli');
    const wav = args[args.indexOf('-f') + 1]!;
    expect(wav).toMatch(/^\/tmp\/dictum-.+\.wav$/);
    expect(args).toEqual(['-m', '/models/ggml-base.bin', '-f', wav, '-l', 'pl', '-t', '2', '-nt', '-np']);
    expect(e.files.has(wav)).toBe(false);
  });

  it('defaults to 4 threads and uses unique temp files', async () => {
    const e = env({ stdout: ['x'] });
    await e.sc.transcribe(new Uint8Array([1]), { modelPath: '/m', language: 'auto' });
    await e.sc.transcribe(new Uint8Array([1]), { modelPath: '/m', language: 'auto' });
    const a = e.calls[0]!.args, b = e.calls[1]!.args;
    expect(a[a.indexOf('-t') + 1]).toBe('4');
    expect(a[a.indexOf('-l') + 1]).toBe('auto');
    expect(a[a.indexOf('-f') + 1]).not.toBe(b[b.indexOf('-f') + 1]);
  });

  it('throws WhisperError with stderr on non-zero exit and cleans up', async () => {
    const e = env({ code: 1, stderr: 'bad model' });
    const err = await e.sc.transcribe(new Uint8Array([1]), { modelPath: '/m', language: 'en' }).catch((x: unknown) => x);
    expect(err).toBeInstanceOf(WhisperError);
    expect((err as WhisperError).stderr).toContain('bad model');
    expect([...e.files.keys()].filter((k) => k.endsWith('.wav'))).toEqual([]);
  });

  it('rejects with AbortError when aborted and cleans up', async () => {
    const e = env({ hang: true });
    const ac = new AbortController();
    const p = e.sc.transcribe(new Uint8Array([1]), { modelPath: '/m', language: 'en', signal: ac.signal });
    await new Promise((r) => setTimeout(r, 5));
    ac.abort();
    const err = await p.catch((x: unknown) => x);
    expect((err as Error).name).toBe('AbortError');
    expect([...e.files.keys()].filter((k) => k.endsWith('.wav'))).toEqual([]);
  });
});

describe('whisper-sidecar ensureModel', () => {
  it('returns existing model without downloading', async () => {
    const e = env({ files: { '/models/ggml-base.bin': 'x' } });
    expect(await e.sc.ensureModel(model)).toBe('/models/ggml-base.bin');
    expect(e.downloader.download).not.toHaveBeenCalled();
  });

  it('downloads to .part, reports progress, then renames', async () => {
    const e = env();
    const progress = vi.fn();
    expect(await e.sc.ensureModel({ ...model, sha256: GOOD }, progress)).toBe('/models/ggml-base.bin');
    expect(e.downloader.download.mock.calls[0]![0]).toBe(model.url);
    expect(e.downloader.download.mock.calls[0]![1]).toBe('/models/ggml-base.bin.part');
    expect(progress).toHaveBeenLastCalledWith(100, 100);
    expect(e.files.has('/models/ggml-base.bin')).toBe(true);
    expect(e.files.has('/models/ggml-base.bin.part')).toBe(false);
  });

  it('rejects checksum mismatch and deletes the partial file', async () => {
    const e = env();
    await expect(e.sc.ensureModel({ ...model, sha256: 'b'.repeat(64) })).rejects.toBeInstanceOf(WhisperError);
    expect(e.files.size).toBe(0);
  });

  it('re-downloads an existing file with the wrong checksum', async () => {
    const e = env({ files: { '/models/ggml-base.bin': 'corrupt' } });
    await e.sc.ensureModel({ ...model, sha256: GOOD });
    expect(e.downloader.download).toHaveBeenCalledTimes(1);
    expect(e.files.get('/models/ggml-base.bin')).toBe(GOOD);
  });
});
