import type { Language, ProcessRunner } from './common.js';
import type { ModelInfo } from './model-picker.js';

export interface SidecarFs {
  exists(path: string): Promise<boolean>;
  writeFile(path: string, data: Uint8Array): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  unlink(path: string): Promise<void>;
  sha256(path: string): Promise<string>;
}

export interface Downloader {
  download(url: string, destPath: string, onProgress: (received: number, total: number) => void, signal?: AbortSignal): Promise<void>;
}

export class WhisperError extends Error {
  constructor(message: string, readonly stderr: string = '') {
    super(message);
    this.name = 'WhisperError';
  }
}

export interface TranscribeOptions {
  modelPath: string;
  language: Language;
  /** Default 4. */
  threads?: number;
  /** Called with each non-empty trimmed stdout line as it arrives. */
  onSegment?: (text: string) => void;
  signal?: AbortSignal;
}

export interface WhisperSidecar {
  /**
   * Returns `${modelsDir}/${model.fileName}`. If it exists (and sha256 matches when model.sha256 is set) nothing is downloaded.
   * Otherwise downloads to `<path>.part`, verifies sha256 when set (mismatch: unlink .part, throw WhisperError), renames to <path>.
   */
  ensureModel(model: ModelInfo, onProgress?: (received: number, total: number) => void, signal?: AbortSignal): Promise<string>;
  /**
   * Writes the wav to `${tempDir}/dictum-<unique>.wav`, runs
   * `binaryPath -m <modelPath> -f <wav> -l <language> -t <threads> -nt -np`,
   * returns non-empty trimmed stdout lines joined by a single space. The temp wav is always unlinked.
   * Non-zero exit => WhisperError(message, stderr). Aborted signal => rejects with an Error named 'AbortError'.
   */
  transcribe(wav: Uint8Array, opts: TranscribeOptions): Promise<string>;
}

export type CreateWhisperSidecar = (opts: {
  binaryPath: string;
  modelsDir: string;
  tempDir: string;
  runner: ProcessRunner;
  fs: SidecarFs;
  downloader: Downloader;
}) => WhisperSidecar;
