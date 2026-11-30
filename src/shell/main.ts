import { app } from 'electron';
import { bootApp } from './app.js';
import { parseFlags } from './flags.js';
import { errorText, warn } from './log.js';
import { runSmokeReport } from './smoke.js';
import { runTranscribeFile } from './transcribe.js';

const flags = parseFlags(process.argv);

if (flags.userDataDir !== undefined) app.setPath('userData', flags.userDataDir);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

function fail(error: unknown): void {
  warn(errorText(error));
  app.exit(1);
}

if (!app.requestSingleInstanceLock()) {
  app.exit(0);
} else if (flags.transcribeFile !== undefined) {
  runTranscribeFile(flags).then(
    (code) => {
      app.exit(code);
    },
    fail,
  );
} else {
  app.on('window-all-closed', () => {
    /* Dictum keeps running in the tray. */
  });
  void app.whenReady().then(async () => {
    const ctx = await bootApp({ whisperBin: flags.whisperBin });
    if (flags.smokeReport !== undefined) await runSmokeReport(ctx, flags);
  }, fail);
}
