import type { AudioClip, Language, Unsubscribe } from './common.js';
import type { DictumConfig } from './config-store.js';
import type { AppState } from './tray-settings.js';

export type ControllerEvent =
  | { type: 'state'; state: AppState }
  | { type: 'transcribed'; text: string }
  | { type: 'discarded'; reason: 'too-short' | 'silent' | 'empty' }
  | { type: 'error'; error: Error };

/** Everything the controller needs, as narrow function slices of other modules. */
export interface ControllerDeps {
  hotkey: { onPress(l: () => void): Unsubscribe; onRelease(l: () => void): Unsubscribe; start(): void; stop(): void };
  recorder: { start(): Promise<void>; stop(): Promise<AudioClip>; isRecording(): boolean };
  trimSilence(clip: AudioClip): AudioClip;
  isSilent(clip: AudioClip): boolean;
  encodeWav(clip: AudioClip): Uint8Array;
  transcribe(wav: Uint8Array, language: Language): Promise<string>;
  postprocess(text: string, language: Language): string;
  inject(text: string, method: 'type' | 'paste'): Promise<void>;
  getConfig(): DictumConfig;
  setTrayState(state: AppState): void;
  /** Clips shorter than this (before trimming) are discarded as 'too-short'. Default 300. */
  minDurationMs?: number;
}

/**
 * State machine idle -> recording -> transcribing -> idle.
 * press (idle, not paused): recorder.start(), state 'recording'. press in any other state: ignored.
 * release (recording): stop(); too short => discarded; trimSilence if config.trimSilence; isSilent => discarded 'silent';
 *   state 'transcribing'; transcribe(encodeWav(clip), config.language); postprocess; empty => discarded 'empty';
 *   else inject(text, config.injectMethod) and emit 'transcribed'. Then state 'idle'.
 * Any thrown error: emit 'error', state 'error', then the next press works normally (from 'error' like 'idle').
 * setPaused(true): state 'paused', presses ignored (an in-flight recording is stopped and discarded). setPaused(false): 'idle'.
 * Every state change calls setTrayState and emits a 'state' event.
 */
export interface AppController {
  start(): void;
  stop(): void;
  setPaused(paused: boolean): void;
  getState(): AppState;
  onEvent(listener: (e: ControllerEvent) => void): Unsubscribe;
  /**
   * Resolves when no async work is in flight: a pending recorder.start(), or the stop/transcribe/inject pipeline.
   * While merely 'recording' (waiting for release) it resolves as soon as recorder.start() has settled. For tests and shutdown.
   */
  idle(): Promise<void>;
}

export type CreateAppController = (deps: ControllerDeps) => AppController;
