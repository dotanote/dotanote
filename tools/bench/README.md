# Bench CLI

`bin/bench` transcribes WAV files with every installed local model (the app's own sherpa-onnx adapter) and prints a table of time, real-time factor (RTF), peak RAM and word error rate (WER). It is separate from `pnpm bench:fleurs`, which scores the FLEURS dataset ([tools/benchmark](../benchmark/README.md)).

```sh
bin/bench                                  # every samples/*.wav with every installed model
bin/bench my.wav other.wav                 # specific files
bin/bench --models parakeet-ultra-int8,whisper-small   # id or unambiguous prefix
bin/bench --lang ca my.wav                 # es | en | ca | auto
bin/bench --list                           # models: installed, size, languages
bin/bench --json                           # JSON instead of the table
bin/bench --download all                   # or id,id: download missing models into models/
bin/bench --record --name es-mine          # record the microphone, then bench it
bin/bench --help
```

## Output

One row per model and file (file, model, language, audio s, process s, RTF, peak RAM MiB, WER, note), then one transcript line per row. RTF above 0.5 is marked `slow`; a failed row is marked `FAILED`. Results are also saved to `bench/results/bench-<timestamp>.json` (git-ignored).

- **Language:** `--lang`, else the file name prefix (`es-`, `en-`, `ca-`), else `auto`. A model that does not list the language (Parakeet with Catalan) is skipped for that file and reported on stderr. Canary cannot detect the language: `auto` means English.
- **WER:** needs a `.txt` with the same name as the WAV; otherwise the column shows `-`. Text is normalized like the FLEURS bench (`tools/benchmark/score.mjs`).
- **Audio:** anything that is not 16 kHz mono 16-bit WAV is converted with ffmpeg into a temp folder; the original is untouched.
- **Memory and timing:** each model runs in its own process, so peak RAM is that model's own. One untimed decode precedes the timed one.

## Models

Looked up in `models/` of the repository, then in `~/Library/Application Support/dotanote/models/` (read only). `--download` writes only to `models/`, checks every file against the catalog SHA-256 and tries each model three times before skipping it. `DOTANOTE_BENCH_MODEL_ROOTS` (colon-separated folders) replaces both lookup folders, for tests.

## Recording

`--record` records the default microphone with ffmpeg (16 kHz mono) into `samples/<name>.wav` (default name `rec-<timestamp>`), then benches it. Stop with Enter, or pass `--seconds N` (1 to 600; required when stdin is not a terminal). A failed recording never replaces an existing sample, and its `.txt` stays. `--seconds` and `--name` only work with `--record`, which cannot be combined with WAV files.

The first time, macOS asks the terminal app for microphone access; if it is denied the command exits 5. This path has no automated test beyond the ffmpeg arguments and the exit code. Manual check: `bin/bench --record --seconds 3 --name es-test`, speak, and expect a row for `es-test.wav`.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | ok |
| 2 | bad arguments or usage |
| 3 | no installed model, or an input file is missing or unreadable (also: a requested model could not be downloaded) |
| 4 | at least one transcription failed (the other rows are still printed) |
| 5 | recording failed |

Errors go to stderr as one line starting with `bench:`.
