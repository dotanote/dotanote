# Feature: connect-settings

Fix the issues found in the 2026-11-18 app review and make every setting in Settings change the app's behavior.
Branch: `feat/connect-settings` (from main f2a215e). Delivery: ask-on-risk. Test runner: `pnpm test` (Vitest + Testing Library); checks `pnpm type-check`, `pnpm lint`, `pnpm build`, `pnpm desktop:smoke`.

## Specs

- **S1** User request: "Soluciona todo y conecta cada ajuste. Hagamoslo todo bien". Scope: the review findings below (S2–S12). Nothing else.
- **S2** Cmd+Z on macOS must keep its normal Undo meaning. Push-to-talk (hold to record, release to stop) uses Alt/Option + Z on every platform and is listed in Settings → Shortcuts.
- **S3** The shortcut editor drives the real key handling: an edited shortcut works right away and after a restart, and the old keys stop working. `Cmd` in a stored shortcut means Cmd on macOS and Ctrl elsewhere. Saved lists from older versions keep their edits and gain any new shortcut.
- **S4** General → language picks the dictation language the recording capsule starts with (assumption: the setting is the default; changing the language in the capsule applies to the current session only). The label reads "Default Dictation Language".
- **S5** General → Auto-Export: after each new transcript (recording or upload), it is exported automatically in the chosen format. Desktop: files go to `~/Documents/dotanote` (assumption), PDF included. Web: Markdown and TXT are downloaded by the browser; PDF is not offered on the web. A failed export shows an error toast and never loses the transcript.
- **S6** General → Show UI Hints: when off, the hover hints (recording capsule, dashboard info popovers, transcript card tooltips) are hidden. Accessible names stay.
- **S7** General → Sidebar / Dashboard visible by default: applied when the app opens. Toggling a panel during a session does not change the default.
- **S8** Audio settings are saved and survive a restart.
- **S9** Audio → Output Device: audio monitoring plays through the selected output device.
- **S10** Audio → Voice Detection Sensitivity: a recording whose input level never crosses the threshold is discarded with "No clear speech was detected." without calling any engine. Higher sensitivity means a lower threshold. (Silero VAD in 12.2 of local-voice-dictation can later replace the level gate.)
- **S11** The model selector shows no plan IDs: "Requires live capture (10.5)" becomes user-facing copy.
- **S12** The renderer has a Content Security Policy in production builds that keeps the local model, the cloud providers (Groq, Gemini, Anthropic, OpenRouter, Qwen) and the license links working.

## Tasks

- [x] T1 Shortcuts: one shortcut config used by Settings and App; push-to-talk Alt+Z | S2, S3 | inline | commit: 5e59e47
- [x] T2 Model selector copy without plan IDs | S11 | inline | commit: c815cf4
- [x] T3 General: default dictation language, Show UI Hints, sidebar/dashboard defaults | S4, S6, S7 | inline | commit: 1ce66a6
- [x] T4 Auto-Export (desktop IPC with Markdown/TXT/PDF, web download) | S5 | inline | commit: d101c4b
- [x] T5 Audio: persist settings, output device for monitoring, voice detection gate | S8, S9, S10 | inline | commit: 8f1c412
- [x] T6 Content Security Policy for production builds | S12 | inline | commit: 7d1ad3a, c958f7a (verifier correction)

Route evidence: every task touches `src/App.tsx` and most touch `src/components/Settings.tsx`, so no two units have disjoint edit surfaces; all run inline in order. T4 (new privileged IPC that writes files) and T6 (CSP) name high-risk item 2 and get an independent verifier.

## Log

