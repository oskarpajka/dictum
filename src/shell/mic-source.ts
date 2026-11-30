import { BrowserWindow, ipcMain } from 'electron';
import type { MicStatus } from '../contracts/first-run.js';
import type { MicrophoneSource, RawChunk } from '../contracts/audio-capture.js';
import type { IpcRegistry } from './ipc-registry.js';

const READY_TIMEOUT_MS = 10_000;
const PROBE_TIMEOUT_MS = 10_000;

export interface MicBundle {
  /** Real microphone source backed by a hidden window running renderer/mic.html. */
  mic: MicrophoneSource;
  /** Checks (and requests) microphone permission by attempting getUserMedia. */
  probe(): Promise<MicStatus>;
}

export interface MicSourceOptions {
  registry: IpcRegistry;
  preloadPath: string;
  pagePath: string;
}

type StartWaiter = { resolve: () => void; reject: (error: Error) => void };

/**
 * The hidden mic window runs renderer/mic.html: getUserMedia + a
 * ScriptProcessor. open() sends 'mic:start' and resolves once the renderer
 * confirms capture is running; close() sends 'mic:stop'.
 */
export function createMicSource(opts: MicSourceOptions): MicBundle {
  const { registry, preloadPath, pagePath } = opts;

  let win: BrowserWindow | null = null;
  let chunkListener: ((chunk: RawChunk) => void) | null = null;
  let startWaiter: StartWaiter | null = null;
  let resultWaiter: ((status: MicStatus) => void) | null = null;

  registry.register('mic:chunk');
  registry.register('mic:ready');
  registry.register('mic:error');
  registry.register('mic:result');

  ipcMain.on('mic:ready', () => {
    startWaiter?.resolve();
  });
  ipcMain.on('mic:error', (_event, message: string) => {
    startWaiter?.reject(new Error(`microphone capture failed: ${message}`));
  });
  ipcMain.on('mic:chunk', (_event, samples: Float32Array, sampleRate: number) => {
    if (chunkListener !== null) chunkListener({ samples, sampleRate, channels: 1 });
  });
  ipcMain.on('mic:result', (_event, status: MicStatus) => {
    resultWaiter?.(status);
  });

  async function ensureWindow(): Promise<BrowserWindow> {
    if (win === null || win.isDestroyed()) {
      win = new BrowserWindow({
        show: false,
        webPreferences: { preload: preloadPath, contextIsolation: true, nodeIntegration: false },
      });
      await win.loadFile(pagePath);
    }
    return win;
  }

  const mic: MicrophoneSource = {
    async open(onChunk: (chunk: RawChunk) => void): Promise<{ close(): Promise<void> }> {
      const window = await ensureWindow();
      chunkListener = onChunk;
      const running = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          startWaiter = null;
          reject(new Error('microphone did not start in time'));
        }, READY_TIMEOUT_MS);
        startWaiter = {
          resolve: (): void => {
            clearTimeout(timer);
            startWaiter = null;
            resolve();
          },
          reject: (error: Error): void => {
            clearTimeout(timer);
            startWaiter = null;
            reject(error);
          },
        };
      });
      window.webContents.send('mic:start');
      await running;
      return {
        close: async (): Promise<void> => {
          chunkListener = null;
          if (!window.isDestroyed()) window.webContents.send('mic:stop');
        },
      };
    },
  };

  async function rawProbe(): Promise<MicStatus> {
    const window = await ensureWindow();
    const status = new Promise<MicStatus>((resolve) => {
      // No answer yet is not a refusal: the macOS permission dialog can stay open for a long time.
      const timer = setTimeout(() => {
        resultWaiter = null;
        resolve('prompt');
      }, PROBE_TIMEOUT_MS);
      resultWaiter = (value: MicStatus): void => {
        clearTimeout(timer);
        resultWaiter = null;
        resolve(value);
      };
    });
    window.webContents.send('mic:probe');
    return status;
  }

  // Boot, first-run and the system checks can all probe at once, but the
  // 'mic:result' slot holds a single waiter, so probes run one at a time.
  let probing: Promise<MicStatus> | null = null;

  function probe(): Promise<MicStatus> {
    probing ??= rawProbe().finally(() => {
      probing = null;
    });
    return probing;
  }

  return { mic, probe };
}
