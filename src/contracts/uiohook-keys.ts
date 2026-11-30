import type { KeyEventSource } from './hotkey.js';

/** The slice of uiohook-napi's `uIOhook` singleton we use (the native module itself is loaded by the app shell only). */
export interface UiohookLike {
  on(event: 'keydown' | 'keyup', listener: (e: { keycode: number }) => void): unknown;
  off(event: 'keydown' | 'keyup', listener: (e: { keycode: number }) => void): unknown;
  start(): void;
  stop(): void;
}

/**
 * Maps a uiohook keycode (libuiohook VC_* scancode, the values of uiohook-napi's UiohookKey) to a canonical key name
 * from the hotkey contract: 'A'..'Z', '0'..'9', 'Space', 'Enter', 'Tab', 'Escape', 'Backspace', 'F1'..'F24',
 * 'Ctrl' | 'Shift' | 'Alt' | 'Meta' (left and right variants map to the same name). Unknown codes => null.
 * Reference values: A=30, Z=44, 0=11, 9=10, Space=57, Enter=28, Escape=1, Tab=15, Backspace=14, Ctrl=29, CtrlRight=3613,
 * Shift=42, ShiftRight=54, Alt=56, AltRight=3640, Meta=3675, MetaRight=3676, F1=59, F9=67, F12=88, F13=91, F24=107.
 * The full table is in node_modules/uiohook-napi/dist/index.js (UiohookKey); copy the values, do not import the module.
 */
export type KeycodeToKey = (keycode: number) => string | null;

/**
 * KeyEventSource over uiohook. The hook starts on the first subscriber and stops when the last one unsubscribes.
 * Events with unknown keycodes are dropped. Pressing and releasing the left and right variants of one modifier
 * at the same time must not emit a spurious 'up': emit 'up' for a modifier only when no variant of it is still held.
 */
export type CreateUiohookKeySource = (hook: UiohookLike) => KeyEventSource;
