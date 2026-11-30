import type { Language } from '../contracts/common.js';

export interface ShellFlags {
  userDataDir?: string;
  smokeReport?: string;
  /** With --smoke-report: simulate one push-to-talk dictation in the report. */
  smokeDictation: boolean;
  transcribeFile?: string;
  modelPath?: string;
  language?: Language;
  whisperBin?: string;
}

const LANGUAGES: readonly Language[] = ['auto', 'en', 'pl'];

/** Parses the shell's own `--key=value` flags; anything else in argv is ignored. */
export function parseFlags(argv: readonly string[]): ShellFlags {
  const flags: ShellFlags = { smokeDictation: false };
  for (const arg of argv) {
    if (!arg.startsWith('--')) continue;
    if (arg === '--smoke-dictation') {
      flags.smokeDictation = true;
      continue;
    }
    const eq = arg.indexOf('=');
    if (eq === -1) continue;
    const key = arg.slice(2, eq);
    const value = arg.slice(eq + 1);
    switch (key) {
      case 'user-data-dir':
        flags.userDataDir = value;
        break;
      case 'smoke-report':
        flags.smokeReport = value;
        break;
      case 'transcribe-file':
        flags.transcribeFile = value;
        break;
      case 'model-path':
        flags.modelPath = value;
        break;
      case 'language':
        if ((LANGUAGES as readonly string[]).includes(value)) flags.language = value as Language;
        break;
      case 'whisper-bin':
        flags.whisperBin = value;
        break;
      default:
        break;
    }
  }
  return flags;
}
