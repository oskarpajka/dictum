import { clipboard as electronClipboard, app } from 'electron';
import { cpus, tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';
import type { Language, Platform } from '../contracts/common.js';
import type { ConfigStore } from '../contracts/config-store.js';
import type { AppController } from '../contracts/app-controller.js';
import type { DictumConfig } from '../contracts/config-store.js';
import type { Recorder } from '../contracts/audio-capture.js';
import type { KeyEventSource } from '../contracts/hotkey.js';
import type { ModelPicker } from '../contracts/model-picker.js';
import type { TrayController } from '../contracts/tray-settings.js';
import type { SidecarFs, WhisperSidecar } from '../contracts/whisper-sidecar.js';
import type { SystemFacts } from '../contracts/system-checks.js';
import { createConfigStore } from '../modules/config-store/index.js';
import { createHotkeyListener, parseAccelerator } from '../modules/hotkey/index.js';
import { createRecorder, encodeWav } from '../modules/audio-capture/index.js';
import { createModelPicker } from '../modules/model-picker/index.js';
import { createWhisperSidecar } from '../modules/whisper-sidecar/index.js';
import { postprocess } from '../modules/postprocess/index.js';
import { createNativeKeyboardDriver, createTextInjector } from '../modules/text-injection/index.js';
import { createElevationProbe, guardInject } from '../modules/elevation/index.js';
import { createTrayController } from '../modules/tray-settings/index.js';
import { needsFirstRun, runFirstRun } from '../modules/first-run/index.js';
import { createAppController } from '../modules/app-controller/index.js';
import { createFetchDownloader, createNodeFs, createNodeProcessRunner } from '../modules/node-adapters/index.js';
import { createUiohookKeySource } from '../modules/uiohook-keys/index.js';
import { isSilent, trimSilence } from '../modules/vad/index.js';
import { createElectronAdapter } from './electron-adapter.js';
import { createFirstRunUi } from './first-run-ui.js';
import { createElectronClipboard } from './clipboard.js';
import { createIpcRegistry } from './ipc-registry.js';
import { applyLaunchAtLogin } from './login.js';
import { createModelDownloads, modelDownloadUrl } from './model-downloads.js';
import { createSyntheticKeySource, mergeKeySources, type SyntheticKeySource } from './key-source.js';
import { errorText, warn } from './log.js';
import { createMicSource } from './mic-source.js';
import { createOverlay, type Overlay } from './overlay.js';
import { iconPaths, preloadPath, rendererPage, resolveWhisperBin } from './paths.js';
import { gatherSystemFacts } from './system-facts.js';
import { createSystemChecksIpc } from './system-checks-ipc.js';
import { createAttentionTray } from './tray-attention.js';

export interface AppContext {
  registry: ReturnType<typeof createIpcRegistry>;
  config: ConfigStore;
  tray: TrayController;
  controller: AppController;
  recorder: Recorder;
  overlay: Overlay;
  syntheticKeys: SyntheticKeySource;
  firstRunWindowOpened: boolean;
  settingsWindowCreated(): boolean;
}

/** Loads uiohook-napi; on failure returns null and the app continues without real key events. */
async function loadUiohookSource(): Promise<KeyEventSource | null> {
  try {
    const { uIOhook } = await import('uiohook-napi');
    return createUiohookKeySource(uIOhook);
  } catch (error) {
    warn(`global hotkey unavailable (${errorText(error)}); continuing without it`);
    return null;
  }
}

async function transcribeWith(
  sidecar: WhisperSidecar,
  picker: ModelPicker,
  config: ConfigStore,
  fs: SidecarFs,
  modelsDir: string,
  wav: Uint8Array,
  language: Language,
  onSegment?: (text: string) => void,
): Promise<string> {
  const model = picker.get(config.get().modelId);
  const modelPath = join(modelsDir, model.fileName);
  // Dictation never downloads implicitly: the settings page (or first run) must have downloaded the model.
  if (!(await fs.exists(modelPath))) {
    throw new Error(`Model ${model.id} is not downloaded yet`);
  }
  return sidecar.transcribe(wav, { modelPath, language, onSegment });
}

export async function bootApp(opts: { whisperBin?: string } = {}): Promise<AppContext> {
  const userData = app.getPath('userData');
  const nodeFs = createNodeFs();

  const config = createConfigStore({ filePath: join(userData, 'config.json'), fs: nodeFs });
  await config.load();
  await config.update({}); // persist (and normalize) the config file on first boot

  const registry = createIpcRegistry();
  const adapter = createElectronAdapter({
    registry,
    preloadPath: preloadPath(),
    settingsPage: rendererPage('settings.html'),
  });

  const mic = createMicSource({ registry, preloadPath: preloadPath(), pagePath: rendererPage('mic.html') });
  const recorder = createRecorder({ mic: mic.mic });

  const picker = createModelPicker();
  const runner = createNodeProcessRunner();
  const modelsDir = join(userData, 'models');
  const sidecar = createWhisperSidecar({
    binaryPath: resolveWhisperBin(opts.whisperBin),
    modelsDir,
    tempDir: tmpdir(),
    runner,
    fs: nodeFs,
    downloader: createFetchDownloader(),
  });

  // Background model downloads for the settings page (at most one at a time, reported over IPC).
  const downloads = createModelDownloads({ sidecar, picker, modelsDir, fs: nodeFs, registry });

  const platform = process.platform as Platform;
  const clipboard = createElectronClipboard(electronClipboard);
  const injector = createTextInjector({
    platform,
    keyboard: createNativeKeyboardDriver(platform, runner),
    clipboard,
  });
  // Windows silently drops keystrokes aimed at an elevated window; the guard keeps the text
  // on the clipboard and surfaces an actionable error instead of losing the dictation.
  const inject = guardInject({
    probe: createElevationProbe(platform, runner),
    inject: (text, method) => injector.inject(text, method),
    writeClipboard: (text) => clipboard.write(text),
  });

  // Real key events come from uiohook (when available); the synthetic source
  // lets --smoke-dictation simulate the hotkey programmatically.
  const uiohookSource = await loadUiohookSource();
  const syntheticKeys = createSyntheticKeySource();
  const sources =
    uiohookSource === null ? [syntheticKeys.source] : [uiohookSource, syntheticKeys.source];
  const hotkeyListener = createHotkeyListener({
    source: mergeKeySources(sources),
    accelerator: config.get().hotkey,
  });

  const overlay = createOverlay({ preloadPath: preloadPath(), pagePath: rendererPage('overlay.html') });

  let tray: TrayController | null = null;
  const controller = createAppController({
    hotkey: hotkeyListener,
    recorder,
    trimSilence,
    isSilent,
    encodeWav,
    // Segments stream into the pill while whisper works (shown only, never logged or stored).
    transcribe: (wav, language) =>
      transcribeWith(sidecar, picker, config, nodeFs, modelsDir, wav, language, (segment) => overlay.appendText(segment)),
    postprocess: (text, language) => postprocess(text, { language }),
    inject,
    getConfig: () => config.get(),
    setTrayState: (state) => {
      tray?.setState(state);
    },
  });

  // While any system check is an error, the tray asks for attention.
  const attention = createAttentionTray(adapter.electron, (): void => {
    tray?.openSettings();
  });

  // config-store only knows a hotkey must be non-empty; the shell is the one place that can also run the hotkey
  // parser, so a typo is rejected (settings shows the error) instead of saving a hotkey that never fires.
  const checkedConfig = {
    get: () => config.get(),
    update: async (patch: Partial<DictumConfig>): Promise<DictumConfig> => {
      if (patch.hotkey !== undefined) parseAccelerator(patch.hotkey);
      return config.update(patch);
    },
  };

  tray = createTrayController({
    electron: attention.electron,
    icons: iconPaths(),
    config: checkedConfig,
    listModels: () => picker.list(),
    onTogglePause: () => controller.setPaused(controller.getState() !== 'paused'),
  });

  const systemChecksIpc = createSystemChecksIpc({
    registry,
    gatherFacts: (): Promise<SystemFacts> => gatherSystemFacts({ runner, probeMic: () => mic.probe() }),
    onChecks: (checks) => attention.setAttention(checks.some((check) => check.severity === 'error')),
  });
  // Gather the facts once at boot so the tray reflects problems immediately; the
  // checks are recomputed on every IPC call (e.g. each time the settings page loads).
  systemChecksIpc.checks().catch((error) => {
    warn(`system checks failed (${errorText(error)})`);
  });

  recorder.onLevel((rms) => overlay.setLevel(rms));
  const debug = process.env.DICTUM_DEBUG === '1';
  controller.onEvent((event) => {
    if (event.type === 'state') overlay.setState(event.state);
    // Errors are always reported; DICTUM_DEBUG=1 adds the flow. Transcribed text itself is never logged.
    if (event.type === 'error') warn(`dictation failed (${errorText(event.error)})`);
    else if (!debug) return;
    else if (event.type === 'transcribed') warn(`transcribed ${event.text.length} chars`);
    else if (event.type === 'discarded') warn(`discarded (${event.reason})`);
    else warn(`state ${event.state}`);
  });

  applyLaunchAtLogin(config.get().launchAtLogin);
  config.onChange((next) => {
    try {
      hotkeyListener.setHotkey(next.hotkey);
    } catch (error) {
      warn(`could not apply hotkey "${next.hotkey}" (${errorText(error)})`);
    }
    applyLaunchAtLogin(next.launchAtLogin);
    downloads.ensureFor(next.modelId);
  });

  let firstRunWindowOpened = false;
  if (needsFirstRun(config.get())) {
    firstRunWindowOpened = true;
    const ui = createFirstRunUi({
      registry,
      preloadPath: preloadPath(),
      pagePath: rendererPage('first-run.html'),
    });
    void runFirstRun({
      ui,
      config: {
        get: () => config.get(),
        // The wizard must not fail over a typo: an unparsable hotkey keeps the current one.
        update: (patch) => {
          if (patch.hotkey === undefined) return config.update(patch);
          try {
            parseAccelerator(patch.hotkey);
            return config.update(patch);
          } catch {
            warn('first-run: ignoring an invalid hotkey and keeping the current one');
            return config.update({ ...patch, hotkey: config.get().hotkey });
          }
        },
      },
      checkMic: () => mic.probe(),
      requestMic: () => mic.probe(),
      models: picker.list(),
      recommendedId: picker.recommend(
        { totalMemBytes: totalmem(), cpuCores: cpus().length },
        config.get().language,
      ).id,
      downloadModel: async (model, onProgress) => {
        await sidecar.ensureModel({ ...model, url: modelDownloadUrl(model) }, onProgress);
      },
    }).catch((error) => {
      warn(`first-run setup failed (${errorText(error)})`);
    });
  }

  try {
    controller.start();
  } catch (error) {
    warn(`could not start the hotkey listener (${errorText(error)})`);
  }

  return {
    registry,
    config,
    tray,
    controller,
    recorder,
    overlay,
    syntheticKeys,
    firstRunWindowOpened,
    settingsWindowCreated: adapter.settingsWindowCreated,
  };
}
