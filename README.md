<p align="center"><img src="resources/logo.svg" width="72" alt=""></p>

# Dictum

<p align="center"><img src="docs/media/demo.gif" width="720" alt="Holding Ctrl+Shift+Space while speaking: the pill shows Listening, Transcribing, Typed, and the sentence appears in another app"></p>

Push-to-talk speech-to-text for any app. Hold a hotkey, speak, release: what you said is typed into the window that has focus. Dictum is fully local — transcription runs through the [whisper.cpp](https://github.com/ggml-org/whisper.cpp) `whisper-cli` binary on your own machine, so your voice never leaves the computer. No account, no telemetry, MIT licensed.

- **Push-to-talk** — hold `Ctrl+Shift+Space` (changeable) while speaking; release to transcribe and type.
- **Fully local** — whisper.cpp runs as a sidecar process; audio and text stay on your machine.
- **Polish and English** — first-class, plus whisper auto-detection.
- **Spoken punctuation** — say "comma" or "przecinek" and get a real comma.
- **Paste or type** — insert text through the clipboard (fast; your clipboard, including images and rich text, is restored afterwards) or simulated typing.
- **Tray app** — a small tray icon shows the state: idle, recording, transcribing, paused or error; a settings window and a first-run wizard round it out.

## Install

Prebuilt packages are published on the [releases page](https://github.com/commonbranch/dictum/releases).

- **Windows** — download and run the installer (NSIS). No extra setup needed.
- **macOS** — download the `.dmg` and drag Dictum to Applications. On first launch macOS will ask for **Microphone** permission; you also need to grant **Accessibility** permission (System Settings → Privacy & Security → Accessibility) so Dictum can send keystrokes to other apps.
- **Linux** — download the AppImage or `.deb`. Dictum needs `xdotool` installed for text injection (`sudo apt install xdotool` on Debian/Ubuntu).

On first run a wizard walks you through microphone permission, downloading a whisper model and choosing your hotkey.

## Usage

Dictum lives in your tray. Hold the default hotkey **`Ctrl+Shift+Space`**, speak, and release — the transcribed text appears wherever your cursor is, followed by a trailing space so you can keep typing. The tray icon (and a small overlay) shows what is happening: recording, transcribing, or an error.

Right-click the tray to open settings: hotkey, language (English / Polish / auto), model, output method (paste or typing), silence trimming and pause.

While dictating you can speak punctuation:

| English phrase | Result | Polish phrase | Result |
|---|---|---|---|
| comma | , | przecinek | , |
| period / full stop | . | kropka | . |
| question mark | ? | znak zapytania | ? |
| exclamation mark | ! | wykrzyknik | ! |
| new line | line break | nowa linia | line break |
| new paragraph | blank line | nowy akapit | blank line |
| colon | : | dwukropek | : |
| semicolon | ; | średnik | ; |
| dash | – | myślnik | – |
| open quote … close quote | "…" | otwórz cudzysłów … zamknij cudzysłów | „…” |
| open bracket … close bracket | (…) | otwórz nawias … zamknij nawias | (…) |

With language auto-detect, both sets work. Known whisper hallucinations on silence or music (for example "Thanks for watching.") are discarded, and transcription that turns out to be just silence is dropped.

## Known limitations

- **Linux needs an X11 session.** Global hotkeys and typing into other apps don't work under Wayland yet; Dictum detects this and tells you. Injection also needs `xdotool` (`sudo apt install xdotool`).
- **Windows: elevated (admin) windows.** Windows blocks a normal app from typing into a window that runs as administrator, so dictating into, e.g., an admin terminal does nothing. Run Dictum as administrator for that case.
- **macOS needs Accessibility permission** to type into other apps (System Settings → Privacy & Security → Accessibility); Dictum shows a button for it.
- **Polish works best with the `small` model or larger.** Dictum recommends `small` or bigger on any machine with at least 4 GB of RAM; `base` (the fallback for smaller machines) is noticeably weaker for Polish.
- **Builds are not code-signed yet**, so Windows SmartScreen and macOS Gatekeeper will warn on first launch.

## Privacy

Dictum has no telemetry, no accounts and no update pings. Audio is transcribed locally by whisper.cpp; recordings are kept in memory only and discarded after transcription, and transcribed text is never stored or logged. The only network request Dictum ever makes is downloading whisper models from huggingface.co. See [docs/privacy.md](docs/privacy.md) for the full story.

## Building from source

You need Node.js (with npm) and, to run the app, Git and cmake if you build whisper.cpp yourself.

```bash
git clone https://github.com/commonbranch/dictum.git
cd dictum
npm ci
npm run build
node scripts/fetch-whisper.mjs   # downloads/builds the whisper-cli sidecar binary
npm start
```

On Linux and macOS `scripts/fetch-whisper.mjs` clones and builds whisper.cpp, so cmake and a C++ compiler must be installed. Use `--from <path>` to reuse an existing `whisper-cli` binary, or point the `DICTUM_WHISPER_BIN` environment variable at one.

The test suite: `npm run typecheck`, `npm run lint`, `npm test` (Vitest).

### Releasing

Push a tag such as `v0.1.0`. The [Release workflow](.github/workflows/release.yml) builds the Windows (NSIS), macOS (dmg) and Linux (AppImage, deb) installers and attaches them to a **draft** GitHub release, which a maintainer publishes. Builds are signed only when the `CSC_LINK`/`CSC_KEY_PASSWORD` (and, for macOS notarization, `APPLE_ID`/`APPLE_APP_SPECIFIC_PASSWORD`/`APPLE_TEAM_ID`) repository secrets are set; otherwise they are unsigned.

## How it was built

Dictum was built by a swarm of coding agents against frozen module contracts; a small harness ran the agents, reviewed the candidates and merged the winners. See [harness/README.md](harness/README.md) for how that worked, and [CONTRIBUTING.md](CONTRIBUTING.md) for how to contribute by hand.

## License

[MIT](LICENSE)
