# Changelog

## 1.1.2 — 2026-12-23

Maintenance release. App features have not changed. If an older version is installed, uninstall it first. Your settings are kept.

## 1.1.1 — 2026-12-22

- Added `PRIVACY.md` and a **Download** section in the README.
- Added a GitHub Actions `build` workflow that builds the Windows installer/portable and Linux AppImage/deb artifacts on version tags and on manual dispatch.
- Windows builds remain unsigned; removed the unused code-signing setup.

## 1.1.0 — 2026-12-20

### Added
- One-click **capture button** in the composer and clickable prompt chips in the empty state (no keyboard needed).
- **Copy** button on every answer (raw markdown); code blocks already had one.
- **Vision-aware Ollama model picker**: models are tagged *vision* / *text only* via `/api/show`, with a warning when a text-only model is selected.
- Settings → About: **API keys at rest** status and **Reset all settings to defaults**.
- `SECURITY.md`, CI test workflow, `tests/test-security.js`, `npm test`.

### Security & privacy
- API keys (`openaiApiKey`, `anthropicApiKey`) are now encrypted at rest via Electron `safeStorage` (Windows DPAPI, macOS Keychain, Linux keyring). Falls back to the user-only config file only when no keystore exists, and reports that in the UI.
- IPC hardening: every handler now requires the sender to be Cheshire's own overlay or settings window; inputs are validated and bounded; provider endpoints must be `http(s)`.
- All Chromium permission requests (camera, mic, geolocation, notifications, clipboard-read…) are denied globally.
- Strict CSP additions (`object-src 'none'`, `base-uri 'none'`, `form-action 'none'`); external links validated and limited to `http(s)`; KaTeX `trust: false`; settings shortcut labels escaped.
- In-memory screenshots are pruned to the four newest captures; older ones are dropped from memory.

### Fixed
- Rapid back-to-back requests could leave the overlay stuck in “Answering…” or fail to abort the older stream; the streaming slot is now token-checked.
- A follow-up that included a capture in recent history no longer re-sends the same screenshot twice.
- A capture of a conversation with many screenshots no longer grows memory without bound.
- Linux `.deb` maintainer contact fixed (was a placeholder address).

## 1.0.0 — 2026-12-20

Initial public release: invisible overlay, global capture shortcut, streaming answers from Ollama / OpenAI-compatible / Anthropic, custom prompts with hotkeys, click-through mode, chat memory, KaTeX + markdown, click-through opacity, tray icon, Windows + Linux packages.
