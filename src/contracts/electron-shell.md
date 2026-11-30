# Contract: electron-shell (the real app)

Files you own: `src/shell/**`, `renderer/**`, `resources/**`. Build: `npm run build` (tsc -p tsconfig.build.json → `dist/`).
Entry: `dist/shell/main.js` (package.json "main"). ESM main process. Preload must be CommonJS: write it as
`src/shell/preload.cts` (compiles to `dist/shell/preload.cjs`). Use `contextIsolation: true`, `nodeIntegration: false`.

Wire the real modules (import them from `src/modules/*/index.js`; the shell is the only place that may do so):
- config-store at `<userData>/config.json` using `createNodeFs()` (node-adapters).
- hotkey: `createHotkeyListener` with `createUiohookKeySource(uIOhook)` from `uiohook-napi`. Load uiohook-napi with a
  dynamic `import()` inside try/catch: if it fails (no display, unsupported OS), continue without a hotkey and log one warning to stderr.
- audio-capture `createRecorder` with a MicrophoneSource implemented by a hidden BrowserWindow loading `renderer/mic.html`:
  getUserMedia({ audio: true }) + AudioWorklet or ScriptProcessor. Chunks of Float32 mono go over IPC ('mic:chunk') as
  { samples, sampleRate, channels: 1 }. open() sends 'mic:start' and resolves once capture is running; close() sends 'mic:stop'.
- vad, postprocess, model-picker as-is. whisper-sidecar with `createNodeProcessRunner()`, `createNodeFs()`, `createFetchDownloader()`,
  modelsDir `<userData>/models`, tempDir `os.tmpdir()`. Binary: `--whisper-bin=` flag, else env DICTUM_WHISPER_BIN, else
  `<resourcesPath>/bin/whisper-cli(.exe)`.
- text-injection: `createTextInjector` with `createNativeKeyboardDriver(process.platform, runner)` and Electron's clipboard.
- tray-settings `createTrayController` with an ElectronLike adapter over Tray/Menu/BrowserWindow/ipcMain/app.
  Icons: 16x16 PNGs per state in `resources/icons/<state>.png` (create them; simple coloured dots are fine).
- Settings window: `renderer/settings.html` + `renderer/settings.js` using a preload API
  `window.dictum = { getSettings(), updateSettings(patch), listModels() }` that invokes 'settings:get' | 'settings:update' | 'models:list'.
  The form loads the current values and saves on change.
- First run: when `needsFirstRun(config)`, open `renderer/first-run.html`, which implements FirstRunUI over IPC, and call `runFirstRun`.
  Model download goes through `sidecar.ensureModel`.
- app-controller ties it together; tray state follows controller state; "Pause dictation" toggles `setPaused`.
- Single instance lock. Never log transcribed text.

CLI modes (both must work under `xvfb-run` on Linux and need `--no-sandbox` when run as root):
1. `--smoke-report=<file>`: boot normally (config, tray, first-run window if needed, hidden mic window), call
   `openSettings()` once, record ~1 s through the real MicrophoneSource+Recorder, then write JSON
   `{ "tray": true, "firstRunWindow": boolean, "settingsWindowOpened": boolean, "micSamples": number, "micRms": number,
      "ipcChannels": string[], "config": DictumConfig }` and quit with exit code 0 within 30 s. `ipcChannels` lists every
   channel registered with ipcMain.handle/on. Do not wait for the first-run flow to finish in this mode.
2. `--transcribe-file=<wav> --model-path=<ggml.bin> [--language=auto|en|pl] [--whisper-bin=<path>]`: no windows.
   Transcribe with the real sidecar, run postprocess, print the text to stdout, and exit with code 0 (non-zero on error, message on stderr).
`--user-data-dir=<dir>` sets app.setPath('userData') before anything else.

## Environment notes (verified in this container)
- Load renderer pages with `win.loadFile(...)`: `file://` is a secure context. `data:` URLs have no `navigator.mediaDevices`.
- Call `app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')` before ready so the AudioContext runs in a hidden window.
- Under Xvfb, `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream` gives a fake mic (44.1 kHz, RMS ≈ 0.12); ScriptProcessor(4096,1,1) works.
- D-Bus errors in stderr are harmless noise. uiohook-napi may fail to load under Xvfb; that must not crash the app.
- Real whisper for the transcription test: `/home/user/whisper/src/build/bin/whisper-cli` and `/home/user/whisper/models/ggml-base.bin`.
