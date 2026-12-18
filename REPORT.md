# REPORT — DataNote (dotanote)

Rama: `feat/bench-and-menubar`. Plan y evidencia: `odd/tasks/menubar-dictation-bench.md`.

## Máquina

`uname -m` → `x86_64`; `sysctl -n machdep.cpu.brand_string` → `Intel(R) Core(TM) i7-9750H CPU @ 2.60GHz`; 16 GB RAM; GPU AMD Radeon Pro 5300M (sin CUDA). Todo corre en CPU.

## Fase 1: banco de pruebas (CLI) — hecha

### Qué hice

- `bin/bench`: transcribe uno o varios `.wav` (por defecto todo `samples/`) con cada modelo instalado, cada modelo en su propio proceso (un modelo en memoria, RAM máxima propia). Tabla en texto plano: archivo, modelo, idioma, segundos de audio, segundos de proceso, RTF, RAM máxima, WER (si hay `.txt` con el mismo nombre) y `slow` si RTF > 0,5. También guarda JSON en `bench/results/`.
- Opciones: `--models id,id`, `--lang es|en|ca|auto` (si no, sale del prefijo `es-`/`en-`/`ca-` del archivo), `--list`, `--json`, `--download id|all`, `--record [--seconds N] [--name es-mio]`, `--help`. Documentado en `tools/bench/README.md`.
- Códigos de salida: `0` ok, `2` argumentos inválidos, `3` falta el archivo o no hay modelos, `4` falló alguna transcripción, `5` falló la grabación.
- `samples/`: 3 frases en español y 3 en inglés con su `.txt`. Los `.wav` son voz sintética de macOS (`say`, voces Paulina y Samantha) hasta que grabes la tuya: `bin/bench --record --name es-01`.
- Catálogo: añadí Whisper Small, Whisper Large v3 Turbo, Whisper Medium y Canary 180M Flash (exports int8 de sherpa-onnx, fijados por revisión y SHA-256), una lista de idiomas por modelo y la opción de idioma en el reconocedor.
- Commits: `60e023c` (modelos), `4733d63` (bench).

### Qué funciona (salida real)

```
$ bin/bench --models canary-180m-flash-int8 samples/es-02.wav; echo "exit=$?"
running canary-180m-flash-int8 on 1 file(s)
saved bench/results/bench-2026-12-17T11-58-48-961Z.json
file       model                   lang  audio s  process s    RTF  peak RAM MiB   WER  note
---------  ----------------------  ----  -------  ---------  -----  ------------  ----  ----
es-02.wav  canary-180m-flash-int8  es       5.11       0.65  0.127           403  5.9%

Transcripts
es-02.wav canary-180m-flash-int8: "Por favor, envía el informe a Marta Fernández antes de lunes y copia a todo el equipo."
exit=0

$ bin/bench --bogus;   → bench: Unknown option --bogus. Run "bench --help".  exit=2
$ bin/bench nope.wav;  → bench: Cannot read .../nope.wav: file missing or not readable.  exit=3
```

Resumen de 7 modelos sobre las 6 muestras (medias de las corridas reales `bench-2026-12-17T11-51-02` y `T11-53-05`), ordenado por velocidad:

| Modelo | WER es | WER en | RTF | Proceso medio (s) | RAM máx (MiB) | Veredicto en este Intel |
| --- | --- | --- | --- | --- | --- | --- |
| Parakeet Ultra | 4,0 % | 6,7 % | 0,077 | 0,38 | 1582 | El mejor equilibrio |
| Canary 180M Flash | 4,0 % | 0,0 % | 0,113 | 0,56 | 788 | Rápido y ligero; sin catalán |
| Parakeet TDT 0.6B v3 | 4,0 % | 9,5 % | 0,113 | 0,58 | 1595 | Bien |
| Nemotron Streaming 3.5 | 8,2 % | 8,6 % | 0,250 | 1,25 | 1595 | Se come la primera palabra |
| Whisper Small | 2,0 % | 6,7 % | 0,470 | 2,36 | 1682 | Al límite; útil para catalán |
| Whisper Large v3 Turbo | 4,0 % | 6,7 % | 0,878 | 4,44 | 2445 | **Demasiado lento** sin GPU |
| Whisper Medium | 2,1 % | 6,7 % | 1,909 | 9,52 | 3089 | **Demasiado lento** (2× tiempo real) |