- **L1** (2026-11-18, user, verbatim): "Soluciona todo y conecta cada ajuste. Hagamoslo todo bien"
- **L2** (2026-11-18): review findings on main f2a215e that define the scope: (1) macOS Cmd+Z starts recording (`src/App.tsx:348`, `:397`); (2) the shortcut editor saves `vnote_shortcuts` but App hardcodes keys; (3) inert settings: all of General, Audio output device, voice detection sensitivity; audio settings are not persisted; (4) "Requires live capture (10.5)" in the UI; (5) Nemotron dropped the first word in a synthetic Spanish smoke (out of scope here, tracked by local-voice-dictation 10.5/12.2); (6) no CSP. Native review mode is off (global).
- **L3** (2026-11-18): T1 done (5e59e47). RED observed for 6 App-level shortcut tests and the lib tests (missing module), plus the early-release PTT test (fails with the fix disabled). Found and fixed two latent bugs on the way: key listeners captured stale state (shortcut-started recordings could use a null orchestrator or an old language, audio settings or dictionary), now a latest-handler ref; Settings ignored Cmd+N / Cmd+, while already open, now it follows the requested category. Previous behavior of Ctrl+Space, Cmd+J/L/K/,/N pinned by tests. T2 done (c815cf4): "Live dictation is coming soon". Checks: 301 tests, type-check, lint 0 errors / 42 warnings (base 44).
- **L4** (2026-11-18): delivery — the running count passed ~400 authored lines with T1 (mostly tests). Commits stay as work units on this branch; the chain/PR strategy is asked once before publishing, not mid-implementation.
- **L5** (2026-11-18): T3 done (1ce66a6). RED observed for 7 General tests. The panels no longer persist `sidebarOpen` / `dashboardOpen`; the General defaults decide the start. Hints are a React context (`src/lib/hints.ts`); icon-only buttons gained aria-labels so hiding titles keeps names; the Settings back button is named "Back"; selects are labelled.
- **L6** (2026-11-18): T4 done (d101c4b). RED observed (missing modules, then 4 App-level tests, then 2 for select placeholders and the destination hint). Real Electron check with Documents redirected to a temp dir: PDF (valid `%PDF-1.4`, text escaped as literal `<b>`), Markdown and TXT written; `format: '../x'` rejected. Also fixed: every Settings select showed a "Default Device" choice; now only the Audio device menus do. Checks: 330 tests, type-check, lint 0 errors / 42 warnings.
- **L7** (2026-11-18): T5 done (8f1c412). RED observed for 6 audio tests (persisted settings, chosen microphone, output device, unavailable speaker, two speech-gate cases); the voice-detection helper tests were written together with the helper (no separate RED). The level gate measures only while the AudioContext is running, so an unmeasured recording is never discarded. Real Electron check with Chromium's fake audio device fed from synthetic WAVs (no microphone; audio-service sandbox disabled only in the test launcher): speech was transcribed, silence was discarded with "No clear speech was detected." at the default sensitivity. This also covers local-voice-dictation 12.5 (wire `vadSensitivity`) with a level gate; Silero VAD in 12.2 can replace it.
- **L8** (2026-11-18): T6 done (7d1ad3a). RED observed (missing module). Real Electron check of the production build: app renders, `meta` CSP present, Groq 401 / Gemini 403 reachable without keys, example.com blocked by `connect-src`, `eval` blocked, local model catalog over IPC works, Electron's insecure-CSP warning gone.
- **L9** (2026-11-18): independent verifier over T4 + T6 (high-risk item 2). Verdict: S5 PASS; S12 PARTIAL with one blocker — the Gemini icon in AI Providers was loaded from www.gstatic.com and the new `img-src` blocks it. One correction batch (c958f7a): local "G" badge like the other providers; a test fails when a component loads a remote image; export rejects timestamps outside the Date range and reports write failures without system paths (two non-blocking notes). Recheck limited to the blocker: CSP tests pass and the production build shows no CSP violation across all Settings screens. Remaining non-blocking notes (not acted on): no IPC rate limit, web download may trigger Chrome's multiple-downloads prompt, a hand-edited web `pdf` value exports nothing silently, pre-existing IPC handlers without sender checks.
- **L10** (2026-11-18): close. `docs/screenshots/settings.png` regenerated from the web build (1440x900). Final checks: 351 tests, type-check, lint 0 errors / 42 warnings (base 44), build, desktop smoke ("Prueba final del dictado local."). Delivery not started: publishing (push / PRs / merge) waits for the user's decision.
