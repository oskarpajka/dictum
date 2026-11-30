export interface IpcRegistry {
  /** Records a channel registered with ipcMain.handle or ipcMain.on. */
  register(channel: string): void;
  /** All registered channels, sorted. */
  channels(): string[];
}

export function createIpcRegistry(): IpcRegistry {
  const channels = new Set<string>();
  return {
    register: (channel: string): void => {
      channels.add(channel);
    },
    channels: (): string[] => [...channels].sort(),
  };
}
