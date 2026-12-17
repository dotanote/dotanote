# Dictation benchmark

Measures the three local models (Parakeet TDT 0.6B v3, Parakeet Ultra, Nemotron 3.5 Streaming) on real speech with reference transcripts. It loads them through the app's own `electron/recognizer.cjs` and `electron/model-catalog.cjs` from the installed models folder (`~/Library/Application Support/dotanote/models/`, read only).

## What it measures

Per model and language: WER and CER (pooled over the clips), mean decode time and real-time factor (decode time over audio time). Per model: load time, RSS after load and peak RSS. The three worst clips per model are listed with reference and hypothesis.

One text normalizer (`score.mjs`) serves every model: Unicode NFKC, lowercase, punctuation removed, whitespace collapsed, accents kept. Each model runs in its own process, so only one is in memory and each peak RSS is its own. One untimed decode precedes the timed clips. Nemotron receives the clip's language (`es`, `en`, `fr`) on every stream; the Parakeet adapters have no language option.

## Dataset

Google FLEURS, test split, `es_419`, `en_us` and `fr_fr`: the first 20 rows of each `test.tsv` in published order (no selection). License CC BY 4.0. Source: `https://huggingface.co/datasets/google/fleurs`, no account needed. The first rows repeat the same sentence read by several speakers, so the 20 clips hold 7 (es), 10 (en) and 10 (fr) distinct sentences.

The data is untrusted: it lives in `bench/data/fleurs-test/` (git-ignored), nothing from it is executed, and ffmpeg converts it to 16 kHz mono WAV.

## Run

```sh
node tools/benchmark/prepare-dataset.mjs        # once; needs curl, tar and ffmpeg
pnpm bench                                       # all models, all languages
node tools/benchmark/run.mjs --models parakeet-ultra-int8 --langs es,fr --limit 5
```

Results go to `bench/results/<timestamp>.json` (every transcript and metric) and `.md` (the summary table); both are git-ignored.

## Known limits

- Read, studio-quality prompts, not your microphone, room noise or dictation style.
- No accent selection beyond what FLEURS contains; no product names or technical terms (the dictionary problem is not measured here).
- Twenty clips per language is a small sample; differences of a few points are noise.
- Numbers and proper names dominate the errors (references spell numbers out in some clips and use digits in others).
- Timings come from one machine and one run; other load on the machine changes them.
