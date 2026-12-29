# Using dotanote

## What it does

- **On-device speech-to-text.** NVIDIA Parakeet TDT 0.6B v3 runs locally through sherpa-onnx, offline, and detects the language on its own. Parakeet Ultra, Nemotron, Whisper and Canary are available in Settings > Models.
- **Dictate into any app.** dotanote lives in the menu bar. Press **Fn**, speak, and the text is pasted at the cursor. Your clipboard is restored afterwards.
- **Clean transcripts.** Silero voice detection trims silence and skips the paste when nobody spoke; filler words are removed; a dictionary fixes names and terms.
- **History with audio.** Every dictation is kept on Home with its audio: one 16 kHz mono WAV per note in `~/Library/Application Support/dotanote/recordings/`. Deleting a note, or **Clear all history**, deletes its audio.
- **Magic Format (optional).** Rewrites a note with an LLM and can translate it to English, Spanish, French or Portuguese. Off by default: turn on **Settings > Advanced > Experimental** and add your own API key.
- **Export.** On Home, the download button next to **Copy** on each note exports that note; **Export all**, next to **Clear all history**, exports every note into one file, newest first, each with its date. Both ask for the format (Markdown, Plain text or PDF) and then open the system Save As dialog, where you choose the folder and the name. Cancelling the dialog saves nothing. A note that has a Magic Format version exports that version. Automatic export of every new transcript exists only in the web app.

## First launch

A five-step assistant asks for your languages, the permissions, a model (recommended, faster or more accurate), a try-out dictation, and whether to open dotanote at login. Settings > About > Run setup again reopens it. The default model downloads once (about 487 MB).

## Permissions

System Settings > Privacy & Security. When you run from the repository, allow **Electron** instead of dotanote.

| Permission | Why |
| --- | --- |
| Microphone | Recording. Without it macOS records silence. |
| Accessibility | Reading the Fn key and pasting into other apps. Without it Fn falls back to `Cmd + Shift + Space` (toggle only) and the text is copied, not pasted. |

If macOS also reacts to Fn (emoji picker, its own dictation), set System Settings > Keyboard > "Press fn key to" to **Do Nothing**.

## Dictate

Put the cursor where the text should go, then use Fn. The text is transcribed on your Mac, saved to Home and pasted; the clipboard is put back as it was (if it still holds the dictated text after about 0.6 s).

| Shortcut behavior (Settings > General) | Hold Fn over 300 ms | Tap Fn |
| --- | --- | --- |
| Auto (default) | Records while held | Starts; the next tap stops |
| Hold | Records while held | Ignored; the recording is discarded |
| Toggle | Starts on release; the next press stops | Starts; the next tap stops |

**From the window.** The microphone button in the bar at the bottom of the window starts and stops a recording, the same as the shortcut, on every page. While you stay in dotanote the text is only saved and copied; if you switch to another app before it is transcribed, it is pasted there. The button is off while the model is missing or loading, and while a recording is transcribed.

