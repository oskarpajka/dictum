import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { app } from 'electron';
import type { AppState } from '../contracts/tray-settings.js';

/** dist/shell/preload.cjs, compiled from src/shell/preload.cts. */
export function preloadPath(): string {
  return fileURLToPath(new URL('./preload.cjs', import.meta.url));
}

/** Absolute path of a page in renderer/, relative to the app root. */
export function rendererPage(name: string): string {
  return join(app.getAppPath(), 'renderer', name);
}

/** Tray icon path per app state. */
export function iconPaths(): Record<AppState, string> {
  const dir = join(app.getAppPath(), 'resources', 'icons');
  return {
    idle: join(dir, 'idle.png'),
    recording: join(dir, 'recording.png'),
    transcribing: join(dir, 'transcribing.png'),
    error: join(dir, 'error.png'),
    paused: join(dir, 'paused.png'),
  };
}

/**
 * whisper-cli binary: --whisper-bin flag, else DICTUM_WHISPER_BIN, else bundled next to the app resources
 * (packaged) or in <repo>/resources/bin (development, filled by scripts/fetch-whisper.mjs).
 */
export function resolveWhisperBin(flag?: string): string {
  if (flag !== undefined && flag.length > 0) return flag;
  const env = process.env.DICTUM_WHISPER_BIN;
  if (env !== undefined && env.length > 0) return env;
  const name = process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli';
  const root = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'resources');
  return join(root, 'bin', name);
}
