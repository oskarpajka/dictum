# Wave 4 contracts: polish, overlay, packaging, docs

## ui-polish (owns renderer/settings.*, renderer/first-run.*, renderer/style.css)
- One shared `renderer/style.css` linked by both pages (`<link rel="stylesheet" href="style.css">`). It defines a calm, modern native-feeling
  design: system font, spacing scale, CSS variables for colours, light theme by default plus `@media (prefers-color-scheme: dark)`
  (dark background luminance < 0.3, light > 0.7), visible focus rings, ≥ 4.5:1 text contrast. No external resources.
- Settings: grouped sections (Dictation, Language & model, Output, System) with short helper text. `#hotkey` is a **hotkey recorder**:
  click/focus it, press a combo, and the field shows the Electron-style accelerator in canonical form (modifiers Ctrl, Shift, Alt, Meta in that order,
  then the key, e.g. `Ctrl+Alt+K`, `Ctrl+Shift+Space`, `F9`), then saves through `window.dictum.updateSettings({ hotkey })`.
  Escape cancels recording without changing anything. A bare modifier never saves. Every other field saves on change. Show a small
  "Saved" status, and show errors returned by updateSettings inline.
- First-run: a step indicator (an ordered list whose current item has `aria-current="step"`), headings per step (welcome heading text
  "Welcome to Dictum"; the model step heading contains the word "model"), model choice as radio buttons with size and a "Recommended" badge,
  a real progress bar while downloading, retry on failure. Keep the existing IPC API (`window.dictumFirstRun`) unchanged.
- Do not change src/shell or the preload: the APIs available today are all you get.

## recording-overlay (owns src/shell/**, renderer/overlay.*)
- A small pill-shaped overlay window (about 220x56, bottom-centre of the primary display's work area) that appears while recording and while
  transcribing, and shows the state ("Listening…" / "Transcribing…") plus a live input level meter fed from `recorder.onLevel`.
  Window options: `frame: false, transparent: true, alwaysOnTop: true, focusable: false, skipTaskbar: true, resizable: false`;
  show it with `showInactive()` so it never steals focus from the app the user is dictating into. Hidden when idle, paused or after an error
  (an error may flash red for ≤ 1.5 s first).
- `--smoke-dictation` (only together with `--smoke-report`): after the microphone check, simulate one dictation through the real
  app-controller by emitting synthetic key events for the configured hotkey (down, about 1.2 s, up) into the hotkey listener,
  using a synthetic KeyEventSource merged with uiohook (or used alone when uiohook is unavailable). Wait for the controller to settle (`idle()`),
  then add to the report:
  `dictation: { states: AppState[] /* controller 'state' events in order */, overlayShownWhileRecording: boolean,
  overlayHiddenAfter: boolean, overlayLevels: number[] /* level values the overlay received */,
  overlayWindow: { alwaysOnTop: boolean, focusable: boolean, frame: boolean } }`.
  With no model installed, transcription failing (→ 'error') is fine. The existing smoke report fields and tests/electron-shell.test.ts must keep passing.

## packaging (owns scripts/**, electron-builder.yml, build/**)
- `scripts/fetch-whisper.mjs` (Node ESM, stdlib only). Flags: `--platform win32|darwin|linux` (default: host), `--arch x64|arm64` (default: host),
  `--out <dir>` (default `resources/bin`), `--dry-run`, `--from <path>`.
  * `--from <path>`: copy that binary to `<out>/whisper-cli` (`.exe` on Windows), chmod 755, done.
  * win32: download the pinned official release asset
    `https://github.com/ggml-org/whisper.cpp/releases/download/v<X.Y.Z>/whisper-bin-x64.zip`, extract `whisper-cli.exe` and its DLLs into `<out>`.
  * darwin/linux: shallow-clone tag `v<X.Y.Z>` and build `whisper-cli` with cmake (Release, static where possible), then copy it to `<out>`.
  * `--dry-run` prints one JSON object and does nothing else: win32 → `{ platform, arch, url, dest }`; darwin/linux → `{ platform, arch, build: "cmake", ref: "v<X.Y.Z>", dest }`.
    `dest` is the absolute `--out` dir.
- `electron-builder.yml`: `appId: org.commonbranch.dictum`, `productName: Dictum`, `executableName: dictum`, `directories.output: release`,
  `files` (dist/**, renderer/**, resources/icons/**, package.json), `extraResources` resources/bin → `bin`, **`npmRebuild: false`**
  (uiohook-napi ships N-API prebuilds; rebuilding would corrupt the shared node_modules), win `nsis`, mac `dmg` (category productivity,
  NSMicrophoneUsageDescription, accessibility note), linux `AppImage` + `deb` (category Utility). `build/icon.png` is 512x512 or larger.
- The packaged app finds whisper at `<resourcesPath>/bin/whisper-cli(.exe)` (already implemented in src/shell/paths.ts).

## docs (owns README.md, CONTRIBUTING.md, docs/**)
- README: what Dictum is (one paragraph + bullet features), Install (Windows/macOS/Linux; mac needs Microphone + Accessibility permissions; Linux needs
  xdotool for injection), Usage (default hotkey Ctrl+Shift+Space; spoken punctuation in English and Polish with a table), Privacy (short, link to
  docs/privacy.md), Building from source (npm ci, npm run build, scripts/fetch-whisper.mjs, npm start, tests), how the swarm harness built it
  (short, link harness/README.md), License (MIT).
- docs/architecture.md: module table and data flow, naming every module in harness/modules.json, and the contract-first rule.
- docs/privacy.md: no telemetry, no account, offline transcription, the only network request is model download from huggingface.co,
  transcripts are never stored or logged, the clipboard is restored after paste.
- CONTRIBUTING.md: dev setup, the definition of done (typecheck, lint, tests), conventions from SPEC.md, how to add a module.
- Plain, friendly, accurate. Read the code; do not invent features. No TODOs.
