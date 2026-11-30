import { systemPreferences } from 'electron';
import type { Platform, ProcessRunner } from '../contracts/common.js';
import type { MicStatus } from '../contracts/first-run.js';
import type { SystemFacts } from '../contracts/system-checks.js';

export interface SystemFactsOptions {
  runner: ProcessRunner;
  probeMic(): Promise<MicStatus>;
}

/** True when the runner can spawn the binary (ENOENT or any other spawn failure => false). */
async function canSpawn(runner: ProcessRunner, command: string): Promise<boolean> {
  try {
    await runner.run(command, ['version']);
    return true;
  } catch {
    return false;
  }
}

/** Collects the machine facts the system checks run against, on demand. */
export async function gatherSystemFacts(opts: SystemFactsOptions): Promise<SystemFacts> {
  const platform = process.platform as Platform;
  return {
    platform,
    sessionType: platform === 'linux' ? process.env.XDG_SESSION_TYPE : undefined,
    hasXdotool: platform === 'linux' ? await canSpawn(opts.runner, 'xdotool') : false,
    accessibilityTrusted:
      platform === 'darwin' ? systemPreferences.isTrustedAccessibilityClient(false) : null,
    micStatus: await opts.probeMic(),
  };
}
