import type { DictumConfig } from '../../contracts/config-store.js';
import type { AppState, CreateTrayController, MenuItem, WindowLike } from '../../contracts/tray-settings.js';

const stateLabel: Record<AppState, string> = {
  idle: 'Idle',
  recording: 'Recording',
  transcribing: 'Transcribing',
  error: 'Error',
  paused: 'Paused',
};

export const createTrayController: CreateTrayController = ({
  electron,
  icons,
  config,
  listModels,
  onTogglePause,
}) => {
  let state: AppState = 'idle';
  let settingsWindow: WindowLike | null = null;

  const tray = electron.createTray(icons.idle);

  const unsubscribeIpc = [
    electron.handleIpc('settings:get', () => config.get()),
    electron.handleIpc('settings:update', (patch) => config.update(patch as Partial<DictumConfig>)),
    electron.handleIpc('models:list', () => listModels()),
  ];

  function menuItems(): MenuItem[] {
    const pauseLabel = state === 'paused' ? 'Resume dictation' : 'Pause dictation';
    return [
      { label: 'Settings…', click: openSettings },
      { label: '', type: 'separator' },
      { label: pauseLabel, click: onTogglePause },
      { label: '', type: 'separator' },
      { label: 'Quit Dictum', click: () => electron.quit() },
    ];
  }

  function applyState(): void {
    tray.setImage(icons[state]);
    tray.setToolTip(`Dictum — ${stateLabel[state]}`);
    tray.setContextMenu(menuItems());
  }

  function openSettings(): void {
    if (settingsWindow === null || settingsWindow.isDestroyed()) {
      settingsWindow = electron.createSettingsWindow();
      settingsWindow.onClosed(() => {
        settingsWindow = null;
      });
    }
    settingsWindow.show();
    settingsWindow.focus();
  }

  applyState();

  return {
    setState(next: AppState): void {
      state = next;
      applyState();
    },
    getState(): AppState {
      return state;
    },
    openSettings,
    dispose(): void {
      for (const unsubscribe of unsubscribeIpc) unsubscribe();
      if (settingsWindow !== null && !settingsWindow.isDestroyed()) settingsWindow.close();
      settingsWindow = null;
      tray.destroy();
    },
  };
};
