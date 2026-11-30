import type { Unsubscribe } from './common.js';
import type { DictumConfig } from './config-store.js';
import type { ModelInfo } from './model-picker.js';

export type AppState = 'idle' | 'recording' | 'transcribing' | 'error' | 'paused';

export interface MenuItem {
  label: string;
  /** Omitted for separators. */
  click?: () => void;
  type?: 'normal' | 'separator';
  enabled?: boolean;
}

export interface TrayLike {
  setImage(iconPath: string): void;
  setToolTip(text: string): void;
  setContextMenu(items: MenuItem[]): void;
  destroy(): void;
}

export interface WindowLike {
  show(): void;
  focus(): void;
  close(): void;
  isDestroyed(): boolean;
  onClosed(listener: () => void): void;
}

/** Thin slice of Electron the module needs; the app shell adapts real Electron to it. */
export interface ElectronLike {
  createTray(iconPath: string): TrayLike;
  /** Creates a window that loads renderer/settings.html. */
  createSettingsWindow(): WindowLike;
  handleIpc(channel: string, handler: (...args: unknown[]) => unknown | Promise<unknown>): Unsubscribe;
  quit(): void;
}

export interface TrayController {
  /** Updates icon (icons[state]), tooltip `Dictum — <State>` (e.g. "Dictum — Recording") and menu. */
  setState(state: AppState): void;
  getState(): AppState;
  /** Opens the settings window, or shows+focuses the existing one. A closed window is recreated next time. */
  openSettings(): void;
  /** Removes IPC handlers, destroys tray, closes window. */
  dispose(): void;
}

/**
 * Menu (in order): "Settings…" (opens settings), separator, "Pause dictation" (or "Resume dictation" when state is 'paused';
 * calls onTogglePause), separator, "Quit Dictum" (calls electron.quit()).
 * IPC handlers: 'settings:get' => config.get(); 'settings:update' (patch) => config.update(patch); 'models:list' => listModels().
 * On creation the 'idle' state is applied (icon, tooltip, menu).
 */
export type CreateTrayController = (opts: {
  electron: ElectronLike;
  icons: Record<AppState, string>;
  config: { get(): DictumConfig; update(patch: Partial<DictumConfig>): Promise<DictumConfig> };
  listModels: () => ModelInfo[];
  onTogglePause: () => void;
}) => TrayController;
