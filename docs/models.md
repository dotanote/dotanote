# Models and benchmark

## FLEURS (300 clips)

`pnpm bench:fleurs` scores every model of the app catalog on real read speech with reference transcripts: the first 100 clips of the Google FLEURS test split in Spanish (`es_419`), English (`en_us`) and French (`fr_fr`), in published order, 52 minutes of audio. The models load through the app's own `electron/recognizer.cjs`, each in its own process, and each language gets its own recognizer created with the clip's language, as the app does with the language chosen in Settings (the Parakeet models ignore it). WER and CER are pooled over the clips after one normalizer (lowercase, punctuation removed, accents kept). Intel i7-9750H, CPU only, 2026-12-23.

| Model | WER es | WER en | WER fr | WER all | CER all | Mean decode (s) | RTF |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Parakeet TDT 0.6B v3 (default) | 3.6 % | 6.8 % | 6.5 % | 5.6 % | 2.5 % | 0.88 | 0.084 |
| Parakeet Ultra | 3.2 % | 5.8 % | 7.6 % | 5.6 % | 2.5 % | 0.90 | 0.087 |
| Canary 180M Flash | 4.9 % | 8.1 % | 7.7 % | 6.9 % | 3.9 % | 1.46 | 0.140 |
| Nemotron Streaming 3.5 | 5.6 % | 15.7 % | 12.5 % | 11.1 % | 5.8 % | 2.74 | 0.264 |
| Whisper Small | 5.6 % | 6.6 % | 14.5 % | 9.2 % | 3.8 % | 5.86 | 0.563 |
| Whisper Large v3 Turbo | 9.6 % | 8.4 % | 7.8 % | 8.6 % | 5.6 % | 7.10 | 0.681 |
| Whisper Medium | 3.9 % | 5.5 % | 8.0 % | 5.9 % | 2.6 % | 21.36 | 2.051 |

No clip failed and no transcript came out empty. What stands out:

- Parakeet TDT v3 and Parakeet Ultra tie on accuracy and are the fastest; Ultra is better in Spanish and English, v3 in French.
- Whisper Medium is as accurate, but takes about 21 s for a 10 s clip.
- Whisper Large v3 Turbo falls into repetition loops on a few clips ("population population population..."); three clips account for much of its WER.
- Nemotron loses words in English and French; Whisper Small is weak in French.
- Peak memory is not compared here: one process loads a recognizer per language and does not return all the memory in between, which inflates the peak. The RAM column below, from `bin/bench`, loads one model once.
- The two Parakeet models ran in one process and the other five in two later runs the same day; RTF moves a few percent between runs.

Limits: clean read speech, not your microphone, room noise or dictation style; numbers and proper names dominate the errors; FLEURS has several speakers read each sentence, so the 100 clips hold 37 (es), 52 (en) and 50 (fr) distinct sentences. Method, options and dataset: [tools/benchmark/README.md](../tools/benchmark/README.md).

## Dictation samples (`bin/bench`)

`bin/bench` runs each model on the same audio and reports word error rate (WER), real-time factor (RTF, lower is faster) and peak memory. Intel i7-9750H, CPU only, 3 Spanish and 3 English synthetic samples (macOS `say` voices), 2026-12-17:

| Model | WER es | WER en | RTF | Peak RAM (MiB) | Verdict |
| --- | --- | --- | --- | --- | --- |
| Parakeet Ultra | 4.0 % | 6.7 % | 0.077 | 1582 | Best balance |
| Canary 180M Flash | 4.0 % | 0.0 % | 0.113 | 788 | Fast and light; no Catalan |
| Parakeet TDT 0.6B v3 | 4.0 % | 9.5 % | 0.113 | 1595 | Good (default) |
| Nemotron Streaming 3.5 | 8.2 % | 8.6 % | 0.250 | 1595 | Drops the first word |
| Whisper Small | 2.0 % | 6.7 % | 0.470 | 1682 | Borderline; useful for Catalan |
| Whisper Large v3 Turbo | 4.0 % | 6.7 % | 0.878 | 2445 | Too slow without a GPU |
| Whisper Medium | 2.1 % | 6.7 % | 1.909 | 3089 | Too slow (2× real time) |

With six short samples, differences of a few points are noise; rerun it on your own voice with `bin/bench --record`.

```bash
bin/bench --download all    # models missing from models/ (SHA-256 checked)
bin/bench                   # every samples/*.wav with every installed model
bin/bench --record --name es-mine
```

Options, output and exit codes: [tools/bench/README.md](../tools/bench/README.md).

## Licenses

`sherpa-onnx` is Apache-2.0. The speech models are third-party works, downloaded at runtime and never bundled here; Settings > About lists each one's attribution and license.

| Model | License |
| --- | --- |
| NVIDIA Parakeet TDT 0.6B v3 (int8); Moondream Parakeet Ultra (int8); NVIDIA Canary 180M Flash (int8) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| NVIDIA Nemotron 3.5 ASR Streaming 0.6B (int8) | [OpenMDW-1.1](https://openmdw.ai/license/1-1/) |
| OpenAI Whisper Small, Medium and Large v3 Turbo (int8) | [MIT](https://opensource.org/license/mit) |
