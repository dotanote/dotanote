# Bench CLI

`bin/bench` transcribes WAV files with every installed local model (sherpa-onnx, the same adapter the app uses) and prints a plain-text table. It is separate from `pnpm bench`, which scores the FLEURS dataset (`tools/benchmark/`).

```sh
bin/bench                                  # every samples/*.wav with every installed model
bin/bench my.wav other.wav                 # specific files
bin/bench --models parakeet-ultra-int8,whisper-small   # id or unambiguous prefix
bin/bench --lang ca my.wav                 # es | en | ca | auto
bin/bench --list                           # models: installed, size, languages
bin/bench --json                           # machine-readable output
bin/bench --download all                   # download missing models into models/
bin/bench --record --name es-mine          # record the microphone, then bench it
bin/bench --help
```

## Output

One row per model and file: `file, model, lang, audio s, process s, RTF, peak RAM MiB, WER, note`, then one transcript line per row. Rows with RTF above 0.5 are marked `slow`, a failed row is marked `FAILED`. Results are also written to `bench/results/bench-<timestamp>.json` (git-ignored).

- Language: `--lang`, else the file name prefix (`es-`, `en-`, `ca-`), else `auto`. A model that does not list the language (for example Parakeet with Catalan) is skipped for that file and reported on stderr.
- WER: needs a sibling `.txt` with the same name as the WAV; without it the column shows `-`. Text is normalized like the FLEURS bench (`tools/benchmark/score.mjs`).
- Audio that is not 16 kHz mono 16-bit WAV is converted with ffmpeg into a temp folder; the original is untouched.
- Each model runs in its own process, so peak RAM is that model's own peak (the same value on every row of the model). One untimed decode precedes the timed one. Whisper decodes at most 30 s of audio.
- Canary has no language detection: `auto` means English, and Catalan is skipped.

## Models

Looked up in `models/` of the repository first, then in `~/Library/Application Support/dotanote/models/` (read only). `--download` writes only to `models/`, verifies every file against the catalog SHA-256 and tries each model three times before skipping it. `DOTANOTE_BENCH_MODEL_ROOTS` (colon-separated folders) replaces both lookup folders, for tests.

## Recording

`--record` records the default microphone with ffmpeg (avfoundation, 16 kHz mono) into `samples/<name>.wav` and then benches it. Stop with Enter, or use `--seconds N` (required when the input is not a terminal). An existing sample is only replaced when the recording succeeds, and its `.txt` stays.

The first time, macOS asks the terminal app for microphone access. Manual check: run `bin/bench --record --seconds 3 --name es-test`, say a sentence, and expect a table row for `es-test.wav`. If access is denied the command exits 5 and points to System Settings > Privacy & Security > Microphone. This path cannot be tested automatically; the unit tests cover the ffmpeg arguments and the exit code.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | ok |
| 2 | bad arguments or usage |
| 3 | no installed model, or an input file is missing or unreadable (also: a requested model could not be downloaded) |
| 4 | at least one transcription failed (the other rows are still printed) |
| 5 | recording failed |

Errors go to stderr as one line starting with `bench:`.
