import { writeFile } from 'node:fs/promises';
import { app } from 'electron';
import type { AppState } from '../contracts/tray-settings.js';
import { parseAccelerator } from '../modules/hotkey/index.js';
import type { AppContext } from './app.js';
import type { ShellFlags } from './flags.js';
import type { OverlayWindowInfo } from './overlay.js';

const RECORD_MS = 1000;
const DICTATION_HOLD_MS = 1200;

interface DictationReport {
  states: AppState[];
  overlayShownWhileRecording: boolean;
  overlayHiddenAfter: boolean;
  overlayLevels: number[];
  overlayWindow: OverlayWindowInfo;
}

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
 * Simulates one push-to-talk dictation: synthetic key events (down, ~1.2 s,
 * up) for the configured hotkey go through the real app-controller. With no
 * model installed the transcription fails and the controller settles in the
 * 'error' state, which is fine.
 */
async function simulateDictation(ctx: AppContext): Promise<DictationReport> {
  const states: AppState[] = [];
  ctx.controller.onEvent((event) => {
    if (event.type === 'state') states.push(event.state);
  });

  const keys = parseAccelerator(ctx.config.get().hotkey);
  for (const key of keys) ctx.syntheticKeys.emit({ key, type: 'down' });
  await sleep(DICTATION_HOLD_MS);
  for (const key of keys) ctx.syntheticKeys.emit({ key, type: 'up' });
  await ctx.controller.idle();
  // The pill plays a short exit animation ('Typed' or the error shake) before hiding.
  for (let waited = 0; waited < 3000 && ctx.overlay.isVisible(); waited += 100) await sleep(100);

  return {
    states,
    overlayShownWhileRecording: ctx.overlay.shownWhileRecording(),
    overlayHiddenAfter: !ctx.overlay.isVisible(),
    overlayLevels: ctx.overlay.levels(),
    overlayWindow: ctx.overlay.windowInfo(),
  };
}

/**
 * --smoke-report mode: boot normally, open settings once, record ~1 s through
 * the real microphone pipeline, optionally simulate one dictation, write the
 * report, quit with exit code 0.
 */
export async function runSmokeReport(ctx: AppContext, flags: ShellFlags): Promise<void> {
  const reportPath = flags.smokeReport;
  if (reportPath === undefined) return;

  ctx.tray.openSettings();

  await ctx.recorder.start();
  await sleep(RECORD_MS);
  const clip = await ctx.recorder.stop();

  const dictation = flags.smokeDictation ? await simulateDictation(ctx) : undefined;

  const report = {
    tray: true,
    firstRunWindow: ctx.firstRunWindowOpened,
    settingsWindowOpened: ctx.settingsWindowCreated(),
    micSamples: clip.samples.length,
    micRms: rms(clip.samples),
    ipcChannels: ctx.registry.channels(),
    config: ctx.config.get(),
    ...(dictation === undefined ? {} : { dictation }),
  };
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  app.exit(0);
}
