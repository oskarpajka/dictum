import type { Unsubscribe } from '../../contracts/common.js';
import type {
  CreateHotkeyListener,
  HotkeyListener,
  KeyEvent,
  KeyEventSource,
  ParseAccelerator,
} from '../../contracts/hotkey.js';

const MODIFIER_ORDER = ['Ctrl', 'Shift', 'Alt', 'Meta'] as const;
type Modifier = (typeof MODIFIER_ORDER)[number];

const isModifier = (key: string): key is Modifier =>
  (MODIFIER_ORDER as readonly string[]).includes(key);

// Lowercase input name -> canonical key name. Aliases included.
const KEY_NAMES: Record<string, string> = {
  ctrl: 'Ctrl',
  shift: 'Shift',
  alt: 'Alt',
  meta: 'Meta',
  control: 'Ctrl',
  cmd: 'Meta',
  command: 'Meta',
  super: 'Meta',
  win: 'Meta',
  option: 'Alt',
  space: 'Space',
  enter: 'Enter',
  return: 'Enter',
  tab: 'Tab',
  escape: 'Escape',
  esc: 'Escape',
  backspace: 'Backspace',
};
for (const letter of 'abcdefghijklmnopqrstuvwxyz') KEY_NAMES[letter] = letter.toUpperCase();
for (const digit of '0123456789') KEY_NAMES[digit] = digit;
for (let n = 1; n <= 24; n++) KEY_NAMES[`f${n}`] = `F${n}`;

export const parseAccelerator: ParseAccelerator = (accelerator) => {
  const parts = accelerator
    .split('+')
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part.length > 0);
  if (parts.length === 0) throw new Error('empty accelerator');

  const keys = parts.map((part) => {
    const key = KEY_NAMES[part];
    if (key === undefined) throw new Error(`unknown key: ${part}`);
    return key;
  });

  const modifiers = MODIFIER_ORDER.filter((m) => keys.includes(m));
  const others = [...new Set(keys.filter((key) => !isModifier(key)))];
  if (others.length === 0 && modifiers.length < 2) {
    throw new Error('accelerator needs a non-modifier key or at least two modifiers');
  }
  return [...modifiers, ...others];
};

export const createHotkeyListener: CreateHotkeyListener = ({
  source,
  accelerator,
}: {
  source: KeyEventSource;
  accelerator: string;
}) => {
  let keys = parseAccelerator(accelerator);
  let down = new Set<string>();
  let pressed = false;
  let unsubscribe: Unsubscribe | null = null;
  const pressListeners = new Set<() => void>();
  const releaseListeners = new Set<() => void>();

  const fire = (listeners: Set<() => void>): void => {
    for (const listener of [...listeners]) listener();
  };

  const handleEvent = (event: KeyEvent): void => {
    if (!keys.includes(event.key)) return;
    if (event.type === 'down') {
      down.add(event.key);
      if (!pressed && keys.every((key) => down.has(key))) {
        pressed = true;
        fire(pressListeners);
      }
    } else {
      down.delete(event.key);
      if (pressed) {
        pressed = false;
        fire(releaseListeners);
      }
    }
  };

  const listener: HotkeyListener = {
    setHotkey(accelerator: string): void {
      keys = parseAccelerator(accelerator);
      down = new Set();
      pressed = false;
    },
    onPress(listener: () => void): Unsubscribe {
      pressListeners.add(listener);
      return () => pressListeners.delete(listener);
    },
    onRelease(listener: () => void): Unsubscribe {
      releaseListeners.add(listener);
      return () => releaseListeners.delete(listener);
    },
    start(): void {
      if (unsubscribe === null) unsubscribe = source.subscribe(handleEvent);
    },
    stop(): void {
      if (pressed) {
        pressed = false;
        fire(releaseListeners);
      }
      down = new Set();
      unsubscribe?.();
      unsubscribe = null;
    },
  };
  return listener;
};
