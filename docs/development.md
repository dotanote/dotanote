# Building and contributing

## Status

| Area | State |
| --- | --- |
| Desktop app, macOS Intel, on-device transcription | Works; installs as `dotanote.app` |
| Fn dictation, paste into other apps, recording pill | Built; manual check on macOS in progress |
| Web app with cloud transcription (your own key) | Works |
| Apple Silicon, Windows | Planned |

## Build from source

**Prerequisites**

- macOS on **Intel (x86_64) only for now**. Apple Silicon is not supported yet.
- Node 24 (see `.node-version`) and pnpm 12.6.0 through Corepack: `corepack enable`.
- Xcode Command Line Tools: `xcode-select --install` (`swiftc` builds the Fn and clipboard helpers).
- Optional: ffmpeg, for `bin/bench --record` and `pnpm bench:fleurs`.

`pnpm desktop:package` adds a self-signed "dotanote Local Signing" certificate to your login keychain and replaces `~/Applications/dotanote.app`.

```bash
git clone https://github.com/dotanote/dotanote.git
cd dotanote
pnpm install
pnpm desktop:package    # builds, signs and installs ~/Applications/dotanote.app
```

Run the same command to rebuild; it replaces only that bundle. The first run creates a self-signed identity, "dotanote Local Signing" (`tools/package/create-signing-identity.sh`), so macOS keeps your permissions across rebuilds; if it cannot be used, the app is signed ad hoc and macOS asks again after each rebuild. Models and settings live in `~/Library/Application Support/dotanote`, shared with `pnpm desktop`. Do not run both at once.

Then follow [Using dotanote](usage.md) for the first launch and the permissions.

## Commands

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
docs/        Guides and screenshots
```

Stack: TypeScript, React 19, Vite 6, Tailwind CSS 4, Electron, `sherpa-onnx-node`, Vitest, ESLint, Prettier.

## Web app

A browser version that predates the desktop window and is kept as is. Run `pnpm dev` and open `http://localhost:3000`. It transcribes in the cloud with your own Groq or Gemini key, added under Settings > AI Providers and stored in the browser; keys are never read from environment variables, so none ends up in a build. Auto-export downloads Markdown or plain text.
