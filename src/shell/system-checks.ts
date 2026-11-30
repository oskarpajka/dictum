import type { Platform } from '../contracts/common.js';
import type { SystemCheck, SystemChecksFn } from '../contracts/system-checks.js';

const MAC_ACCESSIBILITY_URL = 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility';
const MIC_SETTINGS_URL: Partial<Record<Platform, string>> = {
  win32: 'ms-settings:privacy-microphone',
  darwin: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
};

/**
 * Pure rules from src/contracts/system-checks.ts, in contract order:
 * wayland, xdotool-missing, mac-accessibility, mic-denied.
 */
export const systemChecks: SystemChecksFn = (facts) => {
  const checks: SystemCheck[] = [];

  if (facts.platform === 'linux') {
    if (facts.sessionType === 'wayland') {
      checks.push({
        id: 'wayland',
        severity: 'error',
        message:
          'This desktop session uses Wayland, where Dictum cannot type into other apps. ' +
          'Log out and log back in with an X11 (Xorg) session.',
      });
    }
    if (!facts.hasXdotool) {
      checks.push({
        id: 'xdotool-missing',
        severity: 'error',
        message:
          'The xdotool tool is missing, so Dictum cannot type into other apps on Linux. ' +
          'Fix it with: sudo apt install xdotool',
      });
    }
  }

  if (facts.platform === 'darwin' && facts.accessibilityTrusted === false) {
    checks.push({
      id: 'mac-accessibility',
      severity: 'error',
      message:
        'Dictum is not allowed to control the computer, so it cannot type into other apps. ' +
        'Enable Dictum under Privacy & Security > Accessibility.',
      action: { label: 'Open Accessibility settings', url: MAC_ACCESSIBILITY_URL },
    });
  }

  if (facts.micStatus === 'denied') {
    const url = MIC_SETTINGS_URL[facts.platform];
    checks.push({
      id: 'mic-denied',
      severity: 'error',
      message: 'Dictum has no access to the microphone. Allow the microphone for Dictum in your system settings.',
      ...(url === undefined ? {} : { action: { label: 'Open microphone settings', url } }),
    });
  }

  return checks;
};
