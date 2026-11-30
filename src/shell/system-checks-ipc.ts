import { ipcMain, shell } from 'electron';
import type { SystemCheck, SystemFacts } from '../contracts/system-checks.js';
import type { IpcRegistry } from './ipc-registry.js';
import { systemChecks } from './system-checks.js';

export interface SystemChecksIpcOptions {
  registry: IpcRegistry;
  gatherFacts(): Promise<SystemFacts>;
  /** Called after every recompute, so the shell can react (e.g. the tray). */
  onChecks?(checks: SystemCheck[]): void;
}

export interface SystemChecksIpc {
  /** Recomputes the checks from freshly gathered facts. */
  checks(): Promise<SystemCheck[]>;
}

/**
 * IPC 'system:checks' returns the checks recomputed from current facts on every
 * call. IPC 'system:open' opens a URL with shell.openExternal, but only when it
 * is the action URL of a current check — never anything else.
 */
export function createSystemChecksIpc(opts: SystemChecksIpcOptions): SystemChecksIpc {
  const { registry } = opts;

  async function compute(): Promise<SystemCheck[]> {
    const checks = systemChecks(await opts.gatherFacts());
    opts.onChecks?.(checks);
    return checks;
  }

  async function openAction(url: unknown): Promise<void> {
    if (typeof url !== 'string') throw new Error('system:open expects a URL string');
    const allowed = (await compute()).some((check) => check.action?.url === url);
    if (!allowed) throw new Error(`refusing to open "${url}": not an action of a current system check`);
    await shell.openExternal(url);
  }

  registry.register('system:checks');
  ipcMain.handle('system:checks', () => compute());

  registry.register('system:open');
  ipcMain.handle('system:open', (_event, url: unknown) => openAction(url));

  return { checks: compute };
}
