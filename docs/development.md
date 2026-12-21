# Building and contributing

## Status

| Area | State |
| --- | --- |
| Desktop app, macOS Intel, on-device transcription | Works; installs as `dotanote.app` |
| Fn dictation, paste into other apps, recording pill | Built; manual check on macOS in progress |
| Statistics panel, export, Transcript page (audio files), window shortcuts | Built; manual check in the app pending |
| Web app with cloud transcription (your own key) | Works |
| Windows right Alt helper | Written and unit tested; never run on Windows |
| Apple Silicon, Windows packaging | Planned |

## Build from source

**Prerequisites**

- macOS on **Intel (x86_64) only for now**. Apple Silicon is not supported yet.
- Node 24 (see `.node-version`) and pnpm 12.6.0 through Corepack: `corepack enable`.
- Xcode Command Line Tools: `xcode-select --install` (`swiftc` builds the Fn and clipboard helpers).
- Optional, Windows helper: Go 1.21 or newer. `pnpm desktop` on Windows builds `electron/native/bin/rightalt-monitor.exe` from `electron/native/win/rightalt-monitor` (standard library only); without Go it skips the build and dictation uses Ctrl + Shift + Space. To check the helper from any OS, run `go test ./...` in that folder and `GOOS=windows GOARCH=amd64 go build` (or `arm64`). The right Alt helper has not been run on a real Windows machine yet, and there is no Windows installer target.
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

## Publish a beta

The beta is signed ad hoc, without an Apple Developer ID. So macOS blocks the first launch until the user allows it, the Microphone and Accessibility grants stop working after every update (Accessibility can still look allowed), and there are no automatic updates.

1. Set `version` in `package.json` (for example `0.2.0`).
2. On an Intel Mac, run `pnpm desktop:release`. It builds `release/dotanote-<version>-x64.dmg` and prints its SHA-256. Nothing is installed on your Mac.
3. Test it in a new macOS user account, or first delete `~/Applications/dotanote.app` (installed by `pnpm desktop:package`) and remove dotanote from Accessibility. Both copies share the bundle ID but not the signature, so macOS applies the old grant to the wrong one and Fn does nothing. Then open the `.dmg`, drag dotanote to Applications, open it, allow it, grant the permissions, let the model download, and dictate into another app.
4. Tag the commit `v<version>` and create a GitHub Release for that tag, marked as a pre-release. Attach the `.dmg` and paste the SHA-256 and the notes below.

Release notes for users:

```markdown
Beta for Intel Macs. Apple Silicon and Windows are planned.

1. Open the .dmg and drag dotanote to Applications.
2. Open dotanote. macOS blocks it because the app is not signed by Apple.
3. Go to System Settings > Privacy & Security and click Open Anyway.
4. Allow Microphone and Accessibility when asked.

Updates are manual: download the new .dmg and replace the app.

After an update, Accessibility can show dotanote as allowed while Fn does
nothing. Go to System Settings > Privacy & Security > Accessibility, select
dotanote, click the minus button, then open dotanote and allow it again.
```

## Commands

| Command | What it does |
| --- | --- |
| `pnpm desktop` | Build, then open the desktop app from the repository |
| `pnpm desktop:dev` | Desktop app with hot reload (needs `pnpm dev` running) |
| `pnpm desktop:smoke <wav>` | Transcribe a WAV through the real main-process path, no window |
| `pnpm desktop:package` | Build, sign and install `~/Applications/dotanote.app` |
| `pnpm desktop:release` | Build the beta installer `release/dotanote-<version>-x64.dmg`, signed ad hoc |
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
