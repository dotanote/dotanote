# FLEURS benchmark (`pnpm bench:fleurs`)

Scores the local models on real speech with reference transcripts. It loads them through the app's own `electron/recognizer.cjs` and `electron/model-catalog.cjs` from `~/Library/Application Support/dotanote/models/` (read only). For a quick check on your own audio use [`bin/bench`](../bench/README.md).

## Run

```sh
node tools/benchmark/prepare-dataset.mjs [--count 20]   # once; needs curl, tar and ffmpeg
pnpm bench:fleurs                                          # every model in the catalog, all languages
node tools/benchmark/run.mjs --models parakeet-ultra-int8 --langs es,fr --limit 5
```

Without `--models` it runs every model in the catalog, and the run stops with exit code 1 if one of them is not installed: pass `--models id,id` for the ones you have. `--limit N` keeps the first N clips per language. Results go to `bench/results/<timestamp>.json` (every transcript and metric) and `.md` (summary table); both are git-ignored.

## What it measures

Per model and language: WER and CER (pooled over the clips), mean decode time and RTF. Per model: load time, RSS after load and peak RSS. The three worst clips per model are listed with reference and hypothesis.

One normalizer (`score.mjs`) serves every model: Unicode NFKC, lowercase, punctuation removed, whitespace collapsed, accents kept. Each model runs in its own process, so each peak RSS is its own, and one untimed decode precedes the timed clips. Each language gets its own recognizer, created with the clip's language (`es`, `en`, `fr`) as the app does with the language chosen in Settings: Whisper, Canary and Nemotron use it, the Parakeet transducers ignore it. Without it Canary translates to English and Nemotron decodes everything as Spanish, its catalog default.

## Dataset

Google FLEURS, test split, `es_419`, `en_us` and `fr_fr`: the first N rows of each `test.tsv` in published order (`--count`, 20 by default; the published results use 100), no selection. License CC BY 4.0. Source: `https://huggingface.co/datasets/google/fleurs`, no account needed. Several speakers read each sentence, so 20 clips hold 7 (es), 10 (en) and 10 (fr) distinct sentences, and 100 clips 37, 52 and 50.

The data is untrusted: it lives in `bench/data/fleurs-test/` (git-ignored), nothing from it is executed, and ffmpeg converts it to 16 kHz mono WAV.

## Limits

- Read, studio-quality prompts, not your microphone, room noise or dictation style; no product names or technical terms.
- Even 100 clips per language is a small sample; differences of a point or two are noise.
- Numbers and proper names dominate the errors (references spell numbers out in some clips and use digits in others).
- Timings come from one machine and one run; other load changes them.
