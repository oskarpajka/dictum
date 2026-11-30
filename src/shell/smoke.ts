import { writeFile } from 'node:fs/promises';
import { app } from 'electron';
import type { AppContext } from './app.js';

const RECORD_MS = 1000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function rms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSquares = 0;
  for (const sample of samples) sumSquares += sample * sample;
  return Math.sqrt(sumSquares / samples.length);
}

/**
 * --smoke-report mode: boot normally, open settings once, record ~1 s through
 * the real microphone pipeline, write the report, quit with exit code 0.
 */
export async function runSmokeReport(ctx: AppContext, reportPath: string): Promise<void> {
  ctx.tray.openSettings();

  await ctx.recorder.start();
  await sleep(RECORD_MS);
  const clip = await ctx.recorder.stop();

  const report = {
    tray: true,
    firstRunWindow: ctx.firstRunWindowOpened,
    settingsWindowOpened: ctx.settingsWindowCreated(),
    micSamples: clip.samples.length,
    micRms: rms(clip.samples),
    ipcChannels: ctx.registry.channels(),
    config: ctx.config.get(),
  };
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  app.exit(0);
}