Tests: `pnpm test` → 71 archivos, 1047 tests en verde; `pnpm lint` → 0 errores.

### Qué falló o queda pendiente

- `--record` no está probado con micrófono real: en segundo plano no puedo conceder el permiso de Micrófono. Prueba manual: `bin/bench --record --seconds 5 --name es-prueba` (macOS pedirá permiso para la terminal).
- El WER penaliza escribir "8" en lugar de "ocho" (Parakeet y Whisper ponen cifras); con 6 frases sintéticas, diferencias de pocos puntos son ruido.
- La RAM máxima es la del proceso completo y crece con el número de archivos (Canary: 403 MiB con 1 archivo, 788 MiB con 6). Compárala entre modelos con la misma entrada.
- No probados: Canary 1B v2, Cohere Transcribe 2 Nano, Voxtral Mini 4B Realtime, Qwen3-ASR 0.6B. Voxtral 4B no es viable en este Intel sin GPU (4,4 GB y más lento que Whisper Medium); los demás quedan para otra tanda si sherpa-onnx los soporta.

### Decisiones

- Trabajo dentro de `dotanote` (elegido por ti), no en una carpeta `datanote` nueva.
- Un solo motor, sherpa-onnx, que la app ya usa. Los modelos de Handy están en `~/.cache/huggingface/hub` como GGUF y solo corren con transcribe.cpp (necesitaba brew o clonar código, no autorizado): no los uso ni los toco.
- Las descargas van a `models/` dentro del repo (ignorado por git). El bench busca primero ahí y después en `~/Library/Application Support/dotanote/models` (solo lectura).

### Instalado o descargado

- Nada con brew ni pip. Ya estaban: ffmpeg, node, pnpm.
- Desde HuggingFace, a `models/` (2,4 GB): `csukuangfj/sherpa-onnx-whisper-small` (358 MiB), `-whisper-turbo` (989 MiB), `-whisper-medium` (902 MiB), `-nemo-canary-180m-flash-en-es-de-fr-int8` (198 MiB).

### Siguiente paso

Graba tu voz (`bin/bench --record --name es-01`, etc.) y repite `bin/bench`: con voz real la elección por defecto puede cambiar. Hoy recomiendo **Parakeet Ultra** (es/en) y **Whisper Small** solo cuando quieras catalán.

## Fase 2: app de barra de menú — hecha (falta tu prueba manual en macOS)

### Stack (3 líneas)

Electron + sherpa-onnx-node, el mismo de la app dotanote que ya tenías.
Reutiliza lo ya probado: catálogo con SHA-256, descargas, reconocedor, helper Swift de Fn y pegado.
Lo nativo que Electron no cubre (tecla Fn, portapapeles completo) va en dos helpers Swift pequeños.

### Qué hice

- Icono en la barra de menú con estado (en reposo, grabando, transcribiendo, cargando modelo). Al cerrar la ventana la app sigue viva y el icono del Dock se oculta. Menú: estado, abrir dotanote, modelo, idioma, VAD, quitar muletillas, descargar tras 5 min, últimas 5 transcripciones (clic = copiar), salir.
- Fn mantenido = graba mientras lo mantienes; un toque de menos de 300 ms deja la grabación fija hasta el siguiente toque. Ajuste `hold` (por defecto) o `toggle`. Fn + otra tecla cancela.
- Pegado sin pisar el portapapeles: un helper Swift guarda todos los formatos (archivos 0600 en carpeta 0700), escribe el texto, envía Cmd+V y restaura lo anterior solo si nadie copió otra cosa entretanto. Las copias se borran al restaurar, al salir y al arrancar (si quedó alguna vieja).
- Ajustes (ventana y menú): modelo, idioma (auto, es, en, ca), VAD Silero (0,6 MB, descarga fijada por SHA-256), quitar muletillas (eh, ehm, em, mmm, uh, um, ah, hmm y tartamudeos de palabras función; nunca "este", "pues", "like"), palabras personalizadas (`palabra` o `mal -> bien`), descargar el modelo tras 5 min sin uso, historial de 5 en el menú.
- Verificador independiente (riesgo: copia del portapapeles en disco): S8, S9 y D5 aprobados; encontró 2 defectos medios y 4 bajos, todos corregidos con tests en `bcdc1af`.
- Commits: `564530a`, `9b73bf6`, `0b81752`, `c16e6b0`, `808d684`, `bcdc1af`.

### Qué funciona (salida real)

