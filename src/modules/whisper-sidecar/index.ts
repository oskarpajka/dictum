// Contract: src/contracts/whisper-sidecar.ts
import { randomUUID } from 'node:crypto';
import { WhisperError } from '../../contracts/whisper-sidecar.js';
import type { CreateWhisperSidecar, SidecarFs, TranscribeOptions, WhisperSidecar } from '../../contracts/whisper-sidecar.js';
import type { ModelInfo } from '../../contracts/model-picker.js';

function abortError(): Error {
  const err = new Error('transcription aborted');
  err.name = 'AbortError';
  return err;
}

/**
 * Returns true when the file at `path` exists and (when `expectedSha` is set) matches its checksum.
 */
async function isUsableModel(fs: SidecarFs, path: string, expectedSha: string | null): Promise<boolean> {
  if (!(await fs.exists(path))) return false;
  if (expectedSha === null) return true;
  return (await fs.sha256(path)) === expectedSha;
}

export const createWhisperSidecar: CreateWhisperSidecar = ({
  binaryPath,
  modelsDir,
  tempDir,
  runner,
  fs,
  downloader,
}) => {
  const sidecar: WhisperSidecar = {
    async ensureModel(
      model: ModelInfo,
      onProgress?: (received: number, total: number) => void,
      signal?: AbortSignal,
    ): Promise<string> {
      const dest = `${modelsDir}/${model.fileName}`;
      const part = `${dest}.part`;
      if (await isUsableModel(fs, dest, model.sha256)) return dest;

      await downloader.download(
        model.url,
        part,
        (received, total) => onProgress?.(received, total),
        signal,
      );

      if (model.sha256 !== null) {
        const actual = await fs.sha256(part);
        if (actual !== model.sha256) {
          await fs.unlink(part).catch(() => {});
          throw new WhisperError(
            `checksum mismatch for ${model.fileName}: expected ${model.sha256}, got ${actual}`,
          );
        }
      }
      await fs.rename(part, dest);
      return dest;
    },

    async transcribe(wav: Uint8Array, opts: TranscribeOptions): Promise<string> {
      const wavPath = `${tempDir}/dictum-${randomUUID()}.wav`;
      const segments: string[] = [];
      try {
        await fs.writeFile(wavPath, wav);
        const result = await runner.run(
          binaryPath,
          [
            '-m', opts.modelPath,
            '-f', wavPath,
            '-l', opts.language,
            '-t', String(opts.threads ?? 4),
            '-nt', '-np',
          ],
          {
            onStdoutLine: (line) => {
              const text = line.trim();
              if (text !== '') {
                segments.push(text);
                opts.onSegment?.(text);
              }
            },
            signal: opts.signal,
          },
        );
        if (result.code !== 0) {
          throw new WhisperError(`whisper-cli exited with code ${result.code}`, result.stderr);
        }
        return segments.join(' ');
      } catch (err) {
        if (opts.signal?.aborted) throw abortError();
        throw err;
      } finally {
        await fs.unlink(wavPath).catch(() => {});
      }
    },
  };
  return sidecar;
};
