# dotanote

**Offline voice dictation for macOS.** Tap Fn, speak, and the text appears wherever your cursor is. The speech model runs on your own Mac, so your voice never leaves it.

[dotanote.com](https://dotanote.com)

![dotanote home view: transcripts with audio, in English and Spanish](docs/screenshots/home.png)

dotanote is free: no accounts, no subscriptions, no plan tiers. The desktop app transcribes on-device; cloud features only run with API keys you add yourself.

## What it does

- **On-device speech-to-text.** NVIDIA Parakeet TDT 0.6B v3 runs locally through sherpa-onnx. It works offline and detects the language on its own. Whisper, Canary and Nemotron models are available too.
- **Dictate into any app.** dotanote lives in the menu bar. Tap **Fn** to start, tap again to stop, and the text is pasted at the cursor. Your clipboard is restored afterwards.
- **Clean transcripts.** Silero VAD trims silence and skips the paste when nobody spoke. Filler words are removed, and a custom dictionary fixes names and terms.
- **Magic Format.** Optionally rewrite a transcript with an LLM and translate it to English, Spanish, French or Portuguese.
- **History and export.** Every transcript stays in your history, with automatic export to Markdown, plain text or PDF. Audio is never stored.

## Status

| Area | State |
| --- | --- |
| Desktop app, macOS Intel, on-device transcription | v1: works and installs as `dotanote.app` |
| Menu bar, Fn dictation, paste into other apps | Built; manual check on macOS in progress |
| Web app with cloud transcription (your own key) | Works |
| Apple Silicon, Windows | Planned |

## Choosing the model: benchmark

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

## Quick start

Requirements: Node.js and pnpm. The desktop app needs macOS and about 1 GB of free disk space.

```bash
git clone https://github.com/dotanote/dotanote.git
cd dotanote
pnpm install
```

| Run         | Command        | Then                                          |
| ----------- | -------------- | --------------------------------------------- |
| Web app     | `pnpm dev`     | Open `http://localhost:3000`                  |
| Desktop app | `pnpm desktop` | The first start downloads the model (~487 MB) |

**API keys** go in **Settings → AI Providers** (turn the switch on and add your own). They are never read from environment variables, so no key ends up in a build. Cloud providers receive the audio or text you send them.

**macOS permissions:** the desktop app needs two. **Microphone**: asked on the first start; without it macOS records silence instead of failing, so the app warns you. **Accessibility**: needed to read the Fn key and to paste into other apps. While you run from the repository, allow **Electron** (not dotanote) in System Settings > Privacy & Security > Accessibility, then restart the app. General (in the window) shows both and opens the right System Settings pane.

---

## Using the desktop app

The status area above the record button shows the local model:

| Message                                            | When                                                            | Indicator  |
| -------------------------------------------------- | --------------------------------------------------------------- | ---------- |
| `Downloading model… N%`                            | First start only                                                | Spinner    |
| `Extracting model…`                                | First start only, after the download (1–2 min)                  | Spinner    |
| `Loading model…`                                   | Every start (about 10 s)                                        | Spinner    |
| `Model ready`                                      | Ready to dictate; fades out                                     | Static dot |
| `Model unavailable — using cloud`                  | Model failed, a cloud key is set                                | None       |
| `Model unavailable`                                | Model failed, no cloud key                                      | None       |
| `Model still loading — try again in a few seconds` | You recorded before the model was ready and no cloud key is set | None       |

The recording bar's language selector only affects cloud transcription; the local model detects the language.

### Magic Format output language

Each transcript card has an independent circular language button next to Magic Format, styled like the recording bar selector. Click it to cycle through **Original → EN → ES → FR → PT** before applying a format:

- **Original** preserves the transcript's language; the other choices request English, Spanish, French or Portuguese output.
- Choosing a language saves the preference for that card without calling a provider or consuming quota. Applying Magic Format uses your own cloud API key and sends the transcript and formatting instructions to the provider.
- The original transcript stays unchanged. The language choice is locked while formatting and after a result exists; failed requests unlock it so you can try again.

Built-in format instructions are in English, including **Key Points** (formerly **Puntual**). Existing unmodified built-in instructions update automatically; custom prompts and custom names are preserved.

![Independent language selectors on two sample transcript cards](docs/screenshots/card-language.png)

### The desktop window

The desktop app has its own small window (`desktop.html`, built next to the web page `index.html`), not the web app. The sidebar lists **Home** (your transcripts: copy, pin, delete, clear all), **Dictionary** (custom words, one per line, and `wrong -> right` replacements such as `dota note -> dotanote`), a divider, and a **Settings** group that is open by default: **General** (shortcut, shortcut behavior, language, paste, sounds, permissions), **Models** (the installed models and the ones to download or delete), **Advanced** (open at login, recording pill, voice detection, filler words) and **About**. Click **Settings** to open General; the small arrow next to it collapses or expands the group, and the window remembers the choice. The footer shows the active model and its state. The transcripts use the same storage as before, so the history of earlier versions is still there.

**First-run assistant:** a new install opens a five-step assistant instead of the window: languages (Spanish, English, Catalan), the two permissions with Allow buttons, a model (recommended, faster or more accurate for those languages), a try-out dictation, and a last step with *Open dotanote when I log in* checked. Quitting in the middle resumes at the same step. A user who already has a model and a history is not asked; if a permission is missing at a later start, only the permissions screen appears first, with *Continue anyway*. **Settings > About > Run setup again** reopens it.

Magic Format and the API keys are hidden by default. Turn on **Advanced > Experimental: cloud features** to add **Cloud & Magic Format** to the Settings group and the Magic Format action to every note on Home. Dictation never uses them.

**Audio per note.** Every dictation that produces text also keeps its audio as one 16 kHz mono WAV file per note, in `recordings/` inside the app's data folder (**Settings > About > Open** shows it; on macOS it is `~/Library/Application Support/dotanote/recordings/`). Only you can read the files (folder `0700`, files `0600`). A note with audio shows a small player on Home (play or pause, elapsed time and a thin progress bar). Deleting a note deletes its audio, and **Clear all history** (or clearing from the menu bar) deletes all the audio. Cancelled dictations and recordings with no speech save nothing, and notes from before this feature have no player.

Copy in the history goes through the main process, so it works even when the window is not the focused one. The window never takes focus by itself: after a dictation the text is pasted into the app you were using. Minimizing the window keeps the Dock icon, and **Open dotanote** in the menu bar (or a click on the Dock icon) restores it.

### Menu bar app and dictation into any app (desktop)

dotanote lives in the macOS menu bar. The icon shows what it is doing (ready, recording, transcribing, loading the model). Closing the window keeps the app running and hides its Dock icon; open it again from the menu bar item (**Open dotanote**). Quit from the same menu or with `Cmd + Q`. Start it without the window with `pnpm desktop -- --hidden`.

**Auto (default):** hold **Fn** longer than 300 ms to record while it is held and stop on release, or tap it quickly to latch the recording and tap again to stop.

1. Put the cursor where you want the text (TextEdit, a browser form, Slack).
2. Hold **Fn**, speak, release. Or tap **Fn**, speak, tap **Fn** again.
3. The text is transcribed on your Mac, saved to the history and pasted at the cursor. Your clipboard is put back as it was.

Press **Esc** while recording to cancel: the audio is discarded and nothing is pasted. Esc is only taken from other apps while a recording is in progress.

**Shortcut behavior** (**Settings > Shortcuts**, Fn only). A mode that was saved before keeps working as chosen; only a missing value becomes Auto.

| Mode                                  | Hold Fn longer than 300 ms         | Tap Fn (under 300 ms)                                     |
| ------------------------------------- | ---------------------------------- | --------------------------------------------------------- |
| Auto (hold to record or tap to toggle) | Records while held, stops on release | Starts a recording; the next tap stops it                |
| Hold                                  | Records while held, stops on release | Ignored: the recording it started is discarded            |
| Toggle                                | Starts a recording on release; the next press stops it, however long | Starts a recording; the next tap stops it |

| Situation                                   | What happens                                                                              |
| ------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Fn used with another key (Fn+F1, Fn+Delete) | Ignored; in Auto and Hold mode the recording it started is discarded                               |
| Esc while recording                         | Recording discarded, nothing pasted                                                       |
| Cancel in the menu bar menu                 | While recording: like Esc. While transcribing: the text is dropped and nothing is pasted |
| dotanote itself is focused                  | Saved and copied, not pasted                                                              |
| Accessibility not allowed                   | Fn falls back to `Cmd + Shift + Space` (toggle only); the text is copied, not pasted      |
| "Paste into the focused app" turned off     | Saved and copied only                                                                     |
| Nobody spoke and voice detection is on      | Nothing is transcribed or pasted                                                          |
| Another app copies while the paste runs     | Your clipboard is left alone; the dictated text is not removed                            |

**Clipboard:** to paste, dotanote saves every item and format of the clipboard, writes the text, sends `Cmd + V`, waits about 0.6 s and restores the saved content only if the clipboard still holds the dictated text. If it cannot paste (no Accessibility, paste turned off), the text stays in the clipboard instead. The native `pasteboard-helper` keeps every format (files, images, rich text); without it, only text, HTML, RTF and an image come back.

**Menu bar menu:** status line, Cancel (only while recording or transcribing), Copy Last Transcript (disabled until there is one), Open dotanote, Model, Language, voice detection, remove filler words, unload after 5 minutes, show recording pill, Move recording pill…, the last 5 transcriptions (click one to copy it) and Quit.

**Settings** (menu bar or **Settings > Local Model**; they are saved on your Mac):

| Setting                  | What it does                                                                                                                                                                |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Model                    | Which local model transcribes. Others download on first use.                                                                                                                |
| Language                 | Auto-detect, Spanish, English or Catalan. Whisper and Canary models use it (the model reloads when it changes); Parakeet detects the language itself.                       |
| Voice detection (VAD)    | Trims silence with Silero VAD and skips the paste when nobody spoke. The 0.6 MB model downloads on first use, checked against a SHA-256; without it dictation works untrimmed. |
| Remove filler words      | Drops "eh", "ehm", "mmm", "um", "uh", "ah", "hmm" and repeated stutters in Spanish and English. Real words ("este", "pues", "like") stay.                                    |
| Custom words             | One per line. A plain word (`Kubernetes`) fixes its spelling and capitals; `dota note -> dotanote` replaces a phrase. Applied after transcription.                          |
| Unload after 5 min idle  | On by default. Frees the model from memory; the next dictation shows "Loading model" and reloads it.                                                                        |
| Show recording pill      | On by default. A small floating pill (bottom centre by default) shows Recording (with the time and an Esc hint) and Transcribing while you work in another app. It never takes focus. Also in the menu bar menu. |
| Pill position            | Bottom, top, left, centre or right (six places). Hold the pill for half a second, use Move… here or "Move recording pill…" in the menu bar menu: sample pills appear at every position, click one to move the pill there (click anywhere else or press Esc to cancel). |
| Open at login            | Off by default. Starts dotanote hidden in the menu bar when you log in. Works in the installed app only (the repository build would register Electron itself, so it is skipped with a note); the switch follows the real state in System Settings > General > Login Items. |
| Sound feedback           | Off by default. A short soft blip when recording starts and when it stops (nothing on cancel). Played with `afplay` without taking focus. The two files are generated by `node electron/assets/generate-sounds.mjs`. |
| History                  | The full history stays in the window; the menu bar keeps the last 5 transcriptions in memory only. Audio is never stored.                                                    |
| Clear all history        | Menu bar > **Clear all history…** or Settings > General > **Clear all history**. Asks first, then deletes every transcription (pinned ones too) from the window and the menu bar. It cannot be undone; settings, custom words, models and the clipboard stay as they are. |

Change the shortcut, or go back to a key combination, in **Settings > Shortcuts**. If macOS also reacts to Fn (emoji picker, input source, its own dictation), set System Settings > Keyboard > "Press fn key to" to **Do Nothing**.

The Fn key and the clipboard are read by two small Swift helpers (`electron/native/fn-key-monitor.swift`, `electron/native/pasteboard-helper.swift`). `pnpm desktop` compiles them with `swiftc` from the Xcode Command Line Tools; without them the app uses the key combination and a text-only clipboard restore. The menu bar icons are generated by `node electron/assets/generate-tray-icons.mjs`. The app icon (`icon.svg` is the readable source; `icon.icns` and `icon.png` are committed) is generated by `node electron/assets/generate-app-icon.mjs`, which needs macOS for `iconutil`.

### Install the app on your Mac

```bash
pnpm desktop:package
```

This builds the app, signs it and installs it as `~/Applications/dotanote.app` (macOS Intel). Run the same command to rebuild; it quits a running dotanote and replaces only that bundle. The models and settings stay in `~/Library/Application Support/dotanote`, shared with `pnpm desktop`, so nothing is downloaded again.

- **Signing:** the first run creates a self-signed certificate called "dotanote Local Signing" in your login keychain (`tools/package/create-signing-identity.sh`). Every build is signed with it, so macOS keeps your permissions across rebuilds. If it cannot be used, the app is signed ad hoc and macOS asks for the permissions again after each rebuild.
- **First launch:** open dotanote from `~/Applications`. Allow **dotanote** (not Electron) for Microphone and for Accessibility in System Settings > Privacy & Security, then restart the app. Files in protected folders such as Documents may be unreadable to the app until you allow it there.
- **One at a time:** do not run `pnpm desktop` and the installed app together; both use the same settings folder and only one instance may run.

### Keyboard shortcuts

Shortcuts work while the dotanote window is focused. Every shortcut can be changed in Settings → Shortcuts; the change applies right away and is remembered.

| Shortcut                               | Action                               |
| -------------------------------------- | ------------------------------------ |
| `Ctrl + Space`                         | Start or stop recording              |
| `Option + Z` (macOS) / `Alt + Z` (others) | Push-to-talk (hold to record)     |
| `Cmd/Ctrl + J`                         | Toggle sidebar                       |
| `Cmd/Ctrl + L`                         | Toggle stats dashboard               |
| `Cmd/Ctrl + K`                         | Focus mode (hide all panels)         |
| `Cmd/Ctrl + P` or `Cmd/Ctrl + ,`       | Open or close General settings       |
| `Cmd/Ctrl + N`                         | Open or close Magic Formats settings |

### Settings

Every setting takes effect right away and is remembered between sessions.

**General**

| Setting | What it does |
| --- | --- |
| Default Dictation Language | The language the recording capsule starts with. Changing the language in the capsule lasts for the current session only. |
| Auto-Export Format | Exports every new transcript (recording or upload) automatically. The desktop app saves Markdown, plain text or PDF files in `Documents/dotanote` and never overwrites an earlier file; the web app downloads Markdown or plain text. A failed export shows an error and keeps the transcript. |
| Show UI Hints | Shows or hides hover hints and tooltips. Buttons keep their accessible names either way. |
| Sidebar visible by default | Whether the sidebar is open when the app starts. Toggling it during a session does not change this default. |
| Dashboard visible by default | Whether the stats dashboard is open when the app starts. |

**Audio**

| Setting | What it does |
| --- | --- |
| Input Device | The microphone dotanote records from. |
| Output Device | The speaker that plays Audio Monitoring. If it is unplugged, the default speaker is used and a warning is shown. |
| Noise Suppression / Automatic Gain Control | Browser audio processing applied to the microphone. |
| Voice Detection Sensitivity | A recording whose input level never reaches the speech threshold is discarded with "No clear speech was detected." and is not sent to any engine. Higher sensitivity accepts quieter speech. |
| Audio Monitoring | Plays your microphone back while you record. |

### Screenshots

The desktop window, with sample data:

| Dictionary | General settings |
| --- | --- |
| ![Dictionary with custom words and replacements](docs/screenshots/dictionary.png) | ![General settings](docs/screenshots/settings-general.png) |
| **Models** | **Advanced** |
| ![Local speech models: active, installed and available](docs/screenshots/models.png) | ![Advanced settings](docs/screenshots/advanced.png) |

The floating pill while recording and while transcribing:

![Recording pill](docs/screenshots/pill-recording.png) ![Transcribing pill](docs/screenshots/pill-transcribing.png)

To capture them again: `./node_modules/.bin/vite build`, then `./node_modules/.bin/electron tools/screenshots/capture.mjs`.

---

## How it works

```text
Microphone ─► recording ─► TranscriptionEngine ─► history + clipboard
                              │                         │
                              │                         └─► Magic Format (EnhancementProvider, optional)
                              ├─ desktop: Parakeet on-device ─► Groq ─► Gemini
                              └─ web:     Groq ─► Gemini
```

Two contracts keep speech-to-text and rewriting apart (`src/types.ts`):

| Contract              | Does                       | Implemented by                                |
| --------------------- | -------------------------- | --------------------------------------------- |
| `TranscriptionEngine` | voice → text               | `DesktopParakeetEngine`, Groq, Gemini         |
| `EnhancementProvider` | text → text (Magic Format) | Anthropic → Qwen → Gemini → Groq → OpenRouter |

`AIOrchestrator` tries each engine or provider in order and returns the first success. Only providers with a key entered in Settings take part.

**On-device path (desktop):** the renderer decodes the recording and resamples it to 16 kHz mono with an anti-aliasing filter (`src/lib/audio.ts`), then sends the samples over IPC to the Electron main process. The main process keeps one `sherpa-onnx` recognizer in memory (4 threads). If the model is not ready yet, the cloud engines take over.

**Electron security:** context isolation, sandbox and no Node.js in the renderer. The page only reaches the main process through the small `window.dotanoteDesktop` bridge; navigation and new windows are blocked, and only the app's own page may use the microphone.

---

## Development

| Command                                         | What it does                                                   |
| ----------------------------------------------- | -------------------------------------------------------------- |
| `pnpm dev` / `pnpm build` / `pnpm preview`      | Web: dev server, production build, preview                     |
| `pnpm desktop`                                  | Build, then open the desktop app                               |
| `pnpm desktop:dev`                              | Desktop app with hot reload                                    |
| `pnpm desktop:smoke <wav>`                      | Transcribe a WAV through the real main-process path, no window |
| `pnpm desktop:package`                          | Build, sign and install `~/Applications/dotanote.app`          |
| `pnpm test` / `pnpm test:watch`                 | Vitest suite (`src/test/`)                                     |
| `pnpm type-check` / `pnpm lint` / `pnpm format` | TypeScript, ESLint, Prettier                                   |

Desktop environment variables:

| Variable                  | Purpose                                                                                                                   |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `DOTANOTE_MODEL_DIR`      | Use an existing model folder instead of downloading one.                                                                  |
| `DOTANOTE_DEV_SERVER_URL` | Dev server for `pnpm desktop:dev` (default `http://127.0.0.1:3000`).                                                      |
| `DOTANOTE_MODEL_URL`      | Development only: download the model archive (`.tar.bz2`) from another URL, e.g. a local server, to test the first start. |

Production builds (web and desktop) ship a Content Security Policy defined in `vite.csp.ts`: only the bundled scripts run, and the page can only connect to the cloud providers dotanote calls. A new provider host must be added to `CLOUD_API_ORIGINS`; `src/test/csp.test.ts` fails until it is. The dev server runs without the policy because React Fast Refresh injects an inline script.

Stack: TypeScript, React 19, Vite 6, Tailwind CSS 4, Electron, `sherpa-onnx-node`, Vitest + Testing Library, ESLint, Prettier.

### Project structure

```text
src/
├── App.tsx                # App state and UI coordination
├── types.ts               # Shared contracts
├── components/            # UI
├── lib/                   # History, settings, dictionary, formats, audio resampling
├── services/
│   ├── AIOrchestrator.ts  # Engine order and fallback
│   ├── engines/           # On-device engine and desktop bridge
│   ├── providers/         # Cloud providers
│   └── transcription.ts   # Unused Web Speech API wrapper (to be removed, task 4.7)
└── test/
electron/                  # Main process: window, IPC, model download and loading
odd/tasks/                 # Feature plans: specs, tasks, decision log
tools/openproject/         # Syncs the plans into OpenProject
spikes/desktop-macos/      # Throwaway spike: measurements and the first prototype
```

---

## License

Copyright © Sebastian Lopez. All rights reserved. The source is shared by invitation for review only; no license to use, copy, modify, or distribute it is granted.

The on-device model is NVIDIA Parakeet TDT 0.6B v3 (CC-BY-4.0). `sherpa-onnx` is Apache-2.0.

### Speech model licenses

The local speech models are third-party works, downloaded at runtime and never bundled in this repository. Settings → Local Model shows each model's attribution and a link to its license:

| Model | License | Attribution |
| --- | --- | --- |
| NVIDIA Parakeet TDT 0.6B v3 (int8) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | NVIDIA Parakeet TDT 0.6B v3 (nvidia/parakeet-tdt-0.6b-v3) |
| Moondream Parakeet Ultra (int8) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | NVIDIA Parakeet TDT 0.6B v3 fine-tuned by Moondream (moondream/parakeet-ultra), converted to int8 by tpmaerk |
| NVIDIA Nemotron 3.5 ASR Streaming 0.6B (int8) | [OpenMDW-1.1](https://openmdw.ai/license/1-1/) | NVIDIA Nemotron 3.5 ASR Streaming 0.6B (nvidia/nemotron-3.5-asr-streaming-0.6b) |
