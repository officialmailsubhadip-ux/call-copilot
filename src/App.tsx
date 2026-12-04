import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Copy,
  Check,
  EyeOff,
  FileText,
  Mic,
  MicOff,
  MousePointerClick,
  RefreshCw,
  Settings,
  Shield,
  Sparkles,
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
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [summaryText, setSummaryText] = useState<string | null>(null);
  const [isSummarizing, setIsSummarizing] = useState(false);

  const captureRef = useRef<LoopbackAudioCapture | null>(null);
  const deepgramRef = useRef<DeepgramStreamClient | null>(null);
  const settingsRef = useRef<AppSettings>(settings);
  const transcriptRef = useRef<TranscriptEntry[]>(transcript);
  const replyRef = useRef<string>(suggestedReply);

  settingsRef.current = settings;
  transcriptRef.current = transcript;
  replyRef.current = suggestedReply;

  useEffect(() => {
    window.electronAPI?.getSettings().then((loaded) => {
      setSettings(loaded);
    });
  }, []);

  const triggerReplyGeneration = useCallback(
    async (entries: TranscriptEntry[], activeSettings: AppSettings) => {
      if (entries.length === 0) return;
      setIsGeneratingReply(true);
      try {
        const reply = await generateSuggestedReply(entries, activeSettings);
        if (reply) setSuggestedReply(reply);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to generate reply');
      } finally {
        setIsGeneratingReply(false);
      }
    },
    []
  );

  const handleFinalUtterance = useCallback(
    async (originalText: string, detectedLanguage?: string) => {
      const currentSettings = settingsRef.current;
      let translatedText = originalText;
      try {
        translatedText = await translateUtterance(
          originalText,
          detectedLanguage,
          currentSettings
        );
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Translation failed');
      }

      const entry: TranscriptEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        originalText,
        translatedText,
        detectedLanguage,
        timestamp: Date.now(),
      };

      const nextTranscript = [...transcriptRef.current.slice(-30), entry];
      setTranscript(nextTranscript);
      await triggerReplyGeneration(nextTranscript, currentSettings);
    },
    [triggerReplyGeneration]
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
        onPcmFrame: (pcm16) => dg.sendAudio(pcm16),
        onLevel: (rms) => setAudioLevel(Math.min(1, rms * 8)),
        onError: (err) => setErrorMsg(err.message),
      });
    } else {
      await capture.start({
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
        onLevel: (rms) => setAudioLevel(Math.min(1, rms * 8)),
        onError: (err) => setErrorMsg(err.message),
      });
    }

    setIsListening(true);
  };

  const stopListening = async () => {
    deepgramRef.current?.close();
    deepgramRef.current = null;
    await captureRef.current?.stop();
    captureRef.current = null;
    setIsListening(false);
    setAudioLevel(0);
    setInterimText('');
  };

  const handleCopyReply = useCallback(async () => {
    const text = replyRef.current;
    if (!text) return;
    if (window.electronAPI) {
      await window.electronAPI.copyToClipboard(text);
    } else {
      await navigator.clipboard.writeText(text);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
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
        void handleCopyReply();
      }
    });

    const unsubClick = window.electronAPI.onClickThroughChanged((ignored) => {
      setIsClickThrough(ignored);
    });

    return () => {
      unsubHotkey();
      unsubClick();
    };
  }, [handleCopyReply, handleModeChange, triggerReplyGeneration]);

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
    <div className="flex h-full flex-col rounded-xl border border-slate-700/70 bg-slate-950/88 text-slate-100 shadow-2xl backdrop-blur-md">
      {/* Top Drag Bar */}
      <header className="drag-region flex items-center justify-between border-b border-slate-800/80 px-3 py-2">
        <div className="flex items-center gap-2">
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

          {isListening && (
            <div className="h-1.5 w-10 overflow-hidden rounded-full bg-slate-800">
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
            className="w-14 accent-indigo-500 cursor-pointer"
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

      {/* Live Transcript & Translation */}
      <div className="flex-1 overflow-y-auto px-3 py-2.5 space-y-2">
        {transcript.length === 0 && !interimText ? (
          <div className="flex h-full flex-col items-center justify-center text-center text-xs text-slate-500 px-4">
            <p className="font-medium text-slate-400">Ready to listen to the other speaker</p>
            <p className="mt-1">
              Click <span className="text-indigo-400">Listen</span> to capture system audio
              (Zoom, Meet, Teams) and translate into {settings.targetLanguage}.
            </p>
          </div>
        ) : (
          <>
            {transcript.map((item) => (
              <div
                key={item.id}
                className="rounded-lg bg-slate-900/75 border border-slate-800/80 px-2.5 py-2 space-y-1"
              >
                <div className="flex items-center justify-between text-[10px] text-slate-500">
                  <span>
                    Other Speaker
                    {item.detectedLanguage ? ` (${item.detectedLanguage})` : ''}
                  </span>
                  <span>{new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                </div>
                <p className="text-xs text-slate-100 leading-relaxed">{item.translatedText}</p>
                {item.translatedText !== item.originalText && (
                  <p className="text-[11px] text-slate-400 italic">{item.originalText}</p>
                )}
              </div>
            ))}
            {interimText && (
              <div className="rounded-lg border border-dashed border-slate-700/70 px-2.5 py-1.5 text-xs text-slate-400 italic">
                {interimText}...
              </div>
            )}
          </>
        )}
      </div>

      {/* Suggested Reply Card */}
      <div className="border-t border-slate-800/90 bg-slate-900/90 p-3 space-y-2 rounded-b-xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-300">
              Suggested Reply ({settings.replyLanguage})
            </span>
          </div>

          <div className="flex items-center gap-1">
            {REPLY_MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => void handleModeChange(mode)}
                className={`rounded px-1.5 py-0.5 text-[10px] font-medium capitalize transition ${
                  settings.replyMode === mode
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-[54px] rounded-lg bg-slate-950/80 border border-slate-800 px-3 py-2 text-sm text-white leading-snug">
          {isGeneratingReply ? (
            <span className="text-xs text-slate-400 animate-pulse">Thinking of a natural reply...</span>
          ) : suggestedReply ? (
            suggestedReply
          ) : (
            <span className="text-xs text-slate-500">
              Your suggested reply will appear here.
            </span>
          )}
        </div>

        <div className="flex items-center justify-between gap-2">
          <input
            type="text"
            value={settings.customInstruction}
            onChange={(e) => setSettings({ ...settings, customInstruction: e.target.value })}
            onBlur={() => void window.electronAPI?.saveSettings(settings)}
            placeholder="Quick instruction (e.g. reply politely, mention next week)..."
            className="flex-1 rounded bg-slate-800/80 px-2 py-1 text-[11px] text-slate-200 placeholder:text-slate-500 border border-slate-700/70"
          />

          <button
            type="button"
            onClick={() => void triggerReplyGeneration(transcript, settings)}
            disabled={isGeneratingReply || transcript.length === 0}
            title="Regenerate (Ctrl+Shift+R)"
            className="rounded bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700 disabled:opacity-40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isGeneratingReply ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => void handleCopyReply()}
            disabled={!suggestedReply}
            title="Copy Reply (Ctrl+Shift+Y)"
            className="flex items-center gap-1 rounded bg-indigo-600/80 px-2 py-1 text-[11px] font-medium text-white hover:bg-indigo-500 disabled:opacity-40"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy'}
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
