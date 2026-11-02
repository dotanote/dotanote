# macOS desktop dictation spike

This throwaway spike answers ODD tasks T2.3–T2.5 on the Intel Mac: it measures the local Parakeet TDT model, verifies sherpa-onnx hotwords, and proves that the native recognizer can run inside Electron's main process.

**Result:** the model is usable locally, but the first load costs about 9–13 seconds and the 31.7-second Spanish clip needs about 15.6–23.7 seconds to transcribe (RTF 0.49–0.75). Hotwords work for this NeMo transducer, but contextual biasing can also perturb unrelated words. Electron loads the native addon successfully. The global shortcut, microphone, clipboard, and paste flow remain manual macOS tests.

## Quick path

From this directory:

```bash
# Regenerate the ignored offline audio fixtures with the installed macOS voice.
bash generate-audio.sh

# T2.3: benchmark 1, 2, 4, and 6 ONNX threads in isolated worker processes.
node bench.mjs

# T2.4: compare modified beam search with and without hotwords.
node hotwords.mjs

# T2.5: prove the sherpa-onnx native addon and transcription path under Electron.
npx electron . --smoke models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/test_wavs/es.wav

# T2.5 interactive prototype. The window is hidden; watch the terminal for status.
npx electron .
```

No native compilation or full Xcode is required. The repository already contains the prebuilt Electron and sherpa-onnx packages, and the extracted model. No Homebrew package or other user install is needed.

## Three models

The Phase 10 spike compares Parakeet v3, Parakeet Ultra, and Nemotron 3.5 Streaming with `sherpa-onnx-node` 2.0.1 on the i7-9750H. Each command starts one child process per run, uses four CPU threads and feature dimension 128, and measures peak RSS without retaining a previously loaded model.

```bash
node bench-models.mjs --model v3 --runs 3
node bench-models.mjs --model ultra --runs 3
node bench-models.mjs --model nemotron --runs 3 --language es
```

The Nemotron run accepts the WAV in 100 ms chunks, calls `inputFinished()`, and decodes until the stream is no longer ready.

| Model | Load s, median [min–max] | Transcription s, median [min–max] | RTF, median [min–max] | Peak RSS MiB, median [min–max] | Runtime MiB |
|---|---:|---:|---:|---:|---:|
| Parakeet v3 | 3.044 [3.030–3.279] | 2.882 [2.829–2.914] | 0.0909 [0.0892–0.0919] | 968.7 [968.3–968.9] | 639.4 |
| Parakeet Ultra | 3.253 [3.176–3.678] | 2.992 [2.976–3.010] | 0.0943 [0.0938–0.0949] | 1083.6 [1082.1–1083.9] | 642.1 |
| Nemotron 3.5 | 2.745 [2.739–2.910] | 8.391 [8.219–8.519] | 0.2645 [0.2591–0.2686] | 826.1 [824.9–826.6] | 664.8 |

Runtime size is the four files loaded by the recognizer: encoder, decoder, joiner, and tokens.

Transcript excerpts:

- v3: “Hola, hoy estamos probando el dictado local de Dotanote. Esta aplicación funciona completamente en el ordenador, sin enviar el audio a ningún servidor. La voz se transforma directamente en texto…”
- Ultra: “Hola, hoy estamos probando el dictado local de Dotanote. Esta aplicación funciona completamente en el ordenador, sin enviar el audio a ningún servidor. La voz se transforma directamente en texto…”
- Nemotron: “hoy estamos probando el dictado local de Dotanote. Esta aplicación funciona completamente en el ordenador, sin enviar el audio a ningún servidor. La voz se transforma directamente en texto y ese texto aparece donde dejaste el cursor…”

The explicit `language=es` stream option works and returns Spanish. Nemotron did not set `is_final` or `is_eof` after EOF on this clip, so the API never reported a time-to-final; draining after the last chunk took 0.001 s median, and the final word was truncated. Its transcript still rendered “Parakeet” as “para que ET” and “sherpa onnx” as “serpa Onks”, so switching models does not remove the product-name problem.

## T2.3 — benchmark evidence

### Environment and method

| Item | Value |
|---|---|
| Machine | macOS on Intel Core i7-9750H, 16 GB RAM |
| Node | v24 |
| Engine | `sherpa-onnx-node` 2.0.1, CPU provider |
| Model | `sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8` |
| Runtime model size | 639.5 MiB apparent / 642.2 MiB allocated on disk (5 files) |
| Full model directory | 640.2 MiB apparent / 642.9 MiB allocated on disk (includes test WAVs) |
| Audio | Four bundled WAVs plus a 31.719 s Spanish WAV, mono 16 kHz |
| Peak RSS | Maximum RSS of an isolated worker for each thread count |