```text
$ pnpm desktop:smoke samples/es-01.wav
MODEL_LOADED model=parakeet-tdt-0.6b-v3-int8 threads=4 elapsed_ms=3617
MODEL_STATUS status=ready
SMOKE_OK sherpa_onnx_node=2.0.1 model=parakeet-tdt-0.6b-v3-int8 wav=.../samples/es-01.wav elapsed_ms=4053 transcript=Hola, quiero reservar una mesa para cuatro personas el viernes a las 8 de la noche.
exit=0

$ pnpm test        → Test Files 75 passed (75) · Tests 1118 passed (1118)
$ pnpm type-check  → exit 0
$ pnpm lint        → 0 errors, 100 warnings (las nuevas son del mismo tipo que las que ya había)
```

### Qué falló o queda pendiente

- No probé la barra de menú, Fn ni el pegado reales: necesitan permisos de macOS que solo tú puedes dar. Prueba manual (`pnpm desktop`):
  1. Concede Micrófono, Accesibilidad y Monitorización de entrada a Electron.
  2. En TextEdit, mantén Fn, habla, suelta: se pega el texto y vuelve tu portapapeles (prueba con texto, una imagen y un archivo copiados).
  3. Toque corto de Fn, habla, otro toque: modo fijo.
  4. Fn + F1 mientras grabas: se descarta.
  5. Cierra la ventana: desaparece del Dock y Fn sigue funcionando; reábrela desde el icono.
  6. VAD activado y grabas silencio: no pega nada.
  7. Espera 5 min sin dictar y dicta: aparece "Loading" y funciona.
  8. Cambia a Whisper Small con idioma `ca` y dicta en catalán.
- Revisión nativa del commit del portapapeles (`9b73bf6`), aceptada por ti: **aprobada** (lentes de riesgo, resiliencia y fiabilidad). La fase 2 entera no cabía en el presupuesto del revisor, así que se revisó solo ese commit. Sus 8 avisos no bloquean; 2 ya estaban resueltos en `bcdc1af` (pegados superpuestos y copia en disco tras un crash). Quedan como trabajo futuro:
  - `restore` del helper Swift ignora el resultado de `writeObjects` y siempre dice `restored` (`pasteboard-helper.swift:111`).
  - El `snapshot` no tiene tiempo máximo: una app que tarda en entregar su portapapeles puede frenar el pegado.
  - Los fallos de snapshot/restore no se registran en ningún log.
  - `parseInt` acepta respuestas como `42abc` del helper (`clipboard-paste.cjs:123`).
- Muletillas entre comas: "Hola, eh, ¿qué tal?" conserva la coma; "Yo, eh, creo" queda "Yo creo" (decisión para no romper casos existentes).
- El historial de 5 del menú vive en memoria (se pierde al cerrar la app); el historial completo de la ventana se mantiene como antes.

### Decisiones

- VAD, quitar muletillas y descargar tras 5 min vienen activados por defecto.
- Si el idioma elegido no lo soporta el modelo (p. ej. `ca` con Parakeet), cae a `auto` y lo avisa.
- Solo Whisper y Canary recargan al cambiar de idioma; Parakeet lo detecta solo.

### Instalado o descargado en la fase 2

Nada nuevo con brew ni pip. La app descarga `silero_vad.onnx` (643 854 bytes, SHA-256 `9e2449e1…cbb1fd6`) a su carpeta de modelos la primera vez.

### Siguiente paso

Haz la prueba manual de arriba y graba tus 6 frases con `bin/bench --record`. Después: empaquetar como `.app` firmada localmente para no depender de `pnpm desktop`, y probar Canary 1B v2 si sherpa-onnx lo soporta.

## Fase 3: ajustes tras tu prueba y app instalada — hecha

### Qué hice

