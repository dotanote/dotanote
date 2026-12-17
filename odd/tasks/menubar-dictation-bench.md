# Feature: menubar-dictation-bench

Phase 1: a `bench` CLI that transcribes a WAV (or a recording) with every local model and prints a plain-text table. Phase 2: turn the existing Electron desktop app into a menu-bar dictation app (hold to talk, paste without touching the clipboard, minimal settings).
Builds on `odd/tasks/local-voice-dictation.md` (Electron + sherpa-onnx-node 2.0.1, model catalog, Fn helper, paste). Branch `feat/bench-and-menubar`. Read until `## Log`.

## Specs

- **S1** Machine: "Mi Mac: compruébalo tú con `uname -m` y `sysctl -n machdep.cpu.brand_string`. Si es Intel sin GPU, prioriza modelos rápidos en CPU (Parakeet, Canary Flash, Whisper Small) y avisa de cuáles son demasiado lentos." Measured: x86_64, Intel Core i7-9750H, 16 GB, AMD Radeon Pro 5300M (no CUDA; sherpa-onnx runs on CPU).
- **S2** Languages: "Idiomas que necesito: español e inglés. Catalán es un extra."
- **S3** Handy models: "Handy ya tiene modelos descargados en ~/Library/Application Support/com.pais.handy/ . Puedes LEERLOS para no descargarlos de nuevo, pero nunca modifiques ni borres nada ahí." They really sit in `~/.cache/huggingface/hub/models--handy-computer--*` as GGUF (transcribe.cpp format). Read-only, never modified.
- **S4** Models: "Parakeet Ultra, Parakeet TDT 0.6B v3, Whisper Large v3 Turbo, Whisper Small, Whisper Medium, Canary 180M Flash, Canary 1B v2, Cohere Transcribe 2 Nano, Nemotron Streaming 3.5, Voxtral Mini 4B Realtime, Qwen3-ASR 0.6B. Empieza por los 4 primeros; los demás solo si hay tiempo y caben en mi máquina."
- **S5** Bench: "Un script `bench` que: graba o recibe un .wav, lo transcribe con cada modelo y saca una tabla en texto plano: modelo, idioma, segundos de proceso, factor de tiempo real, RAM máxima, y WER si existe transcripción de referencia."
- **S6** Samples: "Crea `samples/` con 3 frases de prueba en español y 3 en inglés (texto de referencia en .txt). Yo grabaré mi voz después con `bench --record`."
- **S7** Exit codes: "Salida legible por terminal y códigos de salida claros (0 ok, distinto de 0 error), porque más adelante lo llamaré desde Telegram."
- **S8** Menu-bar app: "App de barra de menú para macOS: atajo de teclado global (mantener pulsado para hablar), transcribe con el modelo elegido y pega el texto en la app activa sin pisar el portapapeles."
- **S9** Settings: "Ajustes mínimos: modelo, idioma, detección de voz (VAD), quitar muletillas, palabras personalizadas, descargar el modelo de memoria tras 5 minutos, historial de las últimas 5 transcripciones."
- **S10** Stack: "Tú eliges el stack; justifícalo en el informe en 3 líneas."
- **S11** Rules: "No toques nada fuera, salvo leer los modelos de Handy y instalar dependencias." — "Nada de pago, nada de APIs en la nube, nada de sudo, no subas nada a GitHub." — "Haz commit al terminar cada paso con un mensaje claro." — "Si algo falla 3 veces seguidas, anótalo, sáltalo y sigue con lo siguiente."
- **S12** Report: "Al terminar cada fase, actualiza `REPORT.md` con: qué hiciste, qué funciona (con la salida real de un comando de prueba), qué falló, decisiones tomadas y el siguiente paso. Escríbelo en español, corto y directo."
- **S13** Permissions granted (L3): work inside `dotanote`; read Handy models in `~/.cache/huggingface/hub`, the sherpa-onnx models in `~/Library/Application Support/dotanote/models` and the dotanote code; download missing models from HuggingFace; pip only in a venv inside the project. Not granted: brew installs, cloning Handy, using the user's Handy recordings.

- **S14** Shortcut and cancel (L9): "se pueden mantener las dos teclas fn y esc para cancelar pero que fn toggle sea el default y que esc funcione igual"
- **S15** Languages (L9): "si hay idiomas que no podemos manejar podemos sacarlos?" Read as: the language choices offered are only those the selected model handles.

- **S16** Clear history (L10): "Añade una opcion para eliminar todo el historial"
- **S17** Package (L10): "luego empaqueta para tener una app ya en el ordenador" — with a stable self-signed signature so macOS permissions survive rebuilds (proposal the user accepted: "ok").