`node bench.mjs` starts one child process per thread count so peak RSS is not contaminated by a previously loaded model. Model load time is the `OfflineRecognizer` constructor. Transcription time covers stream creation, waveform acceptance, and decoding. The first row is a cold-start inference; the run is a single local sample, not a statistical median.

### Summary by thread count

| ONNX threads | Model load (s) | Spanish duration (s) | Spanish transcription (s) | Spanish RTF | Peak RSS (MiB) |
|---:|---:|---:|---:|---:|---:|
| 1 | 10.514 | 31.719 | 23.674 | 0.746 | 1027.8 |
| 2 | 9.620 | 31.719 | 19.695 | 0.621 | 967.1 |
| 4 | 13.022 | 31.719 | 15.572 | 0.491 | 1005.9 |
| 6 | 9.026 | 31.719 | 15.783 | 0.498 | 1042.7 |

### Bundled WAV RTF

| ONNX threads | `de.wav` | `en.wav` | `es.wav` | `fr.wav` |
|---:|---:|---:|---:|---:|
| 1 | 0.959 | 0.829 | 0.722 | 0.705 |
| 2 | 0.782 | 0.839 | 0.965 | 0.942 |
| 4 | 1.139 | 1.242 | 0.755 | 0.697 |
| 6 | 0.750 | 0.658 | 0.674 | 0.767 |

Short clips expose thread-pool and warm-up overhead: 4 threads were slower for `de.wav` and `en.wav`, while 6 threads gave the best short-clip result. The long Spanish clip was nearly tied at 4 and 6 threads. Four threads is a reasonable prototype default; six does not improve the long clip materially and leaves less CPU headroom.

### Spanish transcript

The same transcript was produced at every thread count:

> Hola, hoy estamos probando el dictado local de Dotanote. Esta aplicación funciona completamente en el ordenador, sin enviar el audio a ningún servidor. La voz se transforma directamente en texto y ese texto aparece donde dejaste el cursor. El modelo se llama para que Eti funciona con Serpa Ongs. Esta grabación contiene frases claras para medir la velocidad del reconocimiento. Repetimos Dotanote para comprobar si el contexto puede mejorar la transcripción. Esta función puede ayudar a escribir notas, actualizar tareas y preparar mensajes más rápido. El objetivo es medir la carga, la velocidad y la memoria en este ordenador.

The clip was synthesized offline with the installed macOS Paulina voice. Most of the sentence is accurate, but this model/clip combination rendered “Parakeet” as “para que Eti” and “sherpa onnx” as “Serpa Ongs”. Quality is therefore usable for eyeballing, not a final Spanish accuracy claim.

## T2.4 — hotwords verdict

**Supported for this model, with a quality caveat.**

The model is a transducer, which is the required model family. The official documentation says hotwords require `decoding_method=modified_beam_search`; the default `greedy_search` does not support them. The Node API 2.0.1 also accepts `hotwordsFile`; its per-stream API accepts the same phrases in `createStream(hotwords)`.

Evidence:

- Official hotwords documentation: <https://k2-fsa.github.io/sherpa/onnx/hotwords/index.html>
- Official Node example for a NeMo Parakeet TDT transducer: <https://github.com/k2-fsa/sherpa-onnx/blob/master/nodejs-addon-examples/test_asr_non_streaming_nemo_parakeet_tdt_v2_hotwords.js>
- Local reproducer: `hotwords.txt` plus `node hotwords.mjs`

The local test used `modified_beam_search`, `hotwordsScore: 1.5`, and a BPE vocabulary derived from `tokens.txt`. Both runs used the same recognizer settings except for the hotword file.

```text
plain=El proyecto Dotanote usa Kubernetes, Prometheus, Grafana, PostgresQL y Electron. Repetimos, Dotanote, Cubernetes, Prometheus, Grafana, PostgresQL y Electron.
biased=El proyecto dotanote usa cubernetes, Prometheus, Grafana, PostgresQL y Electron. Repetimos, dotanote, cubernetes, Prometheus, Grafana, PostgresQL y Electron.
exact_changed=true
case_insensitive_changed=true
```

The lowercase hotword changed `Dotanote` to `dotanote`, so the output demonstrably changed. It also changed unrelated `Kubernetes`/`Cubernetes` tokens to `cubernetes`. This matters for D7: hotwords are technically viable, but a dictionary can perturb neighboring output and casing, so they need user-level regression checks before becoming the only dictionary mechanism. Word replacement remains a useful fallback or additional correction layer.