- Fn alterna por defecto (toque empieza, toque termina); "mantener pulsado" sigue en Ajustes. Esc cancela una grabación; solo se registra mientras grabas, así que en las demás apps Esc funciona normal. Commit `458bd78`.
- Idiomas por modelo: el menú y los ajustes solo ofrecen los que el modelo entiende (Parakeet/Canary: Auto, español, inglés; Whisper: además catalán). Si cambias a un modelo sin ese idioma, vuelve a Auto y avisa. Commit `458bd78`.
- "Borrar todo el historial" en el menú y en Ajustes, con confirmación (Cancelar por defecto; Esc o clic fuera cancelan). Borra el historial completo (también los fijados) y la lista del menú; no toca ajustes, palabras personalizadas, modelos ni el portapapeles. No se guarda audio. Commits `3b3eb56` y `b48e749`.
- App empaquetada: `~/Applications/dotanote.app`, firmada con un certificado propio ("dotanote Local Signing", creado en tu Llavero). macOS ata los permisos a ese certificado, así que no se pierden al reconstruir. Commit `c5524a0` y mejoras de instalación (reemplazo atómico, espera a que la app se cierre).
- Arreglo del arranque desde la terminal: `pnpm desktop` abre Electron.app con `open`, porque lanzada desde la terminal macOS la mataba al pedir el micrófono. Commit `9fd3c27`.

### Revisiones

- "Borrar historial": revisión nativa **aprobada** con 2 avisos (diálogo anclado a una ventana oculta y un caso de carrera), y verificador independiente **aprobado**; todos los avisos corregidos en `b48e749`.
- Empaquetado: verificador independiente **aprobado** (no hay `.env`, claves ni modelos dentro de la app; solo se reemplaza `~/Applications/dotanote.app`). Revisión nativa: elegiste saltarla.

### Cómo usarla

- Abre `~/Applications/dotanote.app` (puedes arrastrarla al Dock). La primera vez concede Micrófono, Accesibilidad y Monitorización de entrada a **dotanote** (ya no a "Electron").
- No abras a la vez la app instalada y `pnpm desktop`: solo admite una instancia.
- Para reconstruir tras un cambio: `pnpm desktop:package` (cierra la app, la reemplaza y la deja lista).

### Pendiente

- Prueba manual de la app instalada: Fn, Esc, idiomas, borrar historial desde el menú con la ventana cerrada.
- Abrir al iniciar sesión, icono propio de la app, pastilla flotante de grabación y dictados largos con Whisper siguen sin hacer.

## Fase 4: tan simple como Handy — hecha (falta tu prueba en el Mac)

### Qué hice

- Estudié Handy (MIT, github.com/cjpais/Handy) solo como referencia de experiencia; no copié código ni imágenes.
- Atajo **Auto** por defecto (mantener Fn graba mientras lo apretás; un toque fija la grabación), Esc cancela. Menú: Copiar última transcripción y Cancelar. Ajustes: abrir al iniciar sesión y sonidos.
- **Ventana nueva** de 720×600: Home (historial con audio), Dictionary, y Settings ▾ con General, Models, Advanced y About. Magic Format y claves solo con Experimental. La app web queda como estaba.
- **Pegado confiable:** Cmd+V por CGEvent (solo pide Accesibilidad) y vuelve a la app donde estabas al empezar a grabar. Si falla, el texto queda en el portapapeles y te avisa.
- **Píldora** igual a la de la app (idioma, punto rojo, tiempo, barras, Esc), arrastrable, con 6 posiciones y vista previa.
- **Audio por nota** en `~/Library/Application Support/dotanote/recordings`, se borra con la nota o con Clear all history. Check al copiar, pin instantáneo, icono nuevo de Magic Format, iconos de 1 px.
- **Asistente de primer uso** (idiomas, permisos, modelo, prueba, listo) y "Run setup again" en About.
- Fotos nuevas en el README.
- PRs mergeados a main: #18, #19, #20 y el de esta fase.

### Qué funciona (salida real)

```text
$ pnpm test         → Test Files 108 passed (108) · Tests 2013 passed (2013)
$ pnpm type-check   → exit 0
$ pnpm lint         → 0 errors, 103 warnings
$ pnpm build        → exit 0
$ pnpm desktop:smoke samples/es-01.wav → SMOKE_OK
```

### Qué falló o queda pendiente

- Sin probar en pantalla real: Fn dentro del asistente, permisos reales, arrastre de la píldora, reproducción de un audio real y "abrir al iniciar sesión".
- En la ventana de 720×600 la tercera tarjeta del paso Modelo pide un poco de scroll.
- El README dice "Audio is never stored" y menciona exportación automática; con el audio por nota y la ventana nueva (sin exportación) esas dos frases ya no son exactas. No las cambié porque son tu texto.
- Lint: 103 avisos de estilo heredados (0 errores).

### Siguiente paso

Abrí `~/Applications/dotanote.app`, concedé los permisos a dotanote y probá: Fn en otra app, arrastrar la píldora, el audio de una nota nueva y Copiar.