- **S18** App icon (L13): "Antes de esto podemos añadir un icono basados en el logo y en la web actua?"
- **S19** Recording pill (L14): "el icono de grabando no sale de la app aun como pildora no?" Read as: a floating pill, outside the app window, that shows recording and transcribing (like Handy's overlay).

- **S20** Pill position (L16): "na la pildora puedes verificar permitirle al usuario al haer click prolongado ponerla abajo a la izq y a la der o arriba? con un placeholder de muestra?"

## Decisions

- **D1** Runtime: sherpa-onnx (already in the app) for every model. Whisper Small/Turbo/Medium and Canary 180M Flash use the official sherpa-onnx int8 ONNX exports from HuggingFace (`csukuangfj/*`), pinned by revision and SHA-256. Handy's GGUF files need transcribe.cpp, which would need brew or a clone (not granted): not used.
- **D2** Bench downloads go to `<repo>/models/` (git-ignored). The bench looks there first, then in `~/Library/Application Support/dotanote/models/` (read only).
- **D3** Samples: 3 Spanish + 3 English sentences with `.txt` references; until the user records, the `.wav` files are synthesized with macOS `say` and marked as synthetic in `samples/README.md`.
- **D4** Stack for Phase 2: keep Electron + sherpa-onnx-node and add a Tray; it reuses the catalog, SHA-256 downloads, recognizer adapter, Fn helper and paste already built and tested.
- **D5** Hold to talk: Fn held = record while held; a short tap (< 300 ms, like Handy) keeps the earlier toggle behavior. A setting chooses `hold` (default) or `toggle`.

## Tasks

Format: `- [ ] <id> <task> | <S#> | <route> | commit: <sha or —>`

- [x] T1 Catalog and recognizer: Whisper Small, Whisper Large v3 Turbo, Whisper Medium, Canary 180M Flash (sherpa-onnx int8, pinned), per-model `languages`, `createRecognizer(model, dir, { language })`; plus a `bench --download` path into `models/` | S4, S2, S3 | worker A | commit: 60e023c, 4733d63 (download path)
- [x] T2 `bin/bench` CLI: WAV args, `samples/` default, `--record`, `--models`, `--lang`, plain-text table (model, language, seconds, RTF, peak RAM, WER), help, exit codes, README section | S5, S7 | worker A | commit: 4733d63
- [x] T3 `samples/`: 3 es + 3 en `.txt` references and synthetic `.wav` | S6 | worker A | commit: 4733d63
- [x] T4 Run the bench on the first 4 models, then extras that fit; REPORT.md Phase 1 | S4, S1, S12 | inline | commit: 44c98ee
- [x] T5 Menu-bar app: Tray, hold-to-talk on Fn, paste into the active app and restore the clipboard | S8, D4, D5 | worker B | commit: 9b73bf6, c16e6b0, 808d684, bcdc1af (manual macOS check open)
- [x] T6 Settings: model, language, VAD, filler removal, custom words, unload after 5 min idle, last 5 history entries in the tray | S9, S2 | worker B | commit: 564530a, 0b81752, 808d684, bcdc1af (manual macOS check open)
- [x] T8 Fn toggle as the default shortcut mode; Esc cancels a recording (registered only while recording), next to the existing Fn + other key cancel | S14, D5 | worker | commit: 458bd78
- [x] T9 Language menu and settings list only the languages of the selected model; a stored unsupported language falls back to auto | S15, S2 | worker | commit: 458bd78
- [x] T10 Clear all history: tray item and settings button, with a confirmation; clears the tray recent list and the full stored history | S16 | worker | commit: 3b3eb56, b48e749 (review fixes)
- [x] T11 Package `dotanote.app` (macOS x64): native helpers, sherpa-onnx addon and renderer inside the bundle, stable self-signed signature, `pnpm desktop:package` installs it into ~/Applications | S17 | worker | commit: c5524a0 + build.mjs hardening (next commit)
- [x] T12 App icon from the website logo (icns for the bundle, Dock icon in dev) | S18 | worker | commit: 24e6510
- [x] T13 Floating recording pill: bottom-centre, always on top, never takes focus, shows recording (with Esc hint) and transcribing, hides when idle; setting to turn it off | S19, S14 | worker | commit: c566e69 (manual macOS check open)
- [x] T14 Pill position: long press on the pill (or "Move pill…" in the tray/settings) shows sample placeholder pills at the possible positions (bottom left/centre/right, top left/centre/right); choosing one moves it and persists it; the pill stays non-activating | S20, S19 | worker | commit: next commit (manual focus check open)
- [x] T7 REPORT.md Phase 2, final check | S10, S12 | inline | commit: next commit (REPORT.md Phase 2)

## Log

- **L1** (user, original request, verbatim, 2026-12-17): "Eres el desarrollador de DataNote, mi app personal de dictado por voz para macOS, 100 % local y gratuita. Trabajas de forma autónoma: no me hagas preguntas, toma decisiones razonables y anótalas. Yo reviso al final del día." — full request quoted in S1–S12; "Ademas trabaja en YOLO mode pide todos los permisos que necsites ahora y te dejare en background".
- **L2** (evidence): `~/Documents/work/datanote` does not exist; the session runs in `dotanote`. Handy's `models/` folder is empty; its models are in `~/.cache/huggingface/hub` (Parakeet Ultra Q8_0 and Whisper Large v3 Turbo Q8_0, GGUF). A previous session benchmarked Parakeet v3, Ultra and Nemotron on FLEURS (`tools/benchmark/`, L61 of the earlier document).
- **L3** (user answers): folder "Trabajar dentro de dotanote"; reads: Handy models in ~/.cache/huggingface/hub, sherpa-onnx models of dotanote, dotanote code; installs: HuggingFace downloads, pip in a venv. Brew, cloning Handy and the user's recordings were not selected.
- **L4** (user): "solo por check ya otra sesion habia hecho pruebas. puedes aceder a eso si hace falta".
- **L5** (evidence, Phase 1): `bin/bench` over the 6 synthetic samples, 7 models (bench-2026-12-17T11-51-02, T11-53-05). Mean RTF: Parakeet Ultra 0.077, Canary 180M 0.113, Parakeet v3 0.113, Nemotron 0.250, Whisper Small 0.470, Whisper Turbo 0.878 (slow), Whisper Medium 1.909 (slow). Exit codes checked by hand: 0, 2 (`--bogus`), 3 (missing file). `pnpm test` 1047 passed.
- **L6** (evidence, Phase 2): worker B, `pnpm test` 75 files / 1102 passed, type-check 0, lint 0 errors; `desktop:smoke` SMOKE_OK; Fn, paste and tray not exercised (TCC). Native review of 44c98ee..HEAD stopped with `lens_context_budget_exceeded`; the high-risk clipboard commit 9b73bf6 alone waits for the user's consent.
- **L7** (evidence, verification): gentle-ai-verify passed S8, S9, D5; defects (medium: snapshot left on crash, files 0644; low: stutter collapse of real words, double comma, Fn state after helper exit, overlapping pastes) fixed test-first in bcdc1af. `pnpm test` 75 files / 1118 passed, type-check 0, lint 0 errors; `pnpm desktop:smoke samples/es-01.wav` SMOKE_OK. Native review of 9b73bf6 (worktree in $TMPDIR) waits for the user's consent.
- **L8** (user, 2026-12-17): "Funcionó muy bien,se integra en otras apps directamente. lo unico a trabajar es hacaer mas sencillo el aceso a las cosas." Launch fix 9fd3c27 (open Electron.app via LaunchServices; TCC killed the app when spawned from the terminal).
- **L9** (user, 2026-12-17): "se pueden mantener las dos teclas fn y esc para cancelar pero que fn toggle sea el default y que esc funcione igual" — "si hay idiomas que no podemos manejar podemos sacarlos?" Decision: D5 default changes to toggle (hold stays as an option); Esc cancels only while recording; languages are filtered per model instead of removing Catalan, which Whisper handles.
- **L10** (user, 2026-12-17): "si empaquetamos es facil corregir cosas despues?" (answered: rebuild with one command; sign with a local self-signed certificate so permissions persist) — "ok haz los arreglos. Añade una opcion para eliminar todo el historial y luego empaqueta para tener una app ya en el ordenador".
- **L11** (evidence): T8-T9 458bd78 (1145 tests). T10 3b3eb56: native review approved (advisories R3-001 hidden-window dialog parent, R3-002 echo), verifier PASS on data safety; fixes b48e749 (1189 tests). T11 c5524a0: dotanote.app signed with "dotanote Local Signing" (designated requirement pins the certificate leaf), packaged smoke SMOKE_OK with the installed model; verifier PASS with install-step advisories (atomic replace, wait for quit, fail without helpers) applied in build.mjs. The user declined the native review of c5524a0.
- **L12** (user, 2026-12-17): "puedes hacer push a main?" — chose "Unir main, resolver y abrir un PR"; merge dd571ea; review disabled for this clone by the user; PR #17. Then: "HAzlo tu merge y luego actualiza la app".
- **L13** (user): "Antes de esto podemos añadir un icono basados en el logo y en la web actua?" Logo: dotanote-website/site/favicon.svg (#fdfdfc tile, #7c3aed dot).
- **L14** (user): "hay algo que vi que no funciona aun. el icono de grabando no sale de la app aun como pildora no?" Order chosen: icon, pill, then merge PR #17 and reinstall.
- **L15** (evidence): app icon 24e6510 (1272 tests). Recording pill: separate non-focusable panel window (showInactive only, ignore mouse events, all Spaces), states recording/transcribing, setting showRecordingPill; 1315 tests, type-check 0, lint 0 errors / 98 warnings, smoke SMOKE_OK. Not seen on screen yet.
- **L16** (user): "na la pildora puedes verificar permitirle al usuario al haer click prolongado ponerla abajo a la izq y a la der o arriba? con un placeholder de muestra?" Pill c566e69 pushed to PR #17; the merge waits for this.
- **L17** (evidence): pill chooser — setting pillPosition (6 positions, default bottom-center), long press 500 ms on the pill, tray "Move recording pill…", Preferences Position + Move…; one transparent chooser window with sample pills; drag-release not implemented (click a sample). Real hidden Electron run: front app unchanged; a real mouse click on the panel could not be tested (no post-event access), so focus during a long press while dictating is a manual check. 1466 tests, type-check 0, lint 0 errors / 93 warnings, SMOKE_OK.
