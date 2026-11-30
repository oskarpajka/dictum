import type { ElectronLike, MenuItem, TrayLike } from '../contracts/tray-settings.js';

export interface AttentionTray {
  /** Hand to createTrayController instead of the raw adapter. */
  electron: ElectronLike;
  /** Flips the "needs attention" tooltip suffix and "Fix setup problems…" menu item. */
  setAttention(needsAttention: boolean): void;
}

/**
 * Decorates the tray the tray controller creates: while any system check is an
 * error, the tooltip ends with " — needs attention" and the menu gets a leading
 * "Fix setup problems…" item that opens the settings window.
 */
export function createAttentionTray(electron: ElectronLike, openSettings: () => void): AttentionTray {
  let attention = false;
  let live: { setToolTip(text: string): void; setContextMenu(items: MenuItem[]): void } | null = null;
  let lastTooltip = '';
  let lastMenu: MenuItem[] = [];

  const decoratedElectron: ElectronLike = {
    ...electron,
    createTray(iconPath: string): TrayLike {
      const tray = electron.createTray(iconPath);
      const apply = {
        setToolTip(text: string): void {
          tray.setToolTip(attention ? `${text} — needs attention` : text);
        },
        setContextMenu(items: MenuItem[]): void {
          const fix: MenuItem = { label: 'Fix setup problems…', click: openSettings };
          tray.setContextMenu(attention ? [fix, ...items] : items);
        },
      };
      live = apply;
      return {
        setImage: (path: string): void => {
          tray.setImage(path);
        },
        setToolTip: (text: string): void => {
          lastTooltip = text;
          apply.setToolTip(text);
        },
        setContextMenu: (items: MenuItem[]): void => {
          lastMenu = items;
          apply.setContextMenu(items);
        },
        destroy: (): void => {
          live = null;
          tray.destroy();
        },
      };
    },
  };

  function setAttention(needsAttention: boolean): void {
    if (needsAttention === attention) return;
    attention = needsAttention;
    // Re-apply the last tooltip and menu so the tray updates without a state change.
    live?.setToolTip(lastTooltip);
    live?.setContextMenu(lastMenu);
  }

  return { electron: decoratedElectron, setAttention };
}
