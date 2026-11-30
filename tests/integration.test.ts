/**
 * Phase-3 integration test: real modules wired together, only OS edges faked.
 * Run via `npm test`; not part of any single module's "done".
 */
import { describe, it, expect } from 'vitest';
import { createConfigStore } from '../src/modules/config-store/index.js';
import { createHotkeyListener } from '../src/modules/hotkey/index.js';
import { createRecorder, encodeWav } from '../src/modules/audio-capture/index.js';
import { trimSilence, isSilent } from '../src/modules/vad/index.js';
import { createModelPicker } from '../src/modules/model-picker/index.js';
import { createWhisperSidecar } from '../src/modules/whisper-sidecar/index.js';
import { postprocess } from '../src/modules/postprocess/index.js';
import { createTextInjector } from '../src/modules/text-injection/index.js';
import { createAppController } from '../src/modules/app-controller/index.js';
import type { KeyEvent } from '../src/contracts/hotkey.js';
import type { RawChunk } from '../src/contracts/audio-capture.js';

describe('integration: hold hotkey, speak, release, text appears', () => {
  it('works end to end with fakes at the OS boundary', async () => {
    const files = new Map<string, string>();
    const config = createConfigStore({
      filePath: '/c.json',
      fs: {
        readFile: async (p) => { const v = files.get(p); if (v === undefined) throw Object.assign(new Error('x'), { code: 'ENOENT' }); return v; },
        writeFile: async (p, d) => { files.set(p, d); },
        rename: async (a, b) => { files.set(b, files.get(a)!); files.delete(a); },
        mkdir: async () => {},
      },
    });
    await config.load();
    await config.update({ language: 'pl', hotkey: 'Ctrl+Space', injectMethod: 'paste' });

    let keyListener: (e: KeyEvent) => void = () => {};
    const hotkey = createHotkeyListener({ source: { subscribe: (l) => { keyListener = l; return () => {}; } }, accelerator: config.get().hotkey });

    let push: (c: RawChunk) => void = () => {};
    const recorder = createRecorder({ mic: { open: async (fn) => { push = fn; return { close: async () => {} }; } } });

    const model = createModelPicker().get(config.get().modelId);
    const binFiles = new Set<string>();
    const sidecar = createWhisperSidecar({
      binaryPath: 'whisper-cli', modelsDir: '/m', tempDir: '/t',
      runner: { run: async (_c, args, o) => {
        expect(args).toContain('pl');
        o?.onStdoutLine?.(' cześć przecinek świecie kropka');
        return { code: 0, stdout: '', stderr: '' };
      } },
      fs: { exists: async (p) => binFiles.has(p), writeFile: async (p) => { binFiles.add(p); }, rename: async (_a, b) => { binFiles.add(b); }, unlink: async (p) => { binFiles.delete(p); }, sha256: async () => '' },
      downloader: { download: async (_u, d) => { binFiles.add(d); } },
    });
    const modelPath = await sidecar.ensureModel({ ...model, sha256: null });

    let clipboard = 'before';
    const pasted: string[] = [];
    const injector = createTextInjector({
      platform: 'win32',
      keyboard: { typeText: async () => {}, pressCombo: async () => { pasted.push(clipboard); } },
      clipboard: { read: async () => clipboard, write: async (t) => { clipboard = t; } },
      sleep: async () => {},
    });

    const trayStates: string[] = [];
    const app = createAppController({
      hotkey, recorder, encodeWav,
      trimSilence: (c) => trimSilence(c),
      isSilent: (c) => isSilent(c),
      transcribe: (wav, language) => sidecar.transcribe(wav, { modelPath, language }),
      postprocess: (t, language) => postprocess(t, { language }),
      inject: (t, m) => injector.inject(t, m),
      getConfig: () => config.get(),
      setTrayState: (s) => trayStates.push(s),
    });
    app.start();

    keyListener({ key: 'Ctrl', type: 'down' });
    keyListener({ key: 'Space', type: 'down' });
    await app.idle();
    const speech = new Float32Array(48000);
    for (let i = 0; i < speech.length; i++) speech[i] = 0.3 * Math.sin((2 * Math.PI * 220 * i) / 48000);
    push({ samples: new Float32Array(9600), sampleRate: 48000, channels: 1 });
    push({ samples: speech, sampleRate: 48000, channels: 1 });
    keyListener({ key: 'Space', type: 'up' });
    await app.idle();

    expect(pasted).toEqual(['Cześć, świecie. ']);
    expect(clipboard).toBe('before');
    expect(trayStates).toEqual(['recording', 'transcribing', 'idle']);
    app.stop();
  });
});
