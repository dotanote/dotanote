# dotanote

**Free, offline dictation for your Mac.**

Press fn, speak, and the text appears wherever your cursor is.
The speech model runs on your Mac, so your voice never leaves it.

- **Free**: no account, no subscription.
- **Private**: works offline. Audio and notes stay on your Mac.
- **Simple**: one key, one job.
- **Open source**: MIT licensed.

![dotanote home view: notes with their audio and the statistics panel](docs/assets/screenshots/pages/home.png)

## How it works

1. Put your cursor where the text should go.
2. Press fn and speak.
3. Press fn again, or let go if you were holding it.
4. The text is pasted, and your clipboard is put back.

## Get it

Beta for Intel Macs. Apple Silicon is planned.

1. Download the .dmg from the [latest release](https://github.com/dotanote/dotanote/releases/latest).
2. Open it and drag dotanote to Applications.
3. Open dotanote. macOS blocks it the first time: go to System Settings >
   Privacy & Security and click Open Anyway.
4. Allow Microphone and Accessibility when asked.

After an update, if Fn does nothing: in Privacy & Security > Accessibility,
select dotanote, click −, then open dotanote and allow it again.

To build it yourself, see [docs/development.md](docs/development.md).

## More

- Using dotanote: shortcuts, menu bar, dictionary → [docs/usage.md](docs/usage.md)
- Models and benchmark → [docs/models.md](docs/models.md)
- Building and contributing → [docs/development.md](docs/development.md)

[dotanote.com](https://dotanote.com) · MIT, Copyright (c) 2026 Sebastian Lopez. See [LICENSE](LICENSE).
