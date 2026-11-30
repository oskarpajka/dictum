# Dictum — Specification

Push-to-talk speech-to-text for any app. Hold a hotkey, speak, release: the text is typed into the focused window.
Fully local (whisper.cpp), no account, no telemetry. MIT. Windows first, then macOS and Linux.

## Product requirements
- **Push-to-talk:** a global hotkey (default `Ctrl+Shift+Space`) is held while speaking. Release ends recording.
- **Local only:** audio never leaves the machine. Transcription runs through the `whisper-cli` binary from whisper.cpp, which Dictum runs as a sidecar process. The only network access is downloading models from Hugging Face during setup or from the model picker.
- **Languages:** Polish and English first-class, plus whisper auto-detect.
- **Injection:** paste through the clipboard (default, fast, restores the clipboard) or simulated typing.
- **UI:** a tray icon that shows the state (idle / recording / transcribing / error / paused), a settings window, and a first-run wizard (microphone permission → model → hotkey).
- **No telemetry, no accounts, no auto-update pings.** Never log transcribed text.

## Stack
TypeScript (strict, ESM, NodeNext), Electron app shell, whisper.cpp `whisper-cli` sidecar, Vitest, ESLint (typescript-eslint).

## Architecture
Every module sits behind a contract in `src/contracts/<module>.ts`. Modules **never import each other**; they import only from `src/contracts/`.
OS-specific edges (global key hook, microphone, clipboard, child processes, filesystem, Electron) are injected as small adapter interfaces.
That keeps all logic testable on any OS in plain Node. The Electron shell (`src/main.ts`, written after integration) builds the real adapters and wires the modules together:

```
hotkey ──press/release──▶ app-controller ──▶ audio-capture ──▶ vad ──▶ whisper-sidecar ──▶ postprocess ──▶ text-injection
                               │                                                     ▲
                        tray-settings ◀── config-store ──▶ first-run ──▶ model-picker ┘
```

| Module | Contract | Exports (from `src/modules/<module>/index.ts`) | Responsibility |
|---|---|---|---|
| config-store | `config-store.ts` | `createConfigStore` | JSON settings file, validation, atomic writes, change events |
| hotkey | `hotkey.ts` | `createHotkeyListener`, `parseAccelerator` | accelerator parsing; press/release detection from raw key events |
| audio-capture | `audio-capture.ts` | `createRecorder`, `encodeWav` | buffers mic chunks, downmix, resample to 16 kHz, WAV encoding |
| vad | `vad.ts` | `trimSilence`, `isSilent` | energy-based silence trimming |
| model-picker | `model-picker.ts` | `createModelPicker` | ggml model catalog, language filter, hardware-based recommendation |
| whisper-sidecar | `whisper-sidecar.ts` | `createWhisperSidecar` | model download and verification; runs whisper-cli and streams segments |
| postprocess | `postprocess.ts` | `postprocess` | artifact/hallucination removal, PL+EN spoken punctuation, spacing, capitalization |
| text-injection | `text-injection.ts` | `createTextInjector`, `createNativeKeyboardDriver` | paste/type strategies; xdotool / osascript / SendKeys drivers |
| tray-settings | `tray-settings.ts` | `createTrayController` (+ `renderer/settings.html`) | tray icon, menu, settings window, IPC |
| first-run | `first-run.ts` | `runFirstRun`, `needsFirstRun` | setup wizard flow against an abstract UI |
| app-controller | `app-controller.ts` | `createAppController` | push-to-talk state machine wiring everything together |

## Definition of done (per module)
1. `tests/<module>.test.ts` passes: `npx vitest run tests/<module>.test.ts`
2. `npx tsc --noEmit` passes for the whole project.
3. `npx eslint src/modules/<module>` passes. No `any`, no `console`, files ≤ 400 lines.
4. Only files under `src/modules/<module>/` change (tray-settings may also add `renderer/`). Contracts, tests, configs and `package.json` are frozen. **No new dependencies**: only the Node standard library.

## Coding rules
- Implement exactly the contract. Behavior is defined by the contract docs plus the tests; when they disagree, the tests win.
- Small, readable, boring code. Prefer pure functions. Comment non-obvious decisions only.
- Relative imports use the `.js` extension (NodeNext ESM), e.g. `import type { X } from '../../contracts/x.js'`.
- No global mutable state; each factory call returns an independent instance.
- Never log or persist transcribed text or audio.

## Out of scope for the module swarm (done in the app shell after integration)
Native adapters: uiohook-napi for `KeyEventSource`, renderer `getUserMedia` → IPC for `MicrophoneSource`, Electron `clipboard`, `child_process` for `ProcessRunner`, an HTTPS `Downloader`, bundling `whisper-cli` per OS, installers and code signing.
