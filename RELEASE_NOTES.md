**Only you can see it.** Cheshire is an invisible AI screen companion: press a shortcut, it captures your screen, sends the shot to *your own* model (Ollama, any OpenAI-compatible API, or Anthropic Claude) and streams the answer into a floating overlay that stays out of screen shares, recordings and other apps' screenshots. No account, no per-answer quota.

## Cheshire v1.1.2

Maintenance release. App features have not changed. If an older version is installed, uninstall it first. Your settings are kept.

- Published by Ridgepost Labs — <https://ridgepost-labs.net>
- Contact: <RPL@ridgepost-labs.net>
- Windows builds are **unsigned** — Windows SmartScreen may ask you to confirm “More info → Run anyway”.

## Downloads

| File | Platform | Notes |
| --- | --- | --- |
| `Cheshire.Setup.1.1.2.exe` | Windows 10/11 (x64) | Installer — choose install folder, Start-menu shortcut |
| `Cheshire.1.1.2.exe` | Windows 10/11 (x64) | Portable — single file, just run it |
| `Cheshire-1.1.2.AppImage` | Linux (x64) | `chmod +x` and run — Ubuntu, Debian, Mint, Pop!_OS, Fedora, Arch… (needs FUSE 2) |
| `cheshire_1.1.2_amd64.deb` | Debian / Ubuntu / Mint / Pop!_OS | `sudo apt install ./cheshire_1.1.2_amd64.deb` |

SHA-256 checksums for all four files are listed in `SHA256SUMS.txt`, attached to this release.

Config and conversations stay in the same folder as before (`%APPDATA%\Cheshire` on Windows, `~/.config/Cheshire` on Linux). Full source, tests and build scripts are in the repository. Cheshire is an independent implementation inspired by ScreenHelp's public feature set; it uses no ScreenHelp code or servers. MIT licensed.