## T2.5 — Electron prototype

### Architecture

1. `globalShortcut` registers `CommandOrControl+Shift+Space` in the Electron main process.
2. The hidden renderer receives the toggle, calls `getUserMedia`, and captures mono Float32 PCM in an `AudioWorklet`.
3. The renderer resamples to 16 kHz with `OfflineAudioContext` when needed and sends an `ArrayBuffer` over IPC.
4. The main process transcribes it with `sherpa-onnx-node` and the same `transcribeSamples` function used by smoke mode.
5. The main process saves the clipboard text, writes the transcript, asks System Events to press Command-V, waits 400 ms, and restores the clipboard text.

The window and Dock icon stay hidden so the focused application can retain focus for pasting. The first transcription loads the model and can take about 7–13 seconds before text appears; later transcriptions do not repeat that load.

### Proven automatically

- The Node benchmark transcribes all bundled WAVs and the Spanish clip.
- `sherpa-onnx-node` 2.0.1 loads inside Electron's main process.
- Electron smoke mode transcribes the bundled Spanish WAV through the same main-process recognizer path:

```text
MODEL_LOADED threads=4 elapsed_ms=7168
SMOKE_OK sherpa_onnx_node=2.0.1 ... elapsed_ms=10306 transcript=No preguntes que puede hacer tu país por ti, pregunta que puedes hacer tú por tu país.
```

- A normal prototype startup loads the renderer and registers the global shortcut:

```text
PROTOTYPE_READY Press Command+Shift+Space to toggle recording
RENDERER_STATUS Idle
GLOBAL_SHORTCUT_REGISTERED accelerator=CommandOrControl+Shift+Space
```

### Manual test: permissions

macOS may attribute the permission request to **Electron** or to the terminal application that launched it. If the prompt identifies another host, grant that host as well.

1. Open **System Settings → Privacy & Security → Microphone**.
2. Enable **Electron** (or the terminal application that launches Electron).
3. Open **System Settings → Privacy & Security → Accessibility**.
4. Enable **Electron** (or that terminal host). Accessibility is required for `System Events` to send Command-V to the focused app.
5. Quit the prototype with Control-C in its terminal and relaunch it after granting permissions.

Input Monitoring is not required for this toggle-only prototype. D6's later push-to-talk/key-up mode would need separate investigation.

### Manual test: TextEdit

1. Run `npx electron .` from this directory and leave the terminal open.
2. Open TextEdit, create a blank document, and click the insertion point.
3. Press **Command+Shift+Space** once. The terminal should log `RENDERER_STATUS Recording (...)`; macOS may show a microphone prompt on the first recording.
4. Speak a short Spanish sentence.
5. Press **Command+Shift+Space** again. The terminal should log `RENDERER_STATUS Transcribing`, then `RENDERER_STATUS Pasted: ...` after recognition.
6. Confirm the text appears at the TextEdit cursor. On the first run, allow about 10 seconds for model load.
7. Copy a distinctive line to the clipboard, repeat the test, and confirm that the original clipboard text is restored after the paste.

### Manual test: browser form

1. Open Chrome or Safari and focus a plain text form field.
2. Repeat the two shortcut presses and speak a sentence.
3. Confirm the transcript is pasted into the browser field at the cursor.
4. Confirm the page does not need to be dotanote and that focus remains in the field during transcription.

Stop the prototype with Control-C in the launch terminal.

## Decision impact

| Decision | Spike evidence |
|---|---|
| D4 — Electron | Supported for this spike: the official prebuilt native addon loads under Electron, and `globalShortcut` registers. Full-Xcode/native-build concerns did not arise. |
| D5 — paste | The intended clipboard → Command-V → restore sequence is implemented but not interactively proven. System Events requires Accessibility. |
| D6 — toggle hotkey | The toggle shortcut registers. It remains key-down-only; push-to-talk is still unproven and may require Input Monitoring. |
| D7 — dictionary | Hotwords work for the NeMo TDT transducer and change output, but can alter casing and unrelated words. Do not rely on them without regression checks; keep word replacement as a fallback/layer. |

## Scope and safety notes

- This is a spike, not production code.
- The model and generated recordings are ignored by Git because they are large or reproducible.
- The prototype does not persist transcripts, expose a settings UI, package an app, or handle multi-channel clipboard formats.
- No network service is used for transcription. The only web access used during the spike was reading official sherpa-onnx documentation.
