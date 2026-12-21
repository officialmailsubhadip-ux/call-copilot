import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Copy,
  Check,
  EyeOff,
  FileText,
  Headphones,
  Mic,
  MicOff,
  MousePointerClick,
  RefreshCw,
  Settings,
  Shield,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import {
  AppSettings,
  DEFAULT_SETTINGS,
  ReplyMode,
  TranscriptEntry,
} from '../shared/types';
import { LoopbackAudioCapture } from './audio/loopbackCapture';
import { DeepgramStreamClient, transcribeGroqWhisper } from './services/stt';
import {
  generateCallSummary,
  generateSuggestedReply,
  translateUtterance,
} from './services/llm';
import { SettingsPanel } from './components/SettingsPanel';

const REPLY_MODES: ReplyMode[] = ['short', 'casual', 'polite', 'custom'];

export const App: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [showSettings, setShowSettings] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isClickThrough, setIsClickThrough] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [interimText, setInterimText] = useState('');
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [suggestedReply, setSuggestedReply] = useState('');
  const [isGeneratingReply, setIsGeneratingReply] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [summaryText, setSummaryText] = useState<string | null>(null);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [autoReply, setAutoReply] = useState(true);

  const captureRef = useRef<LoopbackAudioCapture | null>(null);
  const deepgramRef = useRef<DeepgramStreamClient | null>(null);
  const settingsRef = useRef<AppSettings>(settings);
  const transcriptRef = useRef<TranscriptEntry[]>(transcript);
  const replyRef = useRef<string>(suggestedReply);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const replyDebounceRef = useRef<number | null>(null);
  const lastReplyAtRef = useRef<number>(0);
  const rateLimitUntilRef = useRef<number>(0);
  const autoReplyRef = useRef<boolean>(autoReply);

  settingsRef.current = settings;
  transcriptRef.current = transcript;
  replyRef.current = suggestedReply;
  autoReplyRef.current = autoReply;

  useEffect(() => {
    window.electronAPI?.getSettings().then((loaded) => {
      setSettings(loaded);
    });
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcript, interimText, isGeneratingReply]);

  const triggerReplyGeneration = useCallback(
    async (entries: TranscriptEntry[], activeSettings: AppSettings, force = false) => {
      if (entries.length === 0) return;
      const now = Date.now();
      if (!force && now < rateLimitUntilRef.current) {
        return;
      }

      setIsGeneratingReply(true);
      lastReplyAtRef.current = now;
      try {
        const reply = await generateSuggestedReply(entries, activeSettings);
        if (reply) {
          setSuggestedReply(reply);
          const targetId = entries[entries.length - 1].id;
          setTranscript((prev) =>
            prev.map((item) =>
              item.id === targetId ? { ...item, suggestedReply: reply } : item
            )
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to generate reply';
        if (msg.includes('429')) {
          rateLimitUntilRef.current = Date.now() + 15000;
          setErrorMsg('API rate limit reached — pausing auto-replies for 15s (click Answer Now anytime).');
        } else {
          setErrorMsg(msg);
        }
      } finally {
        setIsGeneratingReply(false);
      }
    },
    []
  );

  const scheduleAutoReply = useCallback(() => {
    if (!autoReplyRef.current) return;
    if (replyDebounceRef.current !== null) {
      window.clearTimeout(replyDebounceRef.current);
    }

    const elapsed = Date.now() - lastReplyAtRef.current;
    const minCooldownMs = 8000;
    const waitMs = Math.max(2500, minCooldownMs - elapsed);

    replyDebounceRef.current = window.setTimeout(() => {
      replyDebounceRef.current = null;
      if (autoReplyRef.current && transcriptRef.current.length > 0) {
        void triggerReplyGeneration(transcriptRef.current, settingsRef.current, false);
      }
    }, waitMs);
  }, [triggerReplyGeneration]);

  const handleFinalUtterance = useCallback(
    async (originalText: string, detectedLanguage?: string) => {
      const currentSettings = settingsRef.current;
      let translatedText = originalText;
      if (Date.now() >= rateLimitUntilRef.current) {
        try {
          translatedText = await translateUtterance(
            originalText,
            detectedLanguage,
            currentSettings
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Translation failed';
          if (msg.includes('429')) {
            rateLimitUntilRef.current = Date.now() + 15000;
            setErrorMsg('Rate limit reached — showing live transcript without translation for 15s.');
          } else {
            setErrorMsg(msg);
          }
        }
      }

      const entry: TranscriptEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        originalText,
        translatedText,
        detectedLanguage,
        timestamp: Date.now(),
      };

      const nextTranscript = [...transcriptRef.current.slice(-60), entry];
      setTranscript(nextTranscript);
      scheduleAutoReply();
    },
    [scheduleAutoReply]
  );

  const startListening = async () => {
    setErrorMsg(null);
    const active = settingsRef.current;

    if (active.sttProvider === 'deepgram' && !active.deepgramApiKey) {
      setErrorMsg('Add your Deepgram API key in Settings first.');
      setShowSettings(true);
      return;
    }
    if (active.sttProvider === 'groq' && !active.groqApiKey) {
      setErrorMsg('Add your Groq API key in Settings first.');
      setShowSettings(true);
      return;
    }

    const capture = new LoopbackAudioCapture();
    captureRef.current = capture;

    if (active.sttProvider === 'deepgram') {
      const dg = new DeepgramStreamClient({
        apiKey: active.deepgramApiKey,
        sourceLanguage: active.sourceLanguage,
        onTranscript: (res) => {
          if (res.isFinal) {
            setInterimText('');
            void handleFinalUtterance(res.text, res.detectedLanguage);
          } else {
            setInterimText(res.text);
          }
        },
        onError: (err) => setErrorMsg(err.message),
      });
      deepgramRef.current = dg;
      dg.connect();

      await capture.start({
        audioSource: active.audioSource,
        micDeviceId: active.micDeviceId,
        onPcmFrame: (pcm16) => dg.sendAudio(pcm16),
        onLevel: (rms) => setAudioLevel(Math.min(1, rms * 10)),
        onError: (err) => setErrorMsg(err.message),
      });
    } else {
      await capture.start({
        audioSource: active.audioSource,
        micDeviceId: active.micDeviceId,
        onSpeechSegment: async (wavBlob) => {
          try {
            const res = await transcribeGroqWhisper(
              wavBlob,
              settingsRef.current.groqApiKey,
              settingsRef.current.sourceLanguage
            );
            if (res.text) {
              await handleFinalUtterance(res.text, res.detectedLanguage);
            }
          } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : 'Groq STT failed');
          }
        },
        onLevel: (rms) => setAudioLevel(Math.min(1, rms * 10)),
        onError: (err) => setErrorMsg(err.message),
      });
    }

    setIsListening(true);
  };

  const stopListening = async () => {
    if (replyDebounceRef.current !== null) {
      window.clearTimeout(replyDebounceRef.current);
      replyDebounceRef.current = null;
    }
    deepgramRef.current?.close();
    deepgramRef.current = null;
    await captureRef.current?.stop();
    captureRef.current = null;
    setIsListening(false);
    setAudioLevel(0);
    setInterimText('');
  };

  const handleCopyText = useCallback(async (text: string, id = 'latest') => {
    if (!text) return;
    if (window.electronAPI) {
      await window.electronAPI.copyToClipboard(text);
    } else {
      await navigator.clipboard.writeText(text);
    }
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1400);
  }, []);

  const handleModeChange = useCallback(
    async (mode: ReplyMode) => {
      const updated = { ...settingsRef.current, replyMode: mode };
      setSettings(updated);
      await window.electronAPI?.saveSettings(updated);
      if (transcriptRef.current.length > 0) {
        void triggerReplyGeneration(transcriptRef.current, updated);
      }
    },
    [triggerReplyGeneration]
  );

  const toggleAudioSource = async () => {
    const nextSource = settings.audioSource === 'loopback' ? 'mic' : 'loopback';
    const updated = { ...settings, audioSource: nextSource } as AppSettings;
    setSettings(updated);
    await window.electronAPI?.saveSettings(updated);
    if (isListening) {
      await stopListening();
    }
  };

  // Listen to global hotkeys & click-through changes from Electron Main
  useEffect(() => {
    if (!window.electronAPI) return;

    const unsubHotkey = window.electronAPI.onHotkeyAction((action) => {
      if (action === 'cycle-mode') {
        const idx = REPLY_MODES.indexOf(settingsRef.current.replyMode);
        const nextMode = REPLY_MODES[(idx + 1) % REPLY_MODES.length];
        void handleModeChange(nextMode);
      } else if (action === 'regenerate-reply') {
        void triggerReplyGeneration(transcriptRef.current, settingsRef.current);
      } else if (action === 'copy-reply') {
        void handleCopyText(replyRef.current, 'latest');
      }
    });

    const unsubClick = window.electronAPI.onClickThroughChanged((ignored) => {
      setIsClickThrough(ignored);
    });

    return () => {
      unsubHotkey();
      unsubClick();
    };
  }, [handleCopyText, handleModeChange, triggerReplyGeneration]);

  const handleSaveSettings = async (updated: AppSettings) => {
    setSettings(updated);
    const res = await window.electronAPI?.saveSettings(updated);
    if (res && !res.ok && res.error) {
      setErrorMsg(res.error);
    } else if (res?.error) {
      setErrorMsg(res.error);
    }
  };

  const handleOpacityChange = async (value: number) => {
    const updated = { ...settings, opacity: value };
    setSettings(updated);
    await window.electronAPI?.setOpacity(value);
  };

  const handleGenerateSummary = async () => {
    setIsSummarizing(true);
    try {
      const summary = await generateCallSummary(transcript, settings);
      setSummaryText(summary);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Summary failed');
    } finally {
      setIsSummarizing(false);
    }
  };

  if (showSettings) {
    return (
      <SettingsPanel
        settings={settings}
        onSave={handleSaveSettings}
        onClose={() => setShowSettings(false)}
      />
    );
  }

  return (
    <div className="flex h-full flex-col rounded-xl border border-slate-700/70 bg-slate-950/90 text-slate-100 shadow-2xl backdrop-blur-md">
      {/* Top Drag Bar */}
      <header className="drag-region flex items-center justify-between border-b border-slate-800/80 px-3 py-2">
        <div className="flex items-center gap-1.5">
          <span
            className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300 border border-emerald-500/30"
            title="Hidden from screen share & recordings (WDA_EXCLUDEFROMCAPTURE)"
          >
            <Shield className="h-3 w-3" />
            Stealth
          </span>

          <button
            type="button"
            onClick={() => (isListening ? void stopListening() : void startListening())}
            className={`no-drag flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
              isListening
                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40 hover:bg-rose-500/30'
                : 'bg-indigo-600 text-white hover:bg-indigo-500'
            }`}
          >
            {isListening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            {isListening ? 'Stop' : 'Listen'}
          </button>

          <button
            type="button"
            onClick={() => void toggleAudioSource()}
            title={
              settings.audioSource === 'loopback'
                ? 'Source: System Audio (Loopback). Click to switch to Mic/Stereo Mix'
                : 'Source: Mic / Stereo Mix. Click to switch to System Loopback'
            }
            className={`no-drag flex items-center gap-1 rounded px-1.5 py-1 text-[10px] border transition ${
              settings.audioSource === 'mic'
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                : 'border-slate-700 bg-slate-800/80 text-slate-300 hover:bg-slate-700'
            }`}
          >
            {settings.audioSource === 'loopback' ? (
              <Volume2 className="h-3 w-3" />
            ) : (
              <Headphones className="h-3 w-3" />
            )}
            {settings.audioSource === 'loopback' ? 'Sys' : 'Mic'}
          </button>

          {isListening && (
            <div className="h-1.5 w-8 overflow-hidden rounded-full bg-slate-800" title="Audio Input Level">
              <div
                className="h-full bg-emerald-400 transition-all duration-75"
                style={{ width: `${Math.round(audioLevel * 100)}%` }}
              />
            </div>
          )}
        </div>

        <div className="no-drag flex items-center gap-1">
          <input
            type="range"
            min={0.3}
            max={1}
            step={0.05}
            value={settings.opacity}
            onChange={(e) => void handleOpacityChange(parseFloat(e.target.value))}
            title="Overlay Opacity"
            className="w-12 accent-indigo-500 cursor-pointer"
          />

          <button
            type="button"
            onClick={() => void window.electronAPI?.setClickThrough(!isClickThrough)}
            title="Toggle Click-Through (Ctrl+Shift+C)"
            className={`rounded p-1.5 transition ${
              isClickThrough
                ? 'bg-amber-500/20 text-amber-300'
                : 'text-slate-400 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <MousePointerClick className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => void handleGenerateSummary()}
            disabled={isSummarizing || transcript.length === 0}
            title="Post-Call Summary"
            className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-40"
          >
            <FileText className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setShowSettings(true)}
            title="Settings"
            className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => void window.electronAPI?.toggleOverlay()}
            title="Hide Overlay (Ctrl+Shift+H)"
            className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <EyeOff className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Error Banner */}
      {errorMsg && (
        <div className="flex items-center justify-between bg-rose-950/70 border-b border-rose-800/60 px-3 py-1.5 text-[11px] text-rose-200">
          <span className="truncate">{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="ml-2">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* WhatsApp-Style Live Q&A Chat Feed */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3">
        {transcript.length === 0 && !interimText ? (
          <div className="flex h-full flex-col items-center justify-center text-center text-xs text-slate-500 px-4">
            <p className="font-medium text-slate-300">Ready to listen to the interview</p>
            <p className="mt-1 leading-relaxed">
              Click <span className="text-indigo-400 font-medium">Listen</span> to capture system audio
              (Zoom, Meet, Teams). Questions &amp; AI answers will appear here like chat messages.
            </p>
            <p className="mt-2 text-[11px] text-slate-500">
              Using Bluetooth headset or WhatsApp call? Switch <span className="text-slate-300">Sys / Mic</span> above if the green audio bar doesn&apos;t move.
            </p>
          </div>
        ) : (
          <>
            {transcript.map((item) => (
              <div key={item.id} className="space-y-1.5">
                {/* Left Bubble: Other Speaker / Question */}
                <div className="flex justify-start">
                  <div className="max-w-[88%] rounded-2xl rounded-tl-sm bg-slate-800/90 border border-slate-700/70 px-3 py-2 space-y-1 shadow-sm">
                    <div className="flex items-center justify-between gap-3 text-[10px] text-slate-400">
                      <span className="font-semibold text-sky-300">
                        Interviewer / Speaker
                        {item.detectedLanguage ? ` (${item.detectedLanguage})` : ''}
                      </span>
                      <span>
                        {new Date(item.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="text-xs text-slate-100 leading-relaxed">
                      {item.translatedText}
                    </p>
                    {item.translatedText !== item.originalText && (
                      <p className="text-[11px] text-slate-400 italic">{item.originalText}</p>
                    )}
                  </div>
                </div>

                {/* Right Bubble: Suggested Answer */}
                {item.suggestedReply && (
                  <div className="flex justify-end">
                    <div className="max-w-[88%] rounded-2xl rounded-tr-sm bg-indigo-950/90 border border-indigo-500/40 px-3 py-2 space-y-1 shadow-sm">
                      <div className="flex items-center justify-between gap-3 text-[10px] text-indigo-300">
                        <span className="font-semibold flex items-center gap-1">
                          <Sparkles className="h-3 w-3" />
                          Your Reply
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyText(item.suggestedReply!, item.id)}
                          className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-indigo-200 hover:bg-indigo-800/60"
                          title="Copy this reply"
                        >
                          {copiedId === item.id ? (
                            <Check className="h-3 w-3 text-emerald-300" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </button>
                      </div>
                      <p className="text-[13px] text-white leading-snug">
                        {item.suggestedReply}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            ))}

            {interimText && (
              <div className="flex justify-start">
                <div className="max-w-[85%] rounded-2xl rounded-tl-sm border border-dashed border-slate-700/80 bg-slate-900/60 px-3 py-1.5 text-xs text-slate-400 italic">
                  {interimText}...
                </div>
              </div>
            )}

            {isGeneratingReply && (
              <div className="flex justify-end">
                <div className="rounded-2xl rounded-tr-sm bg-indigo-950/60 border border-indigo-500/30 px-3 py-1.5 text-xs text-indigo-300 animate-pulse">
                  Typing suggested reply...
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </>
        )}
      </div>

      {/* Bottom Controls Bar */}
      <div className="border-t border-slate-800/90 bg-slate-900/90 p-2.5 space-y-2 rounded-b-xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1">
            {REPLY_MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => void handleModeChange(mode)}
                className={`rounded px-2 py-0.5 text-[10px] font-medium capitalize transition ${
                  settings.replyMode === mode
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setAutoReply((prev) => !prev)}
              title="Toggle Auto-Reply vs Manual (recommended for 5-10 min long questions)"
              className={`rounded px-1.5 py-0.5 text-[10px] font-medium border transition ${
                autoReply
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
              }`}
            >
              {autoReply ? 'Auto Reply' : 'Manual Reply'}
            </button>
            <span className="text-[10px] text-slate-400">
              {settings.replyLanguage}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <input
            type="text"
            value={settings.customInstruction}
            onChange={(e) => setSettings({ ...settings, customInstruction: e.target.value })}
            onBlur={() => void window.electronAPI?.saveSettings(settings)}
            placeholder="Quick instruction (e.g. answer for Micro1 role)..."
            className="flex-1 rounded bg-slate-800/80 px-2 py-1 text-[11px] text-slate-200 placeholder:text-slate-500 border border-slate-700/70"
          />

          <button
            type="button"
            onClick={() => void triggerReplyGeneration(transcript, settings, true)}
            disabled={isGeneratingReply || transcript.length === 0}
            title="Answer Now / Regenerate (Ctrl+Shift+R)"
            className="flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700 disabled:opacity-40"
          >
            <RefreshCw className={`h-3 w-3 ${isGeneratingReply ? 'animate-spin' : ''}`} />
            Answer
          </button>

          <button
            type="button"
            onClick={() => void handleCopyText(suggestedReply, 'latest')}
            disabled={!suggestedReply}
            title="Copy Latest Reply (Ctrl+Shift+Y)"
            className="flex items-center gap-1 rounded bg-indigo-600/85 px-2 py-1 text-[11px] font-medium text-white hover:bg-indigo-500 disabled:opacity-40"
          >
            {copiedId === 'latest' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedId === 'latest' ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>

      {/* Post-Call Summary Modal */}
      {summaryText !== null && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/85 p-4 rounded-xl">
          <div className="w-full max-h-full flex flex-col rounded-xl border border-slate-700 bg-slate-900 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-200">
                Post-Call Summary
              </h3>
              <button
                type="button"
                onClick={() => setSummaryText(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto whitespace-pre-wrap text-xs text-slate-200 leading-relaxed">
              {summaryText}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
