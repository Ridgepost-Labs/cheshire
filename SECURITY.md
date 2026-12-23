# Security & privacy

Cheshire is a local desktop app. It has no backend, no accounts, no analytics and no auto-updater.

## Data flow

| What | Where it goes |
| --- | --- |
| Screenshots | Only to the AI provider **you** configure (Ollama on localhost/LAN, or the API endpoint you entered). Never to Cheshire or any third party. Screenshots stay in memory for the session and are **never written to disk**. |
| Chat text | Stored locally in `conversations.json` (last 40 conversations, text only). |
| API keys | Stored in `config.json`, encrypted with the OS keystore via Electron `safeStorage` — DPAPI on Windows, Keychain on macOS, libsecret/kwallet on Linux. If no real keystore is available (e.g. a headless Linux box without a keyring), the About tab says "Plain" instead of pretending. |
| Network | The configured provider URL only. The model picker talks to the configured Ollama URL. There is no phone-home, no update check, no crash reporting. |

## Hardening in the app

- **Renderer isolation** — both windows run with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`; the preload bridge exposes a fixed allow-list of channels only.
- **IPC sender guard** — every IPC handler rejects calls that do not come from Cheshire's own overlay or settings window.
- **CSP** — strict `default-src 'self'` policy with no remote scripts, objects, plugins or form posts; navigation and window-opening are blocked, external links are restricted to `http(s)` and opened in the system browser.
- **Model output is untrusted** — markdown is HTML-escaped before formatting; only `http(s)` links become anchors; images are not rendered from markdown; KaTeX runs with `trust: false`; code blocks are escaped.
- **No web permissions** — Chromium permission requests (camera, microphone, geolocation, notifications, clipboard-read, …) are denied globally.
- **No OS hooks, no keylogging** — only Electron's official `globalShortcut` registrations and `desktopCapturer` at the moment the user presses the capture shortcut or clicks the capture button.
- **Config validation** — provider URLs must be `http(s)`; sizes, ranges and prompt counts are bounded.
- **Screen-capture protection** — on Windows/macOS the overlay uses the documented OS content-protection API so it stays out of shares/recordings. On Linux the overlay hides itself for the moment of capture instead.
- **Minimal dependencies** — the shipped app has zero runtime npm dependencies; only Electron. Dev tooling (`electron-builder`, `katex` for vendoring) is not shipped as code.

## Supply chain

- `package-lock.json` is committed; CI installs with `npm ci`.
- `npm audit --omit=dev` reports 0 vulnerabilities (no production dependencies). Dev-only build tooling may report advisories in transitive packages; rebuild artifacts in a clean environment if that matters to you.

## Verifying a download

Checksums for every release asset are in the release notes (SHA-256). Builds are **not code-signed** (no certificate), so Windows SmartScreen may show the usual "unknown publisher" prompt.

## Reporting a vulnerability

Please use GitHub's private vulnerability reporting on this repository (Security → Report a vulnerability). Do not open a public issue for security problems.
