# Screenshots

Pictures of the desktop app used by the [README](../../../README.md) and [Using dotanote](../../usage.md). They are generated, not edited by hand: change the app or the sample data, then capture them again.

```sh
pnpm build
./node_modules/.bin/electron tools/screenshots/capture.mjs
```

The script ([tools/screenshots/capture.mjs](../../../tools/screenshots/capture.mjs)) draws the real window with sample data, saves every picture at 2x and compresses it without loss with [oxipng](https://github.com/shssoichiro/oxipng) when it is installed (`brew install oxipng`). The notes are four English recordings from [samples/](../../../samples/README.md), each with its audio; the settings are fictional.

## pages/

One picture per page of the window, at the height where the whole page fits.

| File | Shows |
| --- | --- |
| `home.png` | Home: notes with their audio, export buttons and the statistics panel |
| `dictionary.png` | Dictionary: custom words and replacements |
| `transcript.png` | Transcript: the drop zone for an audio file |
| `settings-general.png` | General: dictation shortcut, window shortcuts, language, output, sound, permissions |
| `models.png` | Models: the active, installed and available speech models |
| `advanced.png` | Advanced: voice detection, filler words, the pill and experimental options |
| `about.png` | About: version, credits and model licenses |

## states/

A page while a button is used, at the window's default size.

| File | Shows |
| --- | --- |
| `home-export-note.png` | The export menu of a note: Markdown, plain text or PDF |
| `home-export-all.png` | The Export all menu |
| `settings-shortcut-capture.png` | The dictation shortcut button waiting for new keys |
| `panels-collapsed.png` | Home with the sidebar folded into icons and the statistics hidden |
| `transcript-progress.png` | A dropped file while it is read and transcribed |
| `transcript-done.png` | The file once it is a note on Home |

## pill/

The floating pill on a neutral backdrop.

| File | Shows |
| --- | --- |
| `recording.png` | Recording: language, elapsed time and the voice level |
| `transcribing.png` | Transcribing |

Not captured: the Cloud & Magic Format page (only shown with the experimental options on) and the native Save As dialog.
