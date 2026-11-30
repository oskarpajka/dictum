import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { app } from 'electron';
import type { Language } from '../contracts/common.js';
import { postprocess } from '../modules/postprocess/index.js';
import { createWhisperSidecar } from '../modules/whisper-sidecar/index.js';
import { createFetchDownloader, createNodeFs, createNodeProcessRunner } from '../modules/node-adapters/index.js';
import { resolveWhisperBin } from './paths.js';
import type { ShellFlags } from './flags.js';

/**
 * --transcribe-file mode: no windows, no tray. Transcribe a wav with the real
 * sidecar, postprocess, print to stdout. Resolves with the exit code.
 */
export async function runTranscribeFile(flags: ShellFlags): Promise<number> {
  const language: Language = flags.language ?? 'auto';
  if (flags.transcribeFile === undefined) throw new Error('--transcribe-file requires a wav path');
  if (flags.modelPath === undefined) throw new Error('--transcribe-file requires --model-path');

  const sidecar = createWhisperSidecar({
    binaryPath: resolveWhisperBin(flags.whisperBin),
    modelsDir: join(app.getPath('userData'), 'models'),
    tempDir: tmpdir(),
    runner: createNodeProcessRunner(),
    fs: createNodeFs(),
    downloader: createFetchDownloader(),
  });

  const wav = new Uint8Array(await readFile(flags.transcribeFile));
  const raw = await sidecar.transcribe(wav, { modelPath: flags.modelPath, language });
  const text = postprocess(raw, { language });
  process.stdout.write(`${text}\n`);
  return 0;
}
