import type { Platform, ProcessRunner } from './common.js';

export interface KeyboardDriver {
  /** Types literal text (no newlines) into the focused window. */
  typeText(text: string): Promise<void>;
  /** Presses and releases a combo of canonical key names, e.g. ['Ctrl', 'V'] or ['Enter']. */
  pressCombo(keys: string[]): Promise<void>;
}

export interface Clipboard {
  read(): Promise<string>;
  write(text: string): Promise<void>;
  /**
   * Optional full-fidelity save/restore (images, rich text, ...). When both exist the paste strategy uses them
   * instead of read()/write() to save and restore the user's clipboard, so non-text content survives a dictation.
   */
  snapshot?(): Promise<unknown>;
  restore?(snapshot: unknown): Promise<void>;
}

export interface TextInjector {
  /**
   * 'type': for each line, typeText(line) (skip empty lines), pressCombo(['Enter']) between lines.
   * 'paste': save clipboard, write text, pressCombo paste (['Meta','V'] on darwin, ['Ctrl','V'] otherwise),
   *          wait pasteRestoreDelayMs, restore saved clipboard (restore even if pressCombo throws, then rethrow).
   * Empty text: no-op.
   */
  inject(text: string, method: 'type' | 'paste'): Promise<void>;
}

export type CreateTextInjector = (opts: {
  platform: Platform;
  keyboard: KeyboardDriver;
  clipboard: Clipboard;
  /** Default 150. */
  pasteRestoreDelayMs?: number;
  /** Injected for tests. Default: setTimeout-based. */
  sleep?: (ms: number) => Promise<void>;
}) => TextInjector;

/**
 * Native keyboard driver built on OS command-line tools, run through the ProcessRunner:
 * - linux:  typeText => run('xdotool', ['type', '--delay', '0', '--', text]);
 *           pressCombo => run('xdotool', ['key', combo]) where combo is keys lowercased and mapped (Ctrl->ctrl, Meta->super,
 *           Enter->Return, Space->space, Escape->Escape, Tab->Tab, Backspace->BackSpace, letters lowercase) joined by '+'.
 * - darwin: run('osascript', ['-e', script]); typeText script: `tell application "System Events" to keystroke "<text>"`
 *           with \ and " escaped by backslash; pressCombo: `tell application "System Events" to keystroke "v" using {command down}`
 *           (Meta->command down, Ctrl->control down, Shift->shift down, Alt->option down; Enter => `key code 36`).
 * - win32:  run('powershell', ['-NoProfile', '-NonInteractive', '-Command', script]) where script is
 *           `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('<keys>')`.
 *           typeText escapes SendKeys specials + ^ % ~ ( ) { } [ ] as {+} {^} ... and doubles single quotes.
 *           pressCombo: Ctrl->^, Shift->+, Alt->%, letters lowercase, Enter->{ENTER}, e.g. ['Ctrl','V'] => '^v'.
 * Non-zero exit code => throws Error containing stderr.
 */
export type CreateNativeKeyboardDriver = (platform: Platform, runner: ProcessRunner) => KeyboardDriver;
