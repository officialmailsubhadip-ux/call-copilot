# CallCopilot

A stealth Windows desktop AI assistant overlay for live video calls (Zoom, Google Meet, Microsoft Teams). It captures the other speaker's system audio via Windows WASAPI loopback, transcribes and translates what they say in real time, and suggests a short, natural, human-sounding reply based on your instructions — while remaining invisible to screen sharing and recordings.

## Features

- **Stealth Overlay:** Frameless, transparent, always-on-top window with `setContentProtection(true)` (`WDA_EXCLUDEFROMCAPTURE` on Windows 10 2004+), opacity slider, draggable header, and click-through mode.
- **WASAPI Loopback Audio Capture:** Listens to system speaker output (no virtual audio cables required).
- **Live Streaming STT + Auto Language Detection:** Supports **Deepgram Nova-3** (WebSocket streaming) and **Groq Whisper** (`whisper-large-v3-turbo` with VAD chunking) for Bengali, Hindi, English, and more.
- **Live Translation:** Translates the other person's speech into your chosen target language.
- **Human-Sounding Reply Engine:** Uses **Google Gemini** or **Anthropic Claude** (BYOK) with modes (`Short`, `Casual`, `Polite`, `Custom`) and a custom instruction box.
- **Local Encrypted Key Storage:** API keys are encrypted locally using Electron `safeStorage` (Windows DPAPI) and never logged.
- **Optional Extras:** Copy-reply hotkey and one-click Post-Call Summary.

## Installation (Windows)

1. Download the latest `CallCopilot-Setup-x.x.x.exe` from **GitHub Releases**.
2. Run the NSIS installer and launch **CallCopilot**.

## API Key Setup

Click the **Settings (gear)** icon in the overlay and enter your own API keys:

1. **Speech-to-Text (choose one):**
   - **Deepgram** (recommended for lowest latency): Get a key from [console.deepgram.com](https://console.deepgram.com/).
   - **Groq Whisper** (ultra-low cost, great for Bengali/Hindi): Get a key from [console.groq.com](https://console.groq.com/).
2. **LLM for Translation & Replies (choose one):**
   - **Google Gemini** (default `gemini-flash-lite-latest`): Get a key from [aistudio.google.com](https://aistudio.google.com/).
   - **Anthropic Claude**: Get a key from [console.anthropic.com](https://console.anthropic.com/).

## Default Global Hotkeys

| Hotkey | Action |
| :--- | :--- |
| `Ctrl + Shift + H` | Show / Hide overlay |
| `Ctrl + Shift + C` | Toggle click-through mode |
| `Ctrl + Shift + M` | Cycle reply mode (`Short` → `Casual` → `Polite` → `Custom`) |
| `Ctrl + Shift + R` | Regenerate suggested reply |
| `Ctrl + Shift + Y` | Copy suggested reply to clipboard |

All hotkeys can be customized in **Settings**.

## Development

```bash
npm install
npm run dev
```

### Build Windows `.exe` locally

```bash
npm run typecheck
npm test
npm run dist:win
```

The NSIS installer will be output to `release/`.
