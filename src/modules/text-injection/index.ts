import type {
  CreateNativeKeyboardDriver,
  CreateTextInjector,
  KeyboardDriver,
} from '../../contracts/text-injection.js';
import type { ProcessRunner } from '../../contracts/common.js';

const sleepMs = (ms: number): Promise<void> =>
  new Promise(resolve => {
    setTimeout(resolve, ms);
  });

export const createTextInjector: CreateTextInjector = opts => {
  const { platform, keyboard, clipboard } = opts;
  const sleep = opts.sleep ?? sleepMs;
  const pasteRestoreDelayMs = opts.pasteRestoreDelayMs ?? 150;
  const pasteCombo = platform === 'darwin' ? ['Meta', 'V'] : ['Ctrl', 'V'];

  // Full-fidelity snapshot when the clipboard adapter offers one, plain text otherwise.
  const { snapshot, restore } = clipboard;
  const save = (): Promise<unknown> => (snapshot && restore ? snapshot.call(clipboard) : clipboard.read());
  const putBack = (saved: unknown): Promise<void> =>
    snapshot && restore ? restore.call(clipboard, saved) : clipboard.write(saved as string);

  const paste = async (text: string): Promise<void> => {
    const saved = await save();
    await clipboard.write(text);
    try {
      await keyboard.pressCombo(pasteCombo);
      await sleep(pasteRestoreDelayMs);
    } finally {
      // Restore the user's clipboard even if the paste keystroke failed.
      await putBack(saved);
    }
  };

  const type = async (text: string): Promise<void> => {
    const lines = text.split('\n');
    for (const [i, line] of lines.entries()) {
      if (line.length > 0) await keyboard.typeText(line);
      if (i < lines.length - 1) await keyboard.pressCombo(['Enter']);
    }
  };

  return {
    async inject(text, method) {
      if (text.length === 0) return;
      await (method === 'paste' ? paste(text) : type(text));
    },
  };
};

/** Runs a command and throws with stderr when the tool exits non-zero. */
const runChecked = async (runner: ProcessRunner, cmd: string, args: string[]): Promise<void> => {
  const res = await runner.run(cmd, args);
  if (res.code !== 0) throw new Error(res.stderr);
};

// --- linux: xdotool ---------------------------------------------------------

const xdotoolKeys: Record<string, string> = {
  Ctrl: 'ctrl',
  Meta: 'super',
  Enter: 'Return',
  Space: 'space',
  Escape: 'Escape',
  Tab: 'Tab',
  Backspace: 'BackSpace',
};

const xdotoolDriver = (runner: ProcessRunner): KeyboardDriver => ({
  typeText: text => runChecked(runner, 'xdotool', ['type', '--delay', '0', '--', text]),
  pressCombo: keys =>
    runChecked(runner, 'xdotool', [
      'key',
      keys.map(k => xdotoolKeys[k] ?? k.toLowerCase()).join('+'),
    ]),
});

// --- darwin: osascript --------------------------------------------------------

const osascriptPrefix = 'tell application "System Events" to ';

const osascriptModifiers: Record<string, string> = {
  Meta: 'command down',
  Ctrl: 'control down',
  Shift: 'shift down',
  Alt: 'option down',
};

const osascriptTypeScript = (text: string): string => {
  const escaped = text.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `${osascriptPrefix}keystroke "${escaped}"`;
};

const osascriptComboScript = (keys: string[]): string => {
  if (keys.length === 1 && keys[0] === 'Enter') {
    return `${osascriptPrefix}key code 36`;
  }
  const key = (keys[keys.length - 1] ?? '').toLowerCase();
  const mods = keys
    .slice(0, -1)
    .map(k => osascriptModifiers[k])
    .filter(mod => mod !== undefined);
  const using = mods.length > 0 ? ` using {${mods.join(', ')}}` : '';
  return `${osascriptPrefix}keystroke "${key}"${using}`;
};

const osascriptDriver = (runner: ProcessRunner): KeyboardDriver => ({
  typeText: async text => runChecked(runner, 'osascript', ['-e', osascriptTypeScript(text)]),
  pressCombo: async keys => runChecked(runner, 'osascript', ['-e', osascriptComboScript(keys)]),
});

// --- win32: PowerShell SendKeys ----------------------------------------------

const sendKeysScript = (keys: string): string =>
  `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${keys}')`;

const sendKeysSpecials: Record<string, string> = {
  '+': '{+}',
  '^': '{^}',
  '%': '{%}',
  '~': '{~}',
  '(': '{(}',
  ')': '{)}',
  '{': '{{}',
  '}': '{}}',
  '[': '{[}',
  ']': '{]}',
  "'": "''",
};

const sendKeysCombo: Record<string, string> = {
  Ctrl: '^',
  Shift: '+',
  Alt: '%',
  Enter: '{ENTER}',
};

const sendKeysDriver = (runner: ProcessRunner): KeyboardDriver => {
  const run = (script: string) =>
    runChecked(runner, 'powershell', ['-NoProfile', '-NonInteractive', '-Command', script]);
  return {
    typeText: text =>
      run(sendKeysScript([...text].map(ch => sendKeysSpecials[ch] ?? ch).join(''))),
    pressCombo: keys =>
      run(sendKeysScript(keys.map(k => sendKeysCombo[k] ?? k.toLowerCase()).join(''))),
  };
};

// -----------------------------------------------------------------------------

export const createNativeKeyboardDriver: CreateNativeKeyboardDriver = (platform, runner) => {
  switch (platform) {
    case 'linux':
      return xdotoolDriver(runner);
    case 'darwin':
      return osascriptDriver(runner);
    case 'win32':
      return sendKeysDriver(runner);
  }
};
