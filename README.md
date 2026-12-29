# dotanote

**Free, offline dictation for your Mac.**

Press fn, speak, and the text appears wherever your cursor is.
The speech model runs on your Mac, so your voice never leaves it.

- **Free**: no account, no subscription.
- **Private**: works offline once the model is downloaded. Audio and notes stay on your Mac.
- **Simple**: one key to dictate; everything else is optional.
- **Open source**: MIT licensed.

![dotanote home view: notes with their audio and the statistics panel](docs/assets/screenshots/pages/home.png)

## How it works

1. Put your cursor where the text should go.
2. Press fn and speak.
3. Press fn again, or let go if you were holding it.
4. The text is pasted, and your clipboard is put back.

## Also

- **Transcribe a file**: drop an audio file of up to 10 minutes on the Transcript page; it becomes a note with its audio.
- **Export**: save one note or all of them as Markdown, plain text or PDF.
- **Statistics**: words dictated, time saved, and today and this week, in a side panel you can hide.
- **Magic Format** (optional, off by default): rewrites or translates a note with a cloud model and your own API key. Only then does the text of that note leave your Mac.

## Get it

Beta for Intel Macs. Apple Silicon and Windows are planned.

1. Download the .dmg from the [latest release](https://github.com/dotanote/dotanote/releases/latest).
2. Open it and drag dotanote to Applications.
3. Open dotanote. macOS blocks it the first time: go to System Settings >
   Privacy & Security and click Open Anyway.
4. Allow Microphone and Accessibility when asked.

After an update, if Fn does nothing: in Privacy & Security > Accessibility,
select dotanote, click −, then open dotanote and allow it again.

To build it yourself, see [docs/development.md](docs/development.md).

## Model tests

Every model in the app was scored on 300 clips of [Google FLEURS](https://huggingface.co/datasets/google/fleurs) read speech (100 each in Spanish, English and French) on an Intel i7-9750H, CPU only. WER is the share of words wrong (lower is better); RTF is decode time over audio length (0.1 means 10 s of audio in 1 s).

| Model | WER | RTF |
| --- | --- | --- |
| Parakeet TDT 0.6B v3 (default) | 5.6 % | 0.084 |
| Parakeet Ultra | 5.6 % | 0.087 |
| Whisper Medium | 5.9 % | 2.051 |
| Canary 180M Flash | 6.9 % | 0.140 |
| Whisper Large v3 Turbo | 8.6 % | 0.681 |
| Whisper Small | 9.2 % | 0.563 |
| Nemotron Streaming 3.5 | 11.1 % | 0.264 |

The Parakeet models are the most accurate and the fastest. Per-language results, memory, method and limits: [docs/models.md](docs/models.md).

## More

- Using dotanote: shortcuts, Transcript, export, statistics, menu bar, dictionary → [docs/usage.md](docs/usage.md)
- Something does not work (Fn, pasting, microphone) → [docs/usage.md#troubleshooting](docs/usage.md#troubleshooting)
- Screenshots of every page → [docs/assets/screenshots](docs/assets/screenshots/README.md)
- Models and benchmark → [docs/models.md](docs/models.md)
- Building and contributing → [docs/development.md](docs/development.md)

[dotanote.com](https://dotanote.com) · MIT, Copyright (c) 2026 Sebastian Lopez. See [LICENSE](LICENSE).
