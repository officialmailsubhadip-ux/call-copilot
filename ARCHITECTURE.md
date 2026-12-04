# Architecture Design

## 1. High-Level System Overview

The application is a Windows-first **Electron + TypeScript + React + Vite** desktop application packaged with **electron-builder** (NSIS `.exe`). All processing happens locally on the user's machine, communicating directly with user-configured STT and LLM APIs using their own API keys (BYOK).

```
┌────────────────────────────────────────────────────────────────────┐
│                        Electron Main Process                       │
│                                                                    │
│  ┌──────────────────┐  ┌───────────────────┐  ┌─────────────────┐  │
│  │ Window Manager   │  │ Global Hotkeys    │  │ Secure Store    │  │
│  │ - Overlay (HUD)  │  │ - Ctrl+Shift+H    │  │ - safeStorage   │  │
│  │ - Settings Win   │  │ - Mode / Regen    │  │   (Win DPAPI)   │  │
│  │ - ContentProtect │  │ - Copy Reply      │  │ - JSON config   │  │
│  └────────┬─────────┘  └─────────┬─────────┘  └────────┬────────┘  │
│           │                      │                     │           │
│  ┌────────▼──────────────────────▼─────────────────────▼────────┐  │
│  │                    IPC Bridge (preload.ts)                   │  │
│  └────────┬────────────────────────────────────────────┬────────┘  │
└───────────┼────────────────────────────────────────────┼───────────┘
            │                                            │
┌───────────▼────────────────────────────────────────────▼───────────┐
│                     Renderer Process (React + Vite)                │
│                                                                    │
│  ┌─────────────────────────┐    ┌───────────────────────────────┐  │
│  │ WASAPI Loopback Capture │    │ STT Client                    │  │
│  │ (getDisplayMedia +      │───▶│ - Deepgram WebSocket (Nova-3) │  │
│  │  AudioWorklet PCM/WAV)  │    │ - Groq Whisper (VAD chunks)   │  │
│  └─────────────────────────┘    └──────────────┬────────────────┘  │
│                                                │                   │
│  ┌─────────────────────────┐    ┌──────────────▼────────────────┐  │
│  │ Overlay HUD / Settings  │◀───│ Translation & Reply Engine    │  │
│  │ - Transcript + Trans.   │    │ - Gemini generateContent API  │  │
│  │ - Suggested Reply       │    │ - Anthropic Messages API      │  │
│  │ - Mode / Opacity / Drag │    │ - Post-call Summary           │  │
│  └─────────────────────────┘    └───────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────┘
```

---

## 2. Core Subsystems

### 2.1 Stealth Overlay Window (`electron/main.ts`)
- **Frameless & Transparent:** `frame: false`, `transparent: true`, `hasShadow: false`, `resizable: true`, `skipTaskbar: true`.
- **Always On Top:** `win.setAlwaysOnTop(true, 'screen-saver')` so it stays above fullscreen Zoom/Meet/Teams windows.
- **Screen-Share Exclusion:** `win.setContentProtection(true)` calls Windows `SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE)` (Windows 10 2004+), hiding the overlay from Zoom, Google Meet, Microsoft Teams, OBS, and Windows Snipping Tool.
- **Click-Through Toggle:** `win.setIgnoreMouseEvents(ignore, { forward: true })` allows mouse clicks to pass through the overlay to the call window underneath while keeping a small interactive control bar or hotkey toggle.
- **Opacity Control:** Controlled via CSS/React alpha or `win.setOpacity(value)` (clamped between `0.2` and `1.0`).

### 2.2 Global Hotkeys (`electron/hotkeys.ts`)
Registered via Electron `globalShortcut` in the main process (customizable in Settings):
- `Ctrl+Shift+H` — Show / Hide overlay
- `Ctrl+Shift+C` — Toggle Click-Through mode
- `Ctrl+Shift+M` — Cycle Reply Mode (`Short` → `Casual` → `Polite` → `Custom`)
- `Ctrl+Shift+R` — Regenerate reply from latest transcript
- `Ctrl+Shift+Y` — Copy suggested reply to clipboard

