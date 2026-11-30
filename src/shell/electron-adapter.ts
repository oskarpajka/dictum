import { BrowserWindow, Menu, Tray, app, ipcMain } from 'electron';
import type { BrowserWindowConstructorOptions } from 'electron';
import type { Unsubscribe } from '../contracts/common.js';
import type { MenuItem, TrayLike, WindowLike, ElectronLike } from '../contracts/tray-settings.js';
import type { IpcRegistry } from './ipc-registry.js';

export interface ElectronAdapter {
  electron: ElectronLike;
  /** True once the settings window has been created. */
  settingsWindowCreated(): boolean;
}

export interface ElectronAdapterOptions {
  registry: IpcRegistry;
  preloadPath: string;
  settingsPage: string;
}

function webPreferences(preloadPath: string): BrowserWindowConstructorOptions['webPreferences'] {
  return { preload: preloadPath, contextIsolation: true, nodeIntegration: false };
}

/** Adapts real Electron to the ElectronLike slice the tray-settings module needs. */
export function createElectronAdapter(opts: ElectronAdapterOptions): ElectronAdapter {
  const { registry, preloadPath, settingsPage } = opts;
  let settingsCreated = false;

  function toTemplate(items: MenuItem[]): Electron.MenuItemConstructorOptions[] {
    return items.map((item) =>
      item.type === 'separator'
        ? { type: 'separator' }
        : { type: 'normal', label: item.label, click: item.click, enabled: item.enabled },
    );
  }

  function wrapWindow(win: BrowserWindow): WindowLike {
    return {
      show: (): void => {
        win.show();
      },
      focus: (): void => {
        win.focus();
      },
      close: (): void => {
        win.close();
      },
      isDestroyed: (): boolean => win.isDestroyed(),
      onClosed: (listener: () => void): void => {
        win.on('closed', listener);
      },
    };
  }

  const electron: ElectronLike = {
    createTray(iconPath: string): TrayLike {
      const tray = new Tray(iconPath);
      return {
        setImage: (path: string): void => {
          tray.setImage(path);
        },
        setToolTip: (text: string): void => {
          tray.setToolTip(text);
        },
        setContextMenu: (items: MenuItem[]): void => {
          tray.setContextMenu(Menu.buildFromTemplate(toTemplate(items)));
        },
        destroy: (): void => {
          tray.destroy();
        },
      };
    },

    createSettingsWindow(): WindowLike {
      settingsCreated = true;
      const win = new BrowserWindow({
        width: 560,
        height: 680,
        show: false,
        autoHideMenuBar: true,
        webPreferences: webPreferences(preloadPath),
      });
      void win.loadFile(settingsPage);
      return wrapWindow(win);
    },

    handleIpc(channel: string, handler: (...args: unknown[]) => unknown | Promise<unknown>): Unsubscribe {
      registry.register(channel);
      ipcMain.handle(channel, (_event, ...args: unknown[]) => handler(...args));
      return (): void => {
        ipcMain.removeHandler(channel);
      };
    },

    quit: (): void => {
      app.quit();
    },
  };

  return {
    electron,
    settingsWindowCreated: (): boolean => settingsCreated,
  };
}
