# dotanote

**Offline voice dictation for macOS.** Tap Fn, speak, and the text appears wherever your cursor is. The speech model runs on your own Mac, so your voice never leaves it.

[dotanote.com](https://dotanote.com)

![dotanote home view: transcripts with audio, in English and Spanish](docs/screenshots/home.png)

dotanote is free: no accounts, no subscriptions, no plan tiers. The desktop app transcribes on-device; cloud features only run with API keys you add yourself.

## What it does

- **On-device speech-to-text.** NVIDIA Parakeet TDT 0.6B v3 runs locally through sherpa-onnx, offline, and detects the language on its own. Parakeet Ultra, Nemotron, Whisper and Canary are available in Settings > Models.
- **Dictate into any app.** dotanote lives in the menu bar. Press **Fn**, speak, and the text is pasted at the cursor. Your clipboard is restored afterwards.
- **Clean transcripts.** Silero voice detection trims silence and skips the paste when nobody spoke; filler words are removed; a dictionary fixes names and terms.
- **History with audio.** Every dictation is kept on Home with its audio: one 16 kHz mono WAV per note in `~/Library/Application Support/dotanote/recordings/`. Deleting a note, or **Clear all history**, deletes its audio.
- **Magic Format (optional).** Rewrites a note with an LLM and can translate it to English, Spanish, French or Portuguese. Off by default: turn on **Settings > Advanced > Experimental** and add your own API key.
- **Export.** Automatic export to Markdown, plain text or PDF exists only in the web app. The desktop window does not use it.

## Status

| Area | State |
| --- | --- |
| Desktop app, macOS Intel, on-device transcription | Works; installs as `dotanote.app` |
| Fn dictation, paste into other apps, recording pill | Built; manual check on macOS in progress |
| Web app with cloud transcription (your own key) | Works |
| Apple Silicon, Windows | Planned |

## Install and use (desktop)

**Prerequisites**

- macOS on **Intel (x86_64) only for now**. Apple Silicon is not supported yet.
- Node 24 (see `.node-version`) and pnpm 12.6.0 through Corepack: `corepack enable`.
- Xcode Command Line Tools: `xcode-select --install` (`swiftc` builds the Fn and clipboard helpers).
- Optional: ffmpeg, for `bin/bench --record` and `pnpm bench:fleurs`.
- Access to the private repository.

`pnpm desktop:package` adds a self-signed "dotanote Local Signing" certificate to your login keychain and replaces `~/Applications/dotanote.app`.

```bash
git clone https://github.com/dotanote/dotanote.git
cd dotanote
pnpm install
pnpm desktop:package    # builds, signs and installs ~/Applications/dotanote.app
```

Run the same command to rebuild; it replaces only that bundle. The first run creates a self-signed identity, "dotanote Local Signing" (`tools/package/create-signing-identity.sh`), so macOS keeps your permissions across rebuilds; if it cannot be used, the app is signed ad hoc and macOS asks again after each rebuild. Models and settings live in `~/Library/Application Support/dotanote`, shared with `pnpm desktop`. Do not run both at once.

**First launch.** A five-step assistant asks for your languages, the permissions, a model (recommended, faster or more accurate), a try-out dictation, and whether to open dotanote at login. Settings > About > Run setup again reopens it. The default model downloads once (about 487 MB).

**Permissions** (System Settings > Privacy & Security). When you run from the repository, allow **Electron** instead of dotanote.

| Permission | Why |
| --- | --- |
| Microphone | Recording. Without it macOS records silence. |
| Accessibility | Reading the Fn key and pasting into other apps. Without it Fn falls back to `Cmd + Shift + Space` (toggle only) and the text is copied, not pasted. |

If macOS also reacts to Fn (emoji picker, its own dictation), set System Settings > Keyboard > "Press fn key to" to **Do Nothing**.

**Dictate.** Put the cursor where the text should go, then use Fn. The text is transcribed on your Mac, saved to Home and pasted; the clipboard is put back as it was (if it still holds the dictated text after about 0.6 s).

| Shortcut behavior (Settings > General) | Hold Fn over 300 ms | Tap Fn |
| --- | --- | --- |
| Auto (default) | Records while held | Starts; the next tap stops |
| Hold | Records while held | Ignored; the recording is discarded |
| Toggle | Starts on release; the next press stops | Starts; the next tap stops |

**Esc** cancels a recording: nothing is saved or pasted. Fn used with another key (Fn+F1) is never a dictation. If dotanote itself is focused, or "Paste into the app you are using" is off, the text is saved and copied only. A floating pill shows Recording and Transcribing; hold it for half a second, or use Settings > Advanced > Move, to drag it to one of six positions.

**Menu bar.** Status, Cancel (while recording or transcribing), Copy Last Transcript, Open dotanote, Model, Language, voice detection, filler words, unload after 5 minutes, recording pill, Move recording pill, Recent transcriptions, Clear all history, Quit. Closing the window keeps the app running in the menu bar.

**Window.** Sidebar: Home, Dictionary, then a collapsible Settings group.

| Section | Contents |
| --- | --- |
| Home | Transcripts with audio player; copy, pin, delete, clear all; Magic Format when Experimental is on |
| Dictionary | One entry per line: `Kubernetes` fixes spelling, `dota note -> dotanote` replaces a phrase |
| General | Shortcut, shortcut behavior, language, paste, sound feedback, permissions |
| Models | Installed and available models: download, use, delete |
| Advanced | Open at login, recording pill and position, unload model, voice detection, filler words, Experimental |
| About | Version, data folder, Run setup again, credits and model licenses |

## Models and benchmark

`bin/bench` runs each model on the same audio and reports word error rate (WER), real-time factor (RTF, lower is faster) and peak memory. Intel i7-9750H, CPU only, 3 Spanish and 3 English samples:

| Model | WER es | WER en | RTF | Peak RAM (MiB) | Verdict |
| --- | --- | --- | --- | --- | --- |
| Parakeet Ultra | 4.0 % | 6.7 % | 0.077 | 1582 | Best balance |
| Canary 180M Flash | 4.0 % | 0.0 % | 0.113 | 788 | Fast and light; no Catalan |
| Parakeet TDT 0.6B v3 | 4.0 % | 9.5 % | 0.113 | 1595 | Good (default) |
| Nemotron Streaming 3.5 | 8.2 % | 8.6 % | 0.250 | 1595 | Drops the first word |
| Whisper Small | 2.0 % | 6.7 % | 0.470 | 1682 | Borderline; useful for Catalan |
| Whisper Large v3 Turbo | 4.0 % | 6.7 % | 0.878 | 2445 | Too slow without a GPU |
| Whisper Medium | 2.1 % | 6.7 % | 1.909 | 3089 | Too slow (2× real time) |

With six short samples, differences of a few points are noise; rerun it on your own voice with `bin/bench --record`.

```bash
bin/bench --download all    # models missing from models/ (SHA-256 checked)
bin/bench                   # every samples/*.wav with every installed model
bin/bench --record --name es-mine
```

Options, output and exit codes: [tools/bench/README.md](tools/bench/README.md). The larger FLEURS benchmark (`pnpm bench:fleurs`) is in [tools/benchmark/README.md](tools/benchmark/README.md).

## Screenshots

| Dictionary | General settings |
| --- | --- |
| ![Dictionary with custom words and replacements](docs/screenshots/dictionary.png) | ![General settings](docs/screenshots/settings-general.png) |
| **Models** | **Advanced** |
| ![Local speech models: active, installed and available](docs/screenshots/models.png) | ![Advanced settings](docs/screenshots/advanced.png) |

The pill while recording and while transcribing:

![Recording pill](docs/screenshots/pill-recording.png) ![Transcribing pill](docs/screenshots/pill-transcribing.png)

All use sample data. To capture them again: `pnpm build`, then `./node_modules/.bin/electron tools/screenshots/capture.mjs`.

## Web app

A browser version that predates the desktop window and is kept as is. Run `pnpm dev` and open `http://localhost:3000`. It transcribes in the cloud with your own Groq or Gemini key, added under Settings > AI Providers and stored in the browser; keys are never read from environment variables, so none ends up in a build. Auto-export downloads Markdown or plain text.

## Development

| Command | What it does |
| --- | --- |
| `pnpm desktop` | Build, then open the desktop app from the repository |
| `pnpm desktop:dev` | Desktop app with hot reload (needs `pnpm dev` running) |
| `pnpm desktop:smoke <wav>` | Transcribe a WAV through the real main-process path, no window |
| `pnpm desktop:package` | Build, sign and install `~/Applications/dotanote.app` |
| `pnpm dev` / `pnpm build` | Web app dev server / production build of both pages |
| `pnpm test` / `pnpm type-check` / `pnpm lint` | Vitest, TypeScript, ESLint |

Environment variables for the desktop app: `DOTANOTE_MODEL_DIR` (use an existing model folder), `DOTANOTE_DEV_SERVER_URL` (dev server, default `http://127.0.0.1:3000`), `DOTANOTE_MODEL_URL` (another `.tar.bz2` source for the default model).

```text
electron/    Main process: window, tray, Fn, paste, models, recordings, IPC
src/desktop/ Desktop window: pages and first-run assistant (desktop.html)
src/         Web app (index.html) and code shared with the desktop window; tests in src/test/
tools/       bench, benchmark, package, screenshots
docs/        Screenshots
```

Stack: TypeScript, React 19, Vite 6, Tailwind CSS 4, Electron, `sherpa-onnx-node`, Vitest, ESLint, Prettier.

## Privacy

Audio, transcripts, history and settings stay on your Mac. The network is used to download models (GitHub and Hugging Face) and, only if you turn on Experimental and add a key, to send the text of a note to the provider you chose for Magic Format. Dictation never uses the cloud on the desktop.

## License

MIT, Copyright (c) 2026 Sebastian Lopez. See [LICENSE](LICENSE).

`sherpa-onnx` is Apache-2.0. The speech models are third-party works, downloaded at runtime and never bundled here; Settings > About lists each one's attribution and license.

| Model | License |
| --- | --- |
| NVIDIA Parakeet TDT 0.6B v3 (int8); Moondream Parakeet Ultra (int8); NVIDIA Canary 180M Flash (int8) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| NVIDIA Nemotron 3.5 ASR Streaming 0.6B (int8) | [OpenMDW-1.1](https://openmdw.ai/license/1-1/) |
| OpenAI Whisper Small, Medium and Large v3 Turbo (int8) | [MIT](https://opensource.org/license/mit) |
