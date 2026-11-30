import type { Unsubscribe } from './common.js';

/**
 * Canonical key names: modifiers 'Ctrl' | 'Shift' | 'Alt' | 'Meta'; letters 'A'..'Z'; digits '0'..'9';
 * 'Space' | 'Enter' | 'Tab' | 'Escape' | 'Backspace' | 'F1'..'F24'.
 */
export interface KeyEvent {
  key: string;
  type: 'down' | 'up';
}

/** OS-level global key event source (uiohook-napi in the app shell; faked in tests). */
export interface KeyEventSource {
  subscribe(listener: (event: KeyEvent) => void): Unsubscribe;
}

export interface HotkeyListener {
  /** Replaces the active hotkey. Throws on an invalid accelerator (old hotkey stays active). */
  setHotkey(accelerator: string): void;
  /** Fires once when every key of the combo is down (OS auto-repeat 'down' events must not re-fire). */
  onPress(listener: () => void): Unsubscribe;
  /** Fires once when any combo key is released after a press. */
  onRelease(listener: () => void): Unsubscribe;
  start(): void;
  /** Unsubscribes from the source; no events fire afterwards. If currently pressed, fires release first. */
  stop(): void;
}

/**
 * Parses "Ctrl+Shift+Space" into canonical, de-duplicated key names (modifiers first, in order Ctrl, Shift, Alt, Meta).
 * Case-insensitive; aliases: Control->Ctrl, Cmd/Command/Super/Win->Meta, Option->Alt, Esc->Escape, Return->Enter.
 * Throws Error on empty input, unknown key, or a combo with no non-modifier key unless it has >= 2 modifiers.
 */
export type ParseAccelerator = (accelerator: string) => string[];

export type CreateHotkeyListener = (opts: { source: KeyEventSource; accelerator: string }) => HotkeyListener;
