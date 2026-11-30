import { BrowserWindow, ipcMain } from 'electron';
import { join } from 'node:path';
import type { ModelInfo, ModelPicker } from '../contracts/model-picker.js';
import type { SidecarFs, WhisperSidecar } from '../contracts/whisper-sidecar.js';
import type { IpcRegistry } from './ipc-registry.js';
import { errorText } from './log.js';

export type ModelStatus = 'downloaded' | 'downloading' | 'missing';

export interface ModelProgress {
  modelId: string;
  received: number;
  total: number;
  done: boolean;
  error?: string;
}

/** Catalog URL as-is, or `${DICTUM_MODEL_MIRROR}/${fileName}` when the mirror is set. */
export function modelDownloadUrl(model: ModelInfo): string {
  const mirror = process.env.DICTUM_MODEL_MIRROR;
  if (mirror !== undefined && mirror.length > 0) return `${mirror}/${model.fileName}`;
  return model.url;
}

export interface ModelDownloads {
  /** Status of every catalog model, keyed by id. */
  status(): Promise<Record<string, ModelStatus>>;
  /** Starts a background download for `modelId` unless it is downloaded or already in flight. */
  ensureFor(modelId: string): void;
}

export interface ModelDownloadsOptions {
  sidecar: WhisperSidecar;
  picker: ModelPicker;
  modelsDir: string;
  fs: SidecarFs;
  registry: IpcRegistry;
}

/**
 * Background model downloads for the settings page. At most one download runs
 * at a time; picking another model aborts the in-flight one. Progress is
 * pushed to every open settings window over the 'models:progress' channel.
 */
export function createModelDownloads(opts: ModelDownloadsOptions): ModelDownloads {
  const { sidecar, picker, modelsDir, fs, registry } = opts;
  let inFlight: { modelId: string; controller: AbortController } | null = null;

  function sendProgress(progress: ModelProgress): void {
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.isDestroyed()) continue;
      if (!win.webContents.getURL().endsWith('settings.html')) continue;
      win.webContents.send('models:progress', progress);
    }
  }

  async function status(): Promise<Record<string, ModelStatus>> {
    const out: Record<string, ModelStatus> = {};
    for (const model of picker.list()) {
      const downloaded = await fs.exists(join(modelsDir, model.fileName));
      out[model.id] = downloaded ? 'downloaded' : 'missing';
    }
    if (inFlight !== null) out[inFlight.modelId] = 'downloading';
    return out;
  }

  async function start(model: ModelInfo): Promise<void> {
    if (await fs.exists(join(modelsDir, model.fileName))) return; // already have it
    if (inFlight !== null) {
      if (inFlight.modelId === model.id) return; // already downloading
      inFlight.controller.abort(); // superseded by the user's new pick
    }
    const controller = new AbortController();
    inFlight = { modelId: model.id, controller };
    try {
      await sidecar.ensureModel(
        { ...model, url: modelDownloadUrl(model) },
        (received, total) => {
          sendProgress({ modelId: model.id, received, total, done: false });
        },
        controller.signal,
      );
      sendProgress({ modelId: model.id, received: model.sizeBytes, total: model.sizeBytes, done: true });
    } catch (error) {
      // An aborted download is superseded, not failed: the new pick reports its own progress.
      if (!controller.signal.aborted) {
        sendProgress({ modelId: model.id, received: 0, total: model.sizeBytes, done: true, error: errorText(error) });
      }
    } finally {
      if (inFlight?.controller === controller) inFlight = null;
    }
  }

  function ensureFor(modelId: string): void {
    let model: ModelInfo;
    try {
      model = picker.get(modelId);
    } catch {
      return; // unknown id: nothing to download
    }
    void start(model);
  }

  registry.register('models:status');
  ipcMain.handle('models:status', () => status());

  return { status, ensureFor };
}
