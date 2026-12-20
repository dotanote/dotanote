# Models and benchmark

`bin/bench` runs each model on the same audio and reports word error rate (WER), real-time factor (RTF, lower is faster) and peak memory. Intel i7-9750H, CPU only, 3 Spanish and 3 English samples:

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

Options, output and exit codes: [tools/bench/README.md](../tools/bench/README.md). The larger FLEURS benchmark (`pnpm bench:fleurs`) is in [tools/benchmark/README.md](../tools/benchmark/README.md).

## Licenses

`sherpa-onnx` is Apache-2.0. The speech models are third-party works, downloaded at runtime and never bundled here; Settings > About lists each one's attribution and license.

| Model | License |
| --- | --- |
| NVIDIA Parakeet TDT 0.6B v3 (int8); Moondream Parakeet Ultra (int8); NVIDIA Canary 180M Flash (int8) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| NVIDIA Nemotron 3.5 ASR Streaming 0.6B (int8) | [OpenMDW-1.1](https://openmdw.ai/license/1-1/) |
| OpenAI Whisper Small, Medium and Large v3 Turbo (int8) | [MIT](https://opensource.org/license/mit) |