**Is it ready?** The bottom bar shows the model and the dictation state: **Ready · Fn** (or your key), **Recording**, **Transcribing**, or **Fn is not active** when the key cannot start a dictation (see [Troubleshooting](#troubleshooting)). It updates on its own when the Fn helper starts or stops. The menu bar icon changes the same way, and the pill only appears while you record or transcribe.

**Esc** cancels a recording: nothing is saved or pasted. Fn used with another key (Fn+F1) is never a dictation. If dotanote itself is focused, or "Paste into the app you are using" is off, the text is saved and copied only. A floating pill shows Recording and Transcribing; hold it for half a second, or use Settings > Advanced > Move, to drag it to one of six positions.

**Windows: right Alt.** On Windows, tap the right Alt key on its own (press and release, with no other key in between) to start dictation, and tap it again to stop. It works the same in every shortcut behavior, because the key cannot be held to talk. Holding it longer than about half a second, or using it with another key, does nothing, so AltGr combinations such as `@`, `#` and `{` on Spanish and Latin layouts keep typing as usual. If the helper is not available, dictation uses Ctrl + Shift + Space. Settings > General > "Use Right Alt" switches back to it after you choose another shortcut. Windows support is not tested yet.

## Transcribe a file

Open **Transcript** in the sidebar and drag an audio file onto the window (or use **Choose file**). It is transcribed on your computer with the active model and becomes a note on Home, with its audio, like a dictation. Nothing is pasted.

- Formats: mp3, wav, m4a, aac, ogg, opus, flac and webm. One file at a time.
- Limit: 10 minutes of audio, the same as the audio kept for a note. A longer file is refused after it is read; a file over 200 MB is refused before.
- Long files are cut into pieces of at most 25 seconds, at the quietest point near the end of each piece, and the pieces are joined into one note. The page shows which part is being transcribed.
- The model must be ready. If it is not, the page says so and nothing is saved. A failed or cancelled transcription saves no note.
- While a dictation is recording or being transcribed the drop zone is off; a file can be dropped again when it ends. Dictation keeps working while a file is being transcribed.
- A file dropped anywhere else in the window is ignored; the window never opens it.

## Window shortcuts

These work only while the dotanote window is focused; they are not global. On macOS the main key is Cmd, on Windows and Linux it is Ctrl.

| Action | Default keys |
| --- | --- |
| Transcribe a file (opens Transcript and the file picker) | Cmd/Ctrl + O |
| Export all (opens Home and the format menu; nothing happens with no notes) | Cmd/Ctrl + E |
| Go to Home | Cmd/Ctrl + 1 |
| Go to Dictionary | Cmd/Ctrl + 2 |
| Go to Settings (General) | Cmd/Ctrl + , |
| Show or hide the sidebar | Cmd/Ctrl + J |
| Show or hide both panels (if either is open it closes both; with both closed it opens both) | Cmd/Ctrl + K |
| Show or hide the statistics panel | Cmd/Ctrl + L |

Both side panels can be closed: the button at the top of each one (or its shortcut, or the shortcut for both at once) folds the sidebar into a thin column of page icons and hides the statistics panel, leaving only a button to bring it back, and the window remembers both choices.

Change them in **Settings > General > Window shortcuts**: click the keys of an action, press the new combination (Esc cancels), and use the reset button next to it to bring the default back. Two actions cannot share keys, every shortcut needs Cmd or Ctrl so typing in a field is never taken, and the editing keys (C, V, X, A, Z, Y) plus Q and W are refused. They are saved in this window's storage, apart from the web app's. They do nothing while the first-run assistant or a dialog is open, or while new keys are being captured. The dictation key shown in General uses the same names: Ctrl and Alt on Windows and Linux, Cmd and Option on macOS.

## Menu bar

The icon shows idle, loading, recording, transcribing, or a key that is not active. Menu: Status, Cancel (while recording or transcribing), Copy Last Transcript, Open dotanote, Model, Language, voice detection, filler words, unload after 5 minutes, recording pill, Move recording pill, Recent transcriptions, Clear all history, Quit. Closing the window keeps the app running in the menu bar.

## Window

Sidebar: Home, Dictionary, Transcript, then a collapsible Settings group.

| Section | Contents |
| --- | --- |
| Home | Transcripts with audio player; copy, pin, delete, clear all; Magic Format when Experimental is on |
| Dictionary | One entry per line: `Kubernetes` fixes spelling, `dota note -> dotanote` replaces a phrase |
| Transcript | Drop an audio file to turn it into a note with its audio |
| General | Shortcut, shortcut behavior, language, paste, sound feedback, permissions |
| Models | Installed and available models: download, use, delete |
| Advanced | Open at login, recording pill and position, unload model, voice detection, filler words, Experimental |
| Help | Frequent questions (Fn, pasting, microphone) and a link to Troubleshooting below |
| About | Version, data folder, Run setup again, credits and model licenses |

## Screenshots

| Home | Export menu of a note |
| --- | --- |
| ![Home: notes with their audio and the statistics panel](assets/screenshots/pages/home.png) | ![Export menu of a note: Markdown, plain text or PDF](assets/screenshots/states/home-export-note.png) |
| **Export all** | **Dictionary** |
| ![Export all menu](assets/screenshots/states/home-export-all.png) | ![Dictionary with custom words and replacements](assets/screenshots/pages/dictionary.png) |
| **Transcript** | **Transcript, while a file is read** |
| ![Transcript page: drop an audio file to transcribe it](assets/screenshots/pages/transcript.png) | ![A dropped file while it is transcribed](assets/screenshots/states/transcript-progress.png) |
| **Transcript, done** | **General settings** |
| ![The file is now a note on Home](assets/screenshots/states/transcript-done.png) | ![General settings with the dictation and window shortcuts](assets/screenshots/pages/settings-general.png) |
| **Changing the shortcut** | **Models** |
| ![The shortcut button waits for the new keys](assets/screenshots/states/settings-shortcut-capture.png) | ![Local speech models: active, installed and available](assets/screenshots/pages/models.png) |
| **Advanced** | **About** |
| ![Advanced settings](assets/screenshots/pages/advanced.png) | ![About: version, credits and model licenses](assets/screenshots/pages/about.png) |
| **Panels closed** | |
| ![Home with the sidebar folded into icons and the statistics hidden](assets/screenshots/states/panels-collapsed.png) | |

The pill while recording and while transcribing:

![Recording pill](assets/screenshots/pill/recording.png) ![Transcribing pill](assets/screenshots/pill/transcribing.png)

The notes are four English bench recordings from `samples/` (synthetic voices) with their audio; the settings are sample data. To capture them again: `pnpm build`, then `./node_modules/.bin/electron tools/screenshots/capture.mjs`. [The index](assets/screenshots/README.md) lists every picture.

## Troubleshooting

Settings > Help answers the same questions in short.

### Fn stopped working after an update or a reinstall

macOS ties the Accessibility permission to the code signature of one build. dotanote has no fixed signature yet, so every new build looks like a different app: the switch in System Settings still looks on, but macOS no longer trusts the app. The Fn helper then stops, dictation falls back to `Cmd + Shift + Space`, and Settings > General says the Fn key is not active.

1. Open System Settings > Privacy & Security > Accessibility (Settings > Help > Open Accessibility goes there).
2. Select dotanote (Electron when you run from the repository) and remove it with the **−** button.
3. Add it again with **+** from the Applications folder and turn it on.
4. Quit dotanote from the menu bar and open it again.

Instead of steps 2 and 3 you can run `tccutil reset Accessibility com.dotanote.desktop`, then reopen dotanote and allow it when macOS asks. To confirm this is the cause, run:

```sh
log show --last 1h --predicate 'process == "tccd" AND eventMessage CONTAINS "com.dotanote.desktop"' | grep "Failed to match existing code requirement"
```

Any line it prints means the permission belongs to an older build.

### Another app also uses Fn

dotanote only listens to Fn; it does not take the key away from other apps. Apps with their own Fn dictation (Claude, for example), macOS dictation and the emoji picker react to the same press, and macOS has no way to tell dotanote which other apps listen to it, so dotanote cannot warn you. If two things start at once:

- change the key in the other app, or
- set System Settings > Keyboard > "Press fn key to" to **Do Nothing** for the macOS actions, or
- choose another key for dotanote in Settings > General > Shortcut (click the keys and press a combination with Cmd, Ctrl or Option).

### The text is copied but not pasted

Pasting needs the Accessibility permission (see above) and "Paste into the app you are using" turned on in Settings > General. When dotanote itself is focused, the text is only saved and copied.

### The recording is silent

Allow dotanote under System Settings > Privacy & Security > Microphone. Without it macOS records silence.

## Privacy

Audio, transcripts, history and settings stay on your Mac. The network is used to download models (GitHub and Hugging Face) and, only if you turn on Experimental and add a key, to send the text of a note to the provider you chose for Magic Format. Dictation never uses the cloud on the desktop.
