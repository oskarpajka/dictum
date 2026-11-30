import type { Platform, ProcessRunner } from './common.js';

/**
 * Windows blocks a normal-integrity app from injecting keystrokes into an elevated (admin) window (UIPI),
 * and SendKeys/paste then fail silently. This probe tells the shell before it injects.
 * - 'blocked': the foreground window's process is elevated and Dictum is not.
 * - 'ok': injection is allowed (target not elevated, or Dictum is elevated too).
 * - 'unknown': the check could not run (treat as 'ok').
 */
export type InjectionPermission = 'ok' | 'blocked' | 'unknown';

export interface ElevationProbe {
  /** Never throws. Non-win32 platforms resolve 'ok' without spawning anything. */
  check(): Promise<InjectionPermission>;
}

/**
 * win32: one `runner.run('powershell', ['-NoProfile', '-NonInteractive', '-Command', ELEVATION_SCRIPT])`. The script
 * (exported as ELEVATION_SCRIPT from the module) uses Add-Type P/Invoke: GetForegroundWindow, GetWindowThreadProcessId,
 * OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION = 0x1000), OpenProcessToken(TOKEN_QUERY), GetTokenInformation(TokenElevation = 20),
 * checks both the foreground process and its own process, and prints exactly one line: `blocked`, `ok` or `unknown`.
 * Output is trimmed and matched case-insensitively; anything else, a non-zero exit or a thrown error => 'unknown'.
 */
export type CreateElevationProbe = (platform: Platform, runner: ProcessRunner) => ElevationProbe;

export class ElevatedTargetError extends Error {
  constructor() {
    super(
      'The window you are dictating into runs as administrator, and Windows blocks other apps from typing into it. ' +
        'Your text is on the clipboard: press Ctrl+V to paste it. To dictate into admin windows, run Dictum as administrator.',
    );
    this.name = 'ElevatedTargetError';
  }
}

/**
 * Wraps an inject function. Before injecting it awaits probe.check(); on 'blocked' it writes the text to the clipboard
 * (so the dictation is not lost) and throws ElevatedTargetError without calling inject. 'ok'/'unknown' => inject.
 */
export type GuardInject = (deps: {
  probe: ElevationProbe;
  inject: (text: string, method: 'type' | 'paste') => Promise<void>;
  writeClipboard: (text: string) => Promise<void>;
}) => (text: string, method: 'type' | 'paste') => Promise<void>;