### 2.3 System Audio Capture (WASAPI Loopback)
- In `electron/main.ts`, `session.defaultSession.setDisplayMediaRequestHandler` intercepts `navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })` and responds with `{ video: primaryScreenSource, audio: 'loopback' }`.
- In the renderer (`src/audio/loopbackCapture.ts`), the video track is immediately stopped (we only need system audio), and the `MediaStream` audio track is fed into an `AudioContext` + `AudioWorkletNode` (or `ScriptProcessorNode` fallback) to capture 16kHz mono 16-bit PCM frames:
  - **Deepgram mode:** Streams raw `Int16` linear16 PCM frames continuously over WebSocket.
  - **Groq Whisper mode:** Uses a lightweight energy-based Voice Activity Detector (VAD) to buffer speech segments (splitting on ~600ms silence or max 6s chunks), encodes them as a valid 16kHz mono WAV `Blob`, and posts to Groq's `/openai/v1/audio/transcriptions` endpoint.

### 2.4 Streaming STT & Language Detection
- **Deepgram Nova-3 (`wss://api.deepgram.com/v1/listen`):**
  - Query params: `model=nova-3&encoding=linear16&sample_rate=16000&channels=1&interim_results=true&endpointing=400&smart_format=true` plus `detect_language=true` (when source language is `auto`) or `language=<code>`.
  - Streams interim transcripts immediately and commits final utterances on `is_final` / `speech_final`.
- **Groq Whisper (`https://api.groq.com/openai/v1/audio/transcriptions`):**
  - Model: `whisper-large-v3-turbo`.
  - Supports automatic language detection (Bengali, Hindi, English, etc.) or explicit ISO-639-1 language hint.

### 2.5 Live Translation & Reply Engine (`src/services/llm.ts`)
- **Providers Supported:**
  - **Google Gemini:** `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` (default `gemini-2.5-flash` for ultra-low latency).
  - **Anthropic Claude:** `POST https://api.anthropic.com/v1/messages` (default `claude-3-5-haiku-latest` or `claude-sonnet-4-20250514`).
- **Two-Part Pipeline:**
  1. **Live Translation:** When a new final transcript utterance arrives (or when source language differs from target language), translate the utterance into the user's `targetLanguage`. (If source already matches target, display directly or clean up).
  2. **Reply Suggestion:** Triggered automatically on finalized utterances (debounced) or manually via `Regenerate` hotkey. Uses the exact required system prompt combined with the user's selected **Tone/Mode** (`Short`, `Casual`, `Polite`, `Custom`), **Reply Language**, **Max Length**, **Custom Instruction**, and the rolling transcript window (last ~8–10 turns).
- **Post-Call Summary:** On "End Call / Summary", sends the session transcript to the configured LLM to generate a concise bulleted recap (key points, questions asked, action items).

### 2.6 Local Settings & Key Security (`electron/store.ts`)
- Settings are persisted to `app.getPath('userData')/settings.json`.
- API keys (`deepgramApiKey`, `groqApiKey`, `geminiApiKey`, `anthropicApiKey`) are encrypted using `safeStorage.encryptString()` (Windows DPAPI) and stored as base64 strings under `encryptedKeys`.
- Keys are **never logged** to stdout/stderr or renderer devtools. When the main process passes settings to the renderer or proxies/returns keys, it only exposes what is needed and masks keys in UI inputs (`type="password"`).

### 2.7 Packaging & Release
- `electron-builder` builds a Windows x64 NSIS installer (`CallCopilot-Setup-${version}.exe`).
- `.github/workflows/release.yml` runs on `push` tags matching `v*` on `windows-latest`, installs dependencies, builds Vite + Electron TypeScript, and publishes the `.exe` + `latest.yml` to GitHub Releases.
