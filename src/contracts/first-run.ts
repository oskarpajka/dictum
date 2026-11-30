import type { DictumConfig } from './config-store.js';
import type { ModelInfo } from './model-picker.js';

export type MicStatus = 'granted' | 'denied' | 'prompt';

export type FirstRunStep =
  | { kind: 'welcome' }
  | { kind: 'microphone'; status: MicStatus }
  | { kind: 'model'; options: ModelInfo[]; recommendedId: string }
  | { kind: 'downloading'; modelId: string; received: number; total: number }
  | { kind: 'download-failed'; modelId: string; message: string }
  | { kind: 'hotkey'; current: string }
  | { kind: 'done' };

export type FirstRunAnswer =
  | { action: 'next' }
  | { action: 'cancel' }
  | { action: 'retry' }
  | { action: 'select'; modelId: string }
  | { action: 'setHotkey'; hotkey: string };

/** Implemented by the setup window. */
export interface FirstRunUI {
  /** Shows an interactive step and waits for the user's answer. */
  prompt(step: FirstRunStep): Promise<FirstRunAnswer>;
  /** Shows a non-interactive step ('downloading' progress, 'done'). */
  show(step: FirstRunStep): void;
}

export interface FirstRunDeps {
  ui: FirstRunUI;
  config: { get(): DictumConfig; update(patch: Partial<DictumConfig>): Promise<DictumConfig> };
  checkMic(): Promise<MicStatus>;
  /** Triggers the OS permission prompt. */
  requestMic(): Promise<MicStatus>;
  models: ModelInfo[];
  recommendedId: string;
  downloadModel(model: ModelInfo, onProgress: (received: number, total: number) => void): Promise<void>;
}

/**
 * Flow (a 'cancel' answer at any prompt resolves { completed: false } and writes nothing):
 * 1. prompt welcome; expect 'next'.
 * 2. checkMic(); if 'prompt' => requestMic(). If granted skip the step. Else prompt { microphone, status }:
 *    'retry' => checkMic() again and loop; 'next' => continue without mic.
 * 3. prompt model (options, recommendedId). 'select' picks that id (unknown id => prompt again); 'next' picks recommendedId.
 * 4. downloadModel, show 'downloading' on each progress callback. On failure prompt 'download-failed':
 *    'retry' => download again; 'next' => back to step 3.
 * 5. prompt hotkey (current = config.get().hotkey). 'setHotkey' => use it; 'next' => keep current.
 * 6. config.update({ modelId, hotkey, firstRunComplete: true }) once, show done, resolve { completed: true }.
 */
export type RunFirstRun = (deps: FirstRunDeps) => Promise<{ completed: boolean }>;

/** True when config.firstRunComplete is false. */
export type NeedsFirstRun = (config: DictumConfig) => boolean;
