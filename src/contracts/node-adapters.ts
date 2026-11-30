import type { ProcessRunner } from './common.js';
import type { ConfigFs } from './config-store.js';
import type { Downloader, SidecarFs } from './whisper-sidecar.js';

/**
 * child_process.spawn without a shell. stdout is split into lines (\n or \r\n; a final unterminated line counts),
 * and each line goes to onStdoutLine as it arrives. Resolves { code, stdout, stderr } on exit (code = exit code, or 1 if killed by a signal).
 * opts.stdin is written and then stdin is closed. A spawn error (e.g. ENOENT) rejects with that error.
 * An abort signal kills the child (SIGTERM) and rejects with an Error whose name is 'AbortError' (also when already aborted).
 */
export type CreateNodeProcessRunner = () => ProcessRunner;

/**
 * fs/promises-backed filesystem implementing both ConfigFs and SidecarFs.
 * readFile/writeFile use utf8 for strings; writeFile accepts string | Uint8Array. mkdir is recursive.
 * rename overwrites. exists never throws. sha256 streams the file and returns lowercase hex.
 * unlink ignores ENOENT.
 */
export interface NodeFs extends ConfigFs, Omit<SidecarFs, 'writeFile'> {
  writeFile(path: string, data: string | Uint8Array): Promise<void>;
}
export type CreateNodeFs = () => NodeFs;

/**
 * Downloader using global fetch (follows redirects). Streams the body to destPath (creating parent dirs),
 * calls onProgress(received, total) per chunk (total = content-length, or 0 if unknown), and once more at the end.
 * A non-2xx status rejects with an Error that includes the status code, and leaves no file behind.
 * An abort signal rejects (Error name 'AbortError') and deletes the partial file.
 */
export type CreateFetchDownloader = () => Downloader;
