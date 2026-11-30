import { app } from 'electron';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { errorText, warn } from './log.js';

/** XDG autostart entry path: $XDG_CONFIG_HOME/autostart/dictum.desktop (~/.config by default). */
function autostartEntry(): string {
  const configHome =
    process.env.XDG_CONFIG_HOME !== undefined && process.env.XDG_CONFIG_HOME.length > 0
      ? process.env.XDG_CONFIG_HOME
      : join(homedir(), '.config');
  return join(configHome, 'autostart', 'dictum.desktop');
}

/**
 * Packaged: the executable (inside an AppImage, $APPIMAGE: process.execPath is a temporary mount that is gone
 * after reboot). Unpackaged: Electron plus the app path. Each argument is quoted for the desktop entry.
 */
function execLine(): string {
  const quote = (arg: string): string => `"${arg.replace(/(["`$\\])/g, '\\$1')}"`;
  if (!app.isPackaged) return `${quote(process.execPath)} ${quote(app.getAppPath())}`;
  return quote(process.env.APPIMAGE ?? process.execPath);
}

function desktopEntry(): string {
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Dictum',
    `Exec=${execLine()}`,
    'X-GNOME-Autostart-enabled=true',
    '',
  ].join('\n');
}

/** Linux: write or remove the XDG autostart entry. Failures only warn. */
function applyLinux(openAtLogin: boolean): void {
  const entry = autostartEntry();
  const write = async (): Promise<void> => {
    await mkdir(dirname(entry), { recursive: true });
    await writeFile(entry, desktopEntry(), 'utf8');
  };
  (openAtLogin ? write() : rm(entry, { force: true })).catch((error: unknown) => {
    warn(`could not ${openAtLogin ? 'write' : 'remove'} the autostart entry (${errorText(error)})`);
  });
}

/** Applies the "start Dictum when I log in" setting. */
export function applyLaunchAtLogin(openAtLogin: boolean): void {
  if (process.platform === 'win32' || process.platform === 'darwin') {
    app.setLoginItemSettings({ openAtLogin });
    return;
  }
  applyLinux(openAtLogin);
}
