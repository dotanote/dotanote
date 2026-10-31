# dotanote

Voice transcription app combining speech-to-text with LLM-powered text enhancement

![TypeScript](https://img.shields.io/badge/TypeScript-5.8-blue)
![React](https://img.shields.io/badge/React-19-61dafb)
![Vite](https://img.shields.io/badge/Vite-6-646cff)
![Tailwind](https://img.shields.io/badge/Tailwind-v4-38bdf8)

![dotanote home view with transcription history and stats dashboard](docs/screenshots/home.png)

_Screenshots use sample transcription history and vocabulary for demonstration._

---

## Features

### Transcription

- **Cloud transcription** — Whisper via Groq or audio transcription with Gemini. Requires your own provider key; no key ships with the app.
- **On-device transcription** — planned (Parakeet via sherpa-onnx), desktop app first. Not available yet.
- **Browser speech recognition** — uses the Web Speech API where supported. This does not guarantee on-device or offline processing.
- **Recording controls** — floating panel with an audio visualizer and language selection.
- **Languages** — English, Spanish, French, Portuguese, and automatic language detection for cloud transcription.

### Text Enhancement (Magic Format)

- **LLM-based rewriting** — turn a transcript into a note, summary, or message.
- **Custom prompts** — define instructions for tone, structure, or wording.
- **Optional auto-copy** — copy transcriptions and enhanced text to the clipboard when enabled.

### Audio Settings

- **Microphone options** — request noise suppression and automatic gain control through browser audio constraints. Support depends on the browser and device.
- **Device selection** — microphone and speaker selection controls in settings.
- **Audio visualizer** — displays audio levels while recording.

### AI Providers

- **Transcription** — Groq and Gemini integrations.
- **Text enhancement** — Anthropic, Qwen, Gemini, Groq, and OpenRouter integrations.
- **Separate contracts** — transcription and text enhancement are independent, so an on-device engine can be added for transcription without changing the cloud rewrite step.
- **Sequential fallback** — tries the next configured provider when a request fails.
- **Model attribution** — records the provider and model returned with a result; enhancement updates this information to the model used for rewriting.

### Keyboard Shortcuts

| Shortcut       | Action                       |
| -------------- | ---------------------------- |
| `Ctrl + Space` | Toggle recording             |
| `Cmd/Ctrl + J` | Toggle sidebar               |
| `Cmd/Ctrl + L` | Toggle stats dashboard       |
| `Cmd/Ctrl + K` | Focus mode (hide all panels) |
| `Alt + Z`      | Push-to-talk                 |

---

## Screenshots

| Dictionary                                                       | Settings                                           |
| ---------------------------------------------------------------- | -------------------------------------------------- |
| ![Custom vocabulary dictionary](docs/screenshots/dictionary.png) | ![General settings](docs/screenshots/settings.png) |

### Magic Formats

![Magic Formats settings with custom AI prompts](docs/screenshots/settings-magic-formats.png)

---

## Tech Stack

| Area        | Technology                     |
| ----------- | ------------------------------ |
| Language    | TypeScript                     |
| UI          | React                          |
| Development | Vite, Node.js, pnpm            |
| Styling     | Tailwind CSS                   |
| Animations  | Motion                         |
| Icons       | lucide-react                   |
| Testing     | Vitest, Testing Library, jsdom |
| Linting     | ESLint                         |
| Formatting  | Prettier                       |

---

## Getting Started

### Prerequisites

- Node.js and pnpm
- A supported browser with microphone access for recording
- An API key for at least one cloud provider to use cloud transcription or text enhancement

### Setup

```bash
git clone https://github.com/Sebastianlopez-dev/dotanote.git
cd dotanote
pnpm install
pnpm dev
```

Open `http://localhost:3000`.

To use cloud providers, enter your keys in **Settings → AI Providers** and turn on Custom API mode. API keys are never read from environment variables: nothing is bundled into the build, so a public deployment never carries your keys.

Cloud providers receive the audio or text submitted to them.

### Available Scripts

| Command           | Description              |
| ----------------- | ------------------------ |
| `pnpm dev`        | Start development server |
| `pnpm build`      | Build the app            |
| `pnpm preview`    | Preview the built app    |
| `pnpm test`       | Run tests                |
| `pnpm test:watch` | Run tests in watch mode  |
| `pnpm lint`       | Run ESLint               |
| `pnpm format`     | Format source files      |
| `pnpm type-check` | Check TypeScript types   |

---

## Testing

Tests live in `src/test/` and use Vitest, Testing Library, and jsdom. They cover error-boundary recovery, settings persistence, transcription history, format selection, and provider fallback.

```bash
# Run tests
pnpm test

# Run a single test file
pnpm exec vitest run src/test/error-boundary.test.tsx

# Watch mode
pnpm test:watch

# Type checking
pnpm type-check
```

---

## Project Structure

```text
src/
├── App.tsx                # App state and UI coordination
├── main.tsx               # Entry point
├── types.ts               # Shared TypeScript interfaces
├── components/            # Recording, transcription, settings, and other UI
├── services/
│   ├── AIOrchestrator.ts  # Provider selection and sequential fallback
│   ├── transcription.ts  # Browser speech recognition wrapper
│   └── providers/         # Provider integrations
├── lib/                   # History, settings, dictionary, and format helpers
└── test/                  # Tests and test setup
```

---

## Architecture

`App.tsx` manages application state and coordinates recording, transcription, and text enhancement. Provider integrations implement two separate contracts:

- **`TranscriptionEngine`** — voice → text. `transcribe(audioBlob, languagePrompt)` returns the text plus the model metadata. The input is an audio `Blob` and the language/dictionary prompt, so every engine — cloud or on-device — is called the same way. Groq (Whisper) and Gemini implement it.
- **`EnhancementProvider`** — text → text. `enhance(text, customPrompt)` rewrites a transcript (Magic Format). Anthropic, Qwen, Gemini, Groq, and OpenRouter implement it.

`AIOrchestrator` keeps one list per contract and builds them from the keys entered in Settings. Their order is defined in its constructor:

- **Transcription:** Groq → Gemini.
- **Enhancement:** Anthropic → Qwen → Gemini → Groq → OpenRouter.

The on-device engine (Parakeet via sherpa-onnx) is **planned, not available yet**: it will implement `TranscriptionEngine` and be tried first, desktop app first — see the plan in `odd/tasks/local-voice-dictation.md`. Until it ships, cloud transcription needs your own key, entered in **Settings → AI Providers** with Custom API mode on; no key is bundled with the app.

For each request, it tries providers in sequence and returns the first successful response. If all configured providers fail, it throws the last error. If none are configured, it reports that no providers are available. This is sequential fallback, not a circuit breaker.

Browser speech recognition uses a separate `LocalTranscriber` wrapper around the Web Speech API. Despite the class name, processing is not guaranteed to happen locally.

---

## License

MIT
