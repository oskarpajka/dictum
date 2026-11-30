# Dictum

Push-to-talk speech-to-text for any app: hold a hotkey, speak, release, the text is typed into the focused window.
Fully local (whisper.cpp `whisper-cli` sidecar), no account, no telemetry. TypeScript + Electron. Windows first, then macOS and Linux.
Read `SPEC.md` (product + rules) and `docs/architecture.md` (module table, data flow) before larger changes.

## Layout
- `src/contracts/*.ts` (and `*.md`): one small interface per module. **The contract is the source of truth.**
- `src/modules/<name>/`: pure TypeScript implementations. A module imports only from `src/contracts/`, never another module.
  OS edges (key hook, mic, clipboard, processes, filesystem, Electron) are injected as adapters, so everything runs in plain Node.
- `src/shell/`: the Electron app. It is the only place that imports real modules and wires them together (`app.ts`), and holds
  the native adapters, IPC, overlay pill, tray, first-run window and CLI modes (`--smoke-report`, `--transcribe-file`).
- `renderer/`: settings, first-run, overlay pill and hidden mic pages (plain HTML/CSS/JS). They talk to the app only through the
  preload APIs in `src/shell/preload.cts` (`window.dictum`, `window.dictumFirstRun`, `window.dictumOverlay`).
- `tests/<module>.test.ts`: defines "done" for each module. `tests/integration.test.ts` wires real modules with fake OS edges.
- `scripts/fetch-whisper.mjs`: puts `whisper-cli` in `resources/bin` (Windows: official release zip; macOS/Linux: cmake build).
- `harness/`: the swarm orchestrator that built most modules (Mistral Vibe agents). Not needed for normal development.

## Commands
```bash
npm ci
npm run build                      # tsc -> dist/
node scripts/fetch-whisper.mjs     # once: whisper-cli into resources/bin (gitignored)
npm start                          # build + launch the app
npx tsc --noEmit && npx eslint .   # typecheck + lint
npm run test:unit                  # cross-platform tests (use this on Windows/macOS)
npm test                           # everything, incl. Electron/e2e tests: Linux with Xvfb + xdotool only
DICTUM_DEBUG=1 npm start           # log state changes (never the transcribed text)
```
The Electron/e2e tests (`electron-shell`, `ui-polish`, `recording-overlay`, `runtime-settings`, `system-checks`, `packaging`,
`e2e-dictation`) need Xvfb; `e2e-dictation` and the transcription tests also need a built `whisper-cli` and `ggml-base.bin`
(`DICTUM_WHISPER_BIN`, `DICTUM_MODEL`). CI (`.github/workflows/ci.yml`) runs all of them on Linux, unit tests on all three OSes,
and packaged-app transcription on real Windows and macOS runners.

## Rules
- Change behaviour through the contract: update `src/contracts/…` and the test first, then the implementation.
- Never import one module from another; only `src/shell/` combines modules.
- TypeScript strict, ESM (`.js` extensions in relative imports), no `any`, no `console.*` (shell logs via `src/shell/log.ts`),
  files ≤ 400 lines. Lint enforces most of this.
- Privacy is a product requirement: never log, store or send transcribed text or audio. The only network access is model
  download from huggingface.co. No telemetry.
- Windows specifics are easy to get wrong and can't be tested on Linux: PowerShell/SendKeys escaping, `Add-Type` C# must compile
  with Windows PowerShell 5.1 (C# 5), spawn with `windowsHide: true`. Rely on the Windows CI jobs to verify.

## Design
White canvas with a fine grey grid, black type, one orange-red accent `#FF4A1C`, 4px radii, monospace section labels
(`renderer/style.css`). Logo: three waveform bars + an orange-red block cursor (`resources/logo.svg`). The overlay pill
(`renderer/overlay.*`) has states recording / transcribing / done / error and never takes focus.

## Releases
Run the Release workflow (`.github/workflows/release.yml`) manually on `main`, or push a `v*` tag: it builds NSIS, dmg,
AppImage and deb installers into a **draft** GitHub release. Builds are unsigned unless signing secrets are set. Bump the version
in `package.json` first.
