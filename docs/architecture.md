# Architecture

Dictum is an Electron tray app that turns a held hotkey into typed text: capture audio, transcribe it locally with whisper.cpp, clean it up, and inject it into the focused window. The full product spec lives in [../SPEC.md](../SPEC.md).

## Contract-first rule

Every module sits behind a contract file in `src/contracts/`. Modules **never import each other**; they import only types from `src/contracts/`. OS-specific edges (global key hook, microphone, clipboard, child processes, filesystem, Electron) are injected as small adapter interfaces, which keeps all module logic testable on any OS in plain Node. The Electron shell is the only code that imports the real module implementations and wires them to real adapters.

## Data flow

```
hotkey ──press/release──▶ app-controller ──▶ audio-capture ──▶ vad ──▶ whisper-sidecar ──▶ postprocess ──▶ text-injection
                               │                                                     ▲
                        tray-settings ◀── config-store ──▶ first-run ──▶ model-picker ┘
```

One dictation, end to end:

1. **hotkey** detects that the configured accelerator was pressed and released.
2. **app-controller**, the state machine, moves from `idle` to `recording` and starts the recorder.
3. **audio-capture** buffers microphone chunks, downmixes to mono and resamples to 16 kHz.
4. On release the controller asks **vad** to trim leading/trailing silence and drop silent clips.
5. **whisper-sidecar** ensures the ggml model is present, then runs the `whisper-cli` sidecar process on the WAV.
6. **postprocess** removes artifacts and hallucinations, replaces spoken punctuation, fixes spacing and capitalization.
7. **text-injection** inserts the text into the focused window — via clipboard paste (restoring the clipboard afterwards) or simulated typing.
8. The controller returns to `idle`, and **tray-settings** mirrors the state in the tray icon.

## Modules

Core modules live in `src/modules/<module>/`; each is defined by `src/contracts/<module>.ts`.

| Module | Exports | Responsibility |
|---|---|---|
| config-store | `createConfigStore` | JSON settings file, validation, atomic writes, change events |
| hotkey | `createHotkeyListener`, `parseAccelerator` | accelerator parsing; press/release detection from raw key events |
| audio-capture | `createRecorder`, `encodeWav` | buffers mic chunks, downmix, resample to 16 kHz, WAV encoding |
| vad | `trimSilence`, `isSilent` | energy-based silence trimming |
| model-picker | `createModelPicker` | ggml model catalog, language filter, hardware-based recommendation |
| whisper-sidecar | `createWhisperSidecar` | model download and verification; runs whisper-cli and streams segments |
| postprocess | `postprocess` | artifact/hallucination removal, PL+EN spoken punctuation, spacing, capitalization |
| text-injection | `createTextInjector`, `createNativeKeyboardDriver` | paste/type strategies; xdotool / osascript / SendKeys drivers |
| tray-settings | `createTrayController` | tray icon, menu, settings window, IPC |
| first-run | `runFirstRun`, `needsFirstRun` | setup wizard flow against an abstract UI |
| app-controller | `createAppController` | push-to-talk state machine wiring everything together |

Supporting modules:

| Module | Exports | Responsibility |
|---|---|---|
| node-adapters | `createNodeProcessRunner`, `createNodeFs`, `createFetchDownloader` | plain Node implementations of the injected adapter interfaces |
| uiohook-keys | `keycodeToKey`, `createUiohookKeySource` | maps uiohook-napi key events to the raw events hotkey expects |

## The Electron shell

`src/shell` builds the real adapters and wires everything together (`src/shell/app.ts` is the composition root): Electron's clipboard for pasting, a hidden renderer window for microphone access, `child_process` for running whisper-cli, `uiohook-napi` for the global hotkey, and Electron windows for settings and the first-run wizard. It also provides the `--smoke-report` self-test mode.

Wave 4 added the final pieces, each in its own corner of the tree:

| Module | Owns | What it adds |
|---|---|---|
| electron-shell | `src/shell`, `renderer`, `resources` | the app shell described above |
| ui-polish | `renderer/settings.*`, `renderer/first-run.*`, `renderer/style.css` | shared stylesheet, polished settings page with a hotkey recorder, polished wizard |
| recording-overlay | `src/shell`, `renderer/overlay.*` | pill-shaped overlay showing state and input level while dictating; `--smoke-dictation` test mode |
| packaging | `scripts`, `electron-builder.yml`, `build` | `scripts/fetch-whisper.mjs` sidecar fetch script, electron-builder config, app icon |
| docs | `README.md`, `CONTRIBUTING.md`, `docs` | this documentation |
| system-checks | `src/shell`, `renderer/settings.*`, `renderer/first-run.*` | detects setups that would silently break dictation (Wayland, missing xdotool, macOS Accessibility, denied microphone) and shows how to fix them |
| elevation | `src/modules/elevation` | Windows: detects an elevated (admin) target window before injecting, keeps the text on the clipboard and explains |
| postprocess-commands | `src/modules/postprocess` | extended spoken commands (paragraphs, colon, semicolon, dash, quotes, parentheses) in English and Polish |
| runtime-settings | `src/shell`, `renderer/settings.*`, `renderer/style.css` | background model download with progress in settings (`DICTUM_MODEL_MIRROR` override); launch at login (login items on Windows/macOS, XDG autostart on Linux) |

Module boundaries, review winners and per-module status are tracked in [../harness/modules.json](../harness/modules.json); see [../harness/README.md](../harness/README.md) for how the build swarm used them.
