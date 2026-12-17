# Feature: local-voice-dictation

On-device speech-to-text with sherpa-onnx, first as a desktop app on one computer (macOS Intel) with three local models to choose from (Parakeet TDT 0.6B v3, Parakeet Ultra, Nemotron 3.5 Streaming), then a recruiter demo, the local engine on the web, Windows and Apple Silicon, with dictation into the focused field of any app.
Execution order (L30, replaces L13): Phase 0 → 1 → 2 → 3 → 5 (5.1–5.3) → 10 → 11 → 12 → 5 (5.4–5.8) → 9 → 4 → 8 → 6 → 7.
Source of truth for this feature. OpenProject mirrors it via `node tools/openproject/sync.mjs`. Read until `## Log`.

## Specs

- **S1** Local model: "Reemplazar los modelos externos de voz a texto por un modelo que corra completamente en el dispositivo" — "Modelo: NVIDIA Parakeet TDT 0.6B v3 (cuantizado int8, exportado a ONNX)." — "Motor de ejecución: sherpa-onnx, con versiones para escritorio, Android, iOS y web." — "Licencia: CC-BY-4.0 para el modelo (se puede usar comercialmente si se cita a NVIDIA) y Apache-2.0 para sherpa-onnx."
- **S2** Gains: "Privacidad: la voz y los datos no salen del dispositivo." — "Costo cero por uso: no hay API keys ni suscripciones." — "Funciona sin conexión."
- **S3** Platforms: "La app debe servir primero para Windows, navegador y Mac (idealmente para Mac con Intel, que es el que yo tengo; después podemos hacer la integración para chip M). Podemos terminar de desarrollar todo en la web y luego hacer las integraciones a Windows y Mac." — Revised (L12): "No sé si deberíamos cambiar el plan: concentrarnos primero en que funcione en un ordenador y luego escalarla a los demás." — "Me parece perfecto, vamos para adelante con este último plan."
- **S4** Dictation to cursor: "cuando la app esté abierta, la persona pueda apretar una tecla, hablar, y que el texto vaya directamente al campo donde esté puesto el cursor."
- **S5** Keep: "Lo que me gusta de lo que tenemos ahorita es el registro y que podemos usar el portapapeles para copiar cosas que se dijeron antes."
- **S6** Web model question: "No sé si podamos correr el modelo directo en la web para que funcione de una vez cuando alguien lo use ahí."
- **S7** Extra AI: "Para todas las funciones extra de IA (como el magic message y lo demás) creo que se va a necesitar una API."
- **S8** Keys: "Actualmente hay APIs expuestas: vamos a eliminarlas para que no queden filtradas en el código. Dejé una de Google visible para hacer pruebas cuando hice esto para mis profesores en el bootcamp, y es importante que ya no quede expuesta; cada vez que vaya a meter una API, la coloco yo mismo."
- **S9** Non-goals: "El usuario no tiene que llenar bases de datos desde la app, eso es parte de su trabajo." — "no tenemos que hacer los botones más grandes; ahorita me parece que todo está funcional. Primero enfoquémonos en que se pueda integrar bien con Mac, Windows y la web."
- **S11** Demo: "Actualmente tengo un dominio para este proyecto y me gustaría tener una demo para mostrársela a cualquier reclutador y decir: "Mira, esta es la app, funciona así". Tal vez la pueda abrir en un video."
- **S12** Keep the app: "Me da un poco de temor cambiar todo lo que hemos hecho hasta ahora y cambiar el enfoque, porque ya no tendría la app armada" — "me da temor pensar en el mantenimiento."
- **S13** Model status: "Clarifiquemos si es necesario, en esta etapa, poner una pequeña frase que avise cuando el modelo esté cargado. Por ejemplo: primero \"waiting\", de modo \"charging\", y después \"status correct\" o something like that. Pero tú sabes las palabras. Yo solamente estoy dando convenciones, que me den a entender que el modelo ya está listo." — Wording (L20): `Downloading model… N%` → `Loading model…` → `Model ready`; on failure `Model unavailable — using cloud` or `Model unavailable`; dictating while loading uses cloud keys if present, else shows `Model still loading — try again in a few seconds`. Visual (L21): spinner, never a progress bar; percentage text only while downloading on first launch.
- **S10** Tracking: "crear un openproyect para hacer el tracking de como está la app ahora y cuales son los siguientes pasos a seguir" — "Quiero poder presentarlo paso a paso para cuando alguun reclutador me lo pida" — "prefiero tener el ODD + openproyect"
- **S14** Three models: "hay que actualizar el open project, actualizar las tareas que tenemos pendientes y enfocarnos en reconstruir esta nueva forma de pensar para manejar tres modelos. Al menos me gustaría manejar Nemotron y, además, tener el que ya tenemos, pero en versión ultra. Luego creo que vamos a hacer algunos tests de esto." — Read as (L30): Parakeet TDT 0.6B v3 (current), Parakeet Ultra and Nemotron 3.5 ASR Streaming 0.6B.
- **S15** Own benchmark: "Juntá 20 a 30 audios tuyos con su transcripción correcta: español, nombres de producto, ruido, frases largas y cortas." — "Medí WER y latencia con Parakeet int8, Whisper large-v3-turbo (también corre en sherpa-onnx), Groq y Gemini." — "Si Parakeet sale con un WER bajo en tus audios, el modelo ya alcanza y tenés que invertir en latencia y post-procesado. Si no, el mismo benchmark te dice cuál conviene."
- **S16** Post-processing: "Nombres propios: "Parakeet" salió como "para que Eti" y "sherpa onnx" como "Serpa Ongs". Además, el hotword de "dotanote" rompió "Kubernetes". Eso se arregla con post-procesado: un diccionario de reemplazos o un LLM liviano. Cambiar de modelo de voz no lo resuelve." — "El diferencial de Wispr Flow es el post-procesado, no el ASR. Vos ya tenés una base para eso: Magic Format."
- **S17** Learning from other apps: "Handy y VoiceInk tienen el código abierto, así que podés leer cómo lo hacen sin desarmar nada. Y desarmar Wispr Flow te traería un riesgo legal (sus términos) sin ganar información, porque ellos mismos ya publicaron su arquitectura."
- **S18** Code presentation: "si tuvieramos qeu mejorar la presentacion del codigo y retirar emojis y exceso de comentarios esa seria una tarea para ahora o para despues?" — Rule (L31): comments explain only the why the code cannot show; no plan IDs (S#, L#, T#, D#) in code, they go in the commit; every file touched in Phases 10–12 is cleaned in the same change (comments and `any`); one final pass before Phase 9.

- **S19** Free app, no accounts: "Quitar la seccion de test free. La app es de uso gratuito y no vamos a cobrar" — "Quitar la parte de usuarios () con su imagen y todo. No tenemos esa funcionalidad" — "en el punto 2. Yo ya borré las APi expuestas. Cada persona subiría las propias"

- **S20** English UI: "si pasalo a ingles. recuerdame cuantos idiomas tenemos ahora en la ui?" — "pasa a ingles todo"

- **S21** Visible errors: "Que es mejor? documentar este bug y solucionarlo later y empezar ahora la cadena de PRs o solucionarlo y luego la cadena de PRs" — "Listo. Vamos"

- **S22** Landing references: "Capture reference images of the dotanote app so a designer can build its landing page." — "Use sample data only." — "Never show API keys, emails, real names, file paths of the user, or the browser's tabs and address bar. Crop to the app window." — "PNG, retina (2x), the app window at about 1440x900. No device frames, no edits or mock-ups: real UI only." — "Desktop app first; use the web app only for screens the desktop app lacks." — "Save everything to: /Users/adm/Documents/work/dotanote-website/references/app/"

- **S23** Remaining English copy and per-card language: "ok. Me gustaría que las cosas que no cambiaste a ingles, ahora las pases a ingles. Sería posible crear un modificador para que las personas puedan asignarle un idioma a sus tarjetas?" — "selector independiente pero que se vea como el selector actual en la barra de grabacion"

- **S24** Dictation like Typeless/Wispr Flow on this Mac: "ultimamente he visto que hay programas que se lanzan cumpliendo esta funcion y me gustaria ver como puedo avanzar la creacion de mi aplcacion, asi la voy prbando. No la quiero web, la quiero aqui en mi intel 2019 macbook pro" — Chosen next step (L55): "Atajo global + pegar en cualquier app + permisos (5.4–5.6)". — Shortcut change (L56): "cambio de atajo global. en mac fn para iniciar, fn para para"

- **S25** Benchmark set: "y no podemos probar con un cunk de algun dataset  un chunk de 20 en esp 20 en ingles y 20 en frances por ejemplo?" — Chosen (L57): "Solo el dataset 20×3".

## Tasks

Format: `- [ ] <id> <task> | <S#> | <route> | commit: <sha or —>`

### Phase 0: Audit

- [x] 0.1 Locate every external model call (transcribe: Groq, Gemini; enhance: Claude, Qwen, Gemini, Groq, OpenRouter) | S1 | inline | commit: —
- [x] 0.2 Confirm platform (web-only SPA) | S3 | inline | commit: —
- [x] 0.3 Record findings: Web Speech mode is not local and unreachable; dictionary depends on prompts; `VITE_*` keys are inlined in the bundle | S1, S8 | inline | commit: —
- [x] 0.4 Scan working tree and full git history for real keys — none found (only `MY_*` placeholders) | S8 | inline | commit: —

### Phase 1: Remove bundled API keys

- [x] 1.1 User action: revoke or rotate the Google key used for the bootcamp demo in Google Cloud Console | S8 | user | commit: —
- [x] 1.2 Remove `VITE_*_API_KEY` fallbacks from `src/App.tsx` and `src/services/AIOrchestrator.ts`; providers use only keys entered in Settings | S8 | inline | commit: 91b6710
- [x] 1.3 Remove unused `process.env.*_API_KEY` entries from `vite.config.ts` | S8 | inline | commit: 91b6710
- [x] 1.4 Update `.env.example` and README: keys are entered in Settings, never in env files | S8 | inline | commit: 91b6710
- [x] 1.5 Tests: orchestrator registers no cloud provider without a user key, even if env keys exist | S8 | inline | commit: 91b6710
- [x] 1.6 Build check: `pnpm build` with a populated `.env.local`, then `grep` over `dist/` finds no key | S8 | inline | commit: 91b6710

### Phase 2: Spikes and decisions

- [x] 2.1 Record the exact Mac Intel model, CPU and RAM: Intel Core i7-9750H, 16 GB RAM | S3 | inline | commit: —
- [ ] 2.2 S1 spike — Parakeet in the browser on the Mac Intel: `parakeet.js` vs sherpa-onnx WASM (size, load time, memory, 30 s Spanish clip); deferred to Phase 4 (L13) | S1, S6 | spike | commit: —
- [x] 2.3 S2 spike — `sherpa-onnx-node` on macOS Intel (load time, real-time factor, memory); Windows moves to 8.1 | S1, S3 | spike | commit: bc0be18
- [x] 2.4 S3 spike — Hotword support for this model in sherpa-onnx (dictionary) | S1 | spike | commit: bc0be18
- [x] 2.5 S4 spike — Electron prototype on macOS: global hotkey → record → paste into TextEdit and a browser form | S4 | spike | commit: bc0be18
- [ ] 2.6 Close decisions D3–D7 in the Log | S1, S3, S4 | inline | commit: —

### Phase 3: Split transcription from enhancement

- [x] 3.1 Introduce `TranscriptionEngine` and `EnhancementProvider` contracts in `src/types.ts` | S1, S7 | inline | commit: b9ae021
- [x] 3.2 Adapt Groq and Gemini providers to the split contracts | S1, S7 | inline | commit: b9ae021
- [x] 3.3 Update `AIOrchestrator` (behavior unchanged) and `src/test/orchestrator.test.ts` | S1, S7 | inline | commit: b9ae021
- [x] 3.4 Document the new transcription priority (local first, cloud opt-in) in README | S1 | inline | commit: b9ae021

### Phase 4: Local engine on the web (after Phase 9, L13)

- [x] 4.1 16 kHz mono resampler in `src/lib/audio.ts` with unit tests | S1 | inline | commit: 5558fc0
- [ ] 4.2 `WebParakeetEngine` in a Web Worker with model status and progress (runtime per D3) | S1, S6 | inline | commit: —
- [ ] 4.3 Model download and browser caching | S1, S2 | inline | commit: —
- [ ] 4.4 Local engine as default; cloud transcription opt-in in Settings | S1, S2, S7 | inline | commit: —
- [ ] 4.5 Route recordings and uploaded files through the local engine | S1 | inline | commit: —
- [ ] 4.6 Dictionary per D7 | S1 | inline | commit: —
- [ ] 4.7 Remove or relabel the Web Speech mode; fix the "Switch to Local mode" toast | S1, S2 | inline | commit: —
- [ ] 4.8 NVIDIA Parakeet CC-BY-4.0 attribution in Settings | S1 | inline | commit: —

### Phase 5: Desktop app — macOS Intel

- [x] 5.1 Electron shell loading the existing React UI (dev + production builds) | S3 | inline | commit: d53baaf
- [x] 5.2 `DesktopParakeetEngine`: IPC to the main process running `sherpa-onnx-node` | S1, S3 | inline | commit: 9b3aaa9
- [x] 5.3 Model download to the app data folder with progress | S1, S13 | inline | commit: e7f2aec, 126b2d3, f6bafa2, bd3178b
- [ ] 5.4 Global hotkey (toggle) that works while other apps are focused; configurable; Fn tap on macOS (L56) | S4, S24 | workers | commit: a5061fc, 3cec040 + review fixes (manual macOS check open)
- [ ] 5.5 Insert transcribed text at the cursor of the focused app (D5); also save to history and keep clipboard behavior | S4, S5, S24 | workers | commit: a5061fc, 3cec040 + review fixes (manual macOS check open)
- [ ] 5.6 macOS permission onboarding (Microphone, Accessibility) | S3, S4, S24 | workers | commit: a5061fc, 3cec040 + review fixes (manual macOS check open)
- [ ] 5.7 Store user API keys with `safeStorage` | S8 | inline | commit: —
- [ ] 5.8 Packaging: macOS x64 `.dmg` (Windows installer moves to 8.3) | S3 | inline | commit: —

### Phase 10: Three local models (desktop)

- [x] 10.1 Spike — on the i7-9750H with `sherpa-onnx-node` 2.0.1: run Nemotron 3.5 Streaming int8 (`OnlineRecognizer`, Spanish language option) and a Parakeet Ultra int8 conversion (`nemo_transducer`); record load time, RTF and RSS; pick the Ultra source and pin its revision and SHA-256 (L29) | S14 | spike | commit: df3bb06
- [x] 10.2 Model catalog in the main process: id, name, kind (offline or streaming), download URL, pinned revision, SHA-256, size, license | S14 | inline | commit: 324f346
- [x] 10.3 Per-model download, SHA-256 verification (replaces the size-only check, L22) and status; installed models live side by side in the app data folder | S14, S13 | inline | commit: 94c07d5
- [x] 10.4 Recognizer adapter: one interface over `OfflineRecognizer` (Parakeet v3, Ultra) and `OnlineRecognizer` (Nemotron); one active model in memory, switching releases the previous one | S14 | inline | commit: c222456, 1787df7
- [ ] 10.5a Before 10.5, read OpenWhispr's write-up on shipping Nemotron streaming on CPU (sherpa-onnx, live partial text, multilingual model for Spanish) and record in the Log what to reuse for 10.5 and 12.2: https://openwhispr.com/blog/local-streaming-speech-to-text (L56) | S14, S15 | inline | commit: —
- [ ] 10.5 PCM capture in the renderer (AudioWorklet, 16 kHz mono) instead of MediaRecorder webm/opus, with frames sent to the main process while recording (needed by Nemotron) | S14 | inline | commit: —
- [x] 10.6 Model selector in Settings; the history metadata names the model that transcribed each entry | S14, S5 | inline | commit: 0234cc5
- [x] 10.7 Licenses and attribution in Settings: CC BY 4.0 (NVIDIA Parakeet v3, Moondream Parakeet Ultra), OpenMDW-1.1 (Nemotron 3.5) | S14, S1 | inline | commit: 87146e5

### Phase 11: Own benchmark

- [x] 11.1 Evaluation set: 20 Spanish + 20 English + 20 French clips from a public dataset with reference transcripts (replaces the user's own recordings, L57); kept out of git | S15, S25 | inline | commit: next commit (bench tooling); data gitignored
- [x] 11.2 Benchmark script over the real main-process path (`pnpm bench`, plain Node over `electron/recognizer.cjs`, one child process per model): WER and CER with one text normalizer, load time, transcription time p50/p95, RSS, per model | S15 | inline | commit: next commit (bench tooling)
- [ ] 11.3 Run Parakeet v3 int8, Parakeet Ultra, Nemotron 3.5 (560 ms and 1120 ms chunk variants, research entry L56 of 2026-11-18), fluid-speech-pro (CC BY 4.0 Parakeet TDT v3 fine-tune; needs a sherpa-onnx int8 conversion like Ultra; its model card says it was trained and measured on English only, so Spanish is unverified, entry L57 of 2026-11-18) and Whisper large-v3-turbo (sherpa-onnx), plus Groq and Gemini with the user's keys as cloud references | S15, S14 | inline | commit: —
- [ ] 11.4 Record the results in the Log and choose the default model and the next investment (latency or post-processing) | S15 | inline | commit: —

### Phase 12: Latency and post-processing (ordered by the Phase 11 results)

- [ ] 12.1 Run the recognizer in an Electron `utilityProcess`, so decoding no longer blocks the main process | S15 | inline | commit: —
- [ ] 12.2 Decode while recording: Silero VAD (bundled in sherpa-onnx) with pre-roll and pause-aware chunks for the offline models, live partial text for Nemotron | S15, S14 | inline | commit: —
- [ ] 12.3 Replacement dictionary on the local path (D7: replacement first), covering "Parakeet", "sherpa-onnx" and "dotanote" without the hotword regression on "Kubernetes" | S16 | inline | commit: —
- [ ] 12.4 Optional Magic Format pass over local transcripts (cloud key, S7) | S16, S7 | inline | commit: —
- [ ] 12.5 Wire the unused `vadSensitivity` setting to the VAD of 12.2, or remove it | S15 | inline | commit: —

### Phase 9: Recruiter demo

- [ ] 9.0 Code presentation pass before the demo, over files no task has cleaned yet: trim comments to the why, remove plan IDs from code, replace `any` and fix the `no-unsafe-*` lint warnings | S18 | inline | commit: —
- [ ] 9.1 Record a short video: hotkey → speak → text appears in another app (TextEdit, browser form) | S11 | user | commit: —
- [ ] 9.2 Demo page on the project domain: the video, plus the web app in cloud mode (visitor's own keys) | S11, S8 | inline | commit: —
- [x] 9.4 Remove the fictional commercial and account UI: the "Get a free month" button, the "User Name / Pro Plan" profile card, the Settings Account section (profile, Hardware Standard claim, inert Export All Data and Delete Account); rename the sidebar key badge so it reads as where transcription runs, not a plan; Help opens the README; regenerate the README screenshots | S19, S8, S9 | inline | commit: 3090695
- [x] 9.5 Translate the remaining Spanish UI copy to English (upload button and tooltip, empty and processing states, drop zone, error messages, Magic Format help, pin hint, placeholder and alert); the dictation language selector and the default Magic Format prompts stay as they are | S20, S18 | inline | commit: 346fe0c
- [x] 9.6 Show the errors the app already detects (microphone denied, file too large, unsupported format, no clear speech, Magic Format failed, orchestrator not ready): `setError` writes to a discarded state, so today they are silent; surface them through the existing toast | S21, S5, S9 | inline | commit: a6a5f8f
- [x] 9.7 Capture reference images of the app for the landing page designer (01-home-empty to 09-dictionary, optional 10-record-flow.mp4) into the dotanote-website repo; no code change | S22, S11 | inline | commit: — (files in dotanote-website, not committed)
- [x] 9.8 Translate the remaining default Magic Format names/prompts and Web Speech error; preserve customized saved formats | S23, S18 | inline | commit: cbd588b
- [x] 9.9 Independent per-card Magic Format output language (Original, EN, ES, FR, PT), styled like the recording capsule selector; persist choices, retain original text, no call on selection | S23, S5, S7, S8, S9 | inline | commit: 4814c68
- [ ] 9.3 User action: choose the static host for the domain and point DNS to it | S11 | user | commit: —

### Phase 8: Desktop app — Windows

- [ ] 8.1 Spike — `sherpa-onnx-node` on Windows x64 (load time, real-time factor, memory) | S1, S3 | spike | commit: —
- [ ] 8.2 Windows paste (Ctrl+V) and global hotkey; document the UIPI limit (no paste into apps run as administrator) | S3, S4 | inline | commit: —
- [ ] 8.3 Packaging: Windows x64 installer | S3 | inline | commit: —
- [ ] 8.4 Smoke test on a Windows PC | S3 | user | commit: —

### Phase 6: Desktop app — macOS Apple Silicon

- [ ] 6.1 arm64 (or universal) build with the arm64 `sherpa-onnx-node` binary | S3 | inline | commit: —
- [ ] 6.2 Smoke test on an M-series Mac | S3 | user | commit: —

### Phase 7: Hardening and docs

- [ ] 7.1 Offline checks on web and desktop; no outbound requests during local transcription | S2 | inline | commit: —
- [ ] 7.2 Performance check on the Mac Intel and Windows | S3 | user | commit: —
- [ ] 7.3 README: setup, model download, desktop permissions, licenses | S1, S3 | inline | commit: —
- [ ] 7.4 Close the feature: all tasks checked, OpenProject synced | S10 | inline | commit: —

## Log

- **L1** (user, original request, verbatim):

  > Integrar dictado por voz local en la aplicación
  >
  > ### Por qué
  >
  > La aplicación busca que menos personas tengan que escribir a mano en sus tareas diarias. El caso que la motiva es el de una persona con artritis que, por su trabajo, completa bases de datos todos los días. Escribir le causa dolor y fatiga, y hablar no.
  >
  > Hoy la aplicación depende de modelos externos a los que accede con API keys. Esto trae costos por uso, necesita conexión a internet y envía los datos a terceros.
  >
  > ### Qué se propone
  >
  > Reemplazar los modelos externos de voz a texto por un modelo que corra completamente en el dispositivo:
  >
  > - Modelo: NVIDIA Parakeet TDT 0.6B v3 (cuantizado int8, exportado a ONNX).
  > - Motor de ejecución: sherpa-onnx, con versiones para escritorio, Android, iOS y web.
  > - Idiomas: multilingüe, con muy buen rendimiento en español.
  > - Licencia: CC-BY-4.0 para el modelo (se puede usar comercialmente si se cita a NVIDIA) y Apache-2.0 para sherpa-onnx.
  > - Tamaño: unos 640 MB.
  >
  > Ya está probado: el entorno Gentle AI usa este mismo modelo para dictar con la barra espaciadora, y la transcripción en español es de alta calidad.
  >
  > ### Qué se gana
  >
  > - Privacidad: la voz y los datos no salen del dispositivo.
  > - Costo cero por uso: no hay API keys ni suscripciones.
  > - Funciona sin conexión.
  > - Accesibilidad: se escribe mucho menos.
  >
  > ### Preguntas que hay que responder antes de implementar
  >
  > 1. ¿Qué hace hoy la integración externa? Si solo transcribe voz, Parakeet la reemplaza directamente. Si además interpreta el texto para llenar campos de la base de datos, también hará falta un modelo de lenguaje local.
  > 2. ¿En qué plataforma corre la app? Web, escritorio o móvil. Esto define cómo se distribuye un modelo de unos 640 MB.
  > 3. ¿En qué equipo la va a usar? Hay que confirmar que el rendimiento sea aceptable en ese hardware.
  > 4. ¿Cómo se diseña la interfaz para movilidad reducida? Botones grandes, pocos toques, sin gestos finos y la opción de corregir el texto antes de guardarlo.
  >
  > ### Próximo paso
  >
  > Revisar el repositorio para ubicar dónde se llaman hoy los modelos externos y armar un plan de migración por etapas. Primero la transcripción, después el llenado de campos si hace falta.
  >
  > No me interesa terminar la tarea aqui. me interesa tener el plan y crear un openproyect para hacer el tracking de como está la app ahora y cuales son los siguientes pasos a seguir

- **L2** (evidence, audit 2026-10-28):
  - Web-only SPA (React 19 + Vite 6); no Electron/Tauri/Capacitor; `express` dependency unused.
  - Transcription: `AIOrchestrator.transcribe()` tries Groq `whisper-large-v3`, then Gemini; one `audio/webm` blob uploaded after stop (`src/services/AIOrchestrator.ts:21-31`, `src/App.tsx:375-421`). Uploaded files use the same path (`src/App.tsx:590-615`).
  - "Local" mode is the Web Speech API (sends audio to Google in Chrome) and is unreachable: `setModel` is never called while the error toast says "Switch to Local mode" (`src/services/transcription.ts`, `src/App.tsx:73,362,407-414,450`).
  - Magic Format = separate LLM rewrite (Claude → Qwen → Gemini → Groq → OpenRouter); no database field filling exists.
  - Dictionary words go into the cloud prompt; Parakeet has no prompt. Language selector is prompt text; Parakeet auto-detects.
  - `VITE_GEMINI_API_KEY` / `VITE_GROQ_API_KEY` are inlined in the bundle (`src/App.tsx:112-113`, `src/services/AIOrchestrator.ts:25-43`); `vite.config.ts:11-14` defines unused `process.env.*` keys.
  - `AIProvider` couples `transcribe()` and `enhance()` (`src/types.ts:31-38`). Vitest suite: 67 tests.

- **L3** (user, verbatim): "1. La app debe servir primero para Windows, navegador y Mac (idealmente para Mac con Intel, que es el que yo tengo; después podemos hacer la integración para chip M). Podemos terminar de desarrollar todo en la web y luego hacer las integraciones a Windows y Mac. El usuario no tiene que llenar bases de datos desde la app, eso es parte de su trabajo. Lo que realmente me importa es que, cuando la app esté abierta, la persona pueda apretar una tecla, hablar, y que el texto vaya directamente al campo donde esté puesto el cursor. Lo que me gusta de lo que tenemos ahorita es el registro y que podemos usar el portapapeles para copiar cosas que se dijeron antes. Sobre el funcionamiento y la IA: 1. No sé si podamos correr el modelo directo en la web para que funcione de una vez cuando alguien lo use ahí. 2. Para todas las funciones extra de IA (como el magic message y lo demás) creo que se va a necesitar una API. Actualmente hay APIs expuestas: vamos a eliminarlas para que no queden filtradas en el código. Dejé una de Google visible para hacer pruebas cuando hice esto para mis profesores en el bootcamp, y es importante que ya no quede expuesta; cada vez que vaya a meter una API, la coloco yo mismo. Por último, no tenemos que hacer los botones más grandes; ahorita me parece que todo está funcional. Primero enfoquémonos en que se pueda integrar bien con Mac, Windows y la web. open proyect porque quiero aprender a usarlo"

- **L4** (evidence): no real key in the working tree or full git history (only `MY_*` placeholders); repo is private. A deployed bundle built with the Google key would still contain it → task 1.1. Hardware: Intel Core i7-9750H, 16 GB RAM, macOS, time zone Europe/Madrid.

- **L5** (decisions):
  - D1 platform order: web → desktop macOS Intel + Windows → macOS Apple Silicon (from S3). Decided.
  - D3 web runtime: `parakeet.js` (onnxruntime-web, WebGPU/WASM) vs sherpa-onnx WASM vs cloud-only on web. Open → spike 2.2.
  - D4 desktop shell: Electron proposed — `sherpa-onnx-node` ships official prebuilt binaries for macOS x64, macOS arm64 and Windows x64; same TypeScript stack; built-in `globalShortcut`. Tauri needs Rust + community bindings. Confirm after 2.3/2.5.
  - D5 insertion: paste (save clipboard → write text → simulate Cmd/Ctrl+V → restore clipboard) proposed over simulated typing (accents/ñ).
  - D6 hotkey: toggle first (`globalShortcut` is key-down only); push-to-talk later (needs key-up hook + macOS Input Monitoring).
  - D7 dictionary: sherpa-onnx hotwords if supported, else word replacement. Open → spike 2.4.
  - D8 keys: no build-time keys; user enters keys in Settings; desktop stores them with `safeStorage`; cloud transcription opt-in; Magic Format stays cloud (S7). Decided.
  - Web cannot register a global hotkey or type into other apps: S4 is desktop-only; on web, dictation stays in dotanote (history + auto-copy).
  - macOS needs Microphone + Accessibility permissions; Windows cannot paste into apps running as administrator (UIPI).

- **L6** (user, verbatim): "Openspect + openproject porque openspect me odd me ayuda a hacer tareas en md y luego las ordenamos en el openproject. Es un poco mas de documentacion, si, pero me da trasabilidad en el proyecto. Quiero poder presentarlo paso a paso para cuando alguun reclutador me lo pida"

- **L7** (evidence): OpenProject runs locally from `~/openproject` at `http://localhost:8080`. Project `dotanote` (id 3) created; Epic, Feature and Task types enabled manually; 93 work packages synced, authored by Sebastian Lopez (`sebaslopez`). See `tools/openproject/README.md`.

- **L8** (user, verbatim): "no lo veo practico. Me parece que pasaremos mucho tiempo en documentacioón. Cuando lo importante es documentar facilmente y reconocr el flujo. Pero desarrollar y tenerlo listo pronto"

- **L9** (user, verbatim): "no. prefiero tener el ODD + openproyect"

- **L10** (decision): this ODD document replaces `openspec/changes/local-voice-dictation/` (removed; its proposal/design content is condensed in L2, L4, L5). Archived OpenSpec changes stay as project history. Per task: code + checkbox + commit sha in this file, task id in the commit message, then sync OpenProject.

- **L11** (user, verbatim): "saca la necesidad de hacer sdd de nuestrasrules" — scope chosen: "Solo en este repo". Done: `openspec/config.yaml` (SDD phase config from `sdd-init`) removed; `openspec/specs/` and `openspec/changes/archive/` kept as history. No other SDD rule exists in the repo.

- **L12** (user, verbatim): "Actualmente tengo un dominio para este proyecto y me gustaría tener una demo para mostrársela a cualquier reclutador y decir: "Mira, esta es la app, funciona así". Tal vez la pueda abrir en un video. Me da un poco de temor cambiar todo lo que hemos hecho hasta ahora y cambiar el enfoque, porque ya no tendría la app armada, y no sé si quiero eso. Segundo, me da temor pensar en el mantenimiento. Lo mejor sería sacarla para las Mac actuales (Mac con chip M o M5), las Mac Intel, Windows, etcétera, pero me parece que ya es una escala grandísima. No sé si deberíamos cambiar el plan: concentrarnos primero en que funcione en un ordenador y luego escalarla a los demás."

- **L13** (decision, replaces D1): one computer first. Order: Phase 1 keys → Phase 2 desktop spikes on the Mac Intel (2.3, 2.4, 2.5) → Phase 3 split → Phase 5 desktop macOS Intel → Phase 9 recruiter demo → Phase 4 local engine on the web → Phase 8 Windows → Phase 6 Apple Silicon → Phase 7 hardening. Nothing is deleted: Electron loads the same React UI (S12), and the web app keeps running on the domain in cloud mode. After Phase 1 the web app cannot transcribe without the visitor's own key, so the demo is a video (9.1) until Phase 4 ships the local engine on the web. Spike 2.2 moves with Phase 4; Windows work moves from 2.3 and 5.8 to Phase 8.

- **L14** (user, verbatim): "Me parece perfecto, vamos para adelante con este último plan. Modifica el ODD y luego comienza a gestionar el cambio en el código. Tienes que delegar a toda la gente que necesites y avísame si necesitas algo de mí, también si hay que instalar cosas en mi ordenador como Xcode o algo así."

- **L15** (evidence, spike bc0be18, `spikes/desktop-macos/README.md`; one run on the i7-9750H while other work ran, so treat speed as an upper bound):
  - 2.3: sherpa-onnx-node 2.0.1, Parakeet v3 int8, 642 MiB on disk. Model load 9–13 s. 31.7 s Spanish clip: RTF 0.75 (1 thread), 0.62 (2), 0.49 (4), 0.50 (6); peak RSS about 1 GB. Transcript quality is good except product names ("Parakeet" → "para que Eti", "sherpa onnx" → "Serpa Ongs"). CPU has AVX2 but no AVX-512/VNNI; no fp32 export is published to compare.
  - 2.4: hotwords work for this NeMo TDT model (`modified_beam_search` + `hotwordsFile` + BPE vocab); biasing "dotanote" also changed "Kubernetes" → "cubernetes".
  - 2.5: the addon loads inside Electron 45.2.1 (needs `readWave(path, false)`: Electron rejects external buffers); `CommandOrControl+Shift+Space` registers; smoke mode transcribes a WAV. Hotkey → mic → paste needs the user's manual test (Microphone + Accessibility permissions). No Xcode or Homebrew needed.

- **L16** (decisions after the spike):
  - D4 Electron: confirmed for the desktop app.
  - D5 paste via clipboard + System Events Cmd+V: kept; confirm with the 2.5 manual test. Only text clipboard content is restored.
  - D6 toggle hotkey: kept.
  - D7 dictionary: word replacement first; hotwords as an opt-in later, with regression checks.
  - Speed: load the model once at app start and keep it in memory; use 4 threads. Re-measure on an idle machine during Phase 5.
  - Delivery: the spike commit (bc0be18) is throwaway evidence, not product code; review slices are Phase 1 (91b6710), Phase 3, then Phase 5.

- **L17** (user, verbatim): "Sí, Docker Search es mío. Levantar el Docker está levantado. Revocar la API de Google está revocada." — 1.1 done by the user; `docs/research/` belongs to the user and stays out of feature commits.

- **L18** (evidence, user's manual 2.5 run, 2026-10-31): shortcut registered and toggled, mic recorded at 48 kHz, model loaded in 11.3 s (4 threads), transcription finished; the paste failed with `osascript is not allowed to send keystrokes (1002)` because Accessibility was not granted (macOS attributes the request to the terminal that launched Electron). The spike drops the text when the paste fails. For 5.5/5.6: check `systemPreferences.isTrustedAccessibilityClient(true)` at startup and guide the user; if the paste fails, still save to history and leave the text on the clipboard (S5).

- **L19** (evidence, user's manual 2.5 run, Electron launched with `open` so macOS treats it as its own app): `PERMISSIONS microphone_before=not-determined microphone_granted=true accessibility=true`; `AUDIO_STATS seconds=9.26 peak=1.0000 rms=0.06369 mic=granted`; cold model load 13.3 s; `TRANSCRIPT "Hey, estamos grabando la prueba de sonido. Es sencillo, está en español."`, pasted at the cursor of the focused app (the terminal). User: "wow estoy sorprendido". Root cause of the earlier empty transcripts: without the Microphone permission macOS delivers silence instead of an error. For Phase 5: request the microphone with `systemPreferences.askForMediaAccess` at startup, check Accessibility, hold a single-instance lock, and load the model at app start so the first dictation does not wait 11–19 s.

- **L20** (user, verbatim): "Clarifiquemos si es necesario, en esta etapa, poner una pequeña frase que avise cuando el modelo esté cargado. Por ejemplo: primero "waiting", de modo "charging", y después "status correct" o something like that. Pero tú sabes las palabras. Yo solamente estoy dando convenciones, que me den a entender que el modelo ya está listo." — Decision: in scope of 5.3; English UI copy as in S13 ("Loading", not "charging"), shown in the existing status area without layout changes (S9).

- **L21** (user, verbatim): "en vez de cargar con una barra, cargara con una espiral que girara rápidamente y que tenga la menor cantidad de animación posible para que veamos que está cargando el modelo. Que demuestre que está corriendo rápido el proceso interno, pero que no nos muestre del principio hasta el fin, que es lo que nos da una barra." — "la descarga se daría cuando se baje la aplicación, no cuando se abra la aplicación. Cuando ya se tiene la aplicación la descarga no existe." — "Me parece muy bueno el spinner". Decision: no progress bar. A small spinner (one ~14 px ring, about one turn per second, Tailwind `animate-spin`; a softly pulsing dot under macOS Reduce Motion) next to the status text; `Model ready` shows a static dot and fades out. Loading has no measurable progress, so it never shows a percentage. The download happens once, as part of the first launch setup; it keeps its real percentage as text next to the spinner. Whether the installer bundles the model instead is decided in 5.8.

- **L22** (evidence, Phase 5 slice 5558fc0..0b7ba11): independent verification passed with no blocking findings — 122 tests, type-check clean, lint 0 errors (147 pre-existing warnings, none in new files), web build with relative assets, no keys in `dist/`, headless smoke through the production main-process code transcribes `es.wav`. Hardening applied before commit: exact-origin/exact-file `isTrustedUrl` and microphone-only media permission. Not yet run: the first real 487 MB download (the model came from `DOTANOTE_MODEL_DIR`) and an in-window recording; 5.3 stays open until the user runs it. Known follow-ups (non-blocking): no CSP meta, size-only model verification, IPC sender not checked, `extracting`/`missing` status copy untested. `pnpm-workspace.yaml` gained `minimumReleaseAgeExclude: electron@45.2.1`. Delivery: review slices are 5558fc0 (audio), e7f2aec + 126b2d3 (model), d53baaf (shell), 9b3aaa9 (engine), f6bafa2 (status UI), 0b7ba11 (docs).

- **L23** (decision, 2026-11-01): the user chose "privado con invitación". The repository moved to the `dotanote` organization (`https://github.com/dotanote/dotanote`, private, collaborators invited with the Read role); local `origin` updated. No license: the README says all rights reserved (it claimed MIT without a LICENSE file). One monorepo for web + desktop (Mac, Windows); a separate public `dotanote/website` repo is the candidate for the Phase 9 demo page. README aligned with the code (unreachable Web Speech mode, macOS push-to-talk `Cmd + Z`, settings shortcuts, speaker selector not applied).

- **L24** (evidence, user's `pnpm desktop` runs, 2026-11-01):
  - Run 1 (no model yet): the model downloaded and extracted into `~/Library/Application Support/dotanote/models` (643 MB, archive removed), then the UI stayed on `Loading model…` for about 4 minutes; the log had `PERMISSIONS` but no `MODEL_LOADED`; the main process was idle (0.2 % CPU, 745 MB RSS). Bug in the first-run path between download and `Model ready`.
  - Run 2 (model present): `MODEL_LOADED threads=4 elapsed_ms=9295`, then two in-app recordings transcribed locally, saved to history with the `VIA LOCAL (SHERPA-ONNX)` badge: "y esta es una prueba de sonido estamos mirando cómo funciona la aplicación y si de verdad está funcionando con el modelo de voz personal". User: "esto funciona súper bien".
  - Observation: in-app transcripts have no punctuation or capitals, while the spike produced them for similar speech ("Hey, estamos grabando la prueba de sonido. Es sencillo, está en español."). To investigate with 5.3.

- **L25** (evidence, 2026-11-01): `dotanote/dotanote` had been created with GitHub _Import_ (a copy), so the public `Sebastianlopez-dev/dotanote` still existed. Every branch head of the personal repo was confirmed inside the organization repo, the user enabled private contributions on their profile, and the personal repository was deleted (the authenticated API answers 404). One private repository remains: `https://github.com/dotanote/dotanote`.

- **L26** (evidence + decisions, 2026-11-01):
  - 5.3 root cause (worker, reproduced in isolation with the real 487 MB archive): nothing hung. After the download the model is unpacked for 64–142 s; the `extracting` status had no copy and fell back to `Loading model…`, so the user read it as stuck. Fixed in bd3178b with `Extracting model…` (spinner, no percentage; an addition to the S13 wording), a log line per status, a double-download guard and a dev-only `DOTANOTE_MODEL_URL`. Isolated first start: downloading → extracting → loading → ready in 67.5 s, then a correct transcript. 5.3 closed.
  - Missing punctuation (L24) is not caused by our code: the same WAV gives punctuated text through the spike and the production path. The same investigation found that the linear 48→16 kHz resampler aliased 16–24 kHz into the speech band and cost words ("dictado" → "pictado"); replaced by a Kaiser-windowed sinc filter in 0e644ef.
  - Hosting decision for the web: Cloudflare (Pages) for `dotanote.com` (landing, public `dotanote/website`) and `app.dotanote.com` (this repo, `main`, cloud mode). Vercel Hobby cannot deploy private repositories owned by a GitHub organization and forbids commercial use. The domain stays registered at Hostinger (expires 2027-04-10); nameservers move to Cloudflare. DNS check: no MX, SPF, DKIM or DMARC records exist yet, so mail to @dotanote.com is not delivered. Hosted builds pinned to Node 24 and pnpm 12.6.0 (96cfdbb); a clean clone installs with `--frozen-lockfile` and builds.

- **L27** (user, verbatim): "no tengo proveedor. fue un error, me refería a que tenia mal el mail en hostinguer y lo actualicé" — No mailbox on @dotanote.com; the user corrected the contact email of their Hostinger account. The missing MX records in L26 are therefore expected. Optional hardening when the DNS moves to Cloudflare: declare that the domain sends no mail (null MX, `v=spf1 -all`, DMARC `p=reject`) so nobody can spoof @dotanote.com.

- **L28** (user, verbatim, 2026-11-01): "No me molesta más nada. Realmente me he dado cuenta de que me falta mucho por aprender y nos falta mucho por desarrollar. Hay cosas que tenemos que cambiar en prioridades, en la estructura y en cómo estamos procesando todo. Creo que simplemente hay que actualizar el open project, actualizar las tareas que tenemos pendientes y enfocarnos en reconstruir esta nueva forma de pensar para manejar tres modelos. Al menos me gustaría manejar Nemotron y, además, tener el que ya tenemos, pero en versión ultra. Luego creo que vamos a hacer algunos tests de esto.

  Yo voy a colocar aquí unas recomendaciones que me dieron. Podríamos colocarlas como parte del proceso que vamos a hacer.

  ya usás el mismo modelo que eligen las dos mejores apps open source. Hay modelos con mejor WER (tasa de error de palabras), como Qwen3-ASR-1.7B, pero pesan unos 2 GB y son más lentos. Además, el benchmark de Handy no está hecho sobre español.

  Dónde está tu brecha de verdad

  Según tu propia evidencia en odd/tasks/local-voice-dictation.md:
  1. Latencia: en tu i7-9750H, el clip de 31,7 s tardó unos 15 s (RTF 0,49). Wispr Flow apunta a 700 ms. El problema no es la calidad del modelo: es el hardware Intel y que la transcripción arranca recién cuando terminás de hablar.
  2. Nombres propios: "Parakeet" salió como "para que Eti" y "sherpa onnx" como "Serpa Ongs". Además, el hotword de "dotanote" rompió "Kubernetes". Eso se arregla con post-procesado: un diccionario de reemplazos o un LLM liviano. Cambiar de modelo de voz no lo resuelve.
  3. El diferencial de Wispr Flow es el post-procesado, no el ASR. Vos ya tenés una base para eso: Magic Format.

  Cómo decidirlo con datos

  Armá un benchmark propio:
  - Juntá 20 a 30 audios tuyos con su transcripción correcta: español, nombres de producto, ruido, frases largas y cortas.
  - Medí WER y latencia con Parakeet int8, Whisper large-v3-turbo (también corre en sherpa-onnx), Groq y Gemini.
  - Ya tenés la base: pnpm desktop:smoke <wav> hace pasar un WAV por el camino real del proceso principal.

  Si Parakeet sale con un WER bajo en tus audios, el modelo ya alcanza y tenés que invertir en latencia y post-procesado. Si no, el mismo benchmark te dice cuál conviene.

  Sobre REA: Handy y VoiceInk tienen el código abierto, así que podés leer cómo lo hacen sin desarmar nada. Y desarmar Wispr Flow te traería un riesgo legal (sus términos) sin ganar información, porque ellos mismos ya publicaron su arquitectura."

- **L29** (evidence, 2026-11-01):
  - `main` = 8d8a797: lint 0 errors, type-check clean, 135 tests pass, build passes. `pnpm desktop:smoke spikes/desktop-macos/recordings/spanish-30s.wav` (31.7 s): `MODEL_LOADED threads=4 elapsed_ms=5596`, total 9628 ms, so transcription took about 4.0 s (RTF ≈ 0.13), not the ~15 s of L15 (measured while other work ran). One run; Phase 11 measures it properly.
  - Handy (`github.com/cjpais/Handy`, read-only): captures PCM at 16 kHz, runs Silero VAD during capture (450 ms pre-roll), decodes streaming models live and long audio in pause-delimited chunks, runs transcribe.cpp GGUF Q8_0 in a supervised worker process with idle unload, applies custom words as decoder vocabulary or fuzzy text correction, and ships a catalog of 73 ASR models with pinned revisions and SHA-256. dotanote today: `getUserMedia` per recording, MediaRecorder webm/opus decoded and resampled after the stop, no VAD (`vadSensitivity` is not wired), synchronous `decode()` on the Electron main process, the dictionary reaches only the cloud prompt.
  - Runtime: all three models run on sherpa-onnx. Nemotron 3.5: official k2-fsa package `sherpa-onnx-nemotron-3.5-asr-streaming-0.6b-560ms-int8-2026-06-11` (streaming transducer, language set per stream; support added in k2-fsa/sherpa-onnx#3671, June 2026; OpenMDW-1.1). Parakeet Ultra: community conversions only, same 4-file `nemo_transducer` int8 layout as v3 (`erponce/sherpa-onnx-parakeet-ultra-tdt-0.6b-v3-int8`, `mldecode/parakeet-ultra-onnx-int8`, `tpmaerk/parakeet-ultra-sherpa-onnx-int8`; CC BY 4.0). Whether `sherpa-onnx-node` 2.0.1 already includes the Nemotron 3.5 support is not verified → 10.1.
  - Notion research "Research STT local — alternativas a Parakeet 0.6B v3" (FLEURS Spanish, Handy benchmark, Ryzen 4750U): v3 WER 3.65 % 13.7× CPU; Ultra 3.06 % 13.3×; Nemotron 3.5 6.30 % 10.6×. Not measured on dotanote's hardware or Spanish dictation.

- **L30** (decisions, 2026-11-01):
  - Order: the three-model work (Phase 10) comes right after 5.3, then the benchmark (Phase 11), then latency and post-processing (Phase 12) in the order the benchmark shows; 5.4–5.8, Phase 9 and the rest follow unchanged.
  - The three models are Parakeet TDT 0.6B v3 (kept as the quality fallback), Parakeet Ultra and Nemotron 3.5 Streaming, all on sherpa-onnx: no runtime change. Nemotron is the live-text option; the published Spanish numbers favor v3/Ultra for push-to-talk, so the default is decided by 11.4, not now.
  - Third-party model files (Ultra) are pinned by revision and SHA-256, like Handy's catalog.
  - S17: other apps are studied through their open source code and published docs only; no reverse engineering of closed apps.

- **L31** (user, verbatim): "si tuvieramos qeu mejorar la presentacion del codigo y retirar emojis y exceso de comentarios esa seria una tarea para ahora o para despues?" — then "si" to fixing the rule now and doing the cleanup later.
  - Evidence: no emojis in `src/` or `electron/` source; comment lines reach 36 % (`desktopStatus.ts`), 32 % (`preload.cjs`) and 25 % (`audio.ts`, `model-files.cjs`); 41 plan-ID references in code comments; of the 147 lint warnings most are `no-unsafe-*` (99) and `no-explicit-any` (15).
  - Decision: the rule in S18 applies from Phase 10 on (also written in the local, git-ignored `AGENTS.md`, so every agent on this machine follows it); no separate cleanup now, because Phase 10 rewrites the files with the most comments; 9.0 is the final pass.

- **L32** (user, verbatim, 2026-11-01, Phase 10 session): "Pensandolo bien delega todo lo que puedas, solo vive como orquestador y si un agente no puede correr hazlo tu, pero intenta gastar lo menos en esta sesssion y trabaja mas delegando" — Decision: Phase 10 tasks run through one `gentle-ai-worker` per task, in sequence (10.1 blocks the rest; 10.2, 10.3 and 10.4 share `electron/model-service.cjs`); the parent session only orchestrates, commits and syncs. If a worker cannot run, the parent does the task inline.
  - Evidence (10.1 precheck): `sherpa-onnx-node` 2.0.1 (published 2026-10-26) includes the Nemotron 3.5 support of k2-fsa/sherpa-onnx#3671 (merged 2026-06-12, b74c4df): `OnlineStream.setOption(key, value)` exists in `streaming-asr.js`, and the darwin-x64 binary contains the `prompt_dictionary`/`auto_prompt_id` code. No dependency upgrade is needed.
  - Ultra source: `tpmaerk/parakeet-ultra-sherpa-onnx-int8` (revision `b86784a3a5356cbd126f710b61cd90c5fe5898f1`). It is exported with k2-fsa's own `scripts/nemo/parakeet-tdt-0.6b-v3/export_onnx.py` (the same chain as the v3 bundle we use), publishes per-file SHA-256 and a reproducible measurement. Not chosen: `mldecode` (encoder in the HF 640-dim layout, a different contract from the v3 bundle) and `erponce` (weight-only `MatMulNBits` quantization, an untested path on AVX2 without VNNI).

- **L33** (evidence, 10.1 three-model spike, 2026-11-01, i7-9750H/16 GB, `sherpa-onnx-node` 2.0.1):
  - Method: three sequential runs per model, one child process per run so peak RSS is isolated; 4 CPU threads, feature dimension 128, CPU provider, greedy search, and the 31.719125 s Spanish WAV. Offline load time is the recognizer constructor; transcription time covers stream creation, waveform acceptance, decoding, and result retrieval. Nemotron used 100 ms input chunks, `inputFinished()`, then decoded until not ready. No benchmark ran in parallel; ordinary desktop background processes remained active.
  - Results (median [min–max]): v3 load 3.044 s [3.030–3.279], transcription 2.882 s [2.829–2.914], RTF 0.0909 [0.0892–0.0919], peak RSS 968.7 MiB [968.3–968.9]; Ultra load 3.253 s [3.176–3.678], transcription 2.992 s [2.976–3.010], RTF 0.0943 [0.0938–0.0949], peak RSS 1083.6 MiB [1082.1–1083.9]; Nemotron load 2.745 s [2.739–2.910], transcription 8.391 s [8.219–8.519], RTF 0.2645 [0.2591–0.2686], peak RSS 826.1 MiB [824.9–826.6].
  - Nemotron language behaviour: `stream.setOption('language', 'es')` succeeded without error and `getOption('language')` returned `es`; the transcript was Spanish. A separate unset/auto trial also returned Spanish, so auto was not needed as a correctness fallback. In all three measured runs, however, the API left `is_final` and `is_eof` false after EOF: no time-to-final was signalled, the post-last-chunk drain was 0.0008 s median, and the transcript stopped at “este”, dropping the final “ordenador.”. A live-stream implementation needs an explicit tail-flush decision before relying on this result.
  - Transcript quality: v3 and Ultra both preserve the full clip but render “Parakeet” as “para que Eti” and “sherpa onnx” as “Serpa Ongs”/“Serpa Onks”. Nemotron renders them as “para que ET” and “serpa Onks” and also drops the final word. None of the three fixes the S16 product-name problem.
  - Extracted size: the four runtime files occupy 670,482,432 allocated bytes (639.4 MiB) for v3, 673,333,248 bytes (642.1 MiB) for Ultra, and 697,069,568 bytes (664.8 MiB) for Nemotron. The complete extracted directories occupy 640.3, 642.1, and 667.0 MiB respectively; the v3 `bpe.vocab` helper used only by the hotword spike is not a product runtime file.
  - Runtime manifest for 10.2 (filename | bytes | SHA-256):
    - v3: `encoder.int8.onnx` | 652184281 | `acfc2b4456377e15d04f0243af540b7fe7c992f8d898d751cf134c3a55fd2247`; `decoder.int8.onnx` | 11845275 | `179e50c43d1a9de79c8a24149a2f9bac6eb5981823f2a2ed88d655b24248db4e`; `joiner.int8.onnx` | 6355277 | `3164c13fc2821009440d20fcb5fdc78bff28b4db2f8d0f0b329101719c0948b3`; `tokens.txt` | 93939 | `d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d`.
    - Ultra: `encoder.int8.onnx` | 652282347 | `f4d06712d32431b1718eceba2153c314ac4425e8fe708a3534f5e56c5ad53697`; `decoder.int8.onnx` | 11845275 | `94373c6405c8149d1c9d1e9862514e0e3e88dab1c7de18fac9d5df9c6ba5efdd`; `joiner.int8.onnx` | 6355277 | `8a71aaccfdba3d451775507a889afd2257d2e754463fd81095a8c8f290f924c2`; `tokens.txt` | 93939 | `d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d`. All four equal the hashes published upstream at pinned revision `b86784a3a5356cbd126f710b61cd90c5fe5898f1`.
    - Nemotron: `encoder.int8.onnx` | 657601403 | `012e9321373af99021415e0b0eb3ec827b4be3153be6f30d9b448fe65e896e68`; `decoder.int8.onnx` | 14978075 | `19f9c98fc6d0a2c33a65a43b36fdb2e914c26c0aa9764be3aebc502a1e982fb0`; `joiner.int8.onnx` | 9504438 | `4101c7c679a0bc30483794b27a059e34e79232aa2068d78d51231a22c8b0d7ce`; `tokens.txt` | 131440 | `729cc103155bafa785f9cd45746cd41cabe97eab7182fc04d594129587958f8a`.
  - Nemotron archive: `https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemotron-3.5-asr-streaming-0.6b-560ms-int8-2026-06-11.tar.bz2`, 475271763 bytes (453.3 MiB), SHA-256 `c6bf5e0df765f9d5b43bc9e0536d4b4b3e7d40bdf5ecf13e45f134c51c05ae3a`.
  - Surprise/configuration difference: this spike used feature dimension 128 as requested, but the current product path in `electron/recognizer.cjs` still configures dimension 80. The v3 measurement is therefore directly comparable to Ultra and Nemotron in this spike, but not byte-for-byte comparable with L29's product configuration. No dependency or model upgrade is required.

- **L34** (user, verbatim, 2026-11-01): "Ahora te confirmo, cada vez que hagas commit has push. vamos a trabajar sin mi verificacion pero necesito dejar regstro en el girhub" — Decision: every work-unit commit is pushed to `origin/feat/local-voice-dictation` right after it is made; opening a PR or merging still needs the user.
  - Decisions after 10.1 (L33): no dependency upgrade. Ultra joins the catalog from `tpmaerk` at the pinned revision. Nemotron needs a tail flush in 10.4: append trailing silence (about one encoder chunk) before `inputFinished()` so the last word is decoded. The feature dimension 128 in L33 came from the parent's handoff, not from the product; the adapter keeps one config per model and v3 stays as the product runs it today.

- **L35** (evidence + decisions, 10.2 catalog): `electron/model-catalog.cjs` lists the three models (id, name, kind, source, pinned revision, runtime files with bytes and SHA-256, size, license, recognizer config); `model-files.cjs` and `recognizer.cjs` read v3's constants from it with no behavior change. RED (missing module) then GREEN; 151 tests, type-check clean, lint 0 errors (147 warnings, none in touched files); smoke with v3: `MODEL_LOADED threads=4 elapsed_ms=4904`, same transcript. Decisions: the v3 archive SHA-256 stays unrecorded (the archive is deleted after extraction; the per-file hashes are the integrity anchor for 10.3); the 487 MiB progress fallback stays; feature dimension is per model (v3 80 as the product runs it, Ultra and Nemotron 128).

- **L36** (evidence + decisions, 10.3 per-model download): every runtime file is verified by exact bytes and a streamed SHA-256 against the catalog (the size-only check is gone); the Nemotron archive digest is checked before extraction; Ultra downloads per file from the pinned revision. A marker `.dotanote-verification.json` in each model folder lets later starts skip hashing while sizes and mtimes match (it does not detect a same-size change with a restored mtime; accepted, since the marker sits in the same user-writable folder). Per-model status `not-installed` / `downloading` / `extracting` / `verifying` / `loading` / `ready` / `error`; new copy `Verifying model…` (spinner) and `Model not installed`; a read-only `dotanote:model-catalog` IPC channel for 10.6. Failed installs remove only what that install wrote, inside that model's folder; names with separators or `..` are refused; nothing is deleted under `DOTANOTE_MODEL_DIR`.
  - Checks: RED then GREEN (33 failing tests, then the fix round 7 failing), 179 tests, type-check clean, lint 0 errors (147 pre-existing warnings, none in touched files). Smoke on the user's install: first run `MODEL_VERIFIED hashed=4 marker=written elapsed_ms=2543`, no re-download; next runs `hashed=0 marker=reused`, one verification per start, same transcript. Isolated real Ultra install into a temp folder: 4 files, verified in 20.5 s, installed in 22.8 s.
  - Independent verification (gentle-ai-verify): PASS WITH NOTES for S13, S14, S18; findings F1-F8 fixed before the commit (real containment guard, no folder wipe on transient errors, no Loading flash on the upgrade path, single verification per start, `not-installed` copy, override and marker tests). Deferred to 10.6: F9 (v3 has no archive digest, so its bytes are extracted before any check; per-file hashes still gate loading) and F10 (a new Ultra revision orphans the old folder; needs a prune step).

- **L37** (evidence + decisions, 10.4 offline part): `electron/recognizer.cjs` is one adapter `{modelId, modelName, kind, transcribe(samples), release()}` over `OfflineRecognizer`, built from the catalog (v3 feature dimension 80, Ultra 128, 4 threads, greedy search). `selectModel(id)` installs (10.3 path), verifies, loads the new model and only then releases the old one; a failed load keeps the previous model. One FIFO queue serialises startup preparation, switches and transcriptions, so a transcription never sees a half-loaded or released recognizer. The choice persists in `<userData>/settings/local-model.json`; a missing, broken, unknown or not-yet-runnable id (Nemotron) falls back to v3; a failed write is logged and the switch stands. IPC `dotanote:select-model` validates the id in the main process; the catalog response carries the active model and every transcription carries `modelId`/`modelName`. `pnpm desktop:smoke <wav> --model <id>` never persists. Nemotron is refused with "not supported yet" until the streaming part.
  - Evidence: RED then GREEN (17 failing, then 4 in the fix round); 208 tests, type-check clean, lint 0 errors (147 pre-existing warnings, none in touched files). Ultra installed into the real app data folder (20.2 s) and transcribes (`MODEL_LOADED model=parakeet-ultra-int8 elapsed_ms=3250`); v3 untouched afterwards. RSS of a v3 → Ultra → v3 switch: 764 → 1428 MiB during the switch → 762 MiB after GC. sherpa-onnx-node 2.0.1 has no explicit free; release drops references.
  - Independent verification (gentle-ai-verify): PASS WITH NOTES for S14, S18; F1 (startup preparation outside the queue could load a model twice) and F2-F6 fixed before the commit. Decisions: no forced GC; the two-model peak is accepted until 12.1 (`utilityProcess`) gives a deterministic release. Rule for 10.6 (F7): a switch to a model that is not installed blocks dictation for the whole download, so the selector must not start a download while recording is possible.

- **L38** (evidence + decisions, 10.6 model selector): Settings has a desktop-only "Local Model" section listing the three models with size, status copy and an Active badge; choosing an offline model calls `selectModel`, progress is polled from the catalog once per second while the section is open. Nemotron is disabled with the user's exact text "Requires live capture (10.5)": an accepted exception to the no-plan-IDs rule of S18, because it is the requested wording and disappears when 10.5 lands. The selector is disabled while recording, transcribing or switching (F7 rule of L37). History entries with a `modelId` show the catalog display name in the existing metadata area; old and cloud entries are unchanged. An installed inactive model reads `Installed`; only the active loaded model reads `Model ready`. Parent review of the first screenshot found a stale `Verifying model…` on the previous model and in the toast; fixed (catalog reports transient states only for the followed model, a switch settles the replaced model, the renderer drops a status answer older than a published change).
  - Evidence: RED then GREEN in both rounds; 230 tests, type-check clean, lint 0 errors and 103 warnings (147 before: the `any` cleanup in App.tsx 52 → 14 and Settings.tsx 24 → 18), build passes, v3 and Ultra smokes pass. Real app through a temporary Electron script (real IPC handlers, production build): v3 → Ultra → v3 switch from the UI, toast `Model ready`, rows `Installed` / `Model ready` / `Model not installed`; the persisted choice is back on v3. Not yet exercised: an in-window microphone recording with Ultra (the user's manual check for milestone A).
  - Deferred from L36 to Phase 7 hardening: F9 (v3 has no archive digest) and F10 (prune the folder of a replaced Ultra revision).
  - Delivery: the branch is past 4,000 changed lines since `main`; each Phase 10 task is its own commit (df3bb06, 324f346, 94c07d5, c222456, this one), so a future PR can be cut as chained slices along those commits. Opening a PR is the user's decision (L34).

- **L39** (evidence + decisions, 10.4 streaming part): Nemotron 3.5 runs through the same adapter shape, on `OnlineRecognizer` built from the catalog (128 feature dimension, 4 threads, greedy), with `setOption('language', 'es')`, 100 ms chunks, one stream per recording, and a tail of silence before `inputFinished()`. Tail measured on spanish-30s.wav: none stops at "este", 850 ms still misses the final word, 860 ms recovers "ordenador."; the catalog uses 1120 ms (two encoder chunks) as margin. `createSession()` with `acceptSamples`/`finish` is the seam for live capture (10.5); only `transcribe` is wired. The addon still never sets `is_final`/`is_eof` (as in L33); 10.5 decides what that means for live capture.
  - Rules: the adapter can run Nemotron, but a remembered choice must be one the next start can reopen, so the persisted-choice fallback and `selectModel` from the renderer refuse it ("cannot be chosen yet") until live capture exists; the smoke (`persist: false`) may load it. The Settings row stays disabled with "Requires live capture (10.5)". The renderer-path refusal was added by the parent after review (the adapter change had made the IPC accept Nemotron); RED then GREEN.
  - Evidence: 238 tests, type-check clean, lint 0 errors (103 warnings, none in touched files). Nemotron installed into the real app data folder in 68.6 s (download 18.7 s, archive digest checked); `MODEL_LOADED model=nemotron-3.5-streaming-560ms-int8 elapsed_ms=3358`; three runs 9.5 / 9.5 / 10.3 s on the 31.7 s clip (RTF 0.30-0.33, the tail adds about 0.035), every transcript ends with "este ordenador.". v3 and Ultra smokes unchanged; the persisted choice is still v3. The three models live side by side in `~/Library/Application Support/dotanote/models/`.
  - Milestones: A (dictate in the app with v3 or Ultra) is code-complete and switched through the real UI; the in-window microphone recording with Ultra is the user's check. B (the three models transcribe through the real main-process path) is reached.

- **L40** (user, verbatim, 2026-11-02): "Magnifico. Te puedo pedir 2 cambios mas? 1. Quitar la seccion de test free. La app es de uso gratuito y no vamos a cobrar 2. Quitar la parte de usuarios () con su imagen y todo. No tenemos esa funcionalidad antes de hacer esto que pido dame un par de reflexiones sobre que se debe quedar y que no" — then, after the parent's proposal: "me gustan tus sugerencias pero cuidado. en el punto 2. Yo ya borré las APi expuestas. Cada persona subiría las propias".
  - Decision (task 9.4): remove the free-month button, the profile placeholder and the whole Account section (its buttons do nothing and "Hardware Standard" claims acceleration the app does not have). Keep the API key section as the place where each user enters their own keys (no bundled key returns, S8), and the stats (from the real history; time saved is a labelled estimate). Rename the "STANDARD · No API Keys" badge so it does not read as a plan; Help opens the README. A real "Data" section (export or clear the local history) is a possible later task, not part of 9.4. 9.4 runs now, before Phase 9's other tasks, at the user's request.

- **L41** (evidence, 9.4): removed "Get a free month", the "User Name / Pro Plan" card and the Settings Account section; the sidebar badge reads "Local model / On this device", "Your API keys / In the cloud" or "No API keys / Add one in Settings" (one source of truth in `src/lib/transcription-source.ts`); the providers card reads "Your API keys" / "No API keys"; Help links to the README. Key entry and storage unchanged (S8); `hasCloudKeys` keeps its previous meaning (Groq or Gemini key with the switch on), now through a named helper. README states the app is free with no accounts. Screenshots regenerated at 1440x900 with sample data. RED (10 failing) then GREEN; 248 tests, type-check clean, lint 0 errors and 82 warnings (103 before), build passes, v3 smoke unchanged. Left for the user: `docs/research/dictation-competitors.md` (the user's file, L17) still discusses trials and paid plans as competitor analysis; the "Subir Audio" button label is Spanish in an English UI (pre-existing).

- **L42** (user, verbatim, 2026-11-02): "si pasalo a ingles. recuerdame cuantos idiomas tenemos ahora en la ui?" — after the parent's inventory (English UI with 14 Spanish strings left in TranscriptFeed.tsx, App.tsx and Settings.tsx): "pasa a ingles todo". Decision (9.5): translate those UI strings; out of scope are the EN/ES/FR/PT dictation language selector (it is the spoken language, not the UI language) and the default Magic Format prompts in `src/lib/settings.ts` (they are instructions to the LLM and shape the output language, a product decision).

- **L43** (evidence, 9.5): 25 Spanish UI strings translated to English (the inventory of L42 plus 8 more found by a fresh scan in App.tsx: orchestrator not ready, tokens depleted, Magic Format failed, unsupported format, file processing error, supported formats, change language). A guard test renders the upload button, empty and processing states and the Magic Format help, and asserts no old Spanish string survives. RED (4 failing) then GREEN; 252 tests, type-check clean, lint 0 errors and 80 warnings (82 before), build passes; home.png and settings-magic-formats.png regenerated. Found, not changed: `setError` in App.tsx writes to a discarded state (`const [, setError]`), so microphone, file-size and no-speech errors are never shown to the user (pre-existing; candidate task); `src/services/transcription.ts:57` still has a Spanish error in the Web Speech mode that 4.7 removes; the default Magic Format prompts stay Spanish (L42).

- **L44** (user, verbatim, 2026-11-02): "Que es mejor? documentar este bug y solucionarlo later y empezar ahora la cadena de PRs o solucionarlo y luego la cadena de PRs" — parent recommended fixing first (small, unblocks the user's milestone A check, keeps the PR chain stable) — "Listo. Vamos". Order: 9.6 → the user's milestone A check → chained PRs (each PR opened only with the user's approval).

- **L45** (user, 2026-11-02): asked to delegate an agent to "Capture reference images of the dotanote app so a designer can build its landing page", with the rules quoted in S22 and this file list: 01-home-empty, 02-recording (Ctrl + Space pressed), 03-model-status, 04-history (4-6 transcripts), 05-magic-format, 06-settings-magic-formats, 07-settings-shortcuts, 08-settings-models, 09-dictionary, optional 10-record-flow.mp4 (10-20 s, no audio). Decisions (9.7): it runs after 9.6 is committed, so the build being photographed is not half-edited; the desktop app runs with an isolated temporary profile so sample data never enters the user's real history and the user's keys and transcripts never appear; the worker writes into a temporary folder and the parent copies the files into the target folder the user named. Nothing is committed in either repository.

- **L46** (evidence, 9.6): root cause `const [, setError]` in App.tsx: the error state was never read, so every detected failure was silent. One `showError(message, title)` path raises the existing error toast (red variant) for: orchestrator not ready, microphone not accessible, no clear speech (recording and file), file too large, unsupported format, file could not be processed. Three `setError` writes that duplicated a toast already shown were removed; the same error twice in a row shows once; a failed start leaves the record button enabled. RED (8 failing, "Unable to find an element with the text") then GREEN; 260 tests, type-check clean, lint 0 errors and 69 warnings (80 before; App.tsx 14 → 3), build passes, v3 smoke unchanged. Left: the web error "Switch to Local mode" (task 4.7) and three pre-existing App.tsx warnings that need a component restructure (9.0).

- **L47** (evidence, 9.7): nine real-UI PNGs, all from the desktop app (no web app needed), 2880x1800 (1440x900 at 2x), cropped to the app window, copied to `/Users/adm/Documents/work/dotanote-website/references/app/` (01-home-empty to 09-dictionary), not committed there. Captured with an isolated temporary Electron profile and sample data in English and Spanish; the user's real profile was listed before and after with identical entries and mtimes; the v3 model was read through its marker (no write, no download). Parent reviewed 02, 04, 05 and 08. `10-record-flow.mp4` skipped: no macOS screen-recording permission for the agent, and the room was noisy (the user asked that no real microphone audio be used); a human-voiced video is task 9.1. Notes for the designer: 08 shows Ultra and Nemotron as "Model not installed" (true in the isolated profile); 05 and 06 show raw Markdown (`**Thursday**`) and the default Spanish Magic Format prompts, as the real UI does today.

- **L48** (user, verbatim): "ok. Me gustaría que las cosas que no cambiaste a ingles, ahora las pases a ingles. Sería posible crear un modificador para que las personas puedan asignarle un idioma a sus tarjetas?" — "selector independiente pero que se vea como el selector actual en la barra de grabacion". Implementation interpretation: compact per-card language cycle styled like the recording capsule; Original preserves the input language, EN/ES/FR/PT target Magic Format only. Changing a choice does not call a provider or change the original transcript. Lock the choice once enhancement starts or exists so the label never misrepresents saved output. Translate only unchanged built-in defaults; preserve custom prompts/names, flags and ids. No new translation service or provider dependency.

- **L49** (evidence, 9.8–9.9): built-in prompts and Key Points name now English; exact old defaults are recognized on load without overwriting customized names, prompts, flags or ids. General language labels and Web Speech error now English; Web Speech any types replaced with structural interfaces. Independent per-card Original/EN/ES/FR/PT cycle styled like recording capsule, persisted with history, no cloud call on selection, original transcript unchanged. Selected format plus language instruction sent only when applying Magic Format; lock during/after formatting, unlock on failure. RED: English defaults 3 failed/1 passed, per-card UI 7 failed, General language label test exit 1. GREEN final: 25 test files / 274 tests; type-check exit 0; lint 0 errors/44 warnings (69 before); build exit 0 with existing large-chunk warning; v3 real-main-process smoke exit 0 (7346 ms). Browser sample-data check confirmed independent EN/ES choices survive reload; screenshot docs/screenshots/card-language.png. LSP 2 clean/4 inconclusive; tsc passed. Native assessment candidate unavailable due untracked paths; returned self-verification plan followed, RDD off. No real cloud-provider request made. Risk: none (additive card preference and requested copy/formatting behavior; shared helpers outside this scope retain their behavior). Delivery not performed: prior local doc-only commit 04f7d03 was created against the capture task no-commit instruction, and remains unpublished pending user decision. New implementation is verified but uncommitted; no push.

- **L50** (user, verbatim): "Cadena de PR a main y terminamos despues" — "vamoooo" (authorizes creating tracking issue and `status:approved` / `type:*` labels). Delivery strategy: `auto-chain`, `chain_strategy=stacked-to-main`; destination verified `github.com/dotanote/dotanote`, default `main`. Issue #1 is approved and referenced nonclosing. No merge authorized. Keep existing published commits intact, including the capture-only doc commit 04f7d03 disclosed to the user. One cohesive slicing pass gives these boundaries (generated PNGs excluded from line counts):

  | Position | Head branch | End commit | Scope |
  | --- | --- | --- | --- |
  | 1 | chore/dictation-01-foundation | 9a6b08f | Planning and OpenProject commit links |
  | 2 | test/dictation-02-model-spike | df3bb06 | Three-model runtime spike |
  | 3 | feat/dictation-03-model-catalog | 0dd368c | Pinned model catalog |
  | 4 | feat/dictation-04-verified-downloads | b60f037 | Per-model download and integrity |
  | 5 | feat/dictation-05-model-switching | c222456 | Offline switching and persisted choice |
  | 6 | feat/dictation-06-model-selector | d6c33e9 | Settings selector and history metadata |
  | 7 | feat/dictation-07-streaming-recognizer | 7dbffc8 | Nemotron recognizer adapter |
  | 8 | feat/dictation-08-free-app | fbb008b | Free/account-less UI cleanup |
  | 9 | feat/dictation-09-english-ui | fc1333e | English interface copy |
  | 10 | fix/dictation-10-visible-errors | 04f7d03 | Error toasts and capture delivery log |
  | 11 | feat/dictation-11-english-defaults | cbd588b | English built-in formats and remaining labels/error |
  | 12 | feat/local-voice-dictation | 4814c68 (implementation; delivery evidence follows) | Per-card Magic Format language and delivery record |

  PR 1 targets main; every later PR targets the preceding branch. Existing large atomic commits stay cohesive with their tests; report over-budget ranges explicitly rather than rewriting shared history or creating artificial test-only slices. The repository has no .github policy/template, required issue/type checks, or size:exception label; do not invent those as repository enforcement. Current integration verification: 274 tests, types, lint (0 errors/44 warnings), build and v3 smoke pass; historic slice checks are recorded in their original evidence entries, not claimed as freshly rerun during delivery. Manual in-window microphone verification remains user work; no paid cloud requests were made.

- **L51** (delivery progress): user authorized the issue/label setup; issue https://github.com/dotanote/dotanote/issues/1 has status:approved. Task 9.8 is commit cbd588b. Task 9.9 is the next coherent work unit, with its tests, README and sample screenshot; no history rewrite or force push is used. Native review remains off.

- **L52** (published delivery): twelve draft PRs were created with nonclosing Refs #1 and exactly one type label each. PR #2 targets main; each following PR targets the preceding slice branch. No merge, auto-merge, rebase or force push. Issue https://github.com/dotanote/dotanote/issues/1 is the index.

  | Order | PR | Scope | Authored lines at creation |
  | --- | --- | --- | --- |
  | 1 | https://github.com/dotanote/dotanote/pull/2 | Plan the three-model work and link OpenProject commits | 122 |
  | 2 | https://github.com/dotanote/dotanote/pull/3 | Record the three-model sherpa-onnx spike | 445 |
  | 3 | https://github.com/dotanote/dotanote/pull/4 | Add the pinned local-model catalog | 632 |
  | 4 | https://github.com/dotanote/dotanote/pull/5 | Verify per-model downloads with SHA-256 | 1876 |
  | 5 | https://github.com/dotanote/dotanote/pull/6 | Switch offline local models safely | 1102 |
  | 6 | https://github.com/dotanote/dotanote/pull/7 | Select a local model and label transcript history | 830 |
  | 7 | https://github.com/dotanote/dotanote/pull/8 | Run Nemotron through the streaming recognizer adapter | 358 |
  | 8 | https://github.com/dotanote/dotanote/pull/9 | Remove fictional account and subscription UI | 539 |
  | 9 | https://github.com/dotanote/dotanote/pull/10 | Translate remaining interface copy to English | 210 |
  | 10 | https://github.com/dotanote/dotanote/pull/11 | Show previously discarded errors through existing toasts | 284 |
  | 11 | https://github.com/dotanote/dotanote/pull/12 | Translate built-in formats without overwriting custom prompts | 280 |
  | 12 | https://github.com/dotanote/dotanote/pull/13 | Choose Magic Format output language independently per card | 258 |

  Final code commits: cbd588b (9.8), 4814c68 (9.9), both pushed. The final integrated code passed 274 tests, types, lint (0 errors/44 warnings), build and desktop smoke. Supplemental standalone snapshot validation for chain position 11 (GitHub PR #12) was unavailable: pnpm rejected a symlinked node_modules; the one corrective direct-Node invocation then failed all 24 suites in test setup resolution (`/src/test/setup.ts` under the .git scratch location), with no assertions run and tsc not reached. This is not a passing standalone result; draft PR #12 explicitly records the limitation. No further retries. The user requested session closure after this PR chain; future feature tasks remain pending rather than being marked complete.

- **L53** (delivery verification): GitHub readback confirmed all 12 draft PRs have the expected predecessor base, exact head commit, own-slice diff count, one type label, approved nonclosing issue link, and previous/next PR links. At readback all were MERGEABLE (no detected conflicts) and all had zero remote status checks; that is not a CI pass or permission to merge. The last PR also carries this documentation-only delivery record after implementation commit 4814c68. Future work and the supplemental standalone check limitation remain explicit. Session stops here as requested: "Cadena de PR a main y terminamos despues".

- **L54** (user, verbatim): "merge a main y cerramos". The maintainer now authorizes merging PRs #2–#13 into main in order, using merge commits to preserve published ancestry. The former standalone validation limit for PR #12 is resolved: exact commit cbd588b in a normal in-project snapshot outside .git passed 24 test files / 266 tests and type-check (2026-11-02). No dependency installation or real profile access. GitHub reports merge commits allowed, main protected=false and required-status contexts/checks empty; the separate branch-rules API returned HTTP 403 because the private repository plan does not provide that feature. Use ordinary merge enforcement, never --admin or other bypass. Retarget each successor to main only after its predecessor merges, verify its own diff, then merge the exact expected head. Keep branches; do not force push or squash. Manual microphone validation remains unperformed, not claimed as a pass. Session closes after merge and final main checks as requested.

- **Note on L55-L58** (merge of main into `feat/bench-and-menubar`): both lines of work used L55-L58 independently. The first group below (2026-12-09, hotkey, paste, Fn, FLEURS benchmark) is the one referenced by tasks 5.4-5.6 and 11.1-11.2; the second group (2026-11-18, licenses, streaming research, connect-settings) is the one referenced by 10.5a and 10.7. Entries are kept as written; no number was changed. Task 11.3 names the date where it cites an L55-L58 entry.

- **L55** (user, verbatim): "hola, hola\nultimamente he visto que hay programas que se lanzan cumpliendo esta funcion y me gustaria ver como puedo avanzar la creacion de mi aplcacion, asi la voy prbando. No la quiero web, la quiero aqui en mi intel 2019 macbook pro". Offered: hotkey + paste + permissions (5.4–5.6), the x64 `.dmg` (5.8), both, or just running `pnpm desktop`. User chose "Atajo global + pegar en cualquier app + permisos (5.4–5.6)". This moves 5.4–5.6 ahead of Phases 11–12 in the L30 order; branch `feat/desktop-hotkey-paste`.

- **L56** (user, verbatim): "cambio de atajo global. en mac fn para iniciar, fn para para". Electron `globalShortcut` cannot register Fn alone, so a small Swift helper (`swiftc` from the Command Line Tools is present on this Mac) reports Fn presses and the main process toggles dictation on a lone Fn tap (Fn pressed and released with no other key). Fn becomes the default on macOS; the combo `CommandOrControl+Shift+Space` stays as a selectable alternative and as the fallback when the helper cannot run or Accessibility is missing. macOS may also act on Fn ("Press fn key to" in System Settings > Keyboard); the docs tell the user to set it to "Do Nothing" if it clashes. Integration checks before this change: channels match between main and preload, `pnpm vitest run --dir src` 29 files / 357 tests passed (plain `pnpm test` also collects the untracked `.claude/worktrees` copies).

- **L57** (user, verbatim): "y no podemos probar con un cunk de algun dataset  un chunk de 20 en esp 20 en ingles y 20 en frances por ejemplo?". Offered: dataset 20×3 plus 10 own clips (recommended, because a public set does not cover the user's microphone, accent or product names such as "dotanote", "Parakeet", "Kubernetes"), dataset only, or later. User chose "Solo el dataset 20×3". 11.1 now uses a public dataset; the product-name gap stays a known limit of the benchmark and 12.3 keeps its own fixed examples.
- **L58** (evidence, 2026-12-09): hotkey, paste, permissions and Fn built by three scoped workers against one bridge contract. Integrated checks: IPC channels identical in `main.cjs` and `preload.cjs`; `pnpm vitest run --dir src` 30 files / 425 tests passed; `pnpm type-check` exit 0; `pnpm lint` 0 errors / 46 warnings; `pnpm build` exit 0; Fn helper compiled with `swiftc` and printed `ready trusted=false` from the agent shell (no Accessibility there); `pnpm desktop:smoke` on the Spanish test WAV returned `SMOKE_OK` (4.0 s). Not verified: a real Fn tap, the paste into TextEdit, the Accessibility prompt, Fn with the window hidden (manual on the user's Mac). Known limit: the helper path is not packaging-aware yet (5.8).

- **L59** (evidence, 2026-12-09): commits on `feat/desktop-hotkey-paste`: a5061fc (renderer: shortcut listener, insertText, Settings section; 1149 lines) and 3cec040 (main process, Fn helper, paste, permissions, README, this document; 2011 lines). Both are above the ~400-line slice; the boundary is renderer vs main process. Risk: item 2 (security: Accessibility-gated global key monitor and synthesized Cmd+V). Independent verifier (read-only): S4, S5, S24 met in code; IPC inputs validated, `osascript` with fixed arguments, the helper emits event kinds only (no typed characters); blocking B1 flaky `dictation-toggle` tests; advisories A1 modifier held before Fn still tapped, A2 Input Monitoring may be needed on newer macOS, A3 accelerator validation looser than its message, A4 Automation permission for System Events, A5 concurrent settings updates, A6 no sender-frame check on the new channels (same as existing ones). Native review of 3cec040 (lenses risk, resilience, reliability; 3 model runs) approved and acknowledged, lineage `review-846df7e23b9bfe17`, with non-blocking findings R3-fn-start-reentrancy, R3-fn-state-after-fallback, R3-main-wiring-untested, R4-paste-no-timeout, R4-startup-await-fn.
- **L60** (fixes after L59): B1 (explicit waits, effects flushed between presses), A1 (helper emits `other-modifier` right after `fn-down` when a modifier is already held), R3-fn-start-reentrancy (one in-flight start; stop kills a starting helper), R4-paste-no-timeout (`osascript` timeout 5 s -> reason `failed`), R4-startup-await-fn (model preload starts before the shortcut setup), and the toggle race the B1 investigation found in `App.tsx` (the shortcut handler ref is refreshed in a layout effect). Left open: R3-fn-state-after-fallback (Settings shows Fn not active while the fallback combo works; the notice explains it), R3-main-wiring-untested, A2, A3, A4, A5, A6; packaging-aware helper path goes to 5.8.

- **L61** (evidence, 2026-12-09, `pnpm bench`): Google FLEURS test split (es_419, en_us, fr_fr; CC BY 4.0), first 20 rows of each split in published order (7 distinct sentences in Spanish, 10 in English and French; several speakers per sentence), 16 kHz mono, models from the installed app data folder, one child process per model, one warm-up decode. Pooled WER / CER / mean decode / RTF: Parakeet v3 int8 es 0.7% / 0.4%, en 6.1% / 3.6%, fr 5.4% / 1.7%, all 4.1% / 1.9% / 0.63 s / 0.063; Parakeet Ultra int8 es 0.0% / 0.0%, en 5.6% / 3.3%, fr 5.0% / 1.8%, all 3.6% / 1.7% / 0.68 s / 0.068; Nemotron 3.5 streaming int8 (language per clip) es 2.7% / 1.8%, en 14.7% / 6.7%, fr 10.1% / 3.6%, all 9.2% / 4.0% / 2.29 s / 0.229. Load 2.3 / 2.4 / 2.1 s; peak RSS 1086 / 1264 / 1202 MiB. Parakeet errors are mostly numbers written as digits and proper names; Nemotron errors are broader. With 7-10 distinct sentences per language, a gap of about half a point between v3 and Ultra is noise. Not run: Whisper large-v3-turbo and the Groq/Gemini cloud references (11.3). Limit: no user microphone, accent or product names (L57).

- **L55** (2026-11-18): user, verbatim: "close issue and number 2. 10.7 Licenses and attribution in Settings." Issue #1 closed with a comment (all PRs merged). Task 10.7: `getModelCatalog` now returns each model's catalog `license` (id, name, url, attribution); Settings → Local Model shows the attribution and a license link per model (external links open in the browser via the existing `setWindowOpenHandler`); README documents the three model licenses. Checks: RED observed for two new tests, then 25 files / 277 tests, tsc, lint (0 errors / 44 warnings, unchanged) pass. Commit 87146e5 on branch feat/model-licenses-attribution.

- **L56** (2026-11-18): user, verbatim: "si agregamos" — accepting the research follow-ups. Research (sources: openwhispr.com/blog/local-streaming-speech-to-text, k2-fsa.github.io/sherpa/onnx/nemo/nemotron-streaming.html, huggingface.co/nvidia/parakeet-tdt-0.6b-v3): no new Parakeet v3 release or Spanish fine-tune; Nemotron 3.5 ASR Streaming ships in 80/160/560/1120 ms chunk variants, 1120 ms reported as most accurate (OpenWhispr cites 6.93% average streaming WER; vendor-reported, not measured here); the app ships 560 ms. OpenWhispr runs this model on CPU through sherpa-onnx with live partial text. Added 10.5a (study that write-up before 10.5) and the 1120 ms variant to 11.3.

- **L57** (2026-11-18): user, verbatim: "si super" — add fluid-speech-pro (https://huggingface.co/FluidVoice-Labs/fluid-speech-pro) to the 11.3 benchmark. Facts from its model card: 0.6B Parakeet TDT v3 fine-tune, CC BY 4.0, English Open ASR Leaderboard WER 7.04 -> 6.06; the card lists English-only training/measurement while the vendor blog claims 25 languages. A sherpa-onnx int8 conversion is still to be done or found.

- **L58** (2026-11-18): feature connect-settings (`odd/tasks/connect-settings.md`) wired `vadSensitivity` to a level-based speech gate in the renderer (recordings that never reach the threshold are discarded before any engine). Task 12.5 stays open only for moving that sensitivity onto Silero VAD when 12.2 lands. The model selector copy no longer shows plan IDs ("Live dictation is coming soon").
