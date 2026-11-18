# dotanote

Speak instead of typing. dotanote turns your voice into text and keeps every transcript in a history you can copy from. The desktop app runs the speech model on your own computer, so the audio never leaves it.

The app is free: it has no accounts, no subscriptions and no plan tiers. The desktop app transcribes on your own computer; the web app uses the API keys you enter yourself.

![dotanote home view with transcription history and stats dashboard](docs/screenshots/home.png)

_Screenshots use sample data._

> The repository is private. Access is granted by invitation.

---

## At a glance

|                     | Web app                                           | Desktop app (macOS)                                           |
| ------------------- | ------------------------------------------------- | ------------------------------------------------------------- |
| Speech to text      | Cloud: Groq (Whisper), then Gemini — your own key | **On-device**: NVIDIA Parakeet TDT 0.6B v3; cloud as fallback |
| Works offline       | No                                                | Yes                                                           |
| API key needed      | Yes, for any transcription                        | No (only for cloud features)                                  |
| Text rewriting      | Magic Format, cloud LLMs with your own key        | Same                                                          |
| History + clipboard | Yes                                               | Yes                                                           |

## Status

| Area                                                    | State                                        |
| ------------------------------------------------------- | -------------------------------------------- |
| Web app with cloud transcription                        | Works                                        |
| Desktop app on macOS Intel with on-device transcription | Works from the repository (no installer yet) |
| Global hotkey and paste into any app                    | Next (proven in `spikes/desktop-macos/`)     |
| Windows, Apple Silicon, on-device engine on the web     | Planned                                      |

Known issue: the first desktop start takes a few minutes, mostly to unpack the model (about 1–2 minutes after the download).

The full plan, decisions and evidence live in [`odd/tasks/local-voice-dictation.md`](odd/tasks/local-voice-dictation.md).

---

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

**macOS permissions:** the desktop app asks for the Microphone on its first start. Without it, macOS records silence instead of failing, so the app warns you.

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

| Dictionary                                                       | Settings                                           | Magic Formats                                                          |
| ---------------------------------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------- |
| ![Custom vocabulary dictionary](docs/screenshots/dictionary.png) | ![General settings](docs/screenshots/settings.png) | ![Magic Formats settings](docs/screenshots/settings-magic-formats.png) |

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
