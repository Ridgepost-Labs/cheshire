# Privacy Policy

**Summary: Cheshire does not collect, store or transmit any personal data to the project maintainers. It has no backend, no account system, no analytics and no telemetry.**

This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it.

## What the app processes and where it goes

| Data | Purpose | Where it goes |
| --- | --- | --- |
| Screenshots you capture | Sent with your prompt to the AI provider you configured so the model can answer | Only to the provider you configured (local/self-hosted Ollama, or the API endpoint you entered). Held in memory for the session; never written to disk by Cheshire. |
| Conversation text | Local chat history | `conversations.json` in your OS user-data folder (last 40 conversations, text only). |
| Settings, provider URL, model name | App configuration | `config.json` in your OS user-data folder. |
| API keys, if you enter any | Authenticate with your chosen provider | `config.json`, encrypted with your operating system's keystore (Windows DPAPI, macOS Keychain, libsecret/kwallet on Linux) when one is available. |
| Local log (`cheshire.log`) | Troubleshooting | Your OS user-data folder; timestamps, model names, image sizes and error messages — no screenshot content and no API keys. |

The project maintainers operate no servers and receive none of this data. Network requests go only to the model endpoint(s) you configure. Data sent to a third-party AI provider is handled under that provider's own privacy policy.

## Third-party components

- **Electron** (MIT) — application runtime.
- **KaTeX** (MIT) — math rendering, bundled in the app.
- **Your AI provider** — Ollama (MIT) if self-hosted, or whichever OpenAI-compatible / Anthropic service you choose to configure.

## Your choices

- Run Ollama on your own machine or LAN to keep everything local.
- Clear history in the app (New chat / tray → Reset chat) or delete the files in your user-data folder (`%APPDATA%\Cheshire` on Windows, `~/.config/Cheshire` on Linux).
- Uninstall the app and delete the user-data folder to remove all locally stored data.

## Changes

This policy lives in the open-source repository, so any change is visible in its history.

_Last updated: 2026-12-20._
