# Feature: simple-desktop-shell

Make the dotanote Mac app as simple as Handy: a first-run assistant, one small window with five sections, the rare and cloud features hidden, and a few Handy conveniences. Builds on `odd/tasks/menubar-dictation-bench.md` (menu-bar app, Fn, pill, packaging). Branch `feat/simple-desktop-shell`. Read until `## Log`.

## Specs

- **S1** Request: "verifica como funciona handy, puedes ir al repo o descargar. Me gustaría qu sea asi de sencilo"
- **S2** Window (user choice): "Nueva y simple, estilo Handy" — one window with General, History, Models, Advanced, About, in the dotanote design (warm white, zinc greys, violet #7c3aed); the old web-app window stops being the desktop UI.
- **S3** Cloud features (user choice): "Esconderlos en Avanzado → Experimental" — Magic Format and API keys keep working but appear only after turning on Experimental.
- **S4** First run (user choice): "Sí, completo" — languages → permissions (Allow buttons) → model (recommended / faster / more accurate) → try a dictation → done, with "Open at login" checked.
- **S5** Extras (user choice): "Atajo "Auto" por defecto", "Menú: Copiar última y Cancelar", "Abrir al iniciar sesión y sonidos". Not chosen: Models page with A–F grades (the Models section is a plain list).
- **S6** Reference: Handy (github.com/cjpais/Handy, MIT, © 2025 CJ Pais) studied read-only; UX patterns only, no code or assets copied; the look stays dotanote's.

- **S7** Feedback on the installed app (L4): "al bajarlo minimizarlo nocker" (minimized window not reachable from the Dock) — "al grave se ve una pillara que es muy different of the pillar initial" (the floating pill should look like the app's recording pill) — "arrastrar la pillora. No se puede arrastrar grabando ... al abrir la application. La pillora no sale" (drag the pill; it is not visible to move) — "cuando terminé de grabar, no salió nada en la app que tenía seleccionada" / "todo se pega en la app pero no en la ventana abierta" (paste did not reach the target app) — "Boton de copiar ... no se agrega al clip" (history Copy does not reach the clipboard) — "con mi organizador de ventanas puedo mover sta app" (keep).

## Handy facts used (explorer, 2026-12-17)

Onboarding steps welcome → permissions → model → demo → try → done, progress saved, launch at login pre-checked. Window 720×600, sidebar General / History / Models / Advanced / About, footer with the active model and version. Advanced holds app (start hidden, launch at login, overlay style/position, unload model, experimental), output (paste method, clipboard handling), transcription (VAD, filler words, custom words), history (limit). Shortcut behavior Auto = hold to record or tap to toggle (300 ms). Tray idle: Copy Last Transcript, Model, Language, Unload Model, Settings…, Quit; busy: Cancel. Errors: "No Model Selected — Download or select a model in Settings > Models."

## Tasks

Format: `- [ ] <id> <task> | <S#> | <route> | commit: <sha or —>`

- [x] T1 Extras: shortcut behavior Auto (hold or tap) as default with Hold and Toggle as options; tray "Copy Last Transcript" and "Cancel" while recording/transcribing; "Open at login" setting (macOS login item); optional start/stop sounds (off by default) | S5 | worker | commit: next commit (manual check on the packaged app open)
- [x] T2 New desktop window: five sections in the dotanote design, recording capture kept working, Experimental reveals Magic Format and API keys | S2, S3 | worker | commit: next commit (manual check on the packaged app open)
- [ ] T2b Reliable paste: Cmd+V via CGEvent in the Swift helper (no Automation permission), remember the target app at recording start and re-activate it before pasting | S7 | worker (parallel, no main.cjs) | commit: —
- [ ] T2c Pill: same look as the app recording pill (language, red dot, timer, level meter, Esc), drag to move with snap to the six positions, visible preview when moving | S7 | worker after T2 | commit: —
- [ ] T3 First-run assistant | S4 | worker | commit: —
- [ ] T4 Package, smoke, push, PR and merge; update REPORT.md | S1 | inline | commit: —

## Log

- **L1** (user, 2026-12-17): "verifica como funciona handy, puedes ir al repo o descargar. Me gustaría qu sea asi de sencilo". Explorer read the Handy repo (MIT) read-only.
- **L2** (user answers): window "Nueva y simple, estilo Handy"; Magic Format/API keys "Esconderlos en Avanzado → Experimental"; onboarding "Sí, completo"; extras: Auto shortcut, tray Copy last + Cancel, open at login + sounds. Order: T1 → T2 → T3 (all touch electron/main.cjs and the renderer).
- **L3** (user): "en que va?" (status answered). T1 evidence: auto (old hold behaviour) default, strict hold ignores taps, toggle on release; tray Copy Last Transcript + Cancel (busy only, drops in-flight text); openAtLogin (packaged only) and soundFeedback (afplay, sounds copied out of asar to userData). 1527 tests, type-check 0, lint 0 errors / 91 warnings, SMOKE_OK. Open: the old renderer shows a "no speech" toast after a cancel while transcribing; the new window (T2) must read `cancelled`.
- **L4** (user, with three screenshots of the installed app): feedback quoted in S7. TCC log: AppleEvents consent for dotanote -> System Events created 20:20:21, first PostEvent 20:21:18 allowed; earlier pastes probably timed out on the Automation prompt. Copy via main clipboard, minimize keeps the Dock icon and no focus stealing were sent to the T2 worker.
- **L5** (evidence): T2 window — desktop.html + src/desktop (General, History, Models, Advanced, About; Cloud & Magic Format behind Experimental), shared dictation hook src/lib/desktop-dictation.ts, history key vozia-history kept, copy via main clipboard (copyText IPC), minimize keeps the Dock icon, no show/focus outside tray/second launch/Dock, deleteModel IPC (never the active model). 1633 tests, type-check 0, lint 0 errors / 91 warnings, build has dist/desktop.html with CSP, SMOKE_OK. Hidden-window screenshots reviewed by the parent. Not wired: auto-export; no cloud transcription fallback on desktop. T2b paste: b1c3c5b on feat/reliable-paste (CGEvent Cmd+V, remember/re-activate the target app).
