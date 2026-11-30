import type { Platform } from './common.js';
import type { MicStatus } from './first-run.js';

/** Facts about the machine, gathered by the shell at boot (and again when settings opens). */
export interface SystemFacts {
  platform: Platform;
  /** process.env.XDG_SESSION_TYPE on Linux ('x11' | 'wayland' | ...), undefined elsewhere or when unset. */
  sessionType?: string;
  /** Linux: whether `xdotool` can be spawned. Ignored on other platforms. */
  hasXdotool: boolean;
  /** macOS: systemPreferences.isTrustedAccessibilityClient(false). null elsewhere. */
  accessibilityTrusted: boolean | null;
  micStatus: MicStatus;
}

export type SystemCheckId = 'wayland' | 'xdotool-missing' | 'mac-accessibility' | 'mic-denied';

export interface SystemCheck {
  id: SystemCheckId;
  severity: 'error' | 'warning';
  /** One or two plain sentences: what is wrong and exactly how to fix it. */
  message: string;
  /** Optional button that opens the right OS settings page via shell.openExternal. */
  action?: { label: string; url: string };
}

/**
 * Pure rules, in this order:
 * - linux + sessionType 'wayland' => error 'wayland'. Message names Wayland and says to log in with an X11/Xorg session.
 * - linux + !hasXdotool => error 'xdotool-missing'. Message includes the exact command `sudo apt install xdotool`.
 * - darwin + accessibilityTrusted === false => error 'mac-accessibility', action url
 *   'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'. Message mentions Accessibility.
 * - micStatus 'denied' => error 'mic-denied'. Action url: win32 'ms-settings:privacy-microphone',
 *   darwin 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone', linux: no action.
 * No problems => [].
 */
export type SystemChecksFn = (facts: SystemFacts) => SystemCheck[];
