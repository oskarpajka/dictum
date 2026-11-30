import { BrowserWindow, ipcMain } from 'electron';
import type { FirstRunAnswer, FirstRunStep, FirstRunUI } from '../contracts/first-run.js';
import type { IpcRegistry } from './ipc-registry.js';

export interface FirstRunWindowOptions {
  registry: IpcRegistry;
  preloadPath: string;
  pagePath: string;
}

/**
 * FirstRunUI over IPC: steps are pushed to the window on 'firstrun:step',
 * answers come back on 'firstrun:answer'. Closing the window cancels.
 */
export function createFirstRunUi(opts: FirstRunWindowOptions): FirstRunUI {
  const { registry, preloadPath, pagePath } = opts;
  let pending: ((answer: FirstRunAnswer) => void) | null = null;

  const win = new BrowserWindow({
    width: 520,
    height: 420,
    show: true,
    autoHideMenuBar: true,
    webPreferences: { preload: preloadPath, contextIsolation: true, nodeIntegration: false },
  });
  // Steps sent before the page has loaded are dropped by Electron, so every send waits for the load.
  const loaded = win.loadFile(pagePath);
  const send = (step: FirstRunStep): void => {
    void loaded.then(() => {
      if (!win.isDestroyed()) win.webContents.send('firstrun:step', step);
    });
  };

  registry.register('firstrun:answer');
  ipcMain.handle('firstrun:answer', (_event, answer: FirstRunAnswer) => {
    pending?.(answer);
    pending = null;
  });
  win.on('closed', () => {
    pending?.({ action: 'cancel' });
    pending = null;
  });

  return {
    prompt(step: FirstRunStep): Promise<FirstRunAnswer> {
      return new Promise((resolve) => {
        pending = resolve;
        send(step);
      });
    },
    show(step: FirstRunStep): void {
      send(step);
    },
  };
}
