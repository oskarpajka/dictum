import type { Platform, ProcessRunner } from '../../contracts/common.js';
import { ElevatedTargetError } from '../../contracts/elevation.js';
import type { CreateElevationProbe, GuardInject, InjectionPermission } from '../../contracts/elevation.js';

/**
 * PowerShell that answers one question: is the foreground window elevated while Dictum is not?
 * The P/Invoke dance lives in a small C# class (Add-Type), because PowerShell itself cannot call
 * GetTokenInformation comfortably. The script prints exactly one line: 'blocked', 'ok' or 'unknown'.
 */
export const ELEVATION_SCRIPT = `$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class ElevationCheck {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] public static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
  [DllImport("advapi32.dll")] public static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
  [DllImport("advapi32.dll")] public static extern bool GetTokenInformation(IntPtr token, int infoClass, out int info, int infoLen, out int returnLen);

  // null when the elevation of this process could not be determined.
  private static bool? IsElevated(IntPtr process) {
    IntPtr token;
    if (!OpenProcessToken(process, 0x0008, out token)) return null;
    int elevated;
    int returned;
    bool ok = GetTokenInformation(token, 20, out elevated, 4, out returned);
    CloseHandle(token);
    return ok ? (bool?)(elevated != 0) : null; // explicit cast: Windows PowerShell 5.1 compiles with C# 5
  }

  public static string Check() {
    try {
      IntPtr hwnd = GetForegroundWindow();
      if (hwnd == IntPtr.Zero) return "unknown";
      uint pid;
      GetWindowThreadProcessId(hwnd, out pid);
      IntPtr process = OpenProcess(0x1000, false, pid);
      if (process == IntPtr.Zero) return "unknown";
      bool? foreground = IsElevated(process);
      CloseHandle(process);
      if (foreground == null) return "unknown";
      bool? own = IsElevated(GetCurrentProcess());
      if (own == null) return "unknown";
      return (foreground == true && own == false) ? "blocked" : "ok";
    } catch {
      return "unknown";
    }
  }
}
'@
[ElevationCheck]::Check()
`;

export const createElevationProbe: CreateElevationProbe = (platform: Platform, runner: ProcessRunner) => ({
  check: async (): Promise<InjectionPermission> => {
    if (platform !== 'win32') return 'ok';
    try {
      const { code, stdout } = await runner.run('powershell', [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        ELEVATION_SCRIPT,
      ]);
      if (code !== 0) return 'unknown';
      const answer = stdout.trim().toLowerCase();
      return answer === 'blocked' || answer === 'ok' ? answer : 'unknown';
    } catch {
      return 'unknown';
    }
  },
});

export const guardInject: GuardInject =
  ({ probe, inject, writeClipboard }) =>
  async (text, method) => {
    if ((await probe.check()) === 'blocked') {
      // The keystrokes would be silently dropped, so keep the dictation on the clipboard instead.
      await writeClipboard(text);
      throw new ElevatedTargetError();
    }
    await inject(text, method);
  };
