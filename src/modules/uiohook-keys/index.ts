import type { CreateUiohookKeySource, KeycodeToKey, UiohookLike } from '../../contracts/uiohook-keys.js';
import type { KeyEvent } from '../../contracts/hotkey.js';

/**
 * uiohook keycode (libuiohook VC_* scancode) -> canonical key name.
 * Values copied from uiohook-napi's UiohookKey; codes not listed here are unknown.
 */
const KEY_NAMES: Readonly<Record<number, string>> = {
  // Digits (top row)
  2: '1', 3: '2', 4: '3', 5: '4', 6: '5', 7: '6', 8: '7', 9: '8', 10: '9', 11: '0',
  // Letters
  16: 'Q', 17: 'W', 18: 'E', 19: 'R', 20: 'T', 21: 'Y', 22: 'U', 23: 'I',
  24: 'O', 25: 'P', 30: 'A', 31: 'S', 32: 'D', 33: 'F', 34: 'G', 35: 'H',
  36: 'J', 37: 'K', 38: 'L', 44: 'Z', 45: 'X', 46: 'C', 47: 'V', 48: 'B',
  49: 'N', 50: 'M',
  // Whitespace / control keys
  1: 'Escape', 14: 'Backspace', 15: 'Tab', 28: 'Enter', 57: 'Space',
  // Function keys
  59: 'F1', 60: 'F2', 61: 'F3', 62: 'F4', 63: 'F5', 64: 'F6', 65: 'F7',
  66: 'F8', 67: 'F9', 68: 'F10', 87: 'F11', 88: 'F12', 91: 'F13', 92: 'F14',
  93: 'F15', 99: 'F16', 100: 'F17', 101: 'F18', 102: 'F19', 103: 'F20',
  104: 'F21', 105: 'F22', 106: 'F23', 107: 'F24',
  // Modifiers (left and right variants map to the same name)
  29: 'Ctrl', 3613: 'Ctrl',
  42: 'Shift', 54: 'Shift',
  56: 'Alt', 3640: 'Alt',
  3675: 'Meta', 3676: 'Meta',
};

export const keycodeToKey: KeycodeToKey = (keycode) => KEY_NAMES[keycode] ?? null;

const MODIFIERS: ReadonlySet<string> = new Set(['Ctrl', 'Shift', 'Alt', 'Meta']);

/**
 * KeyEventSource over a uiohook-like hook. The hook starts on the first subscriber
 * and stops when the last one unsubscribes. Keycodes with no canonical name are dropped.
 * A modifier's 'up' fires only when no variant (left/right) of it is still held.
 */
export const createUiohookKeySource: CreateUiohookKeySource = (hook: UiohookLike) => {
  const listeners = new Set<(event: KeyEvent) => void>();
  // Physically held keycodes per modifier (left/right variants). A Set, not a counter: OS auto-repeat sends extra keydowns.
  const heldModifiers = new Map<string, Set<number>>();

  const emit = (event: KeyEvent): void => {
    for (const listener of listeners) listener(event);
  };

  const onDown = (e: { keycode: number }): void => {
    const key = keycodeToKey(e.keycode);
    if (key === null) return;
    if (MODIFIERS.has(key)) {
      const held = heldModifiers.get(key) ?? new Set<number>();
      held.add(e.keycode);
      heldModifiers.set(key, held);
    }
    emit({ key, type: 'down' });
  };

  const onUp = (e: { keycode: number }): void => {
    const key = keycodeToKey(e.keycode);
    if (key === null) return;
    if (MODIFIERS.has(key)) {
      const held = heldModifiers.get(key);
      held?.delete(e.keycode);
      if (held !== undefined && held.size > 0) return;
      heldModifiers.delete(key);
    }
    emit({ key, type: 'up' });
  };

  return {
    subscribe(listener) {
      if (listeners.size === 0) {
        hook.on('keydown', onDown);
        hook.on('keyup', onUp);
        hook.start();
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          hook.off('keydown', onDown);
          hook.off('keyup', onUp);
          heldModifiers.clear();
          hook.stop();
        }
      };
    },
  };
};
