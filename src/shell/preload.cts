/* eslint-disable @typescript-eslint/no-require-imports -- Electron preloads must be CommonJS; verbatimModuleSyntax forbids ESM syntax in .cts files. */
const { contextBridge, ipcRenderer } = require('electron') as typeof import('electron');

// Settings window API (renderer/settings.js).
interface ModelProgress {
  modelId: string;
  received: number;
  total: number;
  done: boolean;
  error?: string;
}

contextBridge.exposeInMainWorld('dictum', {
  getSettings: (): Promise<unknown> => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch: unknown): Promise<unknown> => ipcRenderer.invoke('settings:update', patch),
  listModels: (): Promise<unknown> => ipcRenderer.invoke('models:list'),
  modelStatus: (): Promise<unknown> => ipcRenderer.invoke('models:status'),
  systemChecks: (): Promise<unknown> => ipcRenderer.invoke('system:checks'),
  openSystemSettings: (url: string): Promise<void> => ipcRenderer.invoke('system:open', url),
  onModelProgress: (callback: (progress: ModelProgress) => void): void => {
    ipcRenderer.on('models:progress', (_event, progress: ModelProgress) => {
      callback(progress);
    });
  },
});

// First-run wizard (renderer/first-run.js). Steps come from the main process,
// answers go back as plain JSON.
contextBridge.exposeInMainWorld('dictumFirstRun', {
  onStep: (callback: (step: unknown) => void): void => {
    ipcRenderer.on('firstrun:step', (_event, step: unknown) => {
      callback(step);
    });
  },
  answer: (answer: unknown): void => {
    ipcRenderer.send('firstrun:answer', answer);
  },
});

// Hidden microphone window (renderer/mic.js).
contextBridge.exposeInMainWorld('dictumMic', {
  onStart: (callback: () => void): void => {
    ipcRenderer.on('mic:start', () => {
      callback();
    });
  },
  onStop: (callback: () => void): void => {
    ipcRenderer.on('mic:stop', () => {
      callback();
    });
  },
  onProbe: (callback: () => void): void => {
    ipcRenderer.on('mic:probe', () => {
      callback();
    });
  },
  sendChunk: (samples: Float32Array, sampleRate: number): void => {
    ipcRenderer.send('mic:chunk', samples, sampleRate);
  },
  sendReady: (): void => {
    ipcRenderer.send('mic:ready');
  },
  sendError: (message: string): void => {
    ipcRenderer.send('mic:error', message);
  },
  sendResult: (status: string): void => {
    ipcRenderer.send('mic:result', status);
  },
});

// Recording overlay (renderer/overlay.js).
contextBridge.exposeInMainWorld('dictumOverlay', {
  onText: (callback: (segment: string) => void): void => {
    ipcRenderer.on('overlay:text', (_event, segment: string) => {
      callback(segment);
    });
  },
  onState: (callback: (state: string) => void): void => {
    ipcRenderer.on('overlay:state', (_event, state: string) => {
      callback(state);
    });
  },
  onLevel: (callback: (level: number) => void): void => {
    ipcRenderer.on('overlay:level', (_event, level: number) => {
      callback(level);
    });
  },
});

export {};
