# Privacy

Dictum is built so your voice and your words stay on your machine.

- **No telemetry.** Dictum never sends usage data, crash reports or update pings anywhere. There is nothing to opt out of, because the code that would do it does not exist.
- **No account.** No sign-up, no login, no cloud service. Dictum is a local tray app.
- **Offline transcription.** Speech recognition runs locally through the `whisper-cli` binary from whisper.cpp, which Dictum launches as a sidecar process on your machine. Audio is never uploaded.
- **One network request, ever.** The only outbound request Dictum makes is downloading a whisper model from `huggingface.co` (the `ggml-*.bin` files from the ggerganov/whisper.cpp repository), when you pick or download a model in the first-run wizard or settings. Nothing is sent with that request except the download itself.
- **Recordings are ephemeral.** Captured audio lives in memory, is handed to whisper-cli through a temporary file, and is discarded once transcription finishes. Audio is never stored or logged.
- **Transcripts are never stored or logged.** The transcribed text goes straight into the focused window; Dictum does not write it to disk, logs, or any history.
- **The clipboard is restored.** The default paste injection temporarily writes your text to the clipboard, pastes it, and then restores whatever was there before.

Settings live in a single JSON file in Electron's user-data directory; it contains only preferences (hotkey, language, model id), never audio or transcripts.
