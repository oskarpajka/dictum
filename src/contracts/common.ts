/** Shared primitive types. Contracts import only from here and from each other. */
export type Platform = 'win32' | 'darwin' | 'linux';
export type Language = 'auto' | 'en' | 'pl';
export type Unsubscribe = () => void;

/** Mono PCM audio, samples in [-1, 1]. */
export interface AudioClip {
  samples: Float32Array;
  sampleRate: number;
}

/** Minimal async process runner (wraps child_process in the app shell; faked in tests). */
export interface ProcessRunner {
  run(
    command: string,
    args: string[],
    opts?: { onStdoutLine?: (line: string) => void; signal?: AbortSignal; stdin?: string },
  ): Promise<{ code: number; stdout: string; stderr: string }>;
}
