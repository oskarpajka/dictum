# Wave 5 contract: runtime-settings (owns src/shell/**, renderer/settings.*, renderer/style.css)

Make two settings actually do something, without changing any other module.

## Model management
- When `modelId` changes (config.onChange) and the model is not yet in `<userData>/models`, start downloading it in the background
  right away with `sidecar.ensureModel(model, onProgress, signal)`. Abort an in-flight download if the user picks another model.
  At most one download at a time.
- Model download URLs: the catalog URL as-is, unless env `DICTUM_MODEL_MIRROR` is set, in which case use
  `${DICTUM_MODEL_MIRROR}/${model.fileName}` (for tests and for users behind a mirror).
- Preload API additions on `window.dictum` (keep the existing ones unchanged):
  * `modelStatus(): Promise<Record<string, 'downloaded' | 'downloading' | 'missing'>>` via IPC `models:status` (keyed by model id).
  * `onModelProgress(cb: (p: { modelId: string; received: number; total: number; done: boolean; error?: string }) => void): void`,
    pushed over IPC channel `models:progress` to the settings window(s).
- Settings page: next to the model picker show the selected model's state: "Downloaded", "Downloading… 42%" with a `<progress id="modelProgress">`,
  or "Not downloaded". Each `<option>` in `#model` gets a ✓ suffix in its label when that model is downloaded. Errors are shown inline (id `modelError`).
- Dictation never starts a download implicitly any more: if the selected model is missing at release time, emit a clear error
  ("Model <id> is not downloaded yet") instead of blocking.

## Launch at login
- Apply `launchAtLogin` at startup and on every change.
- win32/darwin: `app.setLoginItemSettings({ openAtLogin })`.
- linux: write/remove an XDG autostart entry `$XDG_CONFIG_HOME/autostart/dictum.desktop` (XDG_CONFIG_HOME defaults to `~/.config`) with
  `[Desktop Entry]`, `Type=Application`, `Name=Dictum`, `Exec=<process.execPath plus the app path when unpackaged>`, `X-GNOME-Autostart-enabled=true`.
- Keep the existing tests passing (electron-shell, recording-overlay, ui-polish, e2e-dictation).

# Wave 6 contract: system-checks (owns src/shell/**, renderer/settings.*, renderer/first-run.*, renderer/style.css)

Users must never be left with a silently broken app. Implement `systemChecks` (src/contracts/system-checks.ts) as a pure
function exported from `src/shell/system-checks.ts` (that file must not import electron), then surface the results:
- Gather SystemFacts in the shell at boot: XDG_SESSION_TYPE, xdotool availability (spawn `xdotool version` via the process
  runner; ENOENT => false), `systemPreferences.isTrustedAccessibilityClient(false)` on darwin, mic status from the existing mic probe.
- IPC `system:checks` => SystemCheck[] (recomputed on each call), preload `window.dictum.systemChecks()`.
- IPC `system:open` (url) => shell.openExternal(url), allowed ONLY for an action url present in the current checks.
  Preload `window.dictum.openSystemSettings(url)`.
- Settings page: a "System check" section `#systemCheck` at the top: each problem as an alert with its message and, if present,
  an action button; when there are no problems show "Everything looks good".
- First-run: the welcome step lists any problems too (same rendering). The first-run IPC API may gain a `systemChecks()` method.
- Tray: when any 'error' exists, the tooltip ends with " — needs attention" and the tray menu gets a first item
  "Fix setup problems…" that opens settings.
- Keep all existing tests passing.
