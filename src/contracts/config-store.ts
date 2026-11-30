import type { Language, Unsubscribe } from './common.js';

export interface DictumConfig {
  /** Electron-style accelerator, e.g. "Ctrl+Shift+Space". Non-empty. */
  hotkey: string;
  language: Language;
  /** Id from the model catalog (see model-picker). Non-empty. */
  modelId: string;
  injectMethod: 'type' | 'paste';
  trimSilence: boolean;
  launchAtLogin: boolean;
  firstRunComplete: boolean;
}

export const DEFAULT_CONFIG: Readonly<DictumConfig> = Object.freeze({
  hotkey: 'Ctrl+Shift+Space',
  language: 'auto',
  modelId: 'base',
  injectMethod: 'paste',
  trimSilence: true,
  launchAtLogin: false,
  firstRunComplete: false,
});

export interface ConfigFs {
  /** Rejects with an error whose `code` is 'ENOENT' when the file does not exist. */
  readFile(path: string): Promise<string>;
  writeFile(path: string, data: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  mkdir(path: string): Promise<void>; // recursive, no error if it exists
}

export interface ConfigStore {
  /** Reads the file. Missing/corrupt file => defaults. Invalid fields => default for that field; unknown keys dropped. Never throws for bad content. */
  load(): Promise<DictumConfig>;
  /** Current config (a copy). Throws Error if called before load(). */
  get(): DictumConfig;
  /** Validates the patch (throws ConfigValidationError, nothing written), merges, persists atomically (write `${filePath}.tmp`, then rename), notifies listeners, returns the new config. */
  update(patch: Partial<DictumConfig>): Promise<DictumConfig>;
  onChange(listener: (config: DictumConfig) => void): Unsubscribe;
}

export type CreateConfigStore = (opts: { filePath: string; fs: ConfigFs }) => ConfigStore;
