# Features & Competitive Research

This document summarizes the architectural patterns and common features observed in open-source live-call AI assistants, along with improvements planned for **CallCopilot** (working title).

## 1. Reference Projects & Licensing

| Project | License | Stack | Key Architectural Takeaways |
| :--- | :--- | :--- | :--- |
| **`iskandaryv/meetingly-ai`** | **Apache-2.0** | Electron + React + Vite + TypeScript + Tailwind | Clean separation between the Electron desktop app (`app/`) and API routing; supports Zoom/Meet/Teams with screen-share stealth protection and real-time copilot answers. |
| **`evinjohnn/natively-cluely-ai-assistant`** | **Personal Use Source License** (non-commercial) | Electron + local-first context engine | Local-first privacy, BYOK (Bring Your Own Key), rolling context window management, and stealth overlay window hidden from screen sharing. |
| **`Zackriya-Solutions/meeting-minutes` (Meetily)** | **MIT** | Tauri + Rust + Next.js | System audio loopback + mic separation, local-first storage, post-call summaries. |

> **Compliance Note:** No code was copied from any reference repository. Only high-level architectural patterns and public official documentation (Electron, Microsoft WASAPI, Deepgram, Groq, Google Gemini, Anthropic Claude) were used.

---

## 2. Common Features Across Live Call Assistants

1. **Stealth Overlay Window**
   - Frameless, transparent, always-on-top floating window.
   - Excluded from screen sharing and recordings (`setContentProtection(true)` on Windows using `WDA_EXCLUDEFROMCAPTURE`).
   - Global keyboard shortcut to toggle visibility instantly.
   - Click-through mode so the user can interact with the call window underneath.
2. **System Audio Capture (Other Speaker)**
   - Captures speaker output via Windows WASAPI loopback (`session.setDisplayMediaRequestHandler` with `audio: 'loopback'`), isolating what the other person says without requiring virtual audio cables.
3. **Real-Time Speech-to-Text (STT)**
   - Streaming transcription with interim and final utterances, or fast VAD-chunked transcription.
4. **AI Reply Generation**
   - Sends recent conversation transcript + user context/persona to an LLM to generate a suggested response.
5. **Local Settings & BYOK**
   - Users bring their own API keys stored locally rather than routing through a third-party SaaS backend.

---

## 3. What We Improve in This App

1. **First-Class Live Translation (Multilingual Calls)**
   - Many assistants assume English-only calls. Our app detects the other person's spoken language automatically (including **Bengali, Hindi, English**, and more) and displays **both the live transcript and its translation** into the user's chosen target language.
2. **Natural, Human-Sounding Short Replies**
   - Most AI assistants output verbose, robotic bulleted lists that are impossible to read aloud naturally in a live call. We enforce a strict, spoken-word system prompt (1–2 short sentences, everyday words, no AI-isms) and provide instant **Tone/Mode switching** (`Short`, `Casual`, `Polite`, `Custom`) via hotkeys.
3. **Dual STT Engine Choice (Latency vs. Cost)**
   - **Deepgram Nova-3 WebSocket** for true sub-300ms streaming with interim results and `detect_language=true`.
   - **Groq Whisper (`whisper-large-v3-turbo`)** with client-side VAD (Voice Activity Detection) chunking for ultra-low-cost, high-accuracy multilingual transcription (especially strong for Bengali/Hindi).
4. **Encrypted Local Key Storage**
   - API keys are encrypted at rest using Electron's `safeStorage` (Windows DPAPI) and never logged to console or disk in plaintext.
5. **Zero-Friction Windows Distribution**
   - Automated GitHub Actions workflow building a signed-ready Windows NSIS `.exe` installer on every `v*` tag, plus optional **Copy Reply** hotkey and **Post-Call Summary**.
