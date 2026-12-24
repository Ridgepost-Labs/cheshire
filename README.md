# Cheshire 🐈‍⬛👁

**Only you can see it.** An invisible AI screen companion — press a shortcut, Cheshire grabs a screenshot, sends it to *your* model, and streams the answer into a floating overlay that stays out of screen shares, recordings and other apps' screenshots.

Cheshire is an independent, local-first re-creation of the [ScreenHelp](https://screenhelp.ai) workflow with **no account and no per-answer quota** — every request goes straight from your PC to the AI provider you configure. Point it at Ollama for genuinely unlimited use.

Runs on **Windows 10/11** and **Linux** (Ubuntu, Debian, Mint, Pop!_OS, Fedora, Arch — AppImage and `.deb` builds included, `.rpm` target available). macOS packaging is configured too.

---

## Features

- **Global capture shortcut** — default `Ctrl+Shift+S` captures the display the overlay is on and fires the active prompt. Streaming reply usually starts in well under a second on a warm model.
- **Invisible overlay** — frameless, always-on-top, transparent panel. On Windows and macOS it uses OS content protection (`setContentProtection`), so it never appears in Zoom / Teams / Meet shares, OBS recordings or other apps' screenshots.
- **Chat overlay with memory** — type follow-ups in the composer; the model keeps the latest captures in context. Conversations persist between restarts (text only — screenshots are never written to disk).
- **Custom prompts + hotkeys** — save any number of standing prompts, each with its own shortcut. Built-ins: Answer, Explain, Summarize, Fix code, Write, Translate.
- **One-click capture** — the camera button in the composer (or a prompt chip in the empty state) runs the same capture → answer flow without touching the keyboard.
- **Vision-aware model picker** — the Ollama model list is tagged *vision* vs *text only* (via `/api/show` capabilities) so screenshots never fail silently.
- **Copy answer** — hover any reply and press Copy to grab its raw markdown; code blocks have their own Copy button.
- **Click-through (ghost) mode** — let the mouse pass straight through the panel to the app underneath, at a lower opacity. Toggle with `Ctrl+Alt+X`.
- **Providers** — Ollama (this PC or your home server), anything OpenAI-compatible (OpenAI, OpenRouter, Groq, Gemini, LM Studio, vLLM…), and Anthropic Claude. Streaming, stop button, connection test, model list from Ollama.
- **Markdown + math** — headings, lists, code blocks with copy button, tables of formulas rendered with KaTeX (`$...$`, `$$...$$`, `\(...\)`, `\[...\]`).
- **Tray icon** — show/hide, click-through, settings, reset chat, quit.
- **Resizable & remembers position** across monitors; move it with `Ctrl+Shift+←↑↓→` (Windows) or `Alt+Shift+arrows` (Linux/macOS).
- **No telemetry, no accounts, no licence checks — API keys encrypted with the OS keystore, screenshots never written to disk.** See [Security & privacy](#security--privacy).

---

## Quick start

Requirements: Node.js 20+ and npm.

```powershell
git clone https://github.com/Ridgepost-Labs/cheshire.git
cd cheshire
npm install            # if Electron's binary didn't download: node node_modules\electron\install.js
npm start              # Windows / macOS
```

Linux:

```bash
cd cheshire
npm install            # if needed: node node_modules/electron/install.js
npm run start:linux    # adds --no-sandbox for distros that restrict the Chromium sandbox
```

On first launch the overlay appears in the top-right corner. Open **Settings** (gear icon, tray → Settings…) and pick your provider + model.

### 1. Configure the AI (recommended: Ollama = unlimited)

**Local Ollama**

```bash
ollama pull qwen2.5vl:3b     # vision model, good at reading text in screenshots (~3 GB)
# smaller / faster alternatives: gemma3:4b, moondream, llava
```

Settings → AI Provider → *Ollama*, URL `http://127.0.0.1:11434`, click **Load Ollama models**, click the model chip, **Test connection**, **Save changes**.

**Ollama on your home server** — start it there with `OLLAMA_HOST=0.0.0.0 ollama serve` and set the URL to `http://<server-ip>:11434`. (Keep it to your LAN; the Ollama API has no auth.)

**Cloud keys (optional)** — OpenAI-compatible: paste base URL + key + model, e.g.
`https://api.openai.com/v1`, `https://openrouter.ai/api/v1`, `https://generativelanguage.googleapis.com/v1beta/openai`, `https://api.groq.com/openai/v1`.
Anthropic: paste a Claude API key.

The screenshots require a **vision** model. If you pick a text-only model, Cheshire tells you so instead of failing silently. `qwen2.5vl:3b` reads screens well but is a small model — for better accuracy on harder questions, run `qwen2.5vl:7b` / `gemma3:12b` or larger on the home server and point the Ollama URL at it.

### 2. Use it

| Action | Windows | Linux / macOS |
| --- | --- | --- |
| Capture screen → Answer | `Ctrl+Shift+S` | `Ctrl+Shift+S` |
| Show / hide overlay | `Ctrl+Shift+H` | `Ctrl+Shift+H` |
| Click-through (ghost) mode | `Ctrl+Alt+X` | `Ctrl+Alt+X` |
| New chat (clear) | `Ctrl+Shift+R` | `Ctrl+Shift+R` |
| Scroll answer | `Ctrl+Shift+A` / `Ctrl+Shift+Z` | `Ctrl+Shift+↑` / `Ctrl+Shift+↓` |
| Move overlay | `Ctrl+Shift+←↑↓→` | `Alt+Shift+←↑↓→` |

Every shortcut is editable in Settings → Shortcuts (click the button, press the combo; `Esc` cancels, `Backspace` clears). Prompts have their own shortcuts under Settings → Prompts.

`Ctrl+Shift+Space` is ScreenHelp's default and is often already claimed by an IME or another app, so Cheshire defaults to `Ctrl+Shift+S`. If your capture shortcut reports a conflict, pick any combo on the Shortcuts tab — Cheshire tells you when a shortcut is unavailable instead of failing silently.

---

## Download

Prebuilt packages are attached to the releases (and from a local build in `dist/`):

| Platform | File | Notes |
| --- | --- | --- |
| Windows 10/11 | `Cheshire.Setup.1.1.2.exe` | NSIS installer (choose install folder, Start-menu shortcut) |
| Windows 10/11 | `Cheshire.1.1.2.exe` | single-file portable exe — just run it |
| Linux | `Cheshire-1.1.2.AppImage` | `chmod +x` and run — any distro with FUSE 2 |
| Debian / Ubuntu / Mint / Pop!_OS | `cheshire_1.1.2_amd64.deb` | `sudo apt install ./cheshire_1.1.2_amd64.deb` |

### Unsigned builds

Windows builds are currently **unsigned**, so SmartScreen may show an "unknown publisher" warning.

Maintained by [Ridgepost Labs](https://ridgepost-labs.net). Contact: <RPL@ridgepost-labs.net>. Report security problems privately, as described in [SECURITY.md](SECURITY.md).

Privacy: Cheshire does not collect or transmit personal data — this program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it. See the [Privacy Policy](PRIVACY.md) for details.

---

## Build installers

Rebuild any time:

```bash
npm run dist:win      # dist/ → NSIS installer + portable .exe
npm run dist:linux    # dist/ → AppImage + .deb   (run on Linux/WSL)
npm run dist          # current platform
```

Linux packages are built inside WSL Ubuntu with `scripts/build-linux-wsl.sh` (from the project root in PowerShell: `wsl -d Ubuntu-26.04 -- bash "$(wsl wslpath -u ((Get-Location).Path + '\scripts\build-linux-wsl.sh'))"`). An `.rpm` target is available too — run `npx electron-builder --linux rpm` on a Fedora/RHEL machine (it needs `rpmbuild`, not present in the WSL Ubuntu image). Icons live in `src/assets/` (regenerate with `npm run icons`).

### Linux notes

- **Global shortcuts require an X11 session.** Electron's `globalShortcut` does not work under Wayland; choose “Ubuntu on Xorg” / “Plasma (X11)” at the login screen (their default XWayland session usually works).
- **Invisible-during-share** is a Windows/macOS OS-level feature. On Linux the overlay instead hides itself for ~200 ms while it takes the screenshot, so the capture is clean — but a live screen share *will* show the overlay. Run it on an X11 session on a display you don't share if that matters.
- Tray icon on GNOME needs the *AppIndicator and KStatusNotifierItem* extension; otherwise open Settings by launching Cheshire a second time.
- If the window looks black or square-cornered, your compositor isn't doing transparency — most modern desktops (GNOME, KDE, XFCE with compositing) are fine.
- The `.deb`/`.rpm` packages install `/usr/bin/cheshire` and a desktop entry.

---

## Project layout

```
src/
  main.js            Electron main: windows, hotkeys, capture, streaming, tray, IPC
  preload.js         contextBridge allow-listed API
  config.js          defaults + normalisation (userData/config.json)
  providers.js       Ollama · OpenAI-compatible · Anthropic streaming clients
  renderer/
    overlay.html/css/js   the invisible overlay
    markdown.js           tiny markdown + KaTeX renderer
    settings.html/css/js  settings window
  vendor/katex/      vendored KaTeX (fonts + css + js)
  assets/            generated icons
scripts/
  make-icons.js        generates the eye icon PNGs
  build-linux-wsl.sh   builds AppImage + deb inside WSL Ubuntu
.github/workflows/
  tests.yml            CI: runs the test suites on every push
SECURITY.md            data flow + hardening + vulnerability reporting
tests/
  test-providers.js    mock HTTP tests for all three providers + live Ollama test
  test-markdown.js     markdown/math renderer checks
  test-security.js     XSS/config-validation/source-hygiene checks
  hotkey-probe.js      lists which accelerators are free on this PC
  quiz-sample.html     sample practice page for trying a capture
```

Config and conversations live in:
- Windows: `%APPDATA%\Cheshire\config.json`, `conversations.json`, `cheshire.log`
- Linux: `~/.config/Cheshire/`

## Tests

```bash
npm test                      # markdown + security + provider suites
node tests/test-security.js   # markdown/XSS resistance, config validation, source hygiene
node tests/test-markdown.js   # markdown/KaTeX renderer checks
node tests/test-providers.js  # mock OpenAI + Anthropic SSE servers, error paths, live Ollama if running
node tests/hotkey-probe.js Control+Shift+S Control+Shift+Space   # see which combos are free
```

## Troubleshooting

- **“Shortcut unavailable: …”** — another app owns that key. Quit it (ScreenHelp registers `Ctrl+Shift+Space` while running) or record a different combo in Settings.
- **“Model … can't read screenshots (no vision support)”** — pull a vision model (`ollama pull qwen2.5vl:3b`) and select it.
- **“Could not reach Ollama…”** — is `ollama serve` running? Is the URL reachable from this PC?
- **Overlay vanished** — press `Ctrl+Shift+H` or use the tray icon; the window may also be on another monitor.

## Security & privacy

- **Screenshots go only to the provider you configure** (your Ollama, or your API endpoint). They are never written to disk — conversations are saved as text only. The app has no backend, no analytics, no update check.
- **API keys are encrypted at rest** with the OS keystore (Windows DPAPI / macOS Keychain / Linux keyring via Electron `safeStorage`); Settings → About shows whether encryption is active.
- **Hardened renderers** — context isolation, sandbox, strict CSP, an allow-listed preload bridge, an IPC trusted-sender guard, global denial of web permissions, escaped markdown, `trust: false` KaTeX, and external links restricted to `http(s)`.
- **No hooks, no keyloggers, no shell-outs** — only Electron's official global-shortcut and screen-capture APIs, used when you press the shortcut or click capture. The shipped app has zero runtime npm dependencies.

Details and how to report a vulnerability: [SECURITY.md](SECURITY.md). Privacy policy: [PRIVACY.md](PRIVACY.md).

## Responsible use

**Cheshire is provided for lawful use and for education. It is not made or offered for cheating.**

- Do not use it to cheat on an exam, test, assignment, certification or competition, or in an interview, class or workplace where the rules do not allow this kind of help.
- Do not use it to get around proctoring or monitoring software.
- The overlay stays out of screen shares for your privacy, not to hide help you are required to disclose.
- **If you misuse it anyway, that is your choice and your responsibility.** To the fullest extent the law allows, Ridgepost Labs accepts no responsibility for misuse or for what follows from it. In some places, helping someone cheat is an offence.

These notes do not change your rights under the [MIT License](LICENSE). Full terms: <https://ridgepost-labs.net/terms.html#use>.

## Relationship to ScreenHelp

Cheshire is an original implementation inspired by ScreenHelp's public feature set; it contains no ScreenHelp code, talks to no ScreenHelp servers, has no licence checks, and is not affiliated with ScreenHelp. Use it responsibly and in line with the rules of whatever you're working on.
