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

One normalizer (`score.mjs`) serves every model: Unicode NFKC, lowercase, punctuation removed, whitespace collapsed, accents kept. Each model runs in its own process, so each peak RSS is its own, and one untimed decode precedes the timed clips. Only Nemotron receives the clip's language (`es`, `en`, `fr`); the other models get no language option.

## Dataset

Google FLEURS, test split, `es_419`, `en_us` and `fr_fr`: the first 20 rows of each `test.tsv` in published order, no selection. License CC BY 4.0. Source: `https://huggingface.co/datasets/google/fleurs`, no account needed. The first rows repeat sentences read by several speakers, so the 20 clips hold 7 (es), 10 (en) and 10 (fr) distinct sentences.

The data is untrusted: it lives in `bench/data/fleurs-test/` (git-ignored), nothing from it is executed, and ffmpeg converts it to 16 kHz mono WAV.

## Limits

- Read, studio-quality prompts, not your microphone, room noise or dictation style; no product names or technical terms.
- Twenty clips per language is a small sample; differences of a few points are noise.
- Numbers and proper names dominate the errors (references spell numbers out in some clips and use digits in others).
- Timings come from one machine and one run; other load changes them.
